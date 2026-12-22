import type { OcrWordCandidate } from '../../shared/models.js';
import type { ServerConfig } from '../config.js';
import { lookupWordsBatch, normalizeWordText } from './dictionary.js';

export interface OcrParseResult {
  unitHint?: string;
  words: OcrWordCandidate[];
}

const OCR_SYSTEM_PROMPT = `你是一个专为中国小学英语课本单词表设计的精准 OCR 提取助手。
请仔细识别图片中的所有英文单词（或简短课本词组）以及它们对应的中文释义。
规则：
1. 忽略页码、题号（如 1. 2.）、星号(*)、音标符号、页眉页脚和无关练习说明。
2. 如果图片顶部有单元标题（如 "Unit 1"、"Module 3"），提取到 unitHint。
3. 严格只返回 JSON，不要输出任何额外说明或 Markdown 代码块，格式如下：
{"unitHint":"Unit 1","words":[{"text":"apple","meaning":"苹果"},{"text":"pencil","meaning":"铅笔"}]}
4. 如果图片里某些单词旁边没有中文，meaning 留空字符串 "" 即可。`;

function stripCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

export function isOcrConfigured(config: ServerConfig): boolean {
  return Boolean(config.ocrApiBaseUrl && config.ocrApiKey);
}

export async function parseTextbookImage(
  imageDataUrl: string,
  config: ServerConfig,
): Promise<OcrParseResult> {
  if (!config.ocrApiBaseUrl || !config.ocrApiKey) {
    throw new Error(
      '尚未配置拍照 OCR 视觉模型。请在服务端 .env 中配置 OCR_API_BASE_URL、OCR_API_KEY 和 OCR_MODEL（支持通义千问 VL / 豆包视觉 / Gemini / OpenAI 兼容接口）。',
    );
  }

  if (!imageDataUrl.startsWith('data:image/')) {
    throw new Error('请上传有效的图片文件（PNG / JPG / WebP）');
  }

  const endpoint = `${config.ocrApiBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.ocrApiKey}`,
    },
    body: JSON.stringify({
      model: config.ocrModel,
      temperature: 0.1,
      messages: [
        { role: 'system', content: OCR_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: '请识别这张课本单词表图片，按要求的 JSON 格式输出所有英文单词和中文释义。' },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OCR 视觉模型请求失败 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OCR 模型返回内容为空，请重试或换一张更清晰的照片');
  }

  let parsed: { unitHint?: string; words?: Array<{ text?: string; meaning?: string }> };
  try {
    parsed = JSON.parse(stripCodeFences(content));
  } catch {
    throw new Error('OCR 返回格式解析失败，请重新拍照再试');
  }

  const dedup = new Map<string, { text: string; meaning: string }>();
  for (const item of parsed.words || []) {
    const text = normalizeWordText(item.text || '');
    if (!text) continue;
    const key = text.toLowerCase();
    if (!dedup.has(key)) {
      dedup.set(key, {
        text,
        meaning: (item.meaning || '').trim(),
      });
    }
  }

  const uniqueItems = Array.from(dedup.values());
  const enriched = await lookupWordsBatch(
    uniqueItems.map((u) => u.text),
    true,
  );

  const words: OcrWordCandidate[] = uniqueItems.map((item, idx) => {
    const dict = enriched[idx];
    return {
      text: item.text,
      meaning: item.meaning || dict?.meaning || '',
      unitHint: parsed.unitHint?.trim() || undefined,
      phoneticUS: dict?.phoneticUS || '',
      phoneticUK: dict?.phoneticUK || '',
      pos: dict?.pos || '',
      exampleEn: dict?.exampleEn || '',
      exampleZh: dict?.exampleZh || '',
      emoji: dict?.emoji || '✨',
    };
  });

  return {
    unitHint: parsed.unitHint?.trim() || undefined,
    words,
  };
}
