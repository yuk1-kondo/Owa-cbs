// 認証状態を集約する Context。
// これまで useAuth はコンポーネントごとに onAuthStateChanged を張っていたため、
// 教室トップだけで最大4本のリスナー＋教室キャッシュ破棄が走っていた。
// Provider で1本に集約し、全コンポーネントは同じ認証状態を共有する。
// 返り値の形は従来の useAuth と完全に同じ（呼び出し側は変更不要）。
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback
} from 'react';
import { authService, AuthUser } from '../firebase/auth';
import { adminService } from '../firebase/admin';
import { roomsService } from '../firebase/firestore';

export interface AuthContextValue {
  currentUser: AuthUser | null;
  authReady: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  showLoginModal: boolean;
  setShowLoginModal: React.Dispatch<React.SetStateAction<boolean>>;
  handleLoginSuccess: () => Promise<AuthUser | null>;
  handleLogout: () => void;
  refreshAdminStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  /** Firebase が初回の onAuthStateChanged を返すまで true にしない（この間は Firestore にトークンが載らず rules で拒否されうる） */
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loading, setLoading] = useState(true);
  /** 直前に通知された利用者。undefined は未確定 */
  const knownUidRef = useRef<string | null | undefined>(undefined);

  // 管理者権限をチェック
  const checkAdminStatus = useCallback(async (user: AuthUser | null) => {
    if (!user) {
      setIsAdmin(false);
      setIsSuperAdmin(false);
      setLoading(false);
      return;
    }

    try {
      const adminStatus = await adminService.isAdmin(user.uid, user.email);
      setIsAdmin(adminStatus);

      // スーパー管理者（最初の管理者 or tier=super）チェック
      let superStatus = false;
      if (adminStatus) {
        try {
          superStatus = await adminService.isSuperAdmin(user.uid, user.email);
        } catch (e) {
          console.error('❌ スーパー管理者権限チェックエラー:', e);
          superStatus = false;
        }
      }
      setIsSuperAdmin(superStatus);
    } catch (error) {
      console.error('❌ 管理者権限チェックエラー:', error);
      setIsAdmin(false);
      setIsSuperAdmin(false);
    } finally {
      setLoading(false);
    }
  }, []);

  // 認証状態の変化を監視（アプリ全体で1本だけ）
  useEffect(() => {
    const unsubscribe = authService.onAuthStateChanged(async (user) => {
      setAuthReady(true);
      // ログイン切替で教室一覧キャッシュが残ると、理科専用の見え方が取り違えられるため破棄。
      // 初回の認証確定では、先行取得した一覧（read 公開・未絞り込み）をそのまま使う。
      const uid = user?.uid ?? null;
      if (knownUidRef.current !== undefined && knownUidRef.current !== uid) {
        roomsService.clearRoomsCache();
      }
      knownUidRef.current = uid;
      setCurrentUser(user);

      // 管理者権限をチェック
      await checkAdminStatus(user);
    });

    return () => unsubscribe();
  }, [checkAdminStatus]);

  // ログイン処理
  const handleLoginSuccess = useCallback(async () => {
    const user = authService.getCurrentUserExtended();
    setCurrentUser(user);
    setShowLoginModal(false);

    // 管理者権限をチェック
    await checkAdminStatus(user);

    return user;
  }, [checkAdminStatus]);

  // ログアウト処理
  const handleLogout = useCallback(() => {
    roomsService.clearRoomsCache();
    authService.simpleLogout();
    setCurrentUser(null);
    setIsAdmin(false);
    setIsSuperAdmin(false);
    setLoading(false);
  }, []);

  // 管理者権限を手動で再チェック
  const refreshAdminStatus = useCallback(async () => {
    if (currentUser) {
      await checkAdminStatus(currentUser);
    }
  }, [currentUser, checkAdminStatus]);

  const value = useMemo<AuthContextValue>(() => ({
    currentUser,
    authReady,
    isAdmin,
    isSuperAdmin,
    loading,
    showLoginModal,
    setShowLoginModal,
    handleLoginSuccess,
    handleLogout,
    refreshAdminStatus
  }), [currentUser, authReady, isAdmin, isSuperAdmin, loading, showLoginModal, handleLoginSuccess, handleLogout, refreshAdminStatus]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth/useAuthContext は AuthProvider の内側で使用してください');
  }
  return ctx;
}
