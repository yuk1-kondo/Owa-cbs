import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Timestamp } from 'firebase/firestore';
import DailyLedgerView from '../DailyLedgerView';
import { ReservationDataProvider } from '../../contexts/ReservationDataContext';
import { useMonthlyReservations } from '../../contexts/MonthlyReservationsContext';
import { useAuth } from '../../hooks/useAuth';
import { useConflictDetection } from '../../hooks/useConflictDetection';
import { useGuidancePrivilege } from '../../hooks/useGuidancePrivilege';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import { useVisibleRooms } from '../../hooks/useVisibleRooms';
import { blockedPeriodsService, BlockedPeriod, getRoomLabel } from '../../firebase/blockedPeriods';
import { createDateTimeFromPeriod, reservationsService, Room } from '../../firebase/firestore';
import { toDateStr } from '../../utils/dateRange';
import { isAfter, validateDatesWithinMax } from '../../utils/dateValidation';
import { sortRoomsByLedgerOrder } from '../../utils/ledgerRoomOrder';
import { consecutivePeriods, freeRooms, isFree, occupiedPeriods } from '../../utils/mobileAvailability';
import { displayLabel, formatPeriodDisplay } from '../../utils/periodLabel';
import { getPeriodOrderForDate, getPeriodTimeMapForDate } from '../../utils/periods';
import { canBypassSystemReservationDateLimit } from '../../utils/reservationLimits';
import { reservationStart } from '../../utils/reservationList';
import './MobileBooking.css';

type Tab = 'book' | 'ledger' | 'mine';

