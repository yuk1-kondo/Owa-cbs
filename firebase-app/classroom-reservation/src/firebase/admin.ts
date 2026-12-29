// 管理者権限管理サービス（リファクタリング版）
import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  getDocs, 
  getDoc,
  query,
  where,
  Timestamp
} from 'firebase/firestore';
import { db } from './config';
import { adminCache } from './adminCache';
import { debug } from '../utils/debug';

export const SUPER_ADMIN_EMAIL = '212-schooladmin@e.osakamanabi.jp';

// 管理者ユーザーの型定義
export interface AdminUser {
  uid: string;
  email: string;
  role: 'admin';
  assignedAt: Timestamp;
  assignedBy: string;
  // 管理者の階層: 'super'（最初の管理者） or 'regular'（追加管理者）
  tier?: 'super' | 'regular';
}

// 管理者権限管理サービス
export const adminService = {
  /**
   * 管理者かどうかチェック（UID優先、後方互換性あり）
   * @param uid - ユーザーID
   * @param email - メールアドレス（オプション）
   * @returns 管理者ならtrue
   */
  async isAdmin(uid: string, email?: string | null): Promise<boolean> {
    try {
      const key = `${uid}|${email || ''}`;
      
      return await adminCache.getIsAdmin(key, async () => {
        debug('🔍 管理者権限チェック:', { uid, email });

        const doCheck = async (): Promise<boolean> => {
          // 1. uid ドキュメント（最速・推奨）
          const uidDoc = await getDoc(doc(db, 'admin_users', uid));
          if (uidDoc.exists()) {
            debug('✅ 管理者権限: true (by uid)');
            return true;
          }
          
          // 2. email ドキュメント（後方互換性）
          if (email) {
            const emailDoc = await getDoc(doc(db, 'admin_users', email));
            if (emailDoc.exists()) {
              debug('✅ 管理者権限: true (by email)');
              return true;
            }
            
            // 3. 過去データ互換: メールを生成ID化したキー
            const legacyId = this.generateUidFromEmail(email);
            const legacyDoc = await getDoc(doc(db, 'admin_users', legacyId));
            if (legacyDoc.exists()) {
              debug('✅ 管理者権限: true (by legacyId)');
              return true;
            }
          }
          
          debug('❌ 管理者権限: false');
          return false;
        };

        // 初回トライ
        try {
          return await doCheck();
        } catch (err: any) {
          // Auth トークン未反映の場合リトライ（permission-denied は典型的なトークン遅延）
          if (err?.code === 'permission-denied' || err?.message?.includes('permissions')) {
            debug('⏳ 管理者チェック: トークン待ちリトライ (1s)');
            await new Promise(r => setTimeout(r, 1000));
            return await doCheck();
          }
          throw err;
        }
      });
    } catch (error) {
      console.error('❌ 管理者チェックエラー:', error);
      return false;
    }
  },
  
  /**
   * スーパー管理者かどうかチェック
   * @param uid - ユーザーID
   * @param email - メールアドレス（オプション）
   * @returns スーパー管理者ならtrue
   */
  async isSuperAdmin(uid: string, email?: string | null): Promise<boolean> {
    try {
      const key = `${uid}|${email || ''}`;
      
      return await adminCache.getIsSuperAdmin(key, async () => {
        debug('🔍 スーパー管理者チェック:', { uid, email });
        
        // 固定スーパー管理者（運用都合）
        if (email && email === SUPER_ADMIN_EMAIL) {
          debug('✅ スーパー管理者: true (by SUPER_ADMIN_EMAIL)');
          return true;
        }

        const doCheck = async (): Promise<boolean> => {
          // uid ドキュメント優先
          const uidRef = doc(db, 'admin_users', uid);
          const uidSnap = await getDoc(uidRef);
          if (uidSnap.exists()) {
            const data = uidSnap.data() as AdminUser;
            const isSuper = (data.tier ?? 'super') === 'super';
            debug(`✅ スーパー管理者: ${isSuper} (by uid, tier=${data.tier})`);
            return isSuper;
          }
          
          // email ドキュメント（後方互換性）
          if (email) {
            const emailRef = doc(db, 'admin_users', email);
            const emailSnap = await getDoc(emailRef);
            if (emailSnap.exists()) {
              const data = emailSnap.data() as AdminUser;
              const isSuper = (data.tier ?? 'super') === 'super';
              debug(`✅ スーパー管理者: ${isSuper} (by email, tier=${data.tier})`);
              return isSuper;
            }
            
            // 過去データ互換: 生成ID
            const legacyId = this.generateUidFromEmail(email);
            const legacyRef = doc(db, 'admin_users', legacyId);
            const legacySnap = await getDoc(legacyRef);
            if (legacySnap.exists()) {
              const data = legacySnap.data() as AdminUser;
              const isSuper = (data.tier ?? 'super') === 'super';
              debug(`✅ スーパー管理者: ${isSuper} (by legacyId, tier=${data.tier})`);
              return isSuper;
            }
          }
          
          debug('❌ スーパー管理者: false');
          return false;
        };

        try {
          return await doCheck();
        } catch (err: any) {
          if (err?.code === 'permission-denied' || err?.message?.includes('permissions')) {
            debug('⏳ スーパー管理者チェック: トークン待ちリトライ (1s)');
            await new Promise(r => setTimeout(r, 1000));
            return await doCheck();
          }
          throw err;
        }
      });
    } catch (error) {
      console.error('❌ スーパー管理者チェックエラー:', error);
      return false;
    }
  },
  
  /**
   * 管理者リストを取得
   * @returns 管理者ユーザーの配列
   */
  async getAdminUsers(): Promise<AdminUser[]> {
    try {
      debug('📋 管理者リスト取得開始');
      const snapshot = await getDocs(collection(db, 'admin_users'));
      
      // 取得 → uid 基準で重複排除（emailキー・legacyキーの重複を除去）
      const raw = snapshot.docs.map(d => ({
        docId: d.id,
        ...(d.data() as any)
      }));
      
      // スーパー管理者の uid を特定（email ドキュメントが存在する前提）
      let superAdminUid: string | undefined;
      const superDoc = raw.find(r => r.docId === SUPER_ADMIN_EMAIL);
      if (superDoc && typeof (superDoc as any).uid === 'string') {
        superAdminUid = String((superDoc as any).uid);
      }

      const byUid = new Map<string, AdminUser>();
      for (const r of raw) {
        const key = String((r as any).uid || r.docId);
        const existing = byUid.get(key);
        const candidate: AdminUser = {
          uid: String((r as any).uid || r.docId),
          email: String((r as any).email || ''),
          role: 'admin',
          assignedAt: (r as any).assignedAt || Timestamp.now(),
          assignedBy: String((r as any).assignedBy || 'unknown'),
          tier: (r as any).tier
        };
        
        // スーパー管理者のメールを補完
        if (!candidate.email && superAdminUid && candidate.uid === superAdminUid) {
          candidate.email = SUPER_ADMIN_EMAIL;
          candidate.tier = 'super';
        }
        
        // 既存があれば、tier が super の方 / 早い assignedAt を優先
        if (!existing) {
          byUid.set(key, candidate);
        } else {
          const pickSuper = (existing.tier ?? 'regular') === 'super' ? existing : candidate;
          const other = pickSuper === existing ? candidate : existing;
          const picked = (pickSuper.tier ?? 'regular') === 'super' ? pickSuper : other;
          // 早い assignedAt を優先
          const exMs = (existing.assignedAt as any)?.toMillis?.() ?? 9e15;
          const caMs = (candidate.assignedAt as any)?.toMillis?.() ?? 9e15;
          const earlier = exMs <= caMs ? existing : candidate;
          byUid.set(key, (picked === pickSuper ? picked : earlier));
        }
      }

      // 昇順並び（assignedAt）
      const adminUsers = Array.from(byUid.values()).sort((a, b) => {
        const am = (a.assignedAt as any)?.toMillis?.() ?? 0;
        const bm = (b.assignedAt as any)?.toMillis?.() ?? 0;
        return am - bm;
      });
      
      debug('📋 管理者リスト取得完了:', { count: adminUsers.length });
      return adminUsers;
    } catch (error) {
      console.error('❌ 管理者リスト取得エラー:', error);
      return [];
    }
  },
  
  /**
   * 管理者を追加
   * @param uid - ユーザーID
   * @param email - メールアドレス
   * @param assignedBy - 追加者のUID
   * @returns 成功ならtrue
   */
  async addAdmin(uid: string, email: string, assignedBy: string): Promise<boolean> {
    try {
      debug('➕ 管理者追加開始:', { uid, email, assignedBy });
      
      // 既に管理者かチェック
      const existingAdmin = await this.isAdmin(uid);
      if (existingAdmin) {
        console.warn('⚠️ 既に管理者です:', uid);
        throw new Error('このユーザーは既に管理者です');
      }
      
      // uid ドキュメント
      await setDoc(doc(db, 'admin_users', uid), {
        uid,
        email,
        role: 'admin',
        assignedAt: Timestamp.now(),
        assignedBy,
        tier: 'regular'
      });

      // email ドキュメント（対称参照用。権限判定に使用される場合がある）
      await setDoc(doc(db, 'admin_users', email), {
        uid,
        email,
        role: 'admin',
        assignedAt: Timestamp.now(),
        assignedBy,
        tier: 'regular'
      });
      
      debug('✅ 管理者追加完了:', uid);
      
      // キャッシュを無効化
      adminCache.clear();
      
      return true;
    } catch (error) {
      console.error('❌ 管理者追加エラー:', error);
      throw error;
    }
  },
  
  /**
   * 管理者を削除
   * @param uid - ユーザーID
   * @returns 成功ならtrue
   */
  async removeAdmin(uid: string): Promise<boolean> {
    try {
      debug('➖ 管理者削除開始:', uid);
      
      // 管理者かチェック
      const isAdmin = await this.isAdmin(uid);
      if (!isAdmin) {
        console.warn('⚠️ 管理者ではありません:', uid);
        throw new Error('このユーザーは管理者ではありません');
      }
      
      // uid ドキュメント
      const uidRef = doc(db, 'admin_users', uid);
      const uidSnap = await getDoc(uidRef);
      let email: string | undefined;
      if (uidSnap.exists()) {
        const d = uidSnap.data() as AdminUser;
        email = d.email;
      }
      
      // user_profiles から email を補完
      if (!email) {
        try {
          const prof = await getDoc(doc(db, 'user_profiles', uid));
          if (prof.exists()) {
            email = String((prof.data() as any).email || '');
          }
        } catch {}
      }
      
      // スーパー管理者チェック
      if (email === SUPER_ADMIN_EMAIL) {
        throw new Error('初期管理者は削除できません');
      }
      
      // 最後の保険: SUPER_ADMIN_EMAIL ドキュメントの uid 比較
      if (!email) {
        const superRef = doc(db, 'admin_users', SUPER_ADMIN_EMAIL);
        const superSnap = await getDoc(superRef);
        if (superSnap.exists() && String((superSnap.data() as any).uid) === uid) {
          throw new Error('初期管理者は削除できません');
        }
      }

      // 1) uid ドキュメント削除
      await deleteDoc(uidRef);
      
      // 2) email ドキュメント削除
      if (email) {
        await deleteDoc(doc(db, 'admin_users', email));
        
        // 3) legacyId ドキュメント削除
        const legacyId = this.generateUidFromEmail(email);
        await deleteDoc(doc(db, 'admin_users', legacyId));
        
        // 4) email フィールド一致のドキュメントも念のため削除
        try {
          const snap = await getDocs(query(collection(db, 'admin_users'), where('email', '==', email)) as any);
          for (const d of snap.docs) {
            await deleteDoc(d.ref);
          }
        } catch {}
      }
      
      debug('✅ 管理者削除完了:', uid);
      
      // キャッシュを無効化
      adminCache.clear();
      
      return true;
    } catch (error) {
      console.error('❌ 管理者削除エラー:', error);
      throw error;
    }
  },
  
  /**
   * メールアドレスからUIDを推測（簡易版・後方互換性のため）
   * @param email - メールアドレス
   * @returns 生成されたID
   */
  generateUidFromEmail(email: string): string {
    return email.replace('@', '_at_').replace(/\./g, '_dot_');
  },

  /**
   * ログイン時にユーザープロファイルを保存（UID→emailマップ）
   * @param uid - ユーザーID
   * @param email - メールアドレス
   * @param displayName - 表示名（オプション）
   */
  async upsertUserProfile(uid: string, email: string, displayName?: string | null): Promise<void> {
    try {
      await setDoc(doc(db, 'user_profiles', uid), {
        uid,
        email,
        displayName: displayName || null,
        updatedAt: Timestamp.now()
      }, { merge: true });
    } catch (e) {
      console.error('❌ user_profiles upsert 失敗', e);
    }
  },
};
