import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  MemoryState,
  MistakeEntry,
  ReviewLog,
  WordBook,
  WordItem,
} from '@shared/models';

export interface AudioCacheItem {
  key: string; // `${accent}:${word.toLowerCase()}`
  blob: Blob;
  updatedAt: string;
}

export class YinuoStudyDB extends Dexie {
  books!: Table<WordBook, string>;
  words!: Table<WordItem, string>;
  memoryStates!: Table<MemoryState, string>;
  mistakes!: Table<MistakeEntry, string>;
  reviewLogs!: Table<ReviewLog, string>;
  audioCache!: Table<AudioCacheItem, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('YinuoStudyDB');
    this.version(1).stores({
      books: 'id, sortOrder, updatedAt, deletedAt',
      words: 'id, bookId, text, updatedAt, deletedAt',
      memoryStates: 'wordId, dueAt, state, updatedAt',
      mistakes: 'wordId, status, updatedAt, lastWrongAt',
      reviewLogs: 'id, wordId, reviewedAt',
      audioCache: 'key, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      books: 'id, parentId, sortOrder, updatedAt, deletedAt',
      words: 'id, bookId, text, *tags, updatedAt, deletedAt',
      memoryStates: 'wordId, dueAt, state, updatedAt',
      mistakes: 'wordId, status, updatedAt, lastWrongAt',
      reviewLogs: 'id, wordId, reviewedAt',
      audioCache: 'key, updatedAt',
      settings: 'id',
    });
  }
}

export const db = new YinuoStudyDB();

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  childName: '一诺',
  defaultAccent: 'us',
  dailyNewLimit: 6,
  dailyReviewLimit: 18,
  mistakeResolveStreak: 2,
  preferredModes: ['listen_choice', 'word_choice', 'flashcard', 'letter_tiles'],
  autoPlayAudio: true,
  soundEffects: true,
  parentPasscode: '1234',
  lastSyncedAt: null,
  updatedAt: new Date(0).toISOString(),
};

export async function getOrCreateSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('singleton');
  if (existing) return existing;
  const fresh: AppSettings = {
    ...DEFAULT_SETTINGS,
    updatedAt: new Date().toISOString(),
  };
  await db.settings.put(fresh);
  return fresh;
}

export async function updateSettings(patch: Partial<Omit<AppSettings, 'id'>>): Promise<AppSettings> {
  const cur = await getOrCreateSettings();
  const next: AppSettings = {
    ...cur,
    ...patch,
    id: 'singleton',
    updatedAt: new Date().toISOString(),
  };
  await db.settings.put(next);
  return next;
}
