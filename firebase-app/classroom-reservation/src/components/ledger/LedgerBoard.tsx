import React, { useEffect, useMemo, useState } from 'react';
import '../DailyLedgerView.css';
import { authService } from '../../firebase/auth';
import type { ReservationRangeValue } from '../../hooks/useReservationRange';
import { toDateStr } from '../../utils/dateRange';
import { mapReservationsToCells } from '../../utils/ledger';
import { reservationStart } from '../../utils/reservationList';
import { LedgerColumn, LedgerTable } from './LedgerTable';

interface LedgerBoardProps {
  date: string;
  columns: LedgerColumn[];
  columnsLoaded: boolean;
  source: ReservationRangeValue;
  /** 予約の作成・削除を知らせるイベント名 */
  changedEvent: 'reservation:changed' | 'parking:changed';
  filterMine: boolean;
  className?: string;
  wrapperRef?: React.Ref<HTMLDivElement>;
  onCellClick?: (columnId: string, period: string, date: string) => void;
  onReservationClick?: (reservationId: string) => void;
  children?: React.ReactNode;
}

/** 1日分の台帳。予約の取得・変更の反映・初回のスケルトン表示を教室と駐車場で共通に扱う */
export const LedgerBoard: React.FC<LedgerBoardProps> = ({
  date,
  columns,
  columnsLoaded,
  source,
  changedEvent,
  filterMine,
  className = '',
  wrapperRef,
  onCellClick,
  onReservationClick,
  children
}) => {
  const { reservations, loading: reservationsLoading, setRange, refetch } = source;
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(new Set());
  const [revealed, setRevealed] = useState(false);

  // 予約は read 公開のため、認証完了を待たずに取得する
  useEffect(() => {
    if (!date) return;
    setRange(new Date(`${date}T00:00:00`), new Date(`${date}T23:59:59`));
  }, [date, setRange]);

  // 変更イベント: 削除分は先に画面から消し、表示中の日を取り直す（同じ日の setRange は再取得しないため）
  useEffect(() => {
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; id?: string } | undefined>).detail;
      if (detail?.type === 'deleted' && detail.id) {
        const id = String(detail.id);
        setRemovedIds(prev => new Set(prev).add(id));
      }
      void refetch();
    };
    window.addEventListener(changedEvent, onChanged);
    return () => window.removeEventListener(changedEvent, onChanged);
  }, [changedEvent, refetch]);

  const cells = useMemo(() => {
    const visible = reservations.filter(
      r => !removedIds.has(String(r.id)) && toDateStr(reservationStart(r)) === date
    );
    return mapReservationsToCells(visible, filterMine ? authService.getCurrentUser()?.uid ?? null : undefined);
  }, [reservations, removedIds, date, filterMine]);

  // 列と予約がそろうまではスケルトン（空セルを予約なしと誤解させない）。
  // 一度出したら、再取得や日付切替では点滅させない。
  const ready = columnsLoaded && !reservationsLoading;
  useEffect(() => {
    if (ready) setRevealed(true);
  }, [ready]);
  const showSkeleton = !ready && !revealed;

  return (
    <div className={['ledger-view', className, showSkeleton && 'is-loading'].filter(Boolean).join(' ')}>
      {showSkeleton && (
        <div className="ledger-skeleton" aria-live="polite">読み込み中...</div>
      )}
      <div className="ledger-table-wrapper" ref={wrapperRef}>
        <LedgerTable
          date={date}
          columns={columns}
          cells={cells}
          onCellClick={onCellClick}
          onReservationClick={onReservationClick}
        />
      </div>
      {children}
    </div>
  );
};
