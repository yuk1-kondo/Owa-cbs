import type { Reservation, Room } from '../firebase/firestore';
import { expandPeriod } from './ledger';

/** 教室ごとに、予約で埋まっている時限 */
export function occupiedPeriods(reservations: Reservation[]): Map<string, Set<string>> {
  const occupied = new Map<string, Set<string>>();
  reservations.forEach(reservation => {
    if (!reservation.roomId) return;
    const periods = occupied.get(reservation.roomId) ?? new Set<string>();
    occupied.set(reservation.roomId, periods);
    expandPeriod(reservation.period).forEach(period => periods.add(period));
  });
  return occupied;
}

export function isFree(occupied: Map<string, Set<string>>, roomId: string, period: string): boolean {
  return !occupied.get(roomId)?.has(period);
}

/** その時限に空いている教室。`isBlocked` が true を返す教室は除く */
export function freeRooms(
  rooms: Room[],
  occupied: Map<string, Set<string>>,
  period: string,
  isBlocked: (roomId: string) => boolean = () => false
): Room[] {
  return rooms.filter(room => {
    const id = String(room.id || '');
    return id !== '' && isFree(occupied, id, period) && !isBlocked(id);
  });
}

/** 開始時限から、順番を保ったまま続く時限。`canUse` が false になった時点で止める */
export function consecutivePeriods(
  order: readonly string[],
  start: string,
  canUse: (period: string) => boolean
): string[] {
  const from = order.indexOf(start);
  if (from < 0) return [];
  const usable: string[] = [];
  for (const period of order.slice(from)) {
    if (!canUse(period)) break;
    usable.push(period);
  }
  return usable;
}
