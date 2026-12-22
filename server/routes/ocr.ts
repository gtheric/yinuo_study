import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { isOcrConfigured, parseTextbookImage } from '../services/ocr.js';

export function createOcrRoutes(config: ServerConfig): Hono {
  const app = new Hono();

  app.get('/status', (c) => {
    return c.json({
      configured: isOcrConfigured(config),
      model: isOcrConfigured(config) ? config.ocrModel : null,
    });
  });

  app.post('/word-list', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { imageDataUrl?: string } | null;
    if (!body?.imageDataUrl) {
      return c.json({ error: '请先选择或拍摄课本单词表照片' }, 400);
    }
    if (body.imageDataUrl.length > 10 * 1024 * 1024) {
      return c.json({ error: '图片体积过大，请裁剪或压缩后再试' }, 413);
    }

    try {
      const result = await parseTextbookImage(body.imageDataUrl, config);
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'OCR 识别失败';
      const status = isOcrConfigured(config) ? 500 : 503;
      return c.json({ error: message, configured: isOcrConfigured(config) }, status);
    }
  });

  return app;
}
