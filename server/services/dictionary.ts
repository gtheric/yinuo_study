import type { DictLookupResult } from '../../shared/models.js';
import { CORE_DICT_MAP } from '../data/coreDict.js';

const lookupCache = new Map<string, DictLookupResult>();
const MAX_CACHE_SIZE = 1000;

function putCache(key: string, value: DictLookupResult): void {
  if (lookupCache.size >= MAX_CACHE_SIZE) {
    const firstKey = lookupCache.keys().next().value;
    if (firstKey) lookupCache.delete(firstKey);
  }
  lookupCache.set(key, value);
}

export function normalizeWordText(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '');
}

function wrapIpa(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, '').replace(/^\[+|\]+$/g, '');
  return cleaned ? `/${cleaned}/` : '';
}

function guessEmoji(text: string, meaning: string): string {
  const m = meaning;
  const t = text.toLowerCase();
  if (m.includes('猫') || t.includes('cat')) return '🐱';
  if (m.includes('狗') || t.includes('dog')) return '🐶';
  if (m.includes('鸟') || m.includes('飞')) return '🐦';
  if (m.includes('鱼') || m.includes('海')) return '🐟';
  if (m.includes('花')) return '🌸';
  if (m.includes('树') || m.includes('叶')) return '🌳';
  if (m.includes('太阳') || m.includes('晴')) return '☀️';
  if (m.includes('雨')) return '🌧️';
  if (m.includes('雪')) return '❄️';
  if (m.includes('星')) return '⭐';
  if (m.includes('月')) return '🌙';
  if (m.includes('书') || m.includes('读')) return '📖';
  if (m.includes('笔') || m.includes('写')) return '✏️';
  if (m.includes('车')) return '🚗';
  if (m.includes('吃') || m.includes('食') || m.includes('饭') || m.includes('果')) return '🍎';
  if (m.includes('喝') || m.includes('水') || m.includes('奶')) return '🥛';
  if (m.includes('笑') || m.includes('开心') || m.includes('快乐')) return '😄';
  if (m.includes('歌') || m.includes('音')) return '🎵';
  if (m.includes('画')) return '🎨';
  if (m.includes('家') || m.includes('房')) return '🏠';
  return '✨';
}

interface YoudaoJsonApi {
  ec?: {
    word?: Array<{
      usphone?: string;
      ukphone?: string;
      trs?: Array<{
        tr?: Array<{
          l?: {
            i?: string[];
          };
        }>;
      }>;
    }>;
  };
  blng_sents_part?: {
    'sentence-pair'?: Array<{
      sentence?: string;
      'sentence-translation'?: string;
    }>;
  };
}

async function fetchYoudao(word: string): Promise<Partial<DictLookupResult> | null> {
  try {
    const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(word)}&dicts=${encodeURIComponent(
      JSON.stringify({ count: 1, dicts: [['ec', 'blng_sents_part']] }),
    )}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; YinuoStudy/1.0)',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as YoudaoJsonApi;
    const entry = data.ec?.word?.[0];
    const phoneticUS = wrapIpa(entry?.usphone);
    const phoneticUK = wrapIpa(entry?.ukphone);

    const rawTrs: string[] = [];
    for (const tr of entry?.trs || []) {
      for (const item of tr.tr || []) {
        const line = item.l?.i?.[0];
        if (line) rawTrs.push(line.trim());
      }
    }

    let pos = '';
    let meaning = '';
    if (rawTrs.length > 0) {
      const first = rawTrs[0];
      const posMatch = first.match(/^([a-z]+\.)\s*(.*)$/i);
      if (posMatch) {
        pos = posMatch[1];
        meaning = posMatch[2];
      } else {
        meaning = first;
      }
      // Keep Chinese meaning concise for kids (first 2 clauses)
      meaning = meaning
        .split(/[；;]/)
        .slice(0, 2)
        .join('；')
        .trim();
    }

    const pairs = data.blng_sents_part?.['sentence-pair'] || [];
    // Prefer shortest, simplest sentence for elementary kids
    const sortedPairs = [...pairs]
      .filter((p) => p.sentence && p['sentence-translation'])
      .sort((a, b) => (a.sentence?.length || 999) - (b.sentence?.length || 999));
    const bestPair = sortedPairs[0];

    if (!phoneticUS && !phoneticUK && !meaning) return null;

    return {
      phoneticUS: phoneticUS || phoneticUK,
      phoneticUK: phoneticUK || phoneticUS,
      meaning,
      pos,
      exampleEn: bestPair?.sentence?.trim() || '',
      exampleZh: bestPair?.['sentence-translation']?.trim() || '',
    };
  } catch {
    return null;
  }
}

