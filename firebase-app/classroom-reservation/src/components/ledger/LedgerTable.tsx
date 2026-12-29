import React, { useMemo } from 'react';
import { getPeriodOrderForDate, getPeriodTimeMapForDate } from '../../utils/periods';
import type { LedgerCellMap } from '../../utils/ledger';

export interface LedgerColumn {
  id: string;
  name: string;
  /** 色分けのクラス名（room-cat-*） */
  category: string;
}

interface LedgerTableProps {
  date: string;
  columns: LedgerColumn[];
  cells: LedgerCellMap;
  onCellClick?: (columnId: string, period: string, date: string) => void;
  onReservationClick?: (reservationId: string) => void;
}

/** 台帳の表（教室・駐車場で共通）。親の再描画に巻き込まれないよう memo 化している */
export const LedgerTable = React.memo<LedgerTableProps>(function LedgerTable({
  date,
  columns,
  cells,
  onCellClick,
  onReservationClick
}) {
  const periods = useMemo(() => {
    const times = getPeriodTimeMapForDate(date);
    return getPeriodOrderForDate(date).map(key => ({ key: String(key), ...times[key] }));
  }, [date]);

  return (
    <table className="ledger-table">
      <thead>
        <tr>
          <th className="ledger-period-header">時限</th>
          {columns.map(column => (
            <th key={column.id || column.name} className={`ledger-room-header ${column.category}`}>
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {periods.map(period => (
          <tr key={period.key}>
            <th className="ledger-period-cell">
              <div className="period-cell-inner">
                <span className="period-label">{period.name}</span>
                <span className="period-time">{`${period.start} - ${period.end}`}</span>
              </div>
            </th>
            {columns.map(column => {
              const items = cells.get(column.id)?.get(period.key) ?? [];
              const isClickable = Boolean(items.length === 0 && column.id && onCellClick);
              const activate = () => onCellClick?.(column.id, period.key, date);
              return (
                <td
                  key={column.id || column.name}
                  className={`ledger-reservation-cell ${column.category} ${isClickable ? 'ledger-cell-clickable' : ''}`.trim()}
                  onClick={isClickable ? activate : undefined}
                  onKeyDown={
                    isClickable
                      ? event => {
                          if (event.key !== 'Enter' && event.key !== ' ') return;
                          event.preventDefault();
                          activate();
                        }
                      : undefined
                  }
                  role={isClickable ? 'button' : undefined}
                  tabIndex={isClickable ? 0 : undefined}
                >
                  {items.length === 0 ? (
                    <span className="ledger-empty">—</span>
                  ) : (
                    <ul className="ledger-reservation-list">
                      {items.map(item => (
                        <li key={item.id} className="ledger-reservation-item">
                          <button
                            type="button"
                            className="ledger-reservation-button"
                            onClick={event => {
                              event.stopPropagation();
                              onReservationClick?.(item.id);
                            }}
                          >
                            <span className="ledger-reservation-title">{item.title || '（名称未設定）'}</span>
                            <span className="ledger-reservation-owner">
                              {item.reservationName || '予約者未設定'}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
});
