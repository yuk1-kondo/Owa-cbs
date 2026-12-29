import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { useParkingAccess } from '../../hooks/useParkingAccess';
import { ParkingReservationsProvider } from '../../contexts/ParkingReservationsContext';
import { ParkingSpot, parkingSpotsService } from '../../firebase/parking';
import { toDateStr } from '../../utils/dateRange';
import { retryOnce } from '../../utils/retry';
import SimpleLogin from '../SimpleLogin';
import ParkingLedgerView from './ParkingLedgerView';
import ParkingCreateModal from './ParkingCreateModal';
import ParkingDetailModal from './ParkingDetailModal';
import { AppHeader } from '../layout/AppHeader';
import { AppFooter } from '../layout/AppFooter';
import '../MainApp.css';

const shiftDateStr = (dateStr: string, offsetDays: number) => {
  const base = new Date(`${dateStr}T00:00:00`);
  base.setDate(base.getDate() + offsetDays);
  return toDateStr(base);
};

const ParkingAppInner: React.FC = () => {
  const { currentUser, isAdmin, loading: authLoading, authReady } = useAuth();
  const parking = useParkingAccess(currentUser?.uid, { isAdmin, authReady });
  const [selectedDate, setSelectedDate] = useState(() => toDateStr(new Date()));
  const [filterMine, setFilterMine] = useState(false);
  const [spots, setSpots] = useState<ParkingSpot[]>([]);
  const [spotsLoaded, setSpotsLoaded] = useState(false);
  const [createRequest, setCreateRequest] = useState<{ spotId: string; period: string } | null>(null);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [showLogin, setShowLogin] = useState(false);

  useEffect(() => {
    let active = true;
    retryOnce(() => parkingSpotsService.getAllSpots())
      .then(
        list => active && setSpots(list),
        () => active && setSpots([])
      )
      .finally(() => active && setSpotsLoaded(true));
    return () => {
      active = false;
    };
  }, []);

  const previewDateText = useMemo(() => {
    try {
      return new Date(`${selectedDate}T00:00:00`).toLocaleDateString('ja-JP', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long'
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  const canReserve = isAdmin || parking.canReserve;

  const handleCellClick = useCallback(
    (spotId: string, period: string) => {
      // 認証の確認が終わるまでは、ログイン済みの人にログイン画面を出さない
      if (authLoading) return;
      if (!currentUser) {
        // 未ログインでスロットを押したらログイン画面を出す（台帳の閲覧は全員可）
        setShowLogin(true);
        return;
      }
      if (!isAdmin && parking.loading) return;
      if (!canReserve) {
        toast.error('駐車場の予約権限がありません。管理者にお問い合わせください。');
        return;
      }
      setCreateRequest({ spotId, period });
    },
    [authLoading, currentUser, isAdmin, canReserve, parking.loading]
  );

  const handleShiftDate = useCallback((offset: number) => {
    setSelectedDate(prev => shiftDateStr(prev, offset));
  }, []);

  return (
    <div className="main-app">
      <AppHeader title="桜和高校駐車場予約" current="parking" />

      <main className="main-content">
        <div className="ledger-preview-section">
          <div className="ledger-preview-header">
            <div className="ledger-preview-nav" role="group" aria-label="日付移動">
              <button type="button" onClick={() => handleShiftDate(-1)} aria-label="前日">
                &lt; 前日
              </button>
              <button type="button" onClick={() => setSelectedDate(toDateStr(new Date()))} aria-label="今日">
                今日
              </button>
              <button type="button" onClick={() => handleShiftDate(1)} aria-label="翌日">
                翌日 &gt;
              </button>
            </div>
            <div className="ledger-preview-date-block">
              <span className="ledger-preview-date-text">{previewDateText}</span>
            </div>
            <div className="ledger-preview-controls">
              <input
                type="date"
                className="ledger-preview-date-input"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                aria-label="日付を選択"
              />
              {currentUser && (
                <label className="ledger-preview-filter">
                  <input
                    type="checkbox"
                    checked={filterMine}
                    onChange={e => setFilterMine(e.target.checked)}
                  />
                  自分の予約のみ
                </label>
              )}
            </div>
          </div>
          <ParkingLedgerView
            date={selectedDate}
            spots={spots}
            spotsLoaded={spotsLoaded}
            filterMine={filterMine}
            onCellClick={handleCellClick}
            onReservationClick={setSelectedEventId}
          />
        </div>
      </main>

      <AppFooter />

      {showLogin && !currentUser && (
        <div className="modal-overlay" onClick={() => setShowLogin(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <SimpleLogin variant="embedded" onAuthStateChange={() => setShowLogin(false)} />
            <button
              type="button"
              className="modal-close-btn"
              aria-label="閉じる"
              onClick={() => setShowLogin(false)}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {createRequest && currentUser && (
        <ParkingCreateModal
          open
          date={selectedDate}
          spotId={createRequest.spotId}
          period={createRequest.period}
          spots={spots}
          currentUserUid={currentUser.uid}
          currentUserName={currentUser.displayName || currentUser.email || ''}
          onClose={() => setCreateRequest(null)}
        />
      )}

      <ParkingDetailModal
        open={Boolean(selectedEventId)}
        reservationId={selectedEventId || null}
        canDelete={parking.canDeleteReservation}
        canEdit={isAdmin}
        onClose={() => setSelectedEventId('')}
      />
    </div>
  );
};

export const ParkingApp: React.FC = () => (
  <ParkingReservationsProvider>
    <ParkingAppInner />
  </ParkingReservationsProvider>
);

export default ParkingApp;
