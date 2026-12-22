import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { normalizeFamilyCode } from '../server/db/store.js';
import { createStore } from '../server/index.js';
import {
  importWordBatchToStore,
  listFamilyFolders,
  type WordImportSpec,
} from '../server/services/wordImporter.js';

interface CliArgs {
  file?: string;
  family?: string;
  folder?: string;
  dryRun: boolean;
  offline: boolean;
  listFamilies: boolean;
  listFolders: boolean;
  initFamily?: string;
  passcode?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    dryRun: false,
    offline: false,
    listFamilies: false,
    listFolders: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file' || a === '-f') args.file = argv[++i];
    else if (a === '--family') args.family = argv[++i];
    else if (a === '--folder') args.folder = argv[++i];
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--offline') args.offline = true;
    else if (a === '--list-families') args.listFamilies = true;
    else if (a === '--list-folders') args.listFolders = true;
    else if (a === '--init-family') args.initFamily = argv[++i];
    else if (a === '--passcode') args.passcode = argv[++i];
  }
  return args;
}

async function detectLocalFamilies(dataDir: string): Promise<string[]> {
  try {
    const dir = path.join(dataDir, 'families');
    const files = await fs.readdir(dir);
    return files
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
  } catch {
    return [];
  }
}

async function resolveFamilyCode(
  explicit: string | undefined,
  dataDir: string,
): Promise<string> {
  const candidate = explicit || process.env.DEFAULT_FAMILY_CODE;
  if (candidate) return normalizeFamilyCode(candidate);

  const families = await detectLocalFamilies(dataDir);
  if (families.length === 1) return families[0];
  if (families.length === 0) {
    throw new Error(
      '尚未检测到家庭同步空间。请先在 App「家长工作台 → 设置与同步」里创建家庭口令，或在 .env 中设置 DEFAULT_FAMILY_CODE，或传 --init-family <口令> --passcode <密码>。',
    );
  }
  throw new Error(
    `检测到多个家庭空间 (${families.join(', ')})，请通过 --family <口令> 或 .env 的 DEFAULT_FAMILY_CODE 指定。`,
  );
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const store = createStore(config);
  await store.init();

  try {
    if (args.initFamily) {
      if (!args.passcode) {
        throw new Error('使用 --init-family 时必须同时传 --passcode <至少4位密码>');
      }
      const res = await store.pairFamily(args.initFamily, args.passcode);
      console.log(
        JSON.stringify(
          {
            ok: true,
            created: res.created,
            familyCode: res.familyCode,
            storageMode: store.mode,
          },
          null,
          2,
        ),
      );
      return;
    }

    if (args.listFamilies) {
      const families = await detectLocalFamilies(config.dataDir);
      console.log(JSON.stringify({ storageMode: store.mode, families }, null, 2));
      return;
    }

    if (args.listFolders) {
      const familyCode = await resolveFamilyCode(args.family, config.dataDir);
      const folders = await listFamilyFolders(store, familyCode);
      console.log(JSON.stringify({ familyCode, folders }, null, 2));
      return;
    }

    const rawJson = args.file ? await fs.readFile(args.file, 'utf8') : await readStdin();
    if (!rawJson.trim()) {
      throw new Error('请通过 --file <json路径> 或 stdin 传入单词 JSON 数据');
    }

    const parsed = JSON.parse(rawJson) as Partial<WordImportSpec>;
    const familyCode = await resolveFamilyCode(args.family || parsed.familyCode, config.dataDir);
    const folderPath = args.folder || parsed.folderPath;
    if (!folderPath) {
      throw new Error('缺少 folderPath（可在 JSON 中指定或通过 --folder 传入）');
    }
    if (!Array.isArray(parsed.words) || parsed.words.length === 0) {
      throw new Error('JSON 中 words 不能为空');
    }

    const summary = await importWordBatchToStore(store, {
      familyCode,
      folderPath,
      defaultTags: parsed.defaultTags,
      dryRun: args.dryRun || parsed.dryRun,
      allowOnlineEnrich: !args.offline,
      words: parsed.words,
    });

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await store.close();
  }
}

main().catch((err) => {
  console.error('[import-words] ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});
