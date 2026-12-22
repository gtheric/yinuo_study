import 'dotenv/config';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  nodeEnv: string;
  databaseUrl: string | null;
  dataDir: string;
  audioCacheDir: string;
  ocrApiBaseUrl: string | null;
  ocrApiKey: string | null;
  ocrModel: string;
}

export function loadConfig(): ServerConfig {
  const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || '.data');
  const audioCacheDir = path.resolve(process.cwd(), process.env.AUDIO_CACHE_DIR || '.cache/audio');
  return {
    port: Number(process.env.PORT || 3820),
    host: process.env.HOST || '127.0.0.1',
    nodeEnv: process.env.NODE_ENV || 'development',
    databaseUrl: process.env.DATABASE_URL?.trim() || null,
    dataDir,
    audioCacheDir,
    ocrApiBaseUrl: process.env.OCR_API_BASE_URL?.trim() || null,
    ocrApiKey: process.env.OCR_API_KEY?.trim() || null,
    ocrModel: process.env.OCR_MODEL?.trim() || 'qwen-vl-max',
  };
}
