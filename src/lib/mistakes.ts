import type { ErrorType, MistakeEntry } from '@shared/models';
import { toLocalDateKey } from './fsrs';

export interface MistakeUpdateInput {
  wordId: string;
  isCorrect: boolean;
  rating: 1 | 2 | 3 | 4;
  errorType: ErrorType;
  resolveStreak: number;
  now?: Date;
}

export interface MistakeUpdateResult {
  entry: MistakeEntry | null;
  justResolved: boolean;
  justAdded: boolean;
}

export function updateMistakeOnReview(
  existing: MistakeEntry | undefined,
  input: MistakeUpdateInput,
): MistakeUpdateResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const todayKey = toLocalDateKey(now);

  // Wrong answer or "Again" -> enters or stays active in Mistake Book
  if (!input.isCorrect || input.rating === 1) {
    const next: MistakeEntry = {
      wordId: input.wordId,
      status: 'active',
      wrongCount: (existing?.wrongCount ?? 0) + 1,
      consecutiveCorrect: 0,
      lastErrorType: input.errorType,
      isManualStar: existing?.isManualStar ?? false,
      lastWrongAt: nowIso,
      lastCorrectDate: existing?.lastCorrectDate ?? null,
      resolvedAt: null,
      updatedAt: nowIso,
    };
    return {
      entry: next,
      justResolved: false,
      justAdded: !existing || existing.status === 'resolved',
    };
  }

  // If word is not currently active in mistake book, nothing to change
  if (!existing || existing.status !== 'active') {
    return { entry: existing ?? null, justResolved: false, justAdded: false };
  }

  // Hard (rating 2): acknowledged, keep active without incrementing streak
  if (input.rating === 2) {
    return {
      entry: {
        ...existing,
        updatedAt: nowIso,
      },
      justResolved: false,
      justAdded: false,
    };
  }

  // Good/Easy (rating >= 3): advance streak towards defeating this mistake monster!
  const nextStreak = existing.consecutiveCorrect + 1;
  const threshold = Math.max(1, input.resolveStreak);
  const resolved = nextStreak >= threshold;

  const next: MistakeEntry = {
    ...existing,
    status: resolved ? 'resolved' : 'active',
    consecutiveCorrect: nextStreak,
    lastCorrectDate: todayKey,
    resolvedAt: resolved ? nowIso : null,
    isManualStar: resolved ? false : existing.isManualStar,
    updatedAt: nowIso,
  };

  return {
    entry: next,
    justResolved: resolved,
    justAdded: false,
  };
}

export function toggleManualMistakeStar(
  existing: MistakeEntry | undefined,
  wordId: string,
  now = new Date(),
): MistakeEntry {
  const nowIso = now.toISOString();
  if (!existing) {
    return {
      wordId,
      status: 'active',
      wrongCount: 0,
      consecutiveCorrect: 0,
      lastErrorType: 'meaning',
      isManualStar: true,
      lastWrongAt: nowIso,
      lastCorrectDate: null,
      resolvedAt: null,
      updatedAt: nowIso,
    };
  }

  if (existing.status === 'active' && existing.isManualStar && existing.wrongCount === 0) {
    return {
      ...existing,
      status: 'resolved',
      isManualStar: false,
      resolvedAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const nextStar = !existing.isManualStar;
  return {
    ...existing,
    status: nextStar ? 'active' : existing.status,
    isManualStar: nextStar,
    consecutiveCorrect: nextStar ? 0 : existing.consecutiveCorrect,
    resolvedAt: nextStar ? null : existing.resolvedAt,
    updatedAt: nowIso,
  };
}

export const ERROR_TYPE_LABEL: Record<ErrorType, string> = {
  listen: '听音不熟',
  meaning: '词义记混',
  spelling: '拼写出错',
};
