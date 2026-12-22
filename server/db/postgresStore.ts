import { Pool } from 'pg';
import type {
  MemoryState,
  MistakeEntry,
  ReviewLog,
  SyncBundle,
  SyncPullResponse,
  SyncPushResponse,
  WordBook,
  WordItem,
} from '../../shared/models.js';
import { SCHEMA_SQL } from './schema.js';
import {
  hashSecret,
  hashToken,
  normalizeFamilyCode,
  safeEqualHex,
  type PairResult,
  type SyncStore,
} from './store.js';

export class PostgresSyncStore implements SyncStore {
  readonly mode = 'postgres' as const;
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    // Keep connection pool tiny to minimize ECS PostgreSQL footprint
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  async init(): Promise<void> {
    await this.pool.query(SCHEMA_SQL);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async pairFamily(rawCode: string, passcode: string): Promise<PairResult> {
    const familyCode = normalizeFamilyCode(rawCode);
    if (familyCode.length < 3) {
      throw new Error('家庭口令至少需要 3 个字母或数字');
    }
    if (passcode.trim().length < 4) {
      throw new Error('家庭密码至少需要 4 位');
    }

    const passcodeHash = hashSecret(passcode.trim(), `yinuo:${familyCode}`);
    const stableToken = hashSecret(`token:${passcodeHash}`, `yinuo-tok:${familyCode}`);
    const tokenHash = hashToken(stableToken);

    const existing = await this.pool.query<{ passcode_hash: string }>(
      'SELECT passcode_hash FROM family_spaces WHERE family_code = $1',
      [familyCode],
    );

    if (existing.rowCount === 0) {
      await this.pool.query(
        'INSERT INTO family_spaces (family_code, passcode_hash, token_hash) VALUES ($1, $2, $3)',
        [familyCode, passcodeHash, tokenHash],
      );
      return { familyCode, familyToken: stableToken, created: true };
    }

    if (!safeEqualHex(existing.rows[0].passcode_hash, passcodeHash)) {
      throw new Error('家庭密码不正确');
    }

    return { familyCode, familyToken: stableToken, created: false };
  }

  async verifyToken(rawCode: string, token: string): Promise<boolean> {
    const familyCode = normalizeFamilyCode(rawCode);
    const res = await this.pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM family_spaces WHERE family_code = $1',
      [familyCode],
    );
    if (res.rowCount === 0) return false;
    return safeEqualHex(res.rows[0].token_hash, hashToken(token));
  }

