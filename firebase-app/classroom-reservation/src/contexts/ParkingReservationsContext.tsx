import React, { createContext, useContext } from 'react';
import { parkingReservationsService } from '../firebase/parking';
import { ReservationRangeValue, useReservationRange } from '../hooks/useReservationRange';

/** 駐車場予約用（教室の MonthlyReservationsContext とは別インスタンス） */
const ParkingReservationsContext = createContext<ReservationRangeValue | undefined>(undefined);

export const ParkingReservationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const value = useReservationRange(parkingReservationsService.getReservations);
  return <ParkingReservationsContext.Provider value={value}>{children}</ParkingReservationsContext.Provider>;
};

export function useParkingReservations(): ReservationRangeValue {
  const ctx = useContext(ParkingReservationsContext);
  if (!ctx) throw new Error('useParkingReservations must be used within ParkingReservationsProvider');
  return ctx;
}
