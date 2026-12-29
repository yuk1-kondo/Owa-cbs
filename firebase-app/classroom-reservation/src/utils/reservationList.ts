import type { Reservation } from '../firebase/firestore';

/** 予約の開始日時。Firestore の Timestamp 以外（Date・文字列）が混ざっていても扱えるようにする */
export function reservationStart(reservation: Reservation): Date {
  const value = reservation.startTime as unknown as { toDate?: () => Date };
  return typeof value?.toDate === 'function' ? value.toDate() : new Date(value as unknown as string);
}

/** 作成した予約を一覧に足す（同じ ID は足さず、開始日時順に並べる） */
export function mergeReservations(current: Reservation[], added: Reservation[]): Reservation[] {
  const existingIds = new Set(current.map(r => r.id));
  return [...current, ...added.filter(r => !existingIds.has(r.id))].sort(
    (a, b) => (reservationStart(a).getTime() || 0) - (reservationStart(b).getTime() || 0)
  );
}
