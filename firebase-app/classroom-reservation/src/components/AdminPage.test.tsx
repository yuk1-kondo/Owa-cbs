import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AdminPage from './AdminPage';

let mockAuth: Record<string, unknown> = {};

jest.mock('../hooks/useAuth', () => ({ useAuth: () => mockAuth }));
jest.mock('../firebase/firestore', () => ({ roomsService: { getAllRooms: async () => [] } }));
jest.mock('./admin/ReservationLimitSettings', () => () => null);
jest.mock('./admin/PasscodeSettings', () => () => null);
jest.mock('./admin/BlockedPeriodsSettings', () => () => null);
jest.mock('./admin/RecurringTemplatesWorkspace', () => () => null);
jest.mock('./admin/UserAccessManager', () => () => null);
jest.mock('./admin/GuidancePrivilegeSettings', () => () => null);
jest.mock('./admin/ScienceGroupSettings', () => () => null);
jest.mock('./admin/ParkingGroupSettings', () => () => null);
jest.mock('./layout/AppHeader', () => ({ AppHeader: () => null }));
jest.mock('./layout/AppFooter', () => ({ AppFooter: () => null }));

const signedOut = { currentUser: null, isAdmin: false, isSuperAdmin: false, loading: false, authReady: true };
const checking = { ...signedOut, loading: true, authReady: false };
const superAdmin = { ...signedOut, currentUser: { uid: 'u1' }, isAdmin: true, isSuperAdmin: true };

const Location = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};
const page = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Location />
    <Routes>
      <Route path="/" element={<p>トップ</p>} />
      <Route path="/admin" element={<AdminPage />} />
    </Routes>
  </MemoryRouter>
);

test('未ログインで開くとトップへ移る', async () => {
  mockAuth = signedOut;
  render(page('/admin'));
  expect(await screen.findByText('トップ')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(/^\/$/);
});

test('権限の確認中に、指定された項目を先頭の項目へ書き換えない', async () => {
  mockAuth = checking;
  const { rerender } = render(page('/admin?section=users'));
  expect(screen.getByText('/admin?section=users')).toBeInTheDocument();
  mockAuth = superAdmin;
  rerender(page('/admin?section=users'));
  expect(await screen.findByText('/admin?section=users')).toBeInTheDocument();
});
