import crypto from 'node:crypto';
import type {
  FolderColor,
  FolderKind,
  MemoryState,
  WordBook,
  WordItem,
} from '../../shared/models.js';
import type { SyncStore } from '../db/store.js';
import { lookupWord, normalizeWordText } from './dictionary.js';

export interface WordImportItemInput {
  text: string;
  meaning?: string;
  phoneticUS?: string;
  phoneticUK?: string;
  pos?: string;
  exampleEn?: string;
  exampleZh?: string;
  emoji?: string;
  tags?: string[];
  notes?: string;
}

export interface WordImportSpec {
  familyCode: string;
  folderPath: string; // e.g. "校内课本/二年级上/Unit 3"
  defaultTags?: string[];
  dryRun?: boolean;
  allowOnlineEnrich?: boolean;
  words: WordImportItemInput[];
}

export interface WordImportSummary {
  dryRun: boolean;
  familyCode: string;
  folderPath: string;
  targetFolderId: string;
  createdFolders: string[];
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  words: Array<{
    action: 'add' | 'update';
    text: string;
    meaning: string;
    phoneticUS: string;
    phoneticUK: string;
    emoji: string;
    tags: string[];
  }>;
}

function inferFolderStyle(
  title: string,
  depth: number,
): { kind: FolderKind; coverEmoji: string; color: FolderColor } {
  const lower = title.toLowerCase();
  if (title.includes('课本') || title.includes('校内') || title.includes('教材')) {
    return { kind: 'textbook', coverEmoji: '🏫', color: 'orange' };
  }
  if (title.includes('补习') || title.includes('课外') || title.includes('机构') || lower.includes('week')) {
    return { kind: 'tutoring', coverEmoji: '🎒', color: 'purple' };
  }
  if (title.includes('日常') || title.includes('绘本') || title.includes('积累')) {
    return { kind: 'daily', coverEmoji: '🌟', color: 'emerald' };
  }
  if (
    /^(unit|module|lesson|chapter)\b/i.test(title) ||
    /第.+单元/.test(title) ||
    depth >= 1
  ) {
    return { kind: 'unit', coverEmoji: '📘', color: 'sky' };
  }
  return { kind: 'custom', coverEmoji: '📂', color: 'amber' };
}

