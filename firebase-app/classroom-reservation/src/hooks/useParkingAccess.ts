import { useCallback, useEffect, useState } from 'react';
import { parkingPrivilegeService } from '../firebase/parking';

/**
 * 駐車場の予約・削除権限。呼び出し元の useAuth 結果を渡すこと
 * （内部で useAuth すると onAuthStateChanged と教室キャッシュ破棄が二重になる）。
 * 台帳の閲覧は全員可能。予約の作成は parking_group_members 登録者と管理者のみ。
 * 管理者はグループ未登録でも常に予約・編集・削除の全権限を持つ。
 */
export function useParkingAccess(
  uid: string | undefined,
  auth: { isAdmin: boolean; authReady: boolean }
) {
  const { isAdmin, authReady } = auth;
  const [isMember, setIsMember] = useState(false);
  const [canDeleteOthers, setCanDeleteOthers] = useState(false);
  const [membershipLoading, setMembershipLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (isAdmin) {
      setIsMember(false);
      setCanDeleteOthers(true);
      setMembershipLoading(false);
      return;
    }
    if (!authReady) return;
    if (!uid) {
      setIsMember(false);
      setCanDeleteOthers(false);
      setMembershipLoading(false);
      return;
    }
    setMembershipLoading(true);
    try {
      const rec = await parkingPrivilegeService.getMembership(uid);
      const member = !!rec && rec.active !== false;
      setIsMember(member);
      setCanDeleteOthers(member && rec?.canDelete === true);
    } catch {
      setIsMember(false);
      setCanDeleteOthers(false);
    } finally {
      setMembershipLoading(false);
    }
  }, [uid, authReady, isAdmin]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const canReserve = isAdmin || isMember;
  const loading = isAdmin ? false : membershipLoading;

  const canDeleteReservation = (createdBy?: string) => {
    if (!uid) return false;
    if (isAdmin) return true;
    if (createdBy && createdBy === uid) return true;
    return canDeleteOthers;
  };

  return {
    isMember,
    isAdmin,
    canReserve,
    canDeleteOthers: isAdmin || canDeleteOthers,
    canDeleteReservation,
    loading,
    refresh
  };
}
