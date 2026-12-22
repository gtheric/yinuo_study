import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type {
  AppSettings,
  FsrsState,
  MasteryLevel,
  MemoryState,
  MistakeEntry,
  ReviewLog,
  WordItem,
} from '@shared/models';

const scheduler = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 180,
    enable_fuzz: true,
  }),
);

function stateToString(state: State): FsrsState {
  switch (state) {
    case State.Learning:
      return 'Learning';
    case State.Review:
      return 'Review';
    case State.Relearning:
      return 'Relearning';
    default:
      return 'New';
  }
}

function stringToState(state: FsrsState): State {
  switch (state) {
    case 'Learning':
      return State.Learning;
    case 'Review':
      return State.Review;
    case 'Relearning':
      return State.Relearning;
    default:
      return State.New;
  }
}

export function createInitialMemoryState(wordId: string, now = new Date()): MemoryState {
  const card = createEmptyCard(now);
  return {
    wordId,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: 'New',
    dueAt: card.due.toISOString(),
    lastReviewAt: null,
    updatedAt: now.toISOString(),
  };
}

function toFsrsCard(mem: MemoryState): Card {
  return {
    due: new Date(mem.dueAt),
    stability: mem.stability,
    difficulty: mem.difficulty,
    elapsed_days: mem.elapsedDays,
    scheduled_days: mem.scheduledDays,
    reps: mem.reps,
    lapses: mem.lapses,
    state: stringToState(mem.state),
    last_review: mem.lastReviewAt ? new Date(mem.lastReviewAt) : undefined,
  };
}