interface FreeDictEntry {
  phonetic?: string;
  phonetics?: Array<{ text?: string; audio?: string }>;
  meanings?: Array<{
    partOfSpeech?: string;
    definitions?: Array<{ example?: string }>;
  }>;
}

async function fetchFreeDict(word: string): Promise<Partial<DictLookupResult> | null> {
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const arr = (await res.json()) as FreeDictEntry[];
    const first = arr[0];
    if (!first) return null;

    let phoneticUS = '';
    let phoneticUK = '';
    for (const p of first.phonetics || []) {
      const ipa = wrapIpa(p.text);
      if (!ipa) continue;
      if (p.audio?.includes('-us')) phoneticUS = phoneticUS || ipa;
      else if (p.audio?.includes('-uk')) phoneticUK = phoneticUK || ipa;
      else {
        phoneticUS = phoneticUS || ipa;
        phoneticUK = phoneticUK || ipa;
      }
    }
    const fallbackIpa = wrapIpa(first.phonetic);
    phoneticUS = phoneticUS || phoneticUK || fallbackIpa;
    phoneticUK = phoneticUK || phoneticUS || fallbackIpa;

    const firstMeaning = first.meanings?.[0];
    const exampleEn =
      first.meanings?.flatMap((m) => m.definitions || []).find((d) => d.example)?.example || '';

    return {
      phoneticUS,
      phoneticUK,
      pos: firstMeaning?.partOfSpeech ? `${firstMeaning.partOfSpeech.slice(0, 3)}.` : '',
      exampleEn,
    };
  } catch {
    return null;
  }
}

export async function lookupWord(rawText: string, allowOnline = true): Promise<DictLookupResult> {
  const text = normalizeWordText(rawText) || rawText.trim();
  const key = text.toLowerCase();

  const builtin = CORE_DICT_MAP.get(key);
  if (builtin) {
    return {
      ...builtin,
      text: builtin.text,
      source: 'builtin',
    };
  }

  const cached = lookupCache.get(key);
  if (cached) return cached;

  if (allowOnline && /^[a-zA-Z][a-zA-Z\s'-]{0,50}$/.test(text)) {
    const youdao = await fetchYoudao(text);
    let freeDict: Partial<DictLookupResult> | null = null;
    if (!youdao?.phoneticUS || !youdao?.phoneticUK) {
      freeDict = await fetchFreeDict(text);
    }

    const phoneticUS = youdao?.phoneticUS || freeDict?.phoneticUS || '';
    const phoneticUK = youdao?.phoneticUK || freeDict?.phoneticUK || phoneticUS;
    const meaning = youdao?.meaning || '';
    const pos = youdao?.pos || freeDict?.pos || '';
    const exampleEn = youdao?.exampleEn || freeDict?.exampleEn || '';
    const exampleZh = youdao?.exampleZh || '';

    if (phoneticUS || phoneticUK || meaning || exampleEn) {
      const result: DictLookupResult = {
        text,
        phoneticUS,
        phoneticUK,
        meaning,
        pos,
        exampleEn,
        exampleZh,
        emoji: guessEmoji(text, meaning),
        source: 'online',
      };
      putCache(key, result);
      return result;
    }
  }

  return {
    text,
    phoneticUS: '',
    phoneticUK: '',
    meaning: '',
    pos: '',
    exampleEn: '',
    exampleZh: '',
    emoji: guessEmoji(text, ''),
    source: 'fallback',
  };
}

export async function lookupWordsBatch(words: string[], allowOnline = true): Promise<DictLookupResult[]> {
  const results: DictLookupResult[] = [];
  // Process with bounded concurrency (5 at a time) so we stay polite and low-memory
  const concurrency = 5;
  for (let i = 0; i < words.length; i += concurrency) {
    const slice = words.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map((w) => lookupWord(w, allowOnline)));
    results.push(...batch);
  }
  return results;
}
