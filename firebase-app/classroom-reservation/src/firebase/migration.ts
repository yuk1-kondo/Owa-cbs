// Firestore データ初期化とマイグレーション用スクリプト
import { doc, updateDoc, deleteField } from 'firebase/firestore';
import { db } from './config';
import { Room, roomsService } from './firestore';

/** 理科グループ専用として追加する実験室（Step 3）。既存教室と同名なら scienceGroupOnly を付与する */
export const SCIENCE_LAB_ROOMS: Omit<Room, 'id' | 'createdAt'>[] = [
  { name: '生物実験室', description: '生物実験用（理科グループ専用）', scienceGroupOnly: true },
  { name: '化学実験室', description: '化学実験用（理科グループ専用）', scienceGroupOnly: true },
  { name: '物理実験室', description: '物理実験用（理科グループ専用）', scienceGroupOnly: true }
];

// データ移行サービス
export const migrationService = {
  /**
   * 生物・化学・物理実験室を追加（同名教室があれば scienceGroupOnly 等を付与）。
   * 既に理科専用として登録済みの場合はスキップ。
   */
  async ensureScienceLabRooms(): Promise<{ added: string[]; updated: string[]; skipped: string[] }> {
    const added: string[] = [];
    const updated: string[] = [];
    const skipped: string[] = [];
    const existing = await roomsService.getAllRooms();
    for (const template of SCIENCE_LAB_ROOMS) {
      const hit = existing.find(r => r.name === template.name);
      if (hit?.id) {
        if (hit.scienceGroupOnly === true) {
          skipped.push(template.name);
        } else {
          await updateDoc(doc(db, 'rooms', hit.id), {
            scienceGroupOnly: true,
            description: template.description,
            capacity: deleteField()
          });
          updated.push(template.name);
        }
      } else {
        await roomsService.addRoom(template);
        added.push(template.name);
      }
    }
    roomsService.clearRoomsCache();
    return { added, updated, skipped };
  }
};
