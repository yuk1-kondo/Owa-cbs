// Firestore データベース操作用のサービス
import { 
  collection, 
  doc, 
  addDoc, 
  updateDoc, 
  getDocs, 
  getDoc,
  query, 
  where, 
  orderBy, 
  Timestamp,
  writeBatch,
  runTransaction,
  QueryDocumentSnapshot,
  DocumentData,
  Transaction,
  getDocsFromServer
} from 'firebase/firestore';
import { db } from './config';
import { formatPeriodDisplay, displayLabel } from '../utils/periodLabel';
import { createDateTimeFromPeriod as createDTFromPeriod } from '../utils/periods';
import { makeSlotId } from '../utils/slot';
import { toDateStr } from '../utils/dateRange';

// 教室の型定義
export interface Room {
  id?: string;
  name: string;
  description?: string;
  /** true の教室は理科グループメンバー（と管理者）のみ一覧・予約対象（Firestore ルールと併用） */
  scienceGroupOnly?: boolean;
  createdAt?: Timestamp;
}

// 予約の型定義
export interface Reservation {
  id?: string;
  roomId: string;
  roomName: string;
  title: string;
  reservationName: string;
  startTime: Timestamp;
  endTime: Timestamp;
  period: string;
  periodName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
}

// コレクション名
const ROOMS_COLLECTION = 'rooms';
const RESERVATIONS_COLLECTION = 'reservations';
const RESERVATION_SLOTS_COLLECTION = 'reservation_slots';
const MONTH_OVERVIEW_COLLECTION = 'month_overview';

// 予約スロットの型（予約本体 or テンプレロック）
export interface ReservationSlot {
  roomId: string;
  date: string; // yyyy-mm-dd
  period: string; // '1','2','lunch','after' など
  reservationId?: string | null; // 予約本体がある場合
  type?: string; // 'template-lock' など
  templateId?: string | null;
}

// 月ID (YYYY-MM)
function toMonthIdFromDateStr(dateStr: string): string {
  return dateStr.slice(0, 7);
}

// 月サマリー（日別件数）の±1更新（トランザクション内）
async function updateMonthOverviewInTx(tx: Transaction, dateStr: string, delta: number) {
  try {
    const monthId = toMonthIdFromDateStr(dateStr);
    const ref = doc(db, MONTH_OVERVIEW_COLLECTION, monthId);
    const snap = await tx.get(ref);
    const days: Record<string, number> = snap.exists() ? (((snap.data() as any).days) || {}) : {};
    const prev = Number(days[dateStr] || 0);
    const next = Math.max(0, prev + delta);
    const newDays = { ...days, [dateStr]: next };
    if (snap.exists()) {
      tx.update(ref, { days: newDays, updatedAt: Timestamp.now() });
    } else {
      tx.set(ref, { monthId, days: newDays, updatedAt: Timestamp.now() });
    }
  } catch {}
}

// periodName 正規化（取得/追加両方で利用）
function normalizePeriodName(period: string, periodName: string): string {
  if (!period) return periodName;
  // 複数時限 (カンマ / ハイフン) は常に範囲として再計算
  if (period.includes(',') || period.includes('-')) {
    return formatPeriodDisplay(period, periodName);
  }
  const raw = periodName || '';
  if (period === 'lunch' || /lunch/i.test(raw)) return '昼休み';
  if (period === 'after' || /after/i.test(raw)) return '放課後';
  if (/^\d+$/.test(period)) return displayLabel(period); // `${period}限` と同義
  return periodName;
}

// 依頼により「大演習室5」「大演習室6」は一覧から除外（全UIで非表示）
const EXCLUDED_ROOM_NAMES = new Set<string>(['大演習室5', '大演習室6', '大演習室５', '大演習室６']);

// セッション内メモリキャッシュと同一リクエストの重複排除
let roomsCache: Room[] | null = null;
let roomsInflight: Promise<Room[]> | null = null;

async function fetchRooms(): Promise<Room[]> {
  const snap = await getDocs(collection(db, ROOMS_COLLECTION));
  // data() に id が含まれると docSnap.id が上書きされ、予約の roomId（ドキュメントID）とずれるため id は最後に置く
  return snap.docs
    .map(d => ({ ...d.data(), id: d.id } as Room))
    .filter(r => !EXCLUDED_ROOM_NAMES.has(String(r.name)));
}

