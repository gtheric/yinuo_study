import { describe, expect, it } from 'vitest';
import type { MemoryState, MistakeEntry, ReviewLog, WordItem } from '@shared/models';
import {
  buildDailyStudyQueue,
  computeDashboardStats,
  createInitialMemoryState,
  getMasteryLevel,
  scheduleNextMemoryState,
} from '@/lib/fsrs';

function makeWord(id: string, text: string, idx = 0): WordItem {
  const ts = new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString();
  return {
    id,
    bookId: 'book-1',
    text,
    phoneticUS: '/test/',
    phoneticUK: '/test/',
    meaning: `意思-${text}`,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  };
}

describe('FSRS child-friendly scheduler', () => {
  it('advances intervals on Good reviews and resets on Again', () => {
    const t0 = new Date('2026-06-01T08:00:00Z');
    const s0 = createInitialMemoryState('w1', t0);
    expect(getMasteryLevel(s0)).toBe('new');

    const s1 = scheduleNextMemoryState(s0, 'w1', 3, t0);
    expect(s1.reps).toBe(1);
    expect(new Date(s1.dueAt).getTime()).toBeGreaterThan(t0.getTime());

    // Simulate a successful follow-up review when due
    const t1 = new Date(s1.dueAt);
    const s2 = scheduleNextMemoryState(s1, 'w1', 3, t1);
    expect(s2.reps).toBe(2);
    expect(s2.scheduledDays).toBeGreaterThanOrEqual(s1.scheduledDays);

    // Miss on later review increments lapses or moves to Relearning/Learning
    const t2 = new Date(s2.dueAt);
    const s3 = scheduleNextMemoryState(s2, 'w1', 1, t2);
    expect(s3.state === 'Relearning' || s3.state === 'Learning').toBe(true);
  });

  it('caps daily new and review counts and prioritizes active mistakes', () => {
    const now = new Date('2026-06-10T10:00:00Z');
    const words = Array.from({ length: 12 }, (_, i) => makeWord(`w${i}`, `word${i}`, i));
    const memMap = new Map<string, MemoryState>();
    const mistakeMap = new Map<string, MistakeEntry>();

    // w0..w5 are overdue review words; w5 is an active mistake
    for (let i = 0; i < 6; i++) {
      memMap.set(`w${i}`, {
        wordId: `w${i}`,
        stability: 3,
        difficulty: 5,
        elapsedDays: 2,
        scheduledDays: 2,
        reps: 2,
        lapses: 0,
        state: 'Review',
        dueAt: new Date(now.getTime() - (i + 1) * 3_600_000).toISOString(),
        lastReviewAt: new Date(now.getTime() - 48 * 3_600_000).toISOString(),
        updatedAt: now.toISOString(),
      });
    }
    mistakeMap.set('w5', {
      wordId: 'w5',
      status: 'active',
      wrongCount: 2,
      consecutiveCorrect: 0,
      lastErrorType: 'listen',
      isManualStar: false,
      lastWrongAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });

    const result = buildDailyStudyQueue(
      words,
      memMap,
      mistakeMap,
      [],
      { dailyNewLimit: 2, dailyReviewLimit: 3 },
      now,
    );

    expect(result.totalDueBacklog).toBe(6);
    expect(result.dueReviewWords).toHaveLength(3);
    expect(result.dueReviewWords[0].id).toBe('w5'); // active mistake comes first!
    expect(result.newWords).toHaveLength(2);
    expect(result.queue).toHaveLength(5);
  });

  it('computes streak days and mastery distribution accurately', () => {
    const now = new Date('2026-06-10T10:00:00Z');
    const words = [makeWord('w1', 'apple'), makeWord('w2', 'cat')];
    const memMap = new Map<string, MemoryState>([
      [
        'w1',
        {
          wordId: 'w1',
          stability: 30,
          difficulty: 4,
          elapsedDays: 25,
          scheduledDays: 25,
          reps: 5,
          lapses: 0,
          state: 'Review',
          dueAt: '2026-07-05T10:00:00Z',
          lastReviewAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
    ]);
    const logs: ReviewLog[] = [
      { id: 'l1', wordId: 'w1', mode: 'flashcard', rating: 3, isCorrect: true, durationMs: 1200, reviewedAt: '2026-06-10T09:00:00Z' },
      { id: 'l2', wordId: 'w1', mode: 'listen_choice', rating: 3, isCorrect: true, durationMs: 1500, reviewedAt: '2026-06-09T09:00:00Z' },
      { id: 'l3', wordId: 'w2', mode: 'word_choice', rating: 1, isCorrect: false, durationMs: 2000, reviewedAt: '2026-06-08T09:00:00Z' },
    ];

    const stats = computeDashboardStats(words, memMap, logs, now);
    expect(stats.totalWords).toBe(2);
    expect(stats.streakDays).toBe(3);
    expect(stats.totalStars).toBe(2);
    expect(stats.masteryCounts.mastered).toBe(1);
    expect(stats.masteryCounts.new).toBe(1);
  });
});
