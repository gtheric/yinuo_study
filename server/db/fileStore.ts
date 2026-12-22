import fs from 'node:fs/promises';
import path from 'node:path';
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
import {
  hashSecret,
  hashToken,
  normalizeFamilyCode,
  safeEqualHex,
  type PairResult,
  type SyncStore,
} from './store.js';

interface FamilyFileRecord {
  familyCode: string;
  passcodeHash: string;
  tokenHash: string;
  books: Record<string, WordBook>;
  words: Record<string, WordItem>;
  memoryStates: Record<string, MemoryState>;
  mistakes: Record<string, MistakeEntry>;
  reviewLogs: Record<string, ReviewLog>;
}

export class FileSyncStore implements SyncStore {
  readonly mode = 'file' as const;
  private readonly dir: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'families');
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
  }

  async close(): Promise<void> {
    await this.writeQueue;
  }

  private filePath(familyCode: string): string {
    return path.join(this.dir, `${familyCode}.json`);
  }

  private async readFamily(familyCode: string): Promise<FamilyFileRecord | null> {
    try {
      const raw = await fs.readFile(this.filePath(familyCode), 'utf8');
      return JSON.parse(raw) as FamilyFileRecord;
    } catch {
      return null;
    }
  }

  private async writeFamily(record: FamilyFileRecord): Promise<void> {
    const target = this.filePath(record.familyCode);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), 'utf8');
    await fs.rename(tmp, target);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async pairFamily(rawCode: string, passcode: string): Promise<PairResult> {
    const familyCode = normalizeFamilyCode(rawCode);
    if (familyCode.length < 3) {
      throw new Error('家庭口令至少需要 3 个字母或数字');
    }
    if (passcode.trim().length < 4) {
      throw new Error('家庭密码至少需要 4 位');
    }

    return this.enqueue(async () => {
      const existing = await this.readFamily(familyCode);
      const passcodeHash = hashSecret(passcode.trim(), `yinuo:${familyCode}`);
      const stableToken = hashSecret(`token:${passcodeHash}`, `yinuo-tok:${familyCode}`);

      if (!existing) {
        const record: FamilyFileRecord = {
          familyCode,
          passcodeHash,
          tokenHash: hashToken(stableToken),
          books: {},
          words: {},
          memoryStates: {},
          mistakes: {},
          reviewLogs: {},
        };
        await this.writeFamily(record);
        return { familyCode, familyToken: stableToken, created: true };
      }

      if (!safeEqualHex(existing.passcodeHash, passcodeHash)) {
        throw new Error('家庭密码不正确');
      }

      const expectedTokenHash = hashToken(stableToken);
      if (existing.tokenHash !== expectedTokenHash) {
        existing.tokenHash = expectedTokenHash;
        await this.writeFamily(existing);
      }
      return { familyCode, familyToken: stableToken, created: false };
    });
  }

  async verifyToken(rawCode: string, token: string): Promise<boolean> {
    const familyCode = normalizeFamilyCode(rawCode);
    const existing = await this.readFamily(familyCode);
    if (!existing) return false;
    const candidateHash = hashToken(token);
    if (safeEqualHex(existing.tokenHash, candidateHash)) return true;
    const stableToken = hashSecret(`token:${existing.passcodeHash}`, `yinuo-tok:${familyCode}`);
    return safeEqualHex(hashToken(stableToken), candidateHash);
  }

  async push(rawCode: string, bundle: SyncBundle): Promise<SyncPushResponse> {
    const familyCode = normalizeFamilyCode(rawCode);
    return this.enqueue(async () => {
      const record = await this.readFamily(familyCode);
      if (!record) throw new Error('家庭空间不存在');

      const accepted = {
        books: 0,
        words: 0,
        memoryStates: 0,
        mistakes: 0,
        reviewLogs: 0,
      };

      for (const b of bundle.books || []) {
        const prev = record.books[b.id];
        if (!prev || b.updatedAt >= prev.updatedAt) {
          record.books[b.id] = b;
          accepted.books += 1;
        }
      }

      for (const w of bundle.words || []) {
        const prev = record.words[w.id];
        if (!prev || w.updatedAt >= prev.updatedAt) {
          record.words[w.id] = w;
          accepted.words += 1;
        }
      }

      for (const m of bundle.memoryStates || []) {
        const prev = record.memoryStates[m.wordId];
        if (!prev || m.updatedAt >= prev.updatedAt) {
          record.memoryStates[m.wordId] = m;
          accepted.memoryStates += 1;
        }
      }

      for (const k of bundle.mistakes || []) {
        const prev = record.mistakes[k.wordId];
        if (!prev || k.updatedAt >= prev.updatedAt) {
          record.mistakes[k.wordId] = k;
          accepted.mistakes += 1;
        }
      }

      for (const r of bundle.reviewLogs || []) {
        if (!record.reviewLogs[r.id]) {
          record.reviewLogs[r.id] = r;
          accepted.reviewLogs += 1;
        }
      }

      await this.writeFamily(record);
      return {
        ok: true,
        serverTime: new Date().toISOString(),
        accepted,
      };
    });
  }

  async pull(rawCode: string, since?: string | null): Promise<SyncPullResponse> {
    const familyCode = normalizeFamilyCode(rawCode);
    const record = await this.readFamily(familyCode);
    if (!record) throw new Error('家庭空间不存在');

    const cutoff = since || '';
    return {
      serverTime: new Date().toISOString(),
      books: Object.values(record.books).filter((x) => !cutoff || x.updatedAt >= cutoff),
      words: Object.values(record.words).filter((x) => !cutoff || x.updatedAt >= cutoff),
      memoryStates: Object.values(record.memoryStates).filter((x) => !cutoff || x.updatedAt >= cutoff),
      mistakes: Object.values(record.mistakes).filter((x) => !cutoff || x.updatedAt >= cutoff),
      reviewLogs: Object.values(record.reviewLogs).filter((x) => !cutoff || x.reviewedAt >= cutoff),
    };
  }
}