function normalizeTagList(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().replace(/^#+/, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function createNewMemoryState(wordId: string, nowIso: string): MemoryState {
  return {
    wordId,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 'New',
    dueAt: nowIso,
    lastReviewAt: null,
    updatedAt: nowIso,
  };
}

export async function listFamilyFolders(
  store: SyncStore,
  familyCode: string,
): Promise<Array<{ id: string; path: string; wordCount: number }>> {
  const pulled = await store.pull(familyCode, null);
  const activeBooks = pulled.books.filter((b) => !b.deletedAt);
  const activeWords = pulled.words.filter((w) => !w.deletedAt);
  const bookMap = new Map(activeBooks.map((b) => [b.id, b]));
  const countMap = new Map<string, number>();
  for (const w of activeWords) {
    countMap.set(w.bookId, (countMap.get(w.bookId) || 0) + 1);
  }

  const getPath = (id: string): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = bookMap.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.title);
      cur = cur.parentId ? bookMap.get(cur.parentId) : undefined;
    }
    return parts.join('/');
  };

  return activeBooks
    .map((b) => ({
      id: b.id,
      path: getPath(b.id),
      wordCount: countMap.get(b.id) || 0,
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'));
}

export async function importWordBatchToStore(
  store: SyncStore,
  spec: WordImportSpec,
): Promise<WordImportSummary> {
  const segments = spec.folderPath
    .split(/[/>／]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) {
    throw new Error('folderPath 不能为空，例如 "校内课本/二年级上/Unit 3"');
  }

  const pulled = await store.pull(spec.familyCode, null);
  const activeBooks = pulled.books.filter((b) => !b.deletedAt);
  const activeWords = pulled.words.filter((w) => !w.deletedAt);
  const existingMemoryIds = new Set(pulled.memoryStates.map((m) => m.wordId));

  const now = new Date();

  // 1. Resolve or create folder hierarchy
  const createdBooks: WordBook[] = [];
  const workingBooks = [...activeBooks];
  let currentParentId: string | null = null;

  for (let depth = 0; depth < segments.length; depth++) {
    const title = segments[depth];
    const match = workingBooks.find(
      (b) =>
        (b.parentId ?? null) === currentParentId &&
        b.title.trim().toLowerCase() === title.toLowerCase(),
    );

    if (match) {
      currentParentId = match.id;
    } else {
      const siblings = workingBooks.filter((b) => (b.parentId ?? null) === currentParentId);
      const style = inferFolderStyle(title, depth);
      const ts = new Date(now.getTime() + createdBooks.length * 10).toISOString();
      const newBook: WordBook = {
        id: `book-${now.getTime()}-${depth}-${crypto.randomBytes(3).toString('hex')}`,
        parentId: currentParentId,
        title,
        coverEmoji: style.coverEmoji,
        color: style.color,
        kind: style.kind,
        sortOrder: siblings.reduce((m, b) => Math.max(m, b.sortOrder), -1) + 1,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      };
      workingBooks.push(newBook);
      createdBooks.push(newBook);
      currentParentId = newBook.id;
    }
  }

  const targetFolderId = currentParentId!;
  const existingInFolder = new Map<string, WordItem>();
  for (const w of activeWords) {
    if (w.bookId === targetFolderId) {
      existingInFolder.set(w.text.trim().toLowerCase(), w);
    }
  }

  // 2. Deduplicate and enrich words
  const defaultTags = normalizeTagList(spec.defaultTags || []);
  const allowOnline = spec.allowOnlineEnrich ?? true;
  const seenInBatch = new Set<string>();
  const wordsToPush: WordItem[] = [];
  const memsToPush: MemoryState[] = [];
  const summaryRows: WordImportSummary['words'] = [];
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < spec.words.length; i++) {
    const raw = spec.words[i];
    const text = normalizeWordText(raw.text || '') || (raw.text || '').trim();
    if (!text) {
      skippedCount += 1;
      continue;
    }
    const key = text.toLowerCase();
    if (seenInBatch.has(key)) {
      skippedCount += 1;
      continue;
    }
    seenInBatch.add(key);

    const needsLookup =
      !raw.phoneticUS || !raw.phoneticUK || !raw.meaning || !raw.exampleEn || !raw.emoji;
    const dict = needsLookup ? await lookupWord(text, allowOnline) : null;

    const existing = existingInFolder.get(key);
    const mergedTags = normalizeTagList([
      ...(existing?.tags || []),
      ...defaultTags,
      ...(raw.tags || []),
    ]);

    const itemTs = new Date(now.getTime() + (i + 1) * 20).toISOString();
    const id =
      existing?.id || `w-${now.getTime()}-${i}-${crypto.randomBytes(3).toString('hex')}`;

    const wordItem: WordItem = {
      id,
      bookId: targetFolderId,
      text,
      phoneticUS: (raw.phoneticUS || existing?.phoneticUS || dict?.phoneticUS || '').trim(),
      phoneticUK: (raw.phoneticUK || existing?.phoneticUK || dict?.phoneticUK || '').trim(),
      meaning: (raw.meaning || existing?.meaning || dict?.meaning || '（待补充释义）').trim(),
      pos: (raw.pos || existing?.pos || dict?.pos || '').trim() || undefined,
      exampleEn: (raw.exampleEn || existing?.exampleEn || dict?.exampleEn || '').trim() || undefined,
      exampleZh: (raw.exampleZh || existing?.exampleZh || dict?.exampleZh || '').trim() || undefined,
      emoji: (raw.emoji || existing?.emoji || dict?.emoji || '✨').trim(),
      tags: mergedTags,
      notes: (raw.notes || existing?.notes || '').trim() || undefined,
      createdAt: existing?.createdAt || itemTs,
      updatedAt: itemTs,
      deletedAt: null,
    };

    wordsToPush.push(wordItem);
    if (!existingMemoryIds.has(id)) {
      memsToPush.push(createNewMemoryState(id, itemTs));
      existingMemoryIds.add(id);
    }

    if (existing) {
      updatedCount += 1;
      summaryRows.push({
        action: 'update',
        text: wordItem.text,
        meaning: wordItem.meaning,
        phoneticUS: wordItem.phoneticUS,
        phoneticUK: wordItem.phoneticUK,
        emoji: wordItem.emoji || '✨',
        tags: wordItem.tags || [],
      });
    } else {
      addedCount += 1;
      summaryRows.push({
        action: 'add',
        text: wordItem.text,
        meaning: wordItem.meaning,
        phoneticUS: wordItem.phoneticUS,
        phoneticUK: wordItem.phoneticUK,
        emoji: wordItem.emoji || '✨',
        tags: wordItem.tags || [],
      });
    }
  }

  if (!spec.dryRun) {
    await store.push(spec.familyCode, {
      books: createdBooks,
      words: wordsToPush,
      memoryStates: memsToPush,
      mistakes: [],
      reviewLogs: [],
    });
  }

  return {
    dryRun: Boolean(spec.dryRun),
    familyCode: spec.familyCode,
    folderPath: segments.join(' / '),
    targetFolderId,
    createdFolders: createdBooks.map((b) => b.title),
    addedCount,
    updatedCount,
    skippedCount,
    words: summaryRows,
  };
}
