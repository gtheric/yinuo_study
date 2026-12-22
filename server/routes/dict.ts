import { Hono } from 'hono';
import type { Accent } from '../../shared/models.js';
import type { ServerConfig } from '../config.js';
import { getPronunciationAudio } from '../services/audio.js';
import { lookupWord, lookupWordsBatch } from '../services/dictionary.js';

export function createDictRoutes(config: ServerConfig): Hono {
  const app = new Hono();

  app.get('/lookup', async (c) => {
    const word = c.req.query('word') || '';
    if (!word.trim()) {
      return c.json({ error: '请提供要查询的单词' }, 400);
    }
    const offline = c.req.query('offline') === '1';
    const result = await lookupWord(word, !offline);
    return c.json(result);
  });

  app.post('/batch', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { words?: string[]; offline?: boolean } | null;
    if (!body || !Array.isArray(body.words)) {
      return c.json({ error: 'words 必须为数组' }, 400);
    }
    const limited = body.words.slice(0, 120);
    const results = await lookupWordsBatch(limited, !body.offline);
    return c.json({ results });
  });

  app.get('/audio', async (c) => {
    const word = c.req.query('word') || '';
    const accentRaw = (c.req.query('accent') || 'us').toLowerCase();
    const accent: Accent = accentRaw === 'uk' ? 'uk' : 'us';

    const buf = await getPronunciationAudio(word, accent, config.audioCacheDir);
    if (!buf) {
      return c.json({ error: '未获取到音频，将自动切换本地语音朗读' }, 404);
    }

    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(buf.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  });

  return app;
}
