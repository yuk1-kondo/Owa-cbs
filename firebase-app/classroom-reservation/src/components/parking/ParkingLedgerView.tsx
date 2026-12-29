import React, { useMemo } from 'react';
import './ParkingLedgerView.css';
import { ParkingSpot } from '../../firebase/parking';
import { useParkingReservations } from '../../contexts/ParkingReservationsContext';
import { classifySpot } from '../../utils/ledger';
import { LedgerBoard } from '../ledger/LedgerBoard';

interface ParkingLedgerViewProps {
  date: string;
  spots: ParkingSpot[];
  spotsLoaded: boolean;
  filterMine?: boolean;
  onCellClick?: (spotId: string, period: string, date: string) => void;
  onReservationClick?: (reservationId: string) => void;
}

/** 駐車場台帳 */
export const ParkingLedgerView: React.FC<ParkingLedgerViewProps> = ({
  date,
  spots,
  spotsLoaded,
  filterMine = false,
  onCellClick,
  onReservationClick
}) => {
  const source = useParkingReservations();
  const columns = useMemo(
    () => spots.map(spot => ({ id: String(spot.id || ''), name: spot.name, category: classifySpot(spot.name) })),
    [spots]
  );

  return (
    <LedgerBoard
      className="parking-ledger"
      date={date}
      columns={columns}
      columnsLoaded={spotsLoaded}
      source={source}
      changedEvent="parking:changed"
      filterMine={filterMine}
      onCellClick={onCellClick}
      onReservationClick={onReservationClick}
    >
      {spotsLoaded && spots.length === 0 && (
        <p style={{ margin: '8px 4px 0', fontSize: '0.9rem', color: 'var(--text-gray-6)' }}>
          駐車場枠がまだ登録されていません。管理者が「管理・設定」から枠を登録してください。
        </p>
      )}
    </LedgerBoard>
  );
};

export default ParkingLedgerView;