// 教室関連の操作
export const roomsService = {
  // 全教室を取得（理科専用の絞り込みは呼び出し側で行う）
  async getAllRooms(): Promise<Room[]> {
    if (roomsCache) return roomsCache;
    if (roomsInflight) return roomsInflight;

    const request = fetchRooms();
    roomsInflight = request;
    try {
      const rooms = await request;
      // 取得中にキャッシュが破棄されていたら、古い結果を書き戻さない
      if (roomsInflight === request) roomsCache = rooms;
      return rooms;
    } catch (error) {
      console.error('教室データ取得エラー:', error);
      throw error;
    } finally {
      if (roomsInflight === request) roomsInflight = null;
    }
  },

  /** ログイン切替などで教室キャッシュを破棄（理科グループ表示の取り違え防止） */
  clearRoomsCache(): void {
    roomsCache = null;
    roomsInflight = null;
  },

  // 教室を追加
  async addRoom(room: Omit<Room, 'id'>): Promise<string> {
    try {
      const docRef = await addDoc(collection(db, ROOMS_COLLECTION), {
        ...room,
        createdAt: Timestamp.now()
      });
      return docRef.id;
    } catch (error) {
      console.error('教室追加エラー:', error);
      throw error;
    }
  }
};

export interface ReservationFetchOptions {
  noCache?: boolean;
  fromServer?: boolean;
}

const RANGE_CACHE_TTL_MS = 30 * 1000;
const rangeCache = new Map<string, { at: number; data: Reservation[] }>();
const rangeInflight = new Map<string, Promise<Reservation[]>>();
let rangeGeneration = 0;

/** 予約を変更したら期間キャッシュを捨てる（別の日へ移動して戻ったときに変更前の一覧を出さないため） */
function invalidateRangeCache(): void {
  rangeGeneration += 1;
  rangeCache.clear();
  rangeInflight.clear();
}

function toReservation(docSnap: QueryDocumentSnapshot<DocumentData>): Reservation {
  const data = docSnap.data() as Reservation;
  return {
    ...data,
    id: docSnap.id,
    createdBy: data.createdBy || undefined,
    periodName: normalizePeriodName(data.period, data.periodName)
  };
}

async function fetchReservations(startDate: Date, endDate: Date, fromServer?: boolean): Promise<Reservation[]> {
  const q = query(
    collection(db, RESERVATIONS_COLLECTION),
    where('startTime', '>=', Timestamp.fromDate(startDate)),
    where('startTime', '<=', Timestamp.fromDate(endDate)),
    orderBy('startTime', 'asc')
  );
  const snap = fromServer ? await getDocsFromServer(q) : await getDocs(q);
  return snap.docs.map(toReservation);
}

