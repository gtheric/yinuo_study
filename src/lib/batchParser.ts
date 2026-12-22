import type { WordBook, WordItem } from '@shared/models';
import { getFolderFullPath } from './folderTree';

export interface ParsedBatchItem {
  text: string;
  meaning: string;
  phonetic?: string;
  exampleEn?: string;
}

export interface BatchParseResult {
  unitHint?: string;
  items: ParsedBatchItem[];
  skippedCount: number;
}

const UNIT_HEADER_RE = /^(?:unit\s*\d+|module\s*\d+|lesson\s*\d+|第\s*[一二三四五六七八九十\d]+\s*单元).*$/i;

function cleanLine(raw: string): string {
  return raw
    .trim()
    // Strip leading numbering like "1. ", "2) ", "3、", "- ", "* "
    .replace(/^\s*(?:\d+\s*[.)、:：]|[-*•])\s*/, '')
    .trim();
}

export function parseBatchText(input: string): BatchParseResult {
  const lines = input.split(/\r?\n/);
  const seen = new Set<string>();
  const items: ParsedBatchItem[] = [];
  let unitHint: string | undefined;
  let skippedCount = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (!unitHint && UNIT_HEADER_RE.test(trimmed)) {
      unitHint = trimmed;
      continue;
    }

    // Skip CSV header line
    if (/^(?:word|english|单词)[,\t]/i.test(trimmed)) {
      continue;
    }

    const line = cleanLine(trimmed);
    if (!line) continue;

    // 1. Tab or CSV delimited: "apple,苹果,I like apples." or "apple\t苹果"
    if (line.includes('\t') || /^([a-zA-Z][a-zA-Z\s'-]*)\s*,\s*(.+)$/.test(line)) {
      const parts = line.includes('\t') ? line.split('\t') : line.split(',');
      const text = (parts[0] || '').trim().replace(/^["']|["']$/g, '');
      const meaning = (parts[1] || '').trim().replace(/^["']|["']$/g, '');
      const exampleEn = (parts[2] || '').trim().replace(/^["']|["']$/g, '') || undefined;
      if (/^[a-zA-Z][a-zA-Z\s'-]{0,50}$/.test(text)) {
        const key = text.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          items.push({ text, meaning, exampleEn });
        } else {
          skippedCount += 1;
        }
        continue;
      }
    }

    // 2. Extract optional IPA phonetic in /.../ or [...]
    let phonetic: string | undefined;
    const withoutPhonetic = line.replace(/([/\[][^/\]\n]{1,40}[/\]])/, (match) => {
      phonetic = match.trim();
      return ' ';
    });

    // 3. Match leading English word/phrase followed by optional delimiter & Chinese/meaning
    const match = withoutPhonetic.match(
      /^([a-zA-Z][a-zA-Z'-]*(?:\s+[a-zA-Z][a-zA-Z'-]*){0,3})(?:\s*[-–—:：|]\s*|\s+)?(.*)$/,
    );
    if (!match) {
      skippedCount += 1;
      continue;
    }

    const text = match[1].trim();
    const meaning = (match[2] || '').trim().replace(/^[-–—:：|]+\s*/, '');

    const key = text.toLowerCase();
    if (seen.has(key)) {
      skippedCount += 1;
      continue;
    }
    seen.add(key);
    items.push({ text, meaning, phonetic });
  }

  return { unitHint, items, skippedCount };
}

function escapeCsvCell(val?: string): string {
  const s = val ?? '';
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportWordsToCsv(books: WordBook[], words: WordItem[]): string {
  const header = ['分类路径', '单词', '美式音标', '英式音标', '词性', '中文释义', '标签', '英文例句', '例句翻译', '图标'];
  const rows = words
    .filter((w) => !w.deletedAt)
    .map((w) =>
      [
        getFolderFullPath(books, w.bookId),
        w.text,
        w.phoneticUS,
        w.phoneticUK,
        w.pos || '',
        w.meaning,
        (w.tags || []).join(';'),
        w.exampleEn || '',
        w.exampleZh || '',
        w.emoji || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
}
