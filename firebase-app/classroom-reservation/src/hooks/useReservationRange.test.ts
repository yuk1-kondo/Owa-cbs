import { act, renderHook } from '@testing-library/react';
import type { Reservation } from '../firebase/firestore';
import { useReservationRange } from './useReservationRange';

const list = (id: string) => [{ id } as Reservation];
const day = (d: number) => [new Date(2026, 0, d), new Date(2026, 0, d, 23, 59)] as const;
const ids = (value: { reservations: Reservation[] }) => value.reservations.map(r => r.id);

let errorLog: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  errorLog.mockRestore();
  jest.useRealTimers();
});

test('後から出した要求の結果だけを反映する', async () => {
  const resolvers: ((value: Reservation[]) => void)[] = [];
  const fetchRange = () => new Promise<Reservation[]>(resolve => resolvers.push(resolve));
  const { result } = renderHook(() => useReservationRange(fetchRange));

  act(() => result.current.setRange(...day(1)));
  act(() => result.current.setRange(...day(2)));
  await act(async () => resolvers[1](list('2日')));
  await act(async () => resolvers[0](list('1日')));

  expect(ids(result.current)).toEqual(['2日']);
  expect(result.current.loading).toBe(false);
});

test('失敗したら 400ms 後にサーバーから取り直し、その間は読み込み中のままにする', async () => {
  const calls: unknown[] = [];
  const fetchRange = async (_start: Date, _end: Date, opts?: unknown) => {
    calls.push(opts);
    if (calls.length === 1) throw new Error('permission-denied');
    return list('a');
  };
  const { result } = renderHook(() => useReservationRange(fetchRange));

  await act(async () => result.current.setRange(...day(1)));
  expect(result.current.loading).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(400);
  });

  expect(calls).toEqual([undefined, { noCache: true, fromServer: true }]);
  expect(ids(result.current)).toEqual(['a']);
  expect(result.current.loading).toBe(false);
});

test('2 回続けて失敗したら空の一覧で読み込みを終える', async () => {
  let calls = 0;
  const fetchRange = async () => {
    calls += 1;
    throw new Error('offline');
  };
  const { result } = renderHook(() => useReservationRange(fetchRange));

  await act(async () => result.current.setRange(...day(1)));
  await act(async () => {
    jest.advanceTimersByTime(400);
  });

  expect(calls).toBe(2);
  expect(result.current.reservations).toEqual([]);
  expect(result.current.loading).toBe(false);
});

test('同じ期間の指定では取り直さず、更新と削除は手元の一覧に反映する', async () => {
  let calls = 0;
  const fetchRange = async () => {
    calls += 1;
    return list('a');
  };
  const { result } = renderHook(() => useReservationRange(fetchRange));

  await act(async () => result.current.setRange(...day(1)));
  await act(async () => result.current.setRange(...day(1)));
  expect(calls).toBe(1);

  act(() => result.current.updateReservation('a', { title: '変更後' }));
  expect(result.current.reservations[0].title).toBe('変更後');
  act(() => result.current.removeReservation('a'));
  expect(result.current.reservations).toEqual([]);
});
