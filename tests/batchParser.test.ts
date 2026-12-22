import { describe, expect, it } from 'vitest';
import { exportWordsToCsv, parseBatchText } from '@/lib/batchParser';

describe('Batch text & CSV parser', () => {
  it('parses unit headers, numbered lines, IPA, multi-word phrases, and deduplicates', () => {
    const raw = `
Unit 2 My Schoolbag
1. ruler /ˈruː.lɚ/ 尺子
2) pencil - 铅笔
3、ice cream 冰淇淋
apple, 苹果, I eat an apple.
APPLE 重复的苹果
banana\t香蕉
`;

    const res = parseBatchText(raw);
    expect(res.unitHint).toBe('Unit 2 My Schoolbag');
    expect(res.items).toHaveLength(5);
    expect(res.skippedCount).toBe(1);
    expect(res.items[0]).toMatchObject({ text: 'ruler', meaning: '尺子', phonetic: '/ˈruː.lɚ/' });
    expect(res.items[1]).toMatchObject({ text: 'pencil', meaning: '铅笔' });
    expect(res.items[2]).toMatchObject({ text: 'ice cream', meaning: '冰淇淋' });
    expect(res.items[3]).toMatchObject({ text: 'apple', meaning: '苹果', exampleEn: 'I eat an apple.' });
    expect(res.items[4]).toMatchObject({ text: 'banana', meaning: '香蕉' });
  });

  it('exports valid UTF-8 BOM CSV with escaped quotes and commas', () => {
    const csv = exportWordsToCsv(
      [{ id: 'b1', title: 'Unit 1', coverEmoji: '📘', sortOrder: 0, createdAt: '', updatedAt: '' }],
      [
        {
          id: 'w1',
          bookId: 'b1',
          text: 'apple',
          phoneticUS: '/ˈæp.əl/',
          phoneticUK: '/ˈæp.əl/',
          meaning: '苹果, 红苹果',
          exampleEn: 'He said "apple".',
          createdAt: '',
          updatedAt: '',
        },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"苹果, 红苹果"');
    expect(csv).toContain('"He said ""apple""."');
  });
});