export function scheduleNextMemoryState(
  existing: MemoryState | undefined,
  wordId: string,
  rating: 1 | 2 | 3 | 4,
  now = new Date(),
): MemoryState {
  const current = existing ?? createInitialMemoryState(wordId, now);
  const card = toFsrsCard(current);
  const grade = rating as Grade;
  const scheduled = scheduler.repeat(card, now)[grade].card;

  return {
    wordId,
    stability: Number(scheduled.stability.toFixed(4)),
    difficulty: Number(scheduled.difficulty.toFixed(4)),
    elapsedDays: Number(scheduled.elapsed_days.toFixed(4)),
    scheduledDays: Number(scheduled.scheduled_days.toFixed(4)),
    reps: scheduled.reps,
    lapses: scheduled.lapses,
    state: stateToString(scheduled.state),
    dueAt: scheduled.due.toISOString(),
    lastReviewAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function getMasteryLevel(mem?: MemoryState): MasteryLevel {
  if (!mem || mem.state === 'New' || mem.reps === 0) return 'new';
  if (mem.state === 'Learning' || mem.state === 'Relearning' || mem.scheduledDays < 1) return 'learning';
  if (mem.scheduledDays < 7) return 'young';
  if (mem.scheduledDays < 21) return 'familiar';
  return 'mastered';
}

export const MASTERY_META: Record<
  MasteryLevel,
  { emoji: string; label: string; colorClass: string; tip: string }
> = {
  new: { emoji: '🌱', label: '新朋友', colorClass: 'bg-slate-100 text-slate-600', tip: '还没学过的新词' },
  learning: { emoji: '🌿', label: '萌芽中', colorClass: 'bg-lime-100 text-lime-700', tip: '正在熟悉读音和意思' },
  young: { emoji: '🌷', label: '记住啦', colorClass: 'bg-pink-100 text-pink-700', tip: '短期记忆已建立（1~6天）' },
  familiar: { emoji: '🌻', label: '很熟练', colorClass: 'bg-amber-100 text-amber-800', tip: '中期记忆稳固（7~20天）' },
  mastered: { emoji: '⭐', label: '永久珍藏', colorClass: 'bg-yellow-100 text-yellow-800', tip: '长期牢记（21天+）' },
};

export function toLocalDateKey(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface DailyQueueResult {
  dueReviewWords: WordItem[];
  newWords: WordItem[];
  queue: WordItem[];
  totalDueBacklog: number;
  remainingNewSlots: number;
  remainingReviewSlots: number;
}

export function buildDailyStudyQueue(
  allWords: WordItem[],
  memoryMap: Map<string, MemoryState>,
  mistakeMap: Map<string, MistakeEntry>,
  reviewLogs: ReviewLog[],
  settings: Pick<AppSettings, 'dailyNewLimit' | 'dailyReviewLimit'>,
  now = new Date(),
  bookIdFilter?: string,
): DailyQueueResult {
  const activeWords = allWords.filter(
    (w) => !w.deletedAt && (!bookIdFilter || w.bookId === bookIdFilter),
  );
  const todayKey = toLocalDateKey(now);

  // Count distinct words studied today (split into newly learned today vs reviewed today)
  const firstReviewedDateByWord = new Map<string, string>();
  const studiedTodayIds = new Set<string>();
  for (const log of reviewLogs) {
    const day = toLocalDateKey(log.reviewedAt);
    const prevFirst = firstReviewedDateByWord.get(log.wordId);
    if (!prevFirst || day < prevFirst) {
      firstReviewedDateByWord.set(log.wordId, day);
    }
    if (day === todayKey) {
      studiedTodayIds.add(log.wordId);
    }
  }

  let learnedNewToday = 0;
  let reviewedOldToday = 0;
  for (const wid of studiedTodayIds) {
    if (firstReviewedDateByWord.get(wid) === todayKey) learnedNewToday += 1;
    else reviewedOldToday += 1;
  }

  const remainingNewSlots = Math.max(0, settings.dailyNewLimit - learnedNewToday);
  const remainingReviewSlots = Math.max(0, settings.dailyReviewLimit - reviewedOldToday);

  const dueCandidates: Array<{ word: WordItem; priority: number; dueMs: number }> = [];
  const newCandidates: WordItem[] = [];

  for (const word of activeWords) {
    const mem = memoryMap.get(word.id);
    if (!mem || mem.state === 'New' || mem.reps === 0) {
      if (!studiedTodayIds.has(word.id)) {
        newCandidates.push(word);
      }
      continue;
    }

    const dueMs = new Date(mem.dueAt).getTime();
    if (dueMs <= now.getTime()) {
      const mistake = mistakeMap.get(word.id);
      const mistakeBoost = mistake?.status === 'active' ? 1_000_000 : 0;
      const overdueHours = Math.max(0, (now.getTime() - dueMs) / 3_600_000);
      dueCandidates.push({
        word,
        priority: mistakeBoost + overdueHours,
        dueMs,
      });
    }
  }

  dueCandidates.sort((a, b) => b.priority - a.priority || a.dueMs - b.dueMs);
  newCandidates.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const dueReviewWords = dueCandidates.slice(0, remainingReviewSlots).map((c) => c.word);
  const newWords = newCandidates.slice(0, remainingNewSlots);

  // Interleave reviews and new words gently so kids don't hit all hard overdue words back-to-back
  const queue: WordItem[] = [];
  let rIdx = 0;
  let nIdx = 0;
  while (rIdx < dueReviewWords.length || nIdx < newWords.length) {
    if (rIdx < dueReviewWords.length) queue.push(dueReviewWords[rIdx++]);
    if (rIdx < dueReviewWords.length) queue.push(dueReviewWords[rIdx++]);
    if (nIdx < newWords.length) queue.push(newWords[nIdx++]);
  }

  return {
    dueReviewWords,
    newWords,
    queue,
    totalDueBacklog: dueCandidates.length,
    remainingNewSlots,
    remainingReviewSlots,
  };
}

export interface StudyDashboardStats {
  totalWords: number;
  todayReviewedCount: number;
  todayCorrectRate: number;
  streakDays: number;
  totalStars: number;
  masteryCounts: Record<MasteryLevel, number>;
  recentDays: Array<{ date: string; label: string; count: number }>;
}

export function computeDashboardStats(
  words: WordItem[],
  memoryMap: Map<string, MemoryState>,
  logs: ReviewLog[],
  now = new Date(),
): StudyDashboardStats {
  const activeWords = words.filter((w) => !w.deletedAt);
  const masteryCounts: Record<MasteryLevel, number> = {
    new: 0,
    learning: 0,
    young: 0,
    familiar: 0,
    mastered: 0,
  };

  for (const w of activeWords) {
    const level = getMasteryLevel(memoryMap.get(w.id));
    masteryCounts[level] += 1;
  }

  const todayKey = toLocalDateKey(now);
  const countsByDate = new Map<string, number>();
  let todayCorrect = 0;
  let todayTotal = 0;
  let totalStars = 0;

  for (const log of logs) {
    const day = toLocalDateKey(log.reviewedAt);
    countsByDate.set(day, (countsByDate.get(day) || 0) + 1);
    if (log.isCorrect) totalStars += 1;
    if (day === todayKey) {
      todayTotal += 1;
      if (log.isCorrect) todayCorrect += 1;
    }
  }

  // Consecutive streak days (counts today or starting from yesterday if today hasn't started yet)
  let streakDays = 0;
  const cursor = new Date(now);
  if (!countsByDate.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (countsByDate.has(toLocalDateKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const recentDays: Array<{ date: string; label: string; count: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = toLocalDateKey(d);
    recentDays.push({
      date: key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      count: countsByDate.get(key) || 0,
    });
  }

  return {
    totalWords: activeWords.length,
    todayReviewedCount: todayTotal,
    todayCorrectRate: todayTotal > 0 ? Math.round((todayCorrect / todayTotal) * 100) : 100,
    streakDays,
    totalStars,
    masteryCounts,
    recentDays,
  };
}

export function formatNextReviewFriendly(dueAtIso: string, now = new Date()): string {
  const diffMs = new Date(dueAtIso).getTime() - now.getTime();
  if (diffMs <= 60_000) return '现在可复习';
  const diffMin = Math.round(diffMs / 60_000);
  if (diffMin < 60) return `${diffMin} 分钟后`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} 小时后`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays === 1) return '明天复习';
  return `${diffDays} 天后复习`;
}
