import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../server/config.js';
import { FileSyncStore } from '../server/db/fileStore.js';
import { createApp } from '../server/index.js';

describe('Yinuo Study Hono API', () => {
  let tmpDir: string;
  let store: FileSyncStore;
  let config: ServerConfig;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yinuo-study-test-'));
    config = {
      port: 0,
      host: '127.0.0.1',
      nodeEnv: 'test',
      databaseUrl: null,
      dataDir: path.join(tmpDir, 'data'),
      audioCacheDir: path.join(tmpDir, 'audio'),
      ocrApiBaseUrl: null,
      ocrApiKey: null,
      ocrModel: 'qwen-vl-max',
    };
    store = new FileSyncStore(config.dataDir);
    await store.init();
  });

  afterEach(async () => {
    await store.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('serves health check and builtin dual-accent dictionary lookup', async () => {
    const app = createApp(config, store);

    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; storageMode: string };
    expect(health.ok).toBe(true);
    expect(health.storageMode).toBe('file');

    const dictRes = await app.request('/api/dict/lookup?word=banana&offline=1');
    expect(dictRes.status).toBe(200);
    const dict = (await dictRes.json()) as {
      text: string;
      phoneticUS: string;
      phoneticUK: string;
      meaning: string;
      emoji: string;
      source: string;
    };
    expect(dict.text).toBe('banana');
    expect(dict.phoneticUS).toContain('æ');
    expect(dict.phoneticUK).toContain('ɑː');
    expect(dict.meaning).toBe('香蕉');
    expect(dict.emoji).toBe('🍌');
    expect(dict.source).toBe('builtin');
  });

  it('reports OCR configuration status cleanly when unconfigured', async () => {
    const app = createApp(config, store);
    const statusRes = await app.request('/api/ocr/status');
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ configured: false, model: null });

    const parseRes = await app.request('/api/ocr/word-list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: 'data:image/jpeg;base64,AAAA' }),
    });
    expect(parseRes.status).toBe(503);
  });

  it('pairs two family devices and performs bidirectional LWW sync', async () => {
    const app = createApp(config, store);

    // Device A (parent) creates family space
    const pairA = await app.request('/api/sync/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'Yinuo-Home', passcode: '2026' }),
    });
    expect(pairA.status).toBe(200);
    const aJson = (await pairA.json()) as { familyCode: string; familyToken: string; created: boolean };
    expect(aJson.familyCode).toBe('yinuo-home');
    expect(aJson.created).toBe(true);

    // Wrong passcode rejected
    const badPair = await app.request('/api/sync/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'yinuo-home', passcode: '9999' }),
    });
    expect(badPair.status).toBe(400);

    // Device B (daughter's iPad) joins with same passcode
    const pairB = await app.request('/api/sync/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'yinuo-home', passcode: '2026' }),
    });
    expect(pairB.status).toBe(200);
    const bJson = (await pairB.json()) as { familyToken: string; created: boolean };
    expect(bJson.created).toBe(false);

    // Device A pushes a book + word
    const now = new Date().toISOString();
    const pushRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-family-code': aJson.familyCode,
        'x-family-token': aJson.familyToken,
      },
      body: JSON.stringify({
        books: [
          {
            id: 'b-root',
            parentId: null,
            title: '校内课本',
            coverEmoji: '🏫',
            color: 'orange',
            kind: 'textbook',
            sortOrder: 0,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          },
          {
            id: 'b1',
            parentId: 'b-root',
            title: 'Unit 1',
            coverEmoji: '📘',
            color: 'sky',
            kind: 'unit',
            sortOrder: 0,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          },
        ],
        words: [
          {
            id: 'w1',
            bookId: 'b1',
            text: 'elephant',
            phoneticUS: '/ˈel.ə.fənt/',
            phoneticUK: '/ˈel.ɪ.fənt/',
            meaning: '大象',
            tags: ['动物', '听写重点'],
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          },
        ],
        memoryStates: [],
        mistakes: [],
        reviewLogs: [],
      }),
    });
    expect(pushRes.status).toBe(200);

    // Device B pulls using its token
    const pullRes = await app.request('/api/sync/pull', {
      headers: {
        'x-family-code': 'yinuo-home',
        'x-family-token': bJson.familyToken,
      },
    });
    expect(pullRes.status).toBe(200);
    const pulled = (await pullRes.json()) as {
      words: Array<{ text: string; tags?: string[] }>;
      books: Array<{ id: string; parentId?: string | null; title: string }>;
    };
    expect(pulled.books).toHaveLength(2);
    expect(pulled.books.find((b) => b.id === 'b1')?.parentId).toBe('b-root');
    expect(pulled.words[0].text).toBe('elephant');
    expect(pulled.words[0].tags).toEqual(['动物', '听写重点']);

    // Invalid token gets 401
    const unauth = await app.request('/api/sync/pull', {
      headers: { 'x-family-code': 'yinuo-home', 'x-family-token': 'invalid' },
    });
    expect(unauth.status).toBe(401);
  });
});