// 予約関連の操作
export const reservationsService = {
  // 内部ユーティリティ: period フィールドを配列化
  _periods(period: string): string[] {
    if (!period) return [];
    return period.includes(',') ? period.split(',').map(p => p.trim()).filter(Boolean) : [period];
  },
  // 期間内の予約を取得（30秒キャッシュ＋同時発火の重複排除）
  async getReservations(startDate: Date, endDate: Date, opts?: ReservationFetchOptions): Promise<Reservation[]> {
    const key = `${startDate.getTime()}|${endDate.getTime()}`;
    if (!opts?.noCache) {
      const cached = rangeCache.get(key);
      if (cached && Date.now() - cached.at < RANGE_CACHE_TTL_MS) return cached.data;
      const pending = rangeInflight.get(key);
      if (pending) return pending;
    }

    const generation = rangeGeneration;
    const request = fetchReservations(startDate, endDate, opts?.fromServer);
    if (!opts?.noCache) rangeInflight.set(key, request);
    try {
      const list = await request;
      // 取得中に予約が変更されていたら、古い結果をキャッシュに残さない
      if (generation === rangeGeneration) rangeCache.set(key, { at: Date.now(), data: list });
      return list;
    } catch (error) {
      console.error('予約データ取得エラー:', error);
      throw error;
    } finally {
      if (rangeInflight.get(key) === request) rangeInflight.delete(key);
    }
  },

  // 予約を追加
  async addReservation(reservation: Omit<Reservation, 'id'>): Promise<string> {
    try {
      const fixed = {
        ...reservation,
        periodName: normalizePeriodName(reservation.period, reservation.periodName),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now()
      };
      // スロット一意性を保証するためトランザクションを使用
  const newResRef = doc(collection(db, RESERVATIONS_COLLECTION)); // 先にIDを確保
  const dateStr = toDateStr((fixed.startTime as Timestamp).toDate());
      const periods = this._periods(fixed.period);

  await runTransaction(db, async (tx: Transaction) => {
        // スロット存在チェック（テンプレートロックは無視）
        for (const p of periods) {
          const slotId = makeSlotId(fixed.roomId, dateStr, p);
          const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
          const slotSnap = await tx.get(slotRef);
          if (slotSnap.exists()) {
            const slotData = slotSnap.data() as ReservationSlot;
            // テンプレートロック（type: "template-lock"）は無視して上書き
            if (slotData.type === 'template-lock') {
              tx.delete(slotRef);
              continue;
            }

            // 予約スロットだが reservationId が欠落 → 孤立スロットとして自動削除
            if (!slotData.reservationId) {
              console.warn(`🧹 孤立スロットを自動削除 (reservationIdなし): ${slotId}`);
              tx.delete(slotRef);
              continue;
            }

            // 予約スロットだが参照先予約が存在しない → 孤立スロットとして自動削除
            try {
              const resRef = doc(db, RESERVATIONS_COLLECTION, String(slotData.reservationId));
              const resSnap = await tx.get(resRef);
              if (!resSnap.exists()) {
                console.warn(`🧹 孤立スロットを自動削除 (予約欠落): ${slotId} -> ${slotData.reservationId}`);
                tx.delete(slotRef);
                continue;
              }
            } catch (e) {
              console.warn('⚠️ 予約参照チェック中エラー: ', slotData.reservationId, e);
            }

            // 正常な予約スロットが既にあるため、重複扱い
            throw new Error('同じ教室・時限の予約が既に存在します');
          }
        }

        // 予約本体を作成
        tx.set(newResRef, fixed);
        // スロットを確保
        for (const p of periods) {
          const slotId = makeSlotId(fixed.roomId, dateStr, p);
          const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
          tx.set(slotRef, {
            roomId: fixed.roomId,
            date: dateStr,
            period: p,
            reservationId: newResRef.id,
            createdBy: fixed.createdBy || null,
            createdAt: Timestamp.now()
          });
        }

        // 月サマリー +1
        await updateMonthOverviewInTx(tx, dateStr, +1);
      });

      invalidateRangeCache();
      return newResRef.id;
    } catch (error) {
      console.error('予約追加エラー:', error);
      throw error;
    }
  },

  // 予約を更新
  async updateReservation(reservationId: string, updates: Partial<Reservation>): Promise<void> {
    try {
      await updateDoc(doc(db, RESERVATIONS_COLLECTION, reservationId), {
        ...updates,
        updatedAt: Timestamp.now()
      });
      invalidateRangeCache();
    } catch (error) {
      console.error('予約更新エラー:', error);
      throw error;
    }
  },

  // 予約を削除
  async deleteReservation(reservationId: string): Promise<void> {
    const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
    const attempt = async () => {
      await runTransaction(db, async (tx: Transaction) => {
        const resRef = doc(db, RESERVATIONS_COLLECTION, reservationId);
        const snap = await tx.get(resRef);
        if (!snap.exists()) {
          return;
        }
        const data = snap.data() as Reservation;
        const dateStr = toDateStr((data.startTime as Timestamp).toDate());
        const periods = this._periods(data.period);
        // 本体削除
        tx.delete(resRef);
        // スロット開放
        for (const p of periods) {
          const slotId = makeSlotId(data.roomId, dateStr, p);
          const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
          tx.delete(slotRef);
        }

        // 月サマリー -1
        await updateMonthOverviewInTx(tx, dateStr, -1);
      });
    };
    let lastErr: any = null;
    for (let i = 0; i < 3; i++) {
      try {
        await attempt();
        invalidateRangeCache();
        return;
      } catch (error: any) {
        lastErr = error;
        const code = (error && (error.code || error?.message)) || '';
        // リソース枯渇/競合は指数バックオフで再試行
        if (typeof code === 'string' && (/resource-exhausted/i.test(code) || /aborted/i.test(code) || /Too Many Requests/i.test(code))) {
          await sleep(400 * Math.pow(2, i));
          continue;
        }
        break;
      }
    }
    console.error('予約削除エラー:', lastErr);
    throw lastErr;
  },

  // 既知の予約情報を用いて削除（セキュリティルール評価のため読み取りは必須）
  async deleteReservationWithKnown(reservation: Reservation): Promise<void> {
    const dateStr = toDateStr((reservation.startTime as Timestamp).toDate());
    const periods = this._periods(reservation.period);
    await runTransaction(db, async (tx: Transaction) => {
      const resRef = doc(db, RESERVATIONS_COLLECTION, String(reservation.id));
      // セキュリティルールで resource.data を評価するため、読み取りが必須
      const snap = await tx.get(resRef);
      if (!snap.exists()) {
        // 既に削除済みの場合は何もしない
        return;
      }
      // 本体削除
      tx.delete(resRef);
      // スロット開放
      for (const p of periods) {
        const slotId = makeSlotId(reservation.roomId, dateStr, p);
        const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
        tx.delete(slotRef);
      }
    });
    invalidateRangeCache();
  },

  // 複数時限予約の一部削除
  async deletePartialPeriods(reservationId: string, periodsToDelete: string[]): Promise<void> {
    const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
    const attempt = async () => {
      await runTransaction(db, async (tx: Transaction) => {
        const resRef = doc(db, RESERVATIONS_COLLECTION, reservationId);
        const snap = await tx.get(resRef);
        if (!snap.exists()) {
          throw new Error('予約が見つかりません');
        }
        const data = snap.data() as Reservation;
        const dateStr = toDateStr((data.startTime as Timestamp).toDate());
        const allPeriods = this._periods(data.period);
        
        // 削除対象の時限を除外
        const remainingPeriods = allPeriods.filter(p => !periodsToDelete.includes(p.trim()));
        
        if (remainingPeriods.length === 0) {
          // 残りが0なら全部削除
          tx.delete(resRef);
          for (const p of allPeriods) {
            const slotId = makeSlotId(data.roomId, dateStr, p);
            const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
            tx.delete(slotRef);
          }
          await updateMonthOverviewInTx(tx, dateStr, -1);
        } else if (remainingPeriods.length === 1) {
          // 残りが1時限なら、単一時限予約に更新
          const singlePeriod = remainingPeriods[0];
          const dt = createDTFromPeriod(dateStr, singlePeriod);
          if (!dt) throw new Error('時限の日時作成に失敗しました');
          
          // 削除対象のスロットを削除
          for (const p of periodsToDelete) {
            const slotId = makeSlotId(data.roomId, dateStr, p);
            const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
            tx.delete(slotRef);
          }
          
          // 予約を更新
          const periodName = dt.periodName || displayLabel(singlePeriod);
          tx.update(resRef, {
            period: singlePeriod,
            periodName: periodName,
            startTime: Timestamp.fromDate(dt.start),
            endTime: Timestamp.fromDate(dt.end),
            updatedAt: Timestamp.now()
          });
        } else {
          // 残りが複数時限なら、複数時限予約として更新
          const firstPeriod = remainingPeriods[0];
          const lastPeriod = remainingPeriods[remainingPeriods.length - 1];
          const dtStart = createDTFromPeriod(dateStr, firstPeriod);
          const dtEnd = createDTFromPeriod(dateStr, lastPeriod);
          if (!dtStart || !dtEnd) throw new Error('時限の日時作成に失敗しました');
          
          // 削除対象のスロットを削除
          for (const p of periodsToDelete) {
            const slotId = makeSlotId(data.roomId, dateStr, p);
            const slotRef = doc(db, RESERVATION_SLOTS_COLLECTION, slotId);
            tx.delete(slotRef);
          }
          
          // 予約を更新
          const periodStr = remainingPeriods.join(',');
          const periodName = `${displayLabel(firstPeriod)}〜${displayLabel(lastPeriod)}`;
          tx.update(resRef, {
            period: periodStr,
            periodName: periodName,
            startTime: Timestamp.fromDate(dtStart.start),
            endTime: Timestamp.fromDate(dtEnd.end),
            updatedAt: Timestamp.now()
          });
        }
      });
    };
    let lastErr: any = null;
    for (let i = 0; i < 3; i++) {
      try {
        await attempt();
        invalidateRangeCache();
        return;
      } catch (error: any) {
        lastErr = error;
        const code = (error && (error.code || error.message)) || '';
        if (typeof code === 'string' && (/resource-exhausted/i.test(code) || /aborted/i.test(code) || /Too Many Requests/i.test(code))) {
          await sleep(400 * Math.pow(2, i));
          continue;
        }
        break;
      }
    }
    console.error('一部削除エラー:', lastErr);
    throw lastErr;
  },

  // 予約IDで取得
  async getReservationById(reservationId: string): Promise<Reservation | null> {
    try {
      const docSnap = await getDoc(doc(db, RESERVATIONS_COLLECTION, reservationId));
      return docSnap.exists() ? toReservation(docSnap) : null;
    } catch (error) {
      console.error('予約取得エラー:', error);
      throw error;
    }
  },

  // 特定日の予約を取得
  async getDayReservations(date: Date): Promise<Reservation[]> {
    try {
      const startOfDay = new Date(date);
      startOfDay.setHours(0, 0, 0, 0);
      
      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);
      
      return await this.getReservations(startOfDay, endOfDay, { noCache: true, fromServer: true });
    } catch (error) {
      console.error('日別予約取得エラー:', error);
      throw error;
    }
  },

  // 期間内の予約を一括削除（オプションで roomId / createdBy で絞り込み）
  async deleteReservationsInRange(
    rangeStart: string,
    rangeEnd: string,
    opts?: { roomId?: string; createdBy?: string }
  ): Promise<number> {
    try {
      const startDate = new Date(rangeStart);
      // 開始日は一日の始まり（ローカル時刻）に丸める（UTCズレ対策）
      startDate.setHours(0, 0, 0, 0);
      const endDate = new Date(rangeEnd);
      // 終了日は一日の終わり（ローカル時刻）に丸める
      endDate.setHours(23, 59, 59, 999);

      const conditions: any[] = [
        where('startTime', '>=', Timestamp.fromDate(startDate)),
        where('startTime', '<=', Timestamp.fromDate(endDate))
      ];
      if (opts?.roomId) conditions.push(where('roomId', '==', opts.roomId));
      if (opts?.createdBy) conditions.push(where('createdBy', '==', opts.createdBy));

      const q = query(collection(db, RESERVATIONS_COLLECTION), ...conditions as any);
      const snap = await getDocs(q);
      if (snap.empty) return 0;

      let deleted = 0;
      let ops = 0;
      let batch = writeBatch(db);
      for (const d of snap.docs) {
        const data = d.data() as Reservation;
        const dateStr = toDateStr((data.startTime as Timestamp).toDate());
        const periods = this._periods(data.period);
        // 予約本体
        batch.delete(d.ref);
        ops++; deleted++;
        // スロット
        for (const p of periods) {
          const slotId = makeSlotId(data.roomId, dateStr, p);
          batch.delete(doc(db, RESERVATION_SLOTS_COLLECTION, slotId));
          ops++;
        }
        if (ops >= 450) {
          await batch.commit();
          batch = writeBatch(db); ops = 0;
        }
      }
      if (ops > 0) await batch.commit();
      invalidateRangeCache();
      return deleted;
    } catch (error) {
      console.error('期間削除エラー:', error);
      throw error;
    }
  }
};

// 後方互換の再エクスポート（実体は utils/periods）
export { PERIOD_ORDER, createDateTimeFromPeriod } from '../utils/periods';
