import React, { useEffect, useMemo, useRef } from 'react';
import { useMonthlyReservations } from '../contexts/MonthlyReservationsContext';
import { useAuth } from '../hooks/useAuth';
import { useVisibleRooms } from '../hooks/useVisibleRooms';
import { classifyRoom, normalizeDateInput } from '../utils/ledger';
import { sortRoomsByLedgerOrder } from '../utils/ledgerRoomOrder';
import { LedgerBoard } from './ledger/LedgerBoard';

interface DailyLedgerViewProps {
  date: string;
  filterMine?: boolean;
  onCellClick?: (roomId: string, period: string, date: string) => void;
  onReservationClick?: (reservationId: string) => void;
}

/** Shift+ホイールで横スクロールし、縦スクロール中の横ずれを防ぐ */
function useLedgerWheelScroll(wrapperRef: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    let lastScrollLeft = wrapper.scrollLeft;
    let isLockingHorizontal = false;
    let scrollTimeout: ReturnType<typeof setTimeout> | null = null;

    const handleWheel = (e: WheelEvent) => {
      // Shiftキーが押されている場合のみ横スクロール
      if (e.shiftKey) {
        e.preventDefault();
        wrapper.scrollLeft += e.deltaY;
        lastScrollLeft = wrapper.scrollLeft;
        isLockingHorizontal = false;
      }
      // 縦スクロールの場合（deltaYの方が大きい）
      else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        // 縦スクロール時は横スクロール位置を固定
        isLockingHorizontal = true;
        wrapper.scrollLeft = lastScrollLeft;
        // スクロール終了後にロックを解除
        if (scrollTimeout) clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
          isLockingHorizontal = false;
          lastScrollLeft = wrapper.scrollLeft;
        }, 150);
      }
      // 横スクロールのみの場合
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        isLockingHorizontal = false;
        lastScrollLeft = wrapper.scrollLeft;
      }
    };

    const handleScroll = () => {
      // 縦スクロール中は横スクロール位置を固定
      if (isLockingHorizontal && wrapper.scrollLeft !== lastScrollLeft) {
        wrapper.scrollLeft = lastScrollLeft;
      } else if (!isLockingHorizontal) {
        lastScrollLeft = wrapper.scrollLeft;
      }
    };

    wrapper.addEventListener('wheel', handleWheel, { passive: false });
    wrapper.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      wrapper.removeEventListener('wheel', handleWheel);
      wrapper.removeEventListener('scroll', handleScroll);
      if (scrollTimeout) clearTimeout(scrollTimeout);
    };
  }, [wrapperRef]);
}

/** 教室台帳 */
export const DailyLedgerView: React.FC<DailyLedgerViewProps> = ({
  date,
  filterMine = false,
  onCellClick,
  onReservationClick
}) => {
  const { currentUser, authReady } = useAuth();
  const { rooms, loaded } = useVisibleRooms();
  const source = useMonthlyReservations();
  const { refetch } = source;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const seenUserRef = useRef<string | null | undefined>(undefined);
  useLedgerWheelScroll(wrapperRef);

  // ログイン・ログアウトで利用者が替わったら取り直す（初回の認証確定では取り直さない）
  useEffect(() => {
    if (!authReady) return;
    const uid = currentUser?.uid ?? null;
    const prev = seenUserRef.current;
    seenUserRef.current = uid;
    if (prev !== undefined && prev !== uid) void refetch();
  }, [authReady, currentUser?.uid, refetch]);

  const columns = useMemo(
    () =>
      sortRoomsByLedgerOrder(rooms).map(room => ({
        id: String(room.id || ''),
        name: room.name,
        category: classifyRoom(room.name)
      })),
    [rooms]
  );

  return (
    <LedgerBoard
      date={normalizeDateInput(date)}
      columns={columns}
      columnsLoaded={loaded}
      source={source}
      changedEvent="reservation:changed"
      filterMine={filterMine}
      wrapperRef={wrapperRef}
      onCellClick={onCellClick}
      onReservationClick={onReservationClick}
    />
  );
};

export default DailyLedgerView;
