// メインアプリケーションコンポーネント
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import '../styles/panels';
import DailyLedgerView from './DailyLedgerView';
import { AppHeader } from './layout/AppHeader';
import { AppFooter } from './layout/AppFooter';
import { LazyBoundary } from './LazyBoundary';
import { useAuth } from '../hooks/useAuth';
import './MainApp.css';
import { ReservationDataProvider } from '../contexts/ReservationDataContext';
import { MonthlyReservationsProvider, useMonthlyReservations } from '../contexts/MonthlyReservationsContext';
import { toDateStr } from '../utils/dateRange';
import { lazyWithReload } from '../utils/lazyWithReload';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import SimpleLogin from './SimpleLogin';

// 台帳の表示に不要な部品は初回の読み込みから外し、台帳が出たあとの空き時間に先読みする
const loadSidePanel = () => import('./SidePanel');
const loadReservationModal = () => import('./ReservationModal');
const loadReservationSheet = () => import('./ReservationSheet');
const SidePanel = lazyWithReload(loadSidePanel);
const ReservationModal = lazyWithReload(loadReservationModal);
const ReservationSheet = lazyWithReload(loadReservationSheet);
const MobileBooking = lazyWithReload(() => import('./mobile/MobileBooking'));

const isNarrowScreen = () => window.innerWidth < 600;

/** 台帳の表示が済んだら、開かれそうな部品を先読みする */
const PanelPreloader: React.FC = () => {
  const { loading } = useMonthlyReservations();
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!loading) setStarted(true);
  }, [loading]);
  useEffect(() => {
    if (!started) return;
    const preload = () => {
      const loaders: Array<() => Promise<unknown>> = [loadReservationModal, loadSidePanel];
      if (isNarrowScreen()) loaders.push(loadReservationSheet);
      // 失敗しても、実際に開くときに読み直す
      loaders.forEach(load => load().catch(() => {}));
    };
    // Safari は requestIdleCallback 未対応
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(preload, 500);
    return () => clearTimeout(id);
  }, [started]);
  return null;
};

// 日付ナビゲーションボタン用の内部コンポーネント
const DateNavigationButtons: React.FC<{
  onShiftDate: (offset: number) => void;
  onJumpToToday: () => void;
}> = ({ onShiftDate, onJumpToToday }) => {
  const { loading } = useMonthlyReservations();
  
  return (
    <div className="ledger-preview-nav" role="group" aria-label="日付移動">
      <button 
        type="button" 
        onClick={() => onShiftDate(-1)}
        disabled={loading}
        aria-label="前日"
      >
        &lt; 前日
      </button>
      <button 
        type="button" 
        onClick={onJumpToToday}
        disabled={loading}
        aria-label="今日"
      >
        今日
      </button>
      <button 
        type="button" 
        onClick={() => onShiftDate(1)}
        disabled={loading}
        aria-label="翌日"
      >
        翌日 &gt;
      </button>
    </div>
  );
};

