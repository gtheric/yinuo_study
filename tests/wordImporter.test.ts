import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileSyncStore } from '../server/db/fileStore.js';
import { importWordBatchToStore, listFamilyFolders } from '../server/services/wordImporter.js';

describe('AI photo-import batch wordImporter', () => {
  let tmpDir: string;
  let store: FileSyncStore;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yinuo-importer-test-'));
    store = new FileSyncStore(tmpDir);
    await store.init();
    await store.pairFamily('yinuo-test', '2026');
  });

  afterEach(async () => {
    await store.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('auto-creates nested folder path, enriches missing fields, and creates initial memory states', async () => {
    const summary = await importWordBatchToStore(store, {
      familyCode: 'yinuo-test',
      folderPath: '校内课本/二年级上/Unit 3',
      defaultTags: ['二年级上', '课本必背'],
      allowOnlineEnrich: false,
      words: [
        { text: 'apple', meaning: '红苹果', tags: ['水果'] },
        { text: 'elephant' }, // should auto-enrich from builtin dict
      ],
    });

    expect(summary.createdFolders).toEqual(['校内课本', '二年级上', 'Unit 3']);
    expect(summary.addedCount).toBe(2);
    expect(summary.updatedCount).toBe(0);
    expect(summary.words[0]).toMatchObject({
      action: 'add',
      text: 'apple',
      meaning: '红苹果', // preserves custom textbook meaning
      emoji: '🍎',
    });
    expect(summary.words[0].tags).toEqual(['二年级上', '课本必背', '水果']);
    expect(summary.words[1]).toMatchObject({
      action: 'add',
      text: 'elephant',
      meaning: '大象',
      emoji: '🐘',
    });

    const folders = await listFamilyFolders(store, 'yinuo-test');
    expect(folders.map((f) => `${f.path}:${f.wordCount}`)).toEqual([
      '校内课本:0',
      '校内课本/二年级上:0',
      '校内课本/二年级上/Unit 3:2',
    ]);

    const pulled = await store.pull('yinuo-test', null);
    expect(pulled.words).toHaveLength(2);
    expect(pulled.memoryStates).toHaveLength(2);
  });

  it('reuses existing folders, updates duplicates without resetting memory state, and supports dryRun', async () => {
    // Seed initial import
    await importWordBatchToStore(store, {
      familyCode: 'yinuo-test',
      folderPath: '校内课本/二年级上/Unit 3',
      defaultTags: ['课本'],
      allowOnlineEnrich: false,
      words: [{ text: 'cat', meaning: '猫' }],
    });

    // Simulate daughter already reviewed 'cat' and reached reps=4
    const before = await store.pull('yinuo-test', null);
    const catWord = before.words[0];
    await store.push('yinuo-test', {
      books: [],
      words: [],
      memoryStates: [
        {
          wordId: catWord.id,
          stability: 12,
          difficulty: 4,
          elapsedDays: 5,
          scheduledDays: 10,
          reps: 4,
          lapses: 0,
          state: 'Review',
          dueAt: '2026-07-01T00:00:00Z',
          lastReviewAt: '2026-06-20T00:00:00Z',
          updatedAt: new Date(Date.now() + 1000).toISOString(),
        },
      ],
      mistakes: [],
      reviewLogs: [],
    });

    // Dry run should not persist changes
    const dry = await importWordBatchToStore(store, {
      familyCode: 'yinuo-test',
      folderPath: '校内课本/二年级上/Unit 4',
      dryRun: true,
      allowOnlineEnrich: false,
      words: [{ text: 'dog' }],
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.createdFolders).toEqual(['Unit 4']);
    const afterDry = await store.pull('yinuo-test', null);
    expect(afterDry.books.some((b) => b.title === 'Unit 4')).toBe(false);

    // Re-importing into Unit 3 updates 'cat' tags & meaning without duplicating or wiping memory state
    const second = await importWordBatchToStore(store, {
      familyCode: 'yinuo-test',
      folderPath: '校内课本/二年级上/Unit 3',
      defaultTags: ['听写重点'],
      allowOnlineEnrich: false,
      words: [
        { text: 'cat', meaning: '小猫', tags: ['动物'] },
        { text: 'dog', meaning: '小狗' },
      ],
    });
    expect(second.createdFolders).toEqual([]);
    expect(second.updatedCount).toBe(1);
    expect(second.addedCount).toBe(1);

    const finalPull = await store.pull('yinuo-test', null);
    expect(finalPull.words).toHaveLength(2);
    const updatedCat = finalPull.words.find((w) => w.text === 'cat')!;
    expect(updatedCat.id).toBe(catWord.id);
    expect(updatedCat.meaning).toBe('小猫');
    expect(updatedCat.tags).toEqual(['课本', '听写重点', '动物']);
    const catMem = finalPull.memoryStates.find((m) => m.wordId === catWord.id)!;
    expect(catMem.reps).toBe(4);
    expect(catMem.state).toBe('Review');
  });
});
