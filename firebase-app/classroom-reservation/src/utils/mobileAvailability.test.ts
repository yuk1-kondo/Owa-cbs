import type { Reservation, Room } from '../firebase/firestore';
import { consecutivePeriods, freeRooms, occupiedPeriods } from './mobileAvailability';

const room = (id: string): Room => ({ id, name: id });
const reservation = (roomId: string, period: string) => ({ roomId, period } as Reservation);

test('複数時限の予約は、その教室の各時限を埋める', () => {
  const occupied = occupiedPeriods([reservation('r1', '3,4'), reservation('r2', '1-2')]);
  expect(freeRooms([room('r1'), room('r2'), room('r3')], occupied, '4').map(r => r.id)).toEqual(['r2', 'r3']);
  expect(freeRooms([room('r1'), room('r2')], occupied, '2').map(r => r.id)).toEqual(['r1']);
});

test('禁止されている教室は空きに数えない', () => {
  const occupied = occupiedPeriods([]);
  expect(freeRooms([room('r1'), room('r2')], occupied, '1', id => id === 'r1').map(r => r.id)).toEqual(['r2']);
});

test('続けて使える時限は、使えない時限の手前で止まる', () => {
  const order = ['0', '1', '2', '3', '4', 'lunch', '5'];
  expect(consecutivePeriods(order, '2', period => period !== '4')).toEqual(['2', '3']);
  expect(consecutivePeriods(order, '9', () => true)).toEqual([]);
});
