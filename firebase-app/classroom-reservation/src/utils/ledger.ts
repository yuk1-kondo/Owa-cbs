// 台帳（教室・駐車場）の表示用ユーティリティ
import type { Reservation } from '../firebase/firestore';
import { toDateStr } from './dateRange';

export interface LedgerCellReservation {
  id: string;
  title: string;
  reservationName: string;
}

/** 列ID → 時限 → 予約一覧 */
export type LedgerCellMap = Map<string, Map<string, LedgerCellReservation[]>>;

/** 日付入力を YYYY-MM-DD にそろえる（空なら今日） */
export function normalizeDateInput(dateStr: string): string {
  if (!dateStr) return toDateStr(new Date());
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return toDateStr(new Date(dateStr));
}

/** 時限文字列を展開（"1,2,lunch" / "1-3" → 時限の配列） */
export function expandPeriod(raw: string): string[] {
  const p = String(raw || '');
  if (p.includes(',')) return p.split(',').map(s => s.trim()).filter(Boolean);
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(p);
  if (!range) return [p];
  const [a, b] = [Number(range[1]), Number(range[2])];
  const min = Math.min(a, b);
  return Array.from({ length: Math.abs(a - b) + 1 }, (_, i) => String(min + i));
}

const ROOM_CATEGORY_RULES: readonly [RegExp, string][] = [
  [/^小演習室/, 'room-cat-small'],
  [/^大演習室/, 'room-cat-large'],
  [/社会|LL|グローバル/, 'room-cat-purple'],
  [/モノラボ|視聴覚|多目的/, 'room-cat-blue'],
  [/サテライト|会議室/, 'room-cat-red']
];

/** 教室名から列の色分けクラスを決める */
export function classifyRoom(roomName: string): string {
  return ROOM_CATEGORY_RULES.find(([pattern]) => pattern.test(roomName || ''))?.[1] ?? 'room-cat-default';
}

/** 駐車場名から列の色分けクラスを決める */
export function classifySpot(name: string): string {
  if (/東門/.test(name)) return 'room-cat-red';
  if (/西門/.test(name)) return 'room-cat-blue';
  return 'room-cat-default';
}

/**
 * 予約一覧を台帳のセルに割り当てる。
 * @param ownerUid 指定するとその利用者の予約だけにする（null は未ログイン＝該当なし、undefined は全件）
 */
export function mapReservationsToCells(reservations: Reservation[], ownerUid?: string | null): LedgerCellMap {
  const cells: LedgerCellMap = new Map();
  reservations.forEach(reservation => {
    const { roomId } = reservation;
    if (!roomId) return;
    if (ownerUid !== undefined && (ownerUid === null || reservation.createdBy !== ownerUid)) return;

    const byPeriod = cells.get(roomId) ?? new Map<string, LedgerCellReservation[]>();
    cells.set(roomId, byPeriod);
    expandPeriod(reservation.period).forEach(period => {
      const items = byPeriod.get(period) ?? [];
      byPeriod.set(period, items);
      items.push({
        id: reservation.id || `${roomId}-${period}-${items.length}`,
        title: reservation.title || '',
        reservationName: reservation.reservationName
      });
    });
  });
  cells.forEach(byPeriod =>
    byPeriod.forEach(items => items.sort((a, b) => a.title.localeCompare(b.title, 'ja')))
  );
  return cells;
}
