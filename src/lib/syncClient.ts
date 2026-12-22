import type { SyncBundle } from '@shared/models';
import { pairFamilyApi, pullSyncApi, pushSyncApi } from './api';
import { db, getOrCreateSettings, updateSettings } from './db';

export interface SyncRunResult {
  syncedAt: string;
  pulledWords: number;
  pushedWords: number;
}

export async function pairAndSyncFamily(familyCode: string, passcode: string): Promise<{
  created: boolean;
  storageMode: 'postgres' | 'file';
  syncResult: SyncRunResult;
}> {
  const pair = await pairFamilyApi(familyCode, passcode);
  await updateSettings({
    familyCode: pair.familyCode,
    familyToken: pair.familyToken,
    lastSyncedAt: null, // Force full initial merge on newly paired device
  });
  const syncResult = await runBidirectionalSync(true);
  return {
    created: pair.created,
    storageMode: pair.storageMode,
    syncResult,
  };
}

export async function runBidirectionalSync(forceFull = false): Promise<SyncRunResult> {
  const settings = await getOrCreateSettings();
  if (!settings.familyCode || !settings.familyToken) {
    throw new Error('尚未绑定家庭同步口令');
  }

  const since = forceFull ? null : settings.lastSyncedAt || null;

  // 1. Collect local changes since last sync
  const [books, words, memoryStates, mistakes, reviewLogs] = await Promise.all([
    db.books.toArray(),
    db.words.toArray(),
    db.memoryStates.toArray(),
    db.mistakes.toArray(),
    db.reviewLogs.toArray(),
  ]);

  const bundle: SyncBundle = {
    books: since ? books.filter((b) => b.updatedAt >= since) : books,
    words: since ? words.filter((w) => w.updatedAt >= since) : words,
    memoryStates: since ? memoryStates.filter((m) => m.updatedAt >= since) : memoryStates,
    mistakes: since ? mistakes.filter((m) => m.updatedAt >= since) : mistakes,
    reviewLogs: since ? reviewLogs.filter((r) => r.reviewedAt >= since) : reviewLogs,
  };

  const pushRes = await pushSyncApi(settings.familyCode, settings.familyToken, bundle);
  const pullRes = await pullSyncApi(settings.familyCode, settings.familyToken, since);

  // 2. Merge server updates into IndexedDB with LWW
  await db.transaction(
    'rw',
    [db.books, db.words, db.memoryStates, db.mistakes, db.reviewLogs],
    async () => {
      for (const b of pullRes.books) {
        const local = await db.books.get(b.id);
        if (!local || b.updatedAt >= local.updatedAt) {
          await db.books.put(b);
        }
      }
      for (const w of pullRes.words) {
        const local = await db.words.get(w.id);
        if (!local || w.updatedAt >= local.updatedAt) {
          await db.words.put(w);
        }
      }
      for (const m of pullRes.memoryStates) {
        const local = await db.memoryStates.get(m.wordId);
        if (!local || m.updatedAt >= local.updatedAt) {
          await db.memoryStates.put(m);
        }
      }
      for (const k of pullRes.mistakes) {
        const local = await db.mistakes.get(k.wordId);
        if (!local || k.updatedAt >= local.updatedAt) {
          await db.mistakes.put(k);
        }
      }
      for (const r of pullRes.reviewLogs) {
        const local = await db.reviewLogs.get(r.id);
        if (!local) {
          await db.reviewLogs.put(r);
        }
      }
    },
  );

  const syncedAt = pullRes.serverTime || pushRes.serverTime;
  await updateSettings({ lastSyncedAt: syncedAt });

  return {
    syncedAt,
    pulledWords: pullRes.words.length,
    pushedWords: pushRes.accepted.words,
  };
}