  async push(rawCode: string, bundle: SyncBundle): Promise<SyncPushResponse> {
    const familyCode = normalizeFamilyCode(rawCode);
    const client = await this.pool.connect();
    const accepted = {
      books: 0,
      words: 0,
      memoryStates: 0,
      mistakes: 0,
      reviewLogs: 0,
    };

    try {
      await client.query('BEGIN');

      for (const b of bundle.books || []) {
        const res = await client.query(
          `INSERT INTO word_books (family_code, id, parent_id, title, description, cover_emoji, color, kind, sort_order, created_at, updated_at, deleted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           ON CONFLICT (family_code, id) DO UPDATE SET
             parent_id = EXCLUDED.parent_id,
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             cover_emoji = EXCLUDED.cover_emoji,
             color = EXCLUDED.color,
             kind = EXCLUDED.kind,
             sort_order = EXCLUDED.sort_order,
             updated_at = EXCLUDED.updated_at,
             deleted_at = EXCLUDED.deleted_at
           WHERE EXCLUDED.updated_at >= word_books.updated_at`,
          [
            familyCode,
            b.id,
            b.parentId ?? null,
            b.title,
            b.description ?? null,
            b.coverEmoji,
            b.color ?? null,
            b.kind ?? null,
            b.sortOrder,
            b.createdAt,
            b.updatedAt,
            b.deletedAt ?? null,
          ],
        );
        accepted.books += res.rowCount || 0;
      }

      for (const w of bundle.words || []) {
        const res = await client.query(
          `INSERT INTO words (family_code, id, book_id, text, phonetic_us, phonetic_uk, meaning, pos, example_en, example_zh, emoji, tags, notes, created_at, updated_at, deleted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (family_code, id) DO UPDATE SET
             book_id = EXCLUDED.book_id,
             text = EXCLUDED.text,
             phonetic_us = EXCLUDED.phonetic_us,
             phonetic_uk = EXCLUDED.phonetic_uk,
             meaning = EXCLUDED.meaning,
             pos = EXCLUDED.pos,
             example_en = EXCLUDED.example_en,
             example_zh = EXCLUDED.example_zh,
             emoji = EXCLUDED.emoji,
             tags = EXCLUDED.tags,
             notes = EXCLUDED.notes,
             updated_at = EXCLUDED.updated_at,
             deleted_at = EXCLUDED.deleted_at
           WHERE EXCLUDED.updated_at >= words.updated_at`,
          [
            familyCode,
            w.id,
            w.bookId,
            w.text,
            w.phoneticUS,
            w.phoneticUK,
            w.meaning,
            w.pos ?? null,
            w.exampleEn ?? null,
            w.exampleZh ?? null,
            w.emoji ?? null,
            JSON.stringify(w.tags ?? []),
            w.notes ?? null,
            w.createdAt,
            w.updatedAt,
            w.deletedAt ?? null,
          ],
        );
        accepted.words += res.rowCount || 0;
      }

      for (const m of bundle.memoryStates || []) {
        const res = await client.query(
          `INSERT INTO memory_states (family_code, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           ON CONFLICT (family_code, word_id) DO UPDATE SET
             stability = EXCLUDED.stability,
             difficulty = EXCLUDED.difficulty,
             elapsed_days = EXCLUDED.elapsed_days,
             scheduled_days = EXCLUDED.scheduled_days,
             reps = EXCLUDED.reps,
             lapses = EXCLUDED.lapses,
             state = EXCLUDED.state,
             due_at = EXCLUDED.due_at,
             last_review_at = EXCLUDED.last_review_at,
             updated_at = EXCLUDED.updated_at
           WHERE EXCLUDED.updated_at >= memory_states.updated_at`,
          [
            familyCode,
            m.wordId,
            m.stability,
            m.difficulty,
            m.elapsedDays,
            m.scheduledDays,
            m.reps,
            m.lapses,
            m.state,
            m.dueAt,
            m.lastReviewAt,
            m.updatedAt,
          ],
        );
        accepted.memoryStates += res.rowCount || 0;
      }

      for (const k of bundle.mistakes || []) {
        const res = await client.query(
          `INSERT INTO mistake_entries (family_code, word_id, status, wrong_count, consecutive_correct, last_error_type, is_manual_star, last_wrong_at, last_correct_date, resolved_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (family_code, word_id) DO UPDATE SET
             status = EXCLUDED.status,
             wrong_count = EXCLUDED.wrong_count,
             consecutive_correct = EXCLUDED.consecutive_correct,
             last_error_type = EXCLUDED.last_error_type,
             is_manual_star = EXCLUDED.is_manual_star,
             last_wrong_at = EXCLUDED.last_wrong_at,
             last_correct_date = EXCLUDED.last_correct_date,
             resolved_at = EXCLUDED.resolved_at,
             updated_at = EXCLUDED.updated_at
           WHERE EXCLUDED.updated_at >= mistake_entries.updated_at`,
          [
            familyCode,
            k.wordId,
            k.status,
            k.wrongCount,
            k.consecutiveCorrect,
            k.lastErrorType,
            k.isManualStar,
            k.lastWrongAt,
            k.lastCorrectDate ?? null,
            k.resolvedAt ?? null,
            k.updatedAt,
          ],
        );
        accepted.mistakes += res.rowCount || 0;
      }

      for (const r of bundle.reviewLogs || []) {
        const res = await client.query(
          `INSERT INTO review_logs (family_code, id, word_id, mode, rating, is_correct, duration_ms, reviewed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (family_code, id) DO NOTHING`,
          [familyCode, r.id, r.wordId, r.mode, r.rating, r.isCorrect, r.durationMs, r.reviewedAt],
        );
        accepted.reviewLogs += res.rowCount || 0;
      }

      await client.query('COMMIT');
      return {
        ok: true,
        serverTime: new Date().toISOString(),
        accepted,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async pull(rawCode: string, since?: string | null): Promise<SyncPullResponse> {
    const familyCode = normalizeFamilyCode(rawCode);
    const hasSince = Boolean(since);
    const params = hasSince ? [familyCode, since] : [familyCode];
    const whereUpdated = hasSince ? 'AND updated_at >= $2::timestamptz' : '';
    const whereReviewed = hasSince ? 'AND reviewed_at >= $2::timestamptz' : '';

    const [booksRes, wordsRes, memRes, misRes, logsRes] = await Promise.all([
      this.pool.query(
        `SELECT * FROM word_books WHERE family_code = $1 ${whereUpdated} ORDER BY sort_order ASC`,
        params,
      ),
      this.pool.query(
        `SELECT * FROM words WHERE family_code = $1 ${whereUpdated}`,
        params,
      ),
      this.pool.query(
        `SELECT * FROM memory_states WHERE family_code = $1 ${whereUpdated}`,
        params,
      ),
      this.pool.query(
        `SELECT * FROM mistake_entries WHERE family_code = $1 ${whereUpdated}`,
        params,
      ),
      this.pool.query(
        `SELECT * FROM review_logs WHERE family_code = $1 ${whereReviewed} ORDER BY reviewed_at DESC LIMIT 2000`,
        params,
      ),
    ]);

    const books: WordBook[] = booksRes.rows.map((r) => ({
      id: r.id,
      parentId: r.parent_id ?? null,
      title: r.title,
      description: r.description ?? undefined,
      coverEmoji: r.cover_emoji,
      color: r.color ?? undefined,
      kind: r.kind ?? undefined,
      sortOrder: r.sort_order,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null,
    }));

    const words: WordItem[] = wordsRes.rows.map((r) => ({
      id: r.id,
      bookId: r.book_id,
      text: r.text,
      phoneticUS: r.phonetic_us,
      phoneticUK: r.phonetic_uk,
      meaning: r.meaning,
      pos: r.pos ?? undefined,
      exampleEn: r.example_en ?? undefined,
      exampleZh: r.example_zh ?? undefined,
      emoji: r.emoji ?? undefined,
      tags: Array.isArray(r.tags) ? r.tags : [],
      notes: r.notes ?? undefined,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null,
    }));

    const memoryStates: MemoryState[] = memRes.rows.map((r) => ({
      wordId: r.word_id,
      stability: Number(r.stability),
      difficulty: Number(r.difficulty),
      elapsedDays: Number(r.elapsed_days),
      scheduledDays: Number(r.scheduled_days),
      reps: Number(r.reps),
      lapses: Number(r.lapses),
      state: r.state,
      dueAt: new Date(r.due_at).toISOString(),
      lastReviewAt: r.last_review_at ? new Date(r.last_review_at).toISOString() : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));

    const mistakes: MistakeEntry[] = misRes.rows.map((r) => ({
      wordId: r.word_id,
      status: r.status,
      wrongCount: Number(r.wrong_count),
      consecutiveCorrect: Number(r.consecutive_correct),
      lastErrorType: r.last_error_type,
      isManualStar: Boolean(r.is_manual_star),
      lastWrongAt: new Date(r.last_wrong_at).toISOString(),
      lastCorrectDate: r.last_correct_date ?? null,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));

    const reviewLogs: ReviewLog[] = logsRes.rows.map((r) => ({
      id: r.id,
      wordId: r.word_id,
      mode: r.mode,
      rating: Number(r.rating) as 1 | 2 | 3 | 4,
      isCorrect: Boolean(r.is_correct),
      durationMs: Number(r.duration_ms),
      reviewedAt: new Date(r.reviewed_at).toISOString(),
    }));

    return {
      serverTime: new Date().toISOString(),
      books,
      words,
      memoryStates,
      mistakes,
      reviewLogs,
    };
  }
}