export const MainApp: React.FC = () => {
  const { currentUser, showLoginModal, setShowLoginModal, handleLoginSuccess } = useAuth();
  const narrow = useNarrowScreen();
  
  // 常に今日の日付を初期値として設定（UX向上：毎回当日の予約を表示）
  const [selectedDate, setSelectedDate] = useState<string>(() => toDateStr(new Date()));
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [showReservationModal, setShowReservationModal] = useState(false);
  const [showSheet, setShowSheet] = useState(false);
  const [filterMine, setFilterMine] = useState<boolean>(false);
  const [prefillRequest, setPrefillRequest] = useState<{ roomId: string; period: string; version: number } | null>(null);

  // イベントクリック処理
  const handleEventClick = useCallback((eventId: string) => {
    if (!eventId) return;
    setSelectedEventId(eventId);
    setShowReservationModal(true);
  }, []);

  // サイドパネル閉じる
  const handleCloseSidePanel = () => {
    setShowSidePanel(false);
    setSelectedEventId('');
    setPrefillRequest(null);
  };

  const handleJumpToToday = useCallback(() => {
    setSelectedDate(toDateStr(new Date()));
    setShowSheet(false);
  }, []);

  const handleOpenReservationPanel = useCallback(() => {
    if (!currentUser) {
      toast.error('予約機能を利用するにはログインが必要です');
      return;
    }
    setSelectedDate(prev => prev || toDateStr(new Date()));
    if (isNarrowScreen()) {
      setShowSheet(true);
    } else {
      setShowSidePanel(true);
    }
  }, [currentUser]);

  const handleLedgerCellClick = useCallback((roomId: string, period: string, date: string) => {
    if (!roomId || !period) return;
    setSelectedDate(date);
    setPrefillRequest({
      roomId,
      period,
      version: Date.now()
    });
    handleOpenReservationPanel();
  }, [handleOpenReservationPanel]);

  const previewDateText = useMemo(() => {
    if (!selectedDate) return '';
    try {
      const date = new Date(selectedDate);
      return date.toLocaleDateString('ja-JP', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long'
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  const handleShiftDate = useCallback((offset: number) => {
    const base = selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date();
    base.setDate(base.getDate() + offset);
    setSelectedDate(toDateStr(base));
  }, [selectedDate]);

  return (
    <MonthlyReservationsProvider>
      <div className={narrow ? 'main-app is-mobile' : 'main-app'}>
        <AppHeader
          title="桜和高校教室予約システム"
          current="classroom"
          extraActions={
            narrow ? undefined : (
            <button
              type="button"
              className="toggle-panel-button"
              onClick={() => setShowSidePanel(!showSidePanel)}
            >
              {showSidePanel ? 'パネルを閉じる' : '予約管理'}
            </button>
            )
          }
        />

        {narrow ? (
          <main id="main-content" className="main-content">
            <LazyBoundary>
              <MobileBooking
                date={selectedDate || toDateStr(new Date())}
                onDateChange={setSelectedDate}
                onReservationClick={handleEventClick}
                onRequestLogin={() => setShowLoginModal(true)}
              />
            </LazyBoundary>
          </main>
        ) : (
        <main id="main-content" className="main-content">
          <div className="ledger-preview-section">
            <div className="ledger-preview-header">
              <DateNavigationButtons
                onShiftDate={handleShiftDate}
                onJumpToToday={handleJumpToToday}
              />
              <div className="ledger-preview-date-block">
                <span className="ledger-preview-date-text">{previewDateText || '日付未選択'}</span>
              </div>
              <div className="ledger-preview-controls">
                <input
                  type="date"
                  className="ledger-preview-date-input"
                  value={selectedDate || ''}
                  onChange={e => setSelectedDate(e.target.value)}
                  aria-label="日付を選択"
                />
                <label className="ledger-preview-filter">
                  <input
                    type="checkbox"
                    checked={filterMine}
                    onChange={e => setFilterMine(e.target.checked)}
                  />
                  自分の予約のみ
                </label>
                <button
                  type="button"
                  className="btn btn-primary ledger-preview-manage"
                  onClick={handleOpenReservationPanel}
                  disabled={!currentUser}
                >
                  予約を追加・編集
                </button>
              </div>
            </div>
            <DailyLedgerView
              date={selectedDate || toDateStr(new Date())}
              filterMine={filterMine}
              onCellClick={handleLedgerCellClick}
              onReservationClick={handleEventClick}
            />
          </div>

          {showSidePanel && (
            <aside className="side-panel-section">
              <button className="mobile-close-panel only-mobile" onClick={handleCloseSidePanel} aria-label="パネルを閉じる">← カレンダーへ戻る</button>
              <LazyBoundary>
                <ReservationDataProvider date={selectedDate}>
                  <SidePanel
                    selectedDate={selectedDate}
                    onClose={handleCloseSidePanel}
                    prefilledRoomId={prefillRequest?.roomId}
                    prefilledPeriod={prefillRequest?.period}
                    prefillVersion={prefillRequest?.version}
                  />
                </ReservationDataProvider>
              </LazyBoundary>
            </aside>
          )}
        </main>
        )}

        <AppFooter />

        {/* 予約詳細モーダル */}
        {showReservationModal && (
          <LazyBoundary>
            <ReservationModal
              reservationId={selectedEventId}
              onClose={() => {
                setShowReservationModal(false);
                setSelectedEventId('');
              }}
            />
          </LazyBoundary>
        )}

        {showLoginModal && narrow && (
          <div className="modal-overlay" onClick={() => setShowLoginModal(false)}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <SimpleLogin variant="embedded" onAuthStateChange={handleLoginSuccess} />
              <button type="button" className="modal-close-btn" aria-label="閉じる" onClick={() => setShowLoginModal(false)}>
                ✕
              </button>
            </div>
          </div>
        )}

        {/* 予約シート（モバイル用） */}
        {!narrow && showSheet && (
          <LazyBoundary>
            <ReservationSheet
              date={selectedDate}
              onClose={() => setShowSheet(false)}
              onOpenSidePanel={() => {
                setShowSheet(false);
                setShowSidePanel(true);
              }}
            />
          </LazyBoundary>
        )}

        {!narrow && <PanelPreloader />}
      </div>
    </MonthlyReservationsProvider>
  );
};

export default MainApp;
