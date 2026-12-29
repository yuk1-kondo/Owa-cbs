// 認証管理用カスタムフック
// 実体は AuthProvider（contexts/AuthContext）に集約済み。
// ここは後方互換のための薄いラッパー（既存の import パスを維持するため残している）。
import { useAuthContext } from '../contexts/AuthContext';

export const useAuth = () => useAuthContext();
