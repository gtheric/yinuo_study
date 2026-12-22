import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { loadConfig, type ServerConfig } from './config.js';
import { FileSyncStore } from './db/fileStore.js';
import { PostgresSyncStore } from './db/postgresStore.js';
import type { SyncStore } from './db/store.js';
import { createDictRoutes } from './routes/dict.js';
import { createOcrRoutes } from './routes/ocr.js';
import { createSyncRoutes } from './routes/sync.js';
import { isOcrConfigured } from './services/ocr.js';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function createStore(config: ServerConfig): SyncStore {
  if (config.databaseUrl) {
    return new PostgresSyncStore(config.databaseUrl);
  }
  return new FileSyncStore(config.dataDir);
}

export function createApp(config: ServerConfig, store: SyncStore): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      service: 'yinuo-study',
      storageMode: store.mode,
      ocrConfigured: isOcrConfigured(config),
      serverTime: new Date().toISOString(),
    });
  });

  app.route('/api/dict', createDictRoutes(config));
  app.route('/api/ocr', createOcrRoutes(config));
  app.route('/api/sync', createSyncRoutes(store));

  // Static PWA bundle (single-process production serving)
  const clientDistDir = path.resolve(process.cwd(), 'dist/client');
  app.get('*', async (c) => {
    const reqPath = c.req.path;
    if (reqPath.startsWith('/api/')) {
      return c.json({ error: 'API route not found' }, 404);
    }

    const safeRel = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const candidate = path.join(clientDistDir, safeRel);
    const resolved = path.resolve(candidate);
    if (!resolved.startsWith(clientDistDir)) {
      return c.text('Forbidden', 403);
    }

    let targetFile = resolved;
    try {
      const stat = await fs.stat(targetFile);
      if (stat.isDirectory()) {
        targetFile = path.join(targetFile, 'index.html');
      }
    } catch {
      targetFile = path.join(clientDistDir, 'index.html');
    }

    try {
      const content = await fs.readFile(targetFile);
      const ext = path.extname(targetFile).toLowerCase();
      const contentType = MIME_MAP[ext] || 'application/octet-stream';
      const isImmutableAsset = targetFile.includes(`${path.sep}assets${path.sep}`);
      const cacheControl = isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-cache, must-revalidate';

      return new Response(new Uint8Array(content), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
        },
      });
    } catch {
      return c.text('Yinuo Study API is running. Run `pnpm build` to serve built frontend.', 200);
    }
  });

  return app;
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const config = loadConfig();
  const store = createStore(config);
  store
    .init()
    .then(() => {
      const app = createApp(config, store);
      const server = serve({
        fetch: app.fetch,
        hostname: config.host,
        port: config.port,
      });
      console.log(
        `[yinuo-study] listening on http://${config.host}:${config.port} (storage=${store.mode}, ocr=${isOcrConfigured(config) ? config.ocrModel : 'off'})`,
      );
      const shutdown = async () => {
        server.close();
        await store.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[yinuo-study] startup failed:', err);
      process.exit(1);
    });
}