interface MobileBookingProps {
  date: string;
  onDateChange: (date: string) => void;
  onReservationClick: (reservationId: string) => void;
  onRequestLogin: () => void;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function addDays(dateStr: string, offset: number): string {
  const date = new Date(`${dateStr}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return toDateStr(date);
}

function dayLabel(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('ja-JP', {
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  });
}

function periodTime(dateStr: string, period: string): string {
  const time = getPeriodTimeMapForDate(dateStr)[period as keyof ReturnType<typeof getPeriodTimeMapForDate>];
  return time ? `${time.start}–${time.end}` : '';
}

/** スマホ専用。日付 → 時限 → 空いている教室 → 内容、の順で予約する */
export const MobileBooking: React.FC<MobileBookingProps> = ({
  date,
  onDateChange,
  onReservationClick,
  onRequestLogin
}) => {
  const { currentUser, isAdmin, authReady, handleLogout } = useAuth();
  const { rooms, loaded } = useVisibleRooms();
  const { reservations, loading, setRange, refetch, addReservations } = useMonthlyReservations();
  const { checkForConflicts } = useConflictDetection();
  const { maxDateStr } = useSystemSettings();
  const { isGuidanceMember, meetingRoomId, refresh: refreshGuidancePrivilege } = useGuidancePrivilege(currentUser?.uid);

  const [tab, setTab] = useState<Tab>('book');
  const [period, setPeriod] = useState('');
  const [roomId, setRoomId] = useState('');
  const [endPeriod, setEndPeriod] = useState('');
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState<BlockedPeriod[]>([]);
  const [revealed, setRevealed] = useState(false);

  const today = toDateStr(new Date());
  const orderedRooms = useMemo(() => sortRoomsByLedgerOrder(rooms), [rooms]);
  const periodOrder = getPeriodOrderForDate(date);
  const occupied = useMemo(() => occupiedPeriods(reservations), [reservations]);

  useEffect(() => {
    setRange(new Date(`${date}T00:00:00`), new Date(`${date}T23:59:59`));
  }, [date, setRange]);

  useEffect(() => {
    if (!authReady) return;
    blockedPeriodsService.getAll().then(setBlocked, () => setBlocked([]));
  }, [authReady]);

  useEffect(() => {
    const onChanged = () => {
      void refetch();
    };
    window.addEventListener('reservation:changed', onChanged);
    return () => window.removeEventListener('reservation:changed', onChanged);
  }, [refetch]);

  useEffect(() => {
    if (currentUser) setName(prev => prev || currentUser.displayName || currentUser.name || '');
    else setName('');
  }, [currentUser]);

  const ready = loaded && !loading;
  useEffect(() => {
    if (ready) setRevealed(true);
  }, [ready]);

  const resetChoice = () => {
    setPeriod('');
    setRoomId('');
    setEndPeriod('');
  };

  const chooseDate = (next: string) => {
    onDateChange(next);
    resetChoice();
  };

  const roomBlocked = useCallback(
    (targetRoomId: string, targetPeriod: string) => {
      if (isAdmin) return false;
      return blocked.some(block => {
        if (date < block.startDate || date > block.endDate) return false;
        const roomHit = block.roomIds?.length
          ? block.roomIds.includes(targetRoomId)
          : !block.roomId || block.roomId === targetRoomId;
        const periodHit = !block.periods?.length || block.periods.includes(targetPeriod);
        return roomHit && periodHit;
      });
    },
    [blocked, date, isAdmin]
  );

  const dateTooFar = Boolean(!isAdmin && maxDateStr && isAfter(date, maxDateStr));
  const selectedRoom = orderedRooms.find(room => String(room.id) === roomId);

  const freeForPeriod = (targetPeriod: string) =>
    freeRooms(orderedRooms, occupied, targetPeriod, id => roomBlocked(id, targetPeriod));

  const usableEndPeriods = selectedRoom
    ? consecutivePeriods(periodOrder, period, target => {
        if (target === period) return true;
        return isFree(occupied, roomId, target) && !roomBlocked(roomId, target);
      })
    : [];

  const chosenPeriods = useMemo(() => {
    if (!period) return [];
    if (!endPeriod || endPeriod === period) return [period];
    const from = (periodOrder as readonly string[]).indexOf(period);
    const to = (periodOrder as readonly string[]).indexOf(endPeriod);
    return from >= 0 && to >= from ? [...periodOrder.slice(from, to + 1)] : [period];
  }, [period, endPeriod, periodOrder]);

  const myReservations = useMemo(() => {
    if (!currentUser) return [];
    return reservations
      .filter(r => r.createdBy === currentUser.uid && toDateStr(reservationStart(r)) === date)
      .sort((a, b) => reservationStart(a).getTime() - reservationStart(b).getTime());
  }, [reservations, currentUser, date]);

  const submit = async () => {
    if (!currentUser) {
      onRequestLogin();
      return;
    }
    if (!selectedRoom || chosenPeriods.length === 0 || !title.trim() || !name.trim()) {
      toast.error('教室・時限・内容・予約者名を入力してください');
      return;
    }
    setSaving(true);
    try {
      let member = isGuidanceMember;
      let meetingId = meetingRoomId;
      if (!isAdmin) {
        const snap = await refreshGuidancePrivilege();
        member = snap.isGuidanceMember;
        meetingId = snap.meetingRoomId;
      }
      const bypass = canBypassSystemReservationDateLimit({
        isAdmin,
        isGuidanceMember: member,
        selectedRoomId: roomId,
        guidanceMeetingRoomId: meetingId
      });
      if (!bypass) {
        const limit = validateDatesWithinMax([date], maxDateStr);
        if (!limit.ok) {
          toast.error(`${maxDateStr} までしか予約できません`, { duration: 4000 });
          return;
        }
      }
      if (!isAdmin) {
        const hit = await blockedPeriodsService.checkMultiple([date], roomId, chosenPeriods);
        if (hit) {
          const periodText = hit.periods ? `（${hit.periods.join(', ')}限）` : '';
          const reason = hit.reason ? `（${hit.reason}）` : '';
          toast.error(`${hit.startDate}〜${hit.endDate} は ${getRoomLabel(hit)}${periodText} の予約が禁止されています${reason}`, {
            duration: 5000
          });
          return;
        }
      }
      const conflict = await checkForConflicts([date], chosenPeriods, roomId, currentUser.uid);
      if (conflict.hasConflict) {
        toast.error(`${conflict.message}\n${conflict.details.join('\n')}`, { duration: 5000 });
        await refetch();
        return;
      }

      const start = createDateTimeFromPeriod(date, chosenPeriods[0]);
      const end = createDateTimeFromPeriod(date, chosenPeriods[chosenPeriods.length - 1]);
      if (!start || !end) {
        toast.error('時限を確認してください');
        return;
      }
      const periodValue = chosenPeriods.join(',');
      const id = await reservationsService.addReservation({
        roomId,
        roomName: selectedRoom.name,
        title: title.trim(),
        reservationName: name.trim(),
        startTime: Timestamp.fromDate(start.start),
        endTime: Timestamp.fromDate(end.end),
        period: periodValue,
        periodName:
          chosenPeriods.length > 1
            ? `${displayLabel(chosenPeriods[0])}〜${displayLabel(chosenPeriods[chosenPeriods.length - 1])}`
            : displayLabel(chosenPeriods[0]),
        createdAt: Timestamp.now(),
        createdBy: currentUser.uid
      });
      const created = await reservationsService.getReservationById(id);
      if (created) addReservations([created]);
      window.dispatchEvent(new CustomEvent('reservation:changed', { detail: { type: 'created', id } }));
      toast.success('予約を作成しました');
      setTitle('');
      resetChoice();
      setTab('mine');
    } catch (error) {
      console.error('予約作成エラー:', error);
      toast.error('予約の作成に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const showSkeleton = !ready && !revealed;

  return (
    <div className="mobile-booking">
      <div className="mobile-week" role="group" aria-label="日付">
        {week.map(day => {
          const weekday = new Date(`${day}T00:00:00`).getDay();
          return (
            <button
              key={day}
              type="button"
              className={[day === date && 'is-selected', weekday === 0 && 'is-sun', weekday === 6 && 'is-sat']
                .filter(Boolean)
                .join(' ')}
              aria-pressed={day === date}
              onClick={() => chooseDate(day)}
            >
              <span>{WEEKDAYS[weekday]}</span>
              <strong>{Number(day.slice(8))}</strong>
            </button>
          );
        })}
      </div>
      <label className="mobile-date-other">
        別の日
        <input type="date" value={date} max={isAdmin ? undefined : maxDateStr} onChange={e => chooseDate(e.target.value)} />
      </label>

      {tab === 'book' && (
        <section className="mobile-step">
          {!currentUser && (
            <div className="mobile-login-card">
              <p>予約するにはログインしてください。台帳はログインなしで見られます。</p>
              <button type="button" className="btn btn-primary" onClick={onRequestLogin}>
                ログイン
              </button>
            </div>
          )}

          {currentUser && dateTooFar && (
            <p className="mobile-note">{maxDateStr} より先の日は予約できません。</p>
          )}

          {currentUser && !dateTooFar && !period && (
            <>
              <h2>{dayLabel(date)}</h2>
              <p className="mobile-note">空いている時限を選んでください</p>
              {showSkeleton ? (
                <p className="mobile-note">読み込み中...</p>
              ) : (
                <ul className="mobile-period-list">
                  {periodOrder.map(item => {
                    const count = freeForPeriod(item).length;
                    return (
                      <li key={item}>
                        <button type="button" disabled={count === 0} onClick={() => setPeriod(item)}>
                          <span>
                            <strong>{displayLabel(item)}</strong>
                            <small>{periodTime(date, item)}</small>
                          </span>
                          <em>{count === 0 ? '空きなし' : `空き ${count}`}</em>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {currentUser && period && !roomId && (
            <>
              <button type="button" className="mobile-back" onClick={() => setPeriod('')}>
                ← 時限を選び直す
              </button>
              <h2>
                {dayLabel(date)} {displayLabel(period)}
              </h2>
              <p className="mobile-note">空いている教室を選んでください</p>
              <ul className="mobile-room-list">
                {freeForPeriod(period).map((room: Room) => (
                  <li key={room.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setRoomId(String(room.id));
                        setEndPeriod(period);
                      }}
                    >
                      {room.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {currentUser && period && roomId && selectedRoom && (
            <>
              <button type="button" className="mobile-back" onClick={() => setRoomId('')}>
                ← 教室を選び直す
              </button>
              <h2>
                {selectedRoom.name}・{displayLabel(period)}
                {endPeriod && endPeriod !== period ? `〜${displayLabel(endPeriod)}` : ''}
              </h2>
              <p className="mobile-note">{dayLabel(date)}</p>
              {usableEndPeriods.length > 1 && (
                <label className="mobile-field">
                  続けて予約する終わりの時限
                  <select value={endPeriod} onChange={e => setEndPeriod(e.target.value)}>
                    {usableEndPeriods.map(item => (
                      <option key={item} value={item}>
                        {item === period ? 'この時限だけ' : `${displayLabel(item)}まで`}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="mobile-field">
                内容
                <input
                  type="text"
                  value={title}
                  maxLength={15}
                  placeholder="15文字まで"
                  onChange={e => setTitle(e.target.value)}
                />
                <small>{title.length}/15</small>
              </label>
              <label className="mobile-field">
                予約者名
                <input type="text" value={name} onChange={e => setName(e.target.value)} />
              </label>
              <button type="button" className="btn btn-primary mobile-submit" disabled={saving} onClick={() => void submit()}>
                {saving ? '予約しています...' : 'この内容で予約する'}
              </button>
            </>
          )}
        </section>
      )}

      {tab === 'ledger' && (
        <section className="mobile-ledger">
          <h2>{dayLabel(date)}</h2>
          <ReservationDataProvider date={date}>
            <DailyLedgerView date={date} onReservationClick={onReservationClick} />
          </ReservationDataProvider>
        </section>
      )}

      {tab === 'mine' && (
        <section className="mobile-step">
          <h2>自分の予約</h2>
          <p className="mobile-note">{dayLabel(date)}</p>
          {!currentUser && (
            <div className="mobile-login-card">
              <p>自分の予約を見るにはログインしてください。</p>
              <button type="button" className="btn btn-primary" onClick={onRequestLogin}>
                ログイン
              </button>
            </div>
          )}
          {currentUser && myReservations.length === 0 && <p className="mobile-note">この日の予約はありません。</p>}
          <ul className="mobile-mine-list">
            {myReservations.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => item.id && onReservationClick(item.id)}>
                  <strong>{item.roomName}</strong>
                  <span>
                    {formatPeriodDisplay(item.period, item.periodName)}　{item.title}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {currentUser && (
            <button type="button" className="mobile-logout" onClick={handleLogout}>
              ログアウト
            </button>
          )}
        </section>
      )}

      <nav className="mobile-tabs" aria-label="画面の切り替え">
        {(
          [
            ['book', '予約する'],
            ['ledger', '台帳'],
            ['mine', '自分の予約']
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
};

export default MobileBooking;
