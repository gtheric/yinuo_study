export type Accent = 'us' | 'uk';

export type StudyMode = 'flashcard' | 'listen_choice' | 'word_choice' | 'letter_tiles';

export type ErrorType = 'listen' | 'meaning' | 'spelling';

export type FsrsState = 'New' | 'Learning' | 'Review' | 'Relearning';

export type MasteryLevel = 'new' | 'learning' | 'young' | 'familiar' | 'mastered';

export type FolderKind = 'textbook' | 'tutoring' | 'daily' | 'unit' | 'custom';

export type FolderColor = 'orange' | 'sky' | 'emerald' | 'purple' | 'rose' | 'amber';

export interface WordBook {
  id: string;
  parentId?: string | null;
  title: string;
  description?: string;
  coverEmoji: string;
  color?: FolderColor;
  kind?: FolderKind;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface WordItem {
  id: string;
  bookId: string;
  text: string;
  phoneticUS: string;
  phoneticUK: string;
  meaning: string;
  pos?: string;
  exampleEn?: string;
  exampleZh?: string;
  emoji?: string;
  tags?: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface MemoryState {
  wordId: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsState;
  dueAt: string;
  lastReviewAt: string | null;
  updatedAt: string;
}

export interface MistakeEntry {
  wordId: string;
  status: 'active' | 'resolved';
  wrongCount: number;
  consecutiveCorrect: number;
  lastErrorType: ErrorType;
  isManualStar: boolean;
  lastWrongAt: string;
  lastCorrectDate?: string | null;
  resolvedAt?: string | null;
  updatedAt: string;
}

export interface ReviewLog {
  id: string;
  wordId: string;
  mode: StudyMode;
  rating: 1 | 2 | 3 | 4;
  isCorrect: boolean;
  durationMs: number;
  reviewedAt: string;
}

export interface AppSettings {
  id: 'singleton';
  childName: string;
  defaultAccent: Accent;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  mistakeResolveStreak: number;
  preferredModes: StudyMode[];
  autoPlayAudio: boolean;
  soundEffects: boolean;
  parentPasscode?: string;
  familyCode?: string;
  familyToken?: string;
  lastSyncedAt?: string | null;
  updatedAt: string;
}

export interface DictLookupResult {
  text: string;
  phoneticUS: string;
  phoneticUK: string;
  meaning: string;
  pos: string;
  exampleEn: string;
  exampleZh: string;
  emoji: string;
  source: 'builtin' | 'online' | 'fallback';
}

export interface OcrWordCandidate {
  text: string;
  meaning: string;
  unitHint?: string;
  phoneticUS?: string;
  phoneticUK?: string;
  pos?: string;
  exampleEn?: string;
  exampleZh?: string;
  emoji?: string;
}

export interface SyncBundle {
  books: WordBook[];
  words: WordItem[];
  memoryStates: MemoryState[];
  mistakes: MistakeEntry[];
  reviewLogs: ReviewLog[];
}

export interface SyncPushResponse {
  ok: boolean;
  serverTime: string;
  accepted: {
    books: number;
    words: number;
    memoryStates: number;
    mistakes: number;
    reviewLogs: number;
  };
}

export interface SyncPullResponse extends SyncBundle {
  serverTime: string;
}

export interface FamilyPairRequest {
  familyCode: string;
  passcode: string;
}

export interface FamilyPairResponse {
  ok: boolean;
  familyCode: string;
  familyToken: string;
  created: boolean;
  storageMode: 'postgres' | 'file';
}
