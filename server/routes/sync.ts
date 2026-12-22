import { Hono } from 'hono';
import type { FamilyPairRequest, SyncBundle } from '../../shared/models.js';
import { normalizeFamilyCode, type SyncStore } from '../db/store.js';

export function createSyncRoutes(store: SyncStore): Hono {
  const app = new Hono();

  app.post('/pair', async (c) => {
    const body = (await c.req.json().catch(() => null)) as FamilyPairRequest | null;
    if (!body?.familyCode || !body?.passcode) {
      return c.json({ error: '请输入家庭口令和密码' }, 400);
    }
    try {
      const res = await store.pairFamily(body.familyCode, body.passcode);
      return c.json({
        ok: true,
        familyCode: res.familyCode,
        familyToken: res.familyToken,
        created: res.created,
        storageMode: store.mode,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '家庭配对失败';
      return c.json({ error: message }, 400);
    }
  });

  app.post('/push', async (c) => {
    const familyCode = normalizeFamilyCode(c.req.header('x-family-code') || '');
    const token = c.req.header('x-family-token') || '';
    if (!familyCode || !token || !(await store.verifyToken(familyCode, token))) {
      return c.json({ error: '家庭同步凭证无效，请重新配对' }, 401);
    }

    const body = (await c.req.json().catch(() => null)) as SyncBundle | null;
    if (!body) {
      return c.json({ error: '无效的同步数据包' }, 400);
    }

    const res = await store.push(familyCode, body);
    return c.json(res);
  });

  app.get('/pull', async (c) => {
    const familyCode = normalizeFamilyCode(c.req.header('x-family-code') || '');
    const token = c.req.header('x-family-token') || '';
    if (!familyCode || !token || !(await store.verifyToken(familyCode, token))) {
      return c.json({ error: '家庭同步凭证无效，请重新配对' }, 401);
    }

    const since = c.req.query('since') || null;
    const res = await store.pull(familyCode, since);
    return c.json(res);
  });

  return app;
}
