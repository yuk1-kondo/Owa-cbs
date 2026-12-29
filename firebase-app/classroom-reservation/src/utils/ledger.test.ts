import type { Reservation } from '../firebase/firestore';
import { classifyRoom, classifySpot, expandPeriod, mapReservationsToCells, normalizeDateInput } from './ledger';
import { mergeReservations } from './reservationList';

const reservation = (overrides: Record<string, unknown>) =>
  ({
    id: 'a',
    roomId: 'r1',
    roomName: '会議室',
    title: '会議',
    reservationName: '山田',
    period: '1',
    createdBy: 'u1',
    startTime: new Date('2026-01-05T09:00:00'),
    ...overrides
  } as unknown as Reservation);

test('時限の文字列を展開する', () => {
  expect(expandPeriod('3')).toEqual(['3']);
  expect(expandPeriod('4, lunch,5')).toEqual(['4', 'lunch', '5']);
  expect(expandPeriod('1-3')).toEqual(['1', '2', '3']);
  expect(expandPeriod('3-1')).toEqual(['1', '2', '3']);
  expect(expandPeriod('after')).toEqual(['after']);
});

test('YYYY-MM-DD はそのまま使う', () => {
  expect(normalizeDateInput('2026-01-05')).toBe('2026-01-05');
});

test('教室名・駐車場名から色分けを決める', () => {
  expect(classifyRoom('小演習室1')).toBe('room-cat-small');
  expect(classifyRoom('LL教室')).toBe('room-cat-purple');
  expect(classifyRoom('図書室')).toBe('room-cat-default');
  expect(classifySpot('東門駐車場')).toBe('room-cat-red');
  expect(classifySpot('西門スペース①')).toBe('room-cat-blue');
});

test('複数時限の予約は各セルに入る', () => {
  const cells = mapReservationsToCells([reservation({ period: '3,4' })]);
  expect(Array.from(cells.get('r1')!.keys())).toEqual(['3', '4']);
});

test('所有者での絞り込み（undefined は全件、null は該当なし）', () => {
  const list = [reservation({}), reservation({ id: 'b', period: '2', createdBy: 'u2' })];
  expect(mapReservationsToCells(list).get('r1')!.size).toBe(2);
  expect(Array.from(mapReservationsToCells(list, 'u2').get('r1')!.keys())).toEqual(['2']);
  expect(mapReservationsToCells(list, null).size).toBe(0);
});

test('予約の追加は重複を除いて開始日時順に並べる', () => {
  const later = reservation({ id: 'late', startTime: new Date('2026-01-05T15:00:00') });
  const early = reservation({ id: 'early', startTime: { toDate: () => new Date('2026-01-05T08:00:00') } });
  expect(mergeReservations([later], [early, later]).map(r => r.id)).toEqual(['early', 'late']);
});
