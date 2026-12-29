import { useEffect, useMemo, useRef, useState } from 'react';
import { roomsService, Room } from '../firebase/firestore';
import { retryOnce } from '../utils/retry';
import { filterScienceOnlyRoomsForViewer } from '../utils/roomAccess';
import { useAuth } from './useAuth';
import { useScienceGroupMembership } from './useScienceGroupMembership';

/**
 * 閲覧者に見せてよい教室一覧。
 * - 一覧は read 公開なので認証を待たずに取得し、理科専用の列は権限が確定するまで隠す
 * - 権限が確定したら取り直さずに絞り込みだけやり直す
 * - 取り直すのは、ログイン・ログアウトで利用者が変わったときと、認証前の取得に失敗していたとき
 */
export function useVisibleRooms(): { rooms: Room[]; loaded: boolean } {
  const { currentUser, isAdmin, authReady } = useAuth();
  const uid = currentUser?.uid;
  const { isScienceMember } = useScienceGroupMembership(uid);
  const [allRooms, setAllRooms] = useState<Room[]>([]);
  /** 取得が一度終わったか（0件・失敗でも true。これが無いと永遠にスケルトン表示になる） */
  const [loaded, setLoaded] = useState(false);
  /** 取得できている一覧が誰のものか。undefined は未取得または失敗 */
  const fetchedForRef = useRef<string | null | undefined>(undefined);
  const authSeenRef = useRef(false);

  useEffect(() => {
    const viewer = uid ?? null;
    if (authReady && !authSeenRef.current) {
      // 初回の認証確定。先行取得した一覧はそのまま使える
      authSeenRef.current = true;
      if (fetchedForRef.current !== undefined) fetchedForRef.current = viewer;
    }
    if (fetchedForRef.current === viewer) return;

    let active = true;
    retryOnce(() => roomsService.getAllRooms())
      .then(
        list => {
          if (!active) return;
          fetchedForRef.current = viewer;
          setAllRooms(list);
        },
        () => {
          if (!active) return;
          fetchedForRef.current = undefined;
          setAllRooms([]);
        }
      )
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [uid, authReady]);

  const rooms = useMemo(
    () => filterScienceOnlyRoomsForViewer(allRooms, { isAdmin, isScienceMember }),
    [allRooms, isAdmin, isScienceMember]
  );

  return { rooms, loaded };
}
