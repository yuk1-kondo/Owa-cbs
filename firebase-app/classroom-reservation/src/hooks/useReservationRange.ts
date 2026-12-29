import { useCallback, useMemo, useRef, useState } from 'react';
import type { Reservation, ReservationFetchOptions } from '../firebase/firestore';
import { mergeReservations } from '../utils/reservationList';

export interface ReservationRangeValue {
  reservations: Reservation[];
  loading: boolean;
  setRange: (start: Date, end: Date) => void;
  refetch: () => Promise<void>;
  addReservations: (newReservations: Reservation[]) => void;
  updateReservation: (id: string, updates: Partial<Reservation>) => void;
  removeReservation: (id: string) => void;
}

type FetchRange = (start: Date, end: Date, opts?: ReservationFetchOptions) => Promise<Reservation[]>;

const RETRY_DELAY_MS = 400;
const FROM_SERVER: ReservationFetchOptions = { noCache: true, fromServer: true };

/**
 * 表示中の期間の予約一覧を保持する（教室・駐車場の Context の共通部分）。
 * - 取得が重なったら最後の要求だけを反映する（日付の連続切替・削除直後の再取得で古い結果に戻さない）
 * - 失敗したら 400ms 後にサーバーから 1 回だけ取り直す
 * @param fetchRange 再生成されない関数を渡すこと
 */
export function useReservationRange(fetchRange: FetchRange): ReservationRangeValue {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  /** 初回 setRange の取得完了まで true。台帳が空セルで先に出ないようにする */
  const [loading, setLoading] = useState(true);
  const rangeRef = useRef<{ start: Date; end: Date } | null>(null);
  const latestRequestRef = useRef(0);

  const load = useCallback(
    async (range: { start: Date; end: Date }, opts?: ReservationFetchOptions) => {
      latestRequestRef.current += 1;
      const requestId = latestRequestRef.current;
      const isCurrent = () => latestRequestRef.current === requestId;
      setLoading(true);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const list = await fetchRange(range.start, range.end, attempt === 0 ? opts : FROM_SERVER);
          if (!isCurrent()) return;
          setReservations(list);
          break;
        } catch (error) {
          if (!isCurrent()) return;
          console.error('予約読み込みエラー:', error);
          setReservations([]);
          if (attempt === 0) {
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
            if (!isCurrent()) return;
          }
        }
      }
      setLoading(false);
    },
    [fetchRange]
  );

  const setRange = useCallback(
    (start: Date, end: Date) => {
      const prev = rangeRef.current;
      if (prev && prev.start.getTime() === start.getTime() && prev.end.getTime() === end.getTime()) return;
      const range = { start, end };
      rangeRef.current = range;
      void load(range);
    },
    [load]
  );

  const refetch = useCallback(async () => {
    if (rangeRef.current) await load(rangeRef.current, FROM_SERVER);
  }, [load]);

  const addReservations = useCallback((added: Reservation[]) => {
    setReservations(prev => mergeReservations(prev, added));
  }, []);

  const updateReservation = useCallback((id: string, updates: Partial<Reservation>) => {
    setReservations(prev => prev.map(r => (r.id === id ? { ...r, ...updates } : r)));
  }, []);

  const removeReservation = useCallback((id: string) => {
    setReservations(prev => prev.filter(r => r.id !== id));
  }, []);

  return useMemo(
    () => ({ reservations, loading, setRange, refetch, addReservations, updateReservation, removeReservation }),
    [reservations, loading, setRange, refetch, addReservations, updateReservation, removeReservation]
  );
}
