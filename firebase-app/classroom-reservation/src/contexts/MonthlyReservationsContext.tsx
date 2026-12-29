import React, { createContext, useContext } from 'react';
import { reservationsService } from '../firebase/firestore';
import { ReservationRangeValue, useReservationRange } from '../hooks/useReservationRange';

// 教室予約（台帳に表示中の日の分）を共有する Context
const MonthlyReservationsContext = createContext<ReservationRangeValue | undefined>(undefined);

export const MonthlyReservationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const value = useReservationRange(reservationsService.getReservations);
  return <MonthlyReservationsContext.Provider value={value}>{children}</MonthlyReservationsContext.Provider>;
};

export function useMonthlyReservations(): ReservationRangeValue {
  const ctx = useContext(MonthlyReservationsContext);
  if (!ctx) throw new Error('useMonthlyReservations must be used within MonthlyReservationsProvider');
  return ctx;
}
