import crypto from 'node:crypto';
import type { SyncBundle, SyncPullResponse, SyncPushResponse } from '../../shared/models.js';

export interface PairResult {
  familyCode: string;
  familyToken: string;
  created: boolean;
}

export interface SyncStore {
  readonly mode: 'postgres' | 'file';
  init(): Promise<void>;
  close(): Promise<void>;
  pairFamily(familyCode: string, passcode: string): Promise<PairResult>;
  verifyToken(familyCode: string, token: string): Promise<boolean>;
  push(familyCode: string, bundle: SyncBundle): Promise<SyncPushResponse>;
  pull(familyCode: string, since?: string | null): Promise<SyncPullResponse>;
}

export function normalizeFamilyCode(code: string): string {
  return code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
}

export function hashSecret(input: string, salt: string): string {
  return crypto.scryptSync(input, salt, 32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
