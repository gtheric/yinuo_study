import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Accent } from '../../shared/models.js';

const memAudioCache = new Map<string, Buffer>();
const MAX_MEM_AUDIO = 150;

function putMemCache(key: string, buf: Buffer): void {
  if (memAudioCache.size >= MAX_MEM_AUDIO) {
    const oldest = memAudioCache.keys().next().value;
    if (oldest) memAudioCache.delete(oldest);
  }
  memAudioCache.set(key, buf);
}

export function sanitizeAudioWord(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 80) return null;
  if (!/^[a-zA-Z0-9\s'.,!?-]+$/.test(cleaned)) return null;
  return cleaned;
}

async function fetchFromYoudao(word: string, accent: Accent): Promise<Buffer | null> {
  try {
    // Youdao dictvoice: type=1 UK, type=2 US
    const type = accent === 'uk' ? 1 : 2;
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${type}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; YinuoStudy/1.0)',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('audio') && !contentType.includes('octet-stream')) {
      return null;
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 200) return null;
    return Buffer.from(arr);
  } catch {
    return null;
  }
}

export async function getPronunciationAudio(
  rawWord: string,
  accent: Accent,
  cacheDir: string,
): Promise<Buffer | null> {
  const word = sanitizeAudioWord(rawWord);
  if (!word) return null;

  const hash = crypto.createHash('sha1').update(`${accent}:${word.toLowerCase()}`).digest('hex');
  const mem = memAudioCache.get(hash);
  if (mem) return mem;

  const filePath = path.join(cacheDir, `${hash}.mp3`);
  try {
    const diskBuf = await fs.readFile(filePath);
    if (diskBuf.byteLength > 200) {
      putMemCache(hash, diskBuf);
      return diskBuf;
    }
  } catch {
    // cache miss
  }

  const fetched = await fetchFromYoudao(word, accent);
  if (!fetched) return null;

  putMemCache(hash, fetched);
  try {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(filePath, fetched);
  } catch {
    // non-fatal disk cache failure
  }
  return fetched;
}
