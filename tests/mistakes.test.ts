import { describe, expect, it } from 'vitest';
import { toggleManualMistakeStar, updateMistakeOnReview } from '@/lib/mistakes';

describe('Mistake book dynamic lifecycle', () => {
  it('adds wrong word to mistake book and resolves after consecutive correct streak', () => {
    const t1 = new Date('2026-06-01T10:00:00Z');
    const miss = updateMistakeOnReview(undefined, {
      wordId: 'w1',
      isCorrect: false,
      rating: 1,
      errorType: 'listen',
      resolveStreak: 2,
      now: t1,
    });
    expect(miss.justAdded).toBe(true);
    expect(miss.entry?.status).toBe('active');
    expect(miss.entry?.wrongCount).toBe(1);
    expect(miss.entry?.consecutiveCorrect).toBe(0);

    const pass1 = updateMistakeOnReview(miss.entry!, {
      wordId: 'w1',
      isCorrect: true,
      rating: 3,
      errorType: 'listen',
      resolveStreak: 2,
      now: new Date('2026-06-02T10:00:00Z'),
    });
    expect(pass1.justResolved).toBe(false);
    expect(pass1.entry?.status).toBe('active');
    expect(pass1.entry?.consecutiveCorrect).toBe(1);

    const pass2 = updateMistakeOnReview(pass1.entry!, {
      wordId: 'w1',
      isCorrect: true,
      rating: 3,
      errorType: 'listen',
      resolveStreak: 2,
      now: new Date('2026-06-03T10:00:00Z'),
    });
    expect(pass2.justResolved).toBe(true);
    expect(pass2.entry?.status).toBe('resolved');
    expect(pass2.entry?.resolvedAt).toBeTruthy();

    // Missing again reactivates it and resets streak
    const relapse = updateMistakeOnReview(pass2.entry!, {
      wordId: 'w1',
      isCorrect: false,
      rating: 1,
      errorType: 'spelling',
      resolveStreak: 2,
      now: new Date('2026-06-05T10:00:00Z'),
    });
    expect(relapse.justAdded).toBe(true);
    expect(relapse.entry?.status).toBe('active');
    expect(relapse.entry?.wrongCount).toBe(2);
    expect(relapse.entry?.consecutiveCorrect).toBe(0);
    expect(relapse.entry?.lastErrorType).toBe('spelling');
  });

  it('supports manual star toggling', () => {
    const starred = toggleManualMistakeStar(undefined, 'w9');
    expect(starred.status).toBe('active');
    expect(starred.isManualStar).toBe(true);

    const unstarred = toggleManualMistakeStar(starred, 'w9');
    expect(unstarred.status).toBe('resolved');
    expect(unstarred.isManualStar).toBe(false);
  });
});
