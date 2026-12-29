import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { reservationsService, Reservation, Room } from '../firebase/firestore';
import { dayRange } from '../utils/dateRange';
import { useAuth } from '../hooks/useAuth';
import { useVisibleRooms } from '../hooks/useVisibleRooms';
import { mergeReservations } from '../utils/reservationList';

interface ReservationDataContextValue {
  rooms: Room[];
  reservations: Reservation[];
  addReservations: (newReservations: Reservation[]) => void;
  updateReservation: (id: string, updates: Partial<Reservation>) => void;
  removeReservation: (id: string) => void;
  refetch: () => Promise<void>;
}

const ReservationDataContext = createContext<ReservationDataContextValue | undefined>(undefined);

interface ProviderProps {
  children: React.ReactNode;
  date: string; // YYYY-MM-DD
}

export const ReservationDataProvider: React.FC<ProviderProps> = ({ children, date }) => {
  const { authReady } = useAuth();
  const { rooms } = useVisibleRooms();
  const [reservations, setReservations] = useState<Reservation[]>([]);

  const latestRequestRef = useRef(0);

  const loadDay = useCallback(async (dateStr: string) => {
    // 日付を続けて切り替えたとき、前の日の結果があとから届いても反映しない
    latestRequestRef.current += 1;
    const requestId = latestRequestRef.current;
    try {
      const { start, end } = dayRange(dateStr);
      const list = await reservationsService.getReservations(start, end);
      if (latestRequestRef.current === requestId) setReservations(list);
    } catch {
      if (latestRequestRef.current === requestId) setReservations([]);
    }
  }, []);

  // 予約を追加（差分更新）
  const addReservations = useCallback((newReservations: Reservation[]) => {
    setReservations(prev => mergeReservations(prev, newReservations));
  }, []);

  // 予約を更新（差分更新）
  const updateReservation = useCallback((id: string, updates: Partial<Reservation>) => {
    setReservations(prev => prev.map(r => (r.id === id ? { ...r, ...updates } : r)));
  }, []);

  // 予約を削除（差分更新）
  const removeReservation = useCallback((id: string) => {
    setReservations(prev => prev.filter(r => r.id !== id));
  }, []);

  // 再取得
  const refetch = useCallback(async () => {
    if (date) await loadDay(date);
  }, [date, loadDay]);

  useEffect(() => {
    if (!authReady) return;
    if (date) loadDay(date);
  }, [date, loadDay, authReady]);

  const value = useMemo<ReservationDataContextValue>(() => ({ 
    rooms, 
    reservations, 
    addReservations, 
    updateReservation, 
    removeReservation,
    refetch
  }), [rooms, reservations, addReservations, updateReservation, removeReservation, refetch]);

  return (
    <ReservationDataContext.Provider value={value}>
      {children}
    </ReservationDataContext.Provider>
  );
};

export function useReservationDataContext(): ReservationDataContextValue {
  const ctx = useContext(ReservationDataContext);
  if (!ctx) throw new Error('useReservationDataContext must be used within ReservationDataProvider');
  return ctx;
}
