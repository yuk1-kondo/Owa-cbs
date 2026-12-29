import { collection, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from './config';
import { COLLECTIONS, SLOT_TYPES } from '../constants/collections';
import { WeeklyTemplate } from '../types/templates';
import { debug } from '../utils/debug';

const RESERVATION_SLOTS_COLLECTION = COLLECTIONS.RESERVATION_SLOTS;

const TEMPLATES_COLLECTION = COLLECTIONS.RECURRING_TEMPLATES;

export async function listEnabledTemplates(): Promise<WeeklyTemplate[]> {
  const snap = await getDocs(collection(db, TEMPLATES_COLLECTION));
  return snap.docs
    .map(d => ({ id: d.id, ...(d.data() as WeeklyTemplate) }))
    .filter(t => t.enabled);
}

// 新規追加: テンプレート別の固定予約削除
export async function removeTemplateLocksByTemplate(
  templateId: string,
  rangeStart?: string,
  rangeEnd?: string
): Promise<{ deleted: number; details: any[] }> {
  const conditions = [
    where('type', '==', SLOT_TYPES.TEMPLATE_LOCK),
    where('templateId', '==', templateId)
  ];
  
  if (rangeStart) conditions.push(where('date', '>=', rangeStart));
  if (rangeEnd) conditions.push(where('date', '<=', rangeEnd));

  const q = query(collection(db, RESERVATION_SLOTS_COLLECTION), ...conditions as any);
  const snap = await getDocs(q);
  
  if (snap.empty) return { deleted: 0, details: [] };

  const details = snap.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));

  let deleted = 0;
  let batch = writeBatch(db);
  let ops = 0;
  
  for (const d of snap.docs) {
    batch.delete(d.ref);
    ops++; deleted++;
    if (ops >= 450) {
      await batch.commit();
      debug(`... バッチコミット (累計 ${deleted}/${snap.size})`);
      batch = writeBatch(db); ops = 0;
    }
  }
  
  if (ops > 0) await batch.commit();
  debug(`... 最終コミット (累計 ${deleted}/${snap.size})`);
  
  return { deleted, details };
}
