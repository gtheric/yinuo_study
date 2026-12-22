import { describe, expect, it } from 'vitest';
import type { MemoryState, MistakeEntry, WordBook, WordItem } from '@shared/models';
import {
  buildFolderTree,
  canMoveFolder,
  collectTagStats,
  filterWordsAdvanced,
  flattenFolderTree,
  generateBatchUnitBooks,
  getFolderFullPath,
  normalizeTags,
} from '@/lib/folderTree';

function makeBook(
  id: string,
  title: string,
  parentId: string | null = null,
  sortOrder = 0,
): WordBook {
  const ts = '2026-06-01T00:00:00Z';
  return {
    id,
    parentId,
    title,
    coverEmoji: '📘',
    sortOrder,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  };
}

function makeWord(
  id: string,
  bookId: string,
  text: string,
  meaning: string,
  tags: string[] = [],
): WordItem {
  const ts = '2026-06-01T00:00:00Z';
  return {
    id,
    bookId,
    text,
    phoneticUS: '',
    phoneticUK: '',
    meaning,
    tags,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  };
}

describe('Hierarchical folders & tag engine', () => {
  it('builds nested tree with recursive word counts and full paths', () => {
    const books = [
      makeBook('root-tb', '校内课本', null, 0),
      makeBook('g3', '三年级上', 'root-tb', 0),
      makeBook('u1', 'Unit 1', 'g3', 0),
      makeBook('u2', 'Unit 2', 'g3', 1),
      makeBook('root-tu', '课外补习班', null, 1),
    ];
    const words = [
      makeWord('w1', 'u1', 'ruler', '尺子', ['文具', '听写重点']),
      makeWord('w2', 'u1', 'pencil', '铅笔', ['文具']),
      makeWord('w3', 'u2', 'red', '红色', ['颜色']),
      makeWord('w4', 'root-tu', 'whale', '鲸鱼', ['动物', '听写重点']),
    ];

    const roots = buildFolderTree(books, words);
    expect(roots).toHaveLength(2);
    expect(roots[0].book.title).toBe('校内课本');
    expect(roots[0].totalWordCount).toBe(3);
    expect(roots[0].children[0].totalWordCount).toBe(3);
    expect(roots[0].children[0].children[0].directWordCount).toBe(2);

    expect(getFolderFullPath(books, 'u2')).toBe('校内课本 / 三年级上 / Unit 2');
    expect(flattenFolderTree(roots).map((n) => n.book.id)).toEqual([
      'root-tb',
      'g3',
      'u1',
      'u2',
      'root-tu',
    ]);
  });

  it('prevents circular folder moves safely', () => {
    const books = [
      makeBook('a', 'A', null),
      makeBook('b', 'B', 'a'),
      makeBook('c', 'C', 'b'),
      makeBook('d', 'D', null),
    ];

    expect(canMoveFolder(books, 'a', 'a')).toBe(false);
    expect(canMoveFolder(books, 'a', 'b')).toBe(false);
    expect(canMoveFolder(books, 'a', 'c')).toBe(false);
    expect(canMoveFolder(books, 'a', 'd')).toBe(true);
    expect(canMoveFolder(books, 'c', null)).toBe(true);
  });

  it('batch generates Unit 1-6 and skips existing titles', () => {
    const existing = [
      makeBook('g2', '二年级上', null, 0),
      makeBook('u1', 'Unit 1', 'g2', 0),
      makeBook('u3', 'unit 3', 'g2', 1),
    ];

    const generated = generateBatchUnitBooks({
      parentId: 'g2',
      prefix: 'Unit',
      start: 1,
      end: 6,
      existingBooks: existing,
      now: new Date('2026-06-01T00:00:00Z'),
    });

    expect(generated.map((b) => b.title)).toEqual(['Unit 2', 'Unit 4', 'Unit 5', 'Unit 6']);
    expect(generated.every((b) => b.parentId === 'g2')).toBe(true);
  });

  it('filters across folder subtrees, tags, search path, mastery, and mistakes', () => {
    const books = [
      makeBook('tb', '校内课本', null),
      makeBook('u1', 'Unit 1', 'tb'),
      makeBook('tu', '补习班', null),
    ];
    const words = [
      makeWord('w1', 'u1', 'apple', '苹果', ['水果', '听写重点']),
      makeWord('w2', 'u1', 'pencil', '铅笔', ['文具']),
      makeWord('w3', 'tu', 'elephant', '大象', ['动物', '听写重点']),
    ];
    const memMap = new Map<string, MemoryState>();
    const mistakeMap = new Map<string, MistakeEntry>([
      [
        'w3',
        {
          wordId: 'w3',
          status: 'active',
          wrongCount: 2,
          consecutiveCorrect: 0,
          lastErrorType: 'listen',
          isManualStar: false,
          lastWrongAt: '2026-06-01T00:00:00Z',
          updatedAt: '2026-06-01T00:00:00Z',
        },
      ],
    ]);

    // Subtree filter includes Unit 1 under 校内课本
    const tbWords = filterWordsAdvanced(words, books, memMap, mistakeMap, {
      folderId: 'tb',
      includeSubfolders: true,
    });
    expect(tbWords.map((w) => w.id).sort()).toEqual(['w1', 'w2']);

    // Exact folder filter excludes Unit 1
    const tbDirect = filterWordsAdvanced(words, books, memMap, mistakeMap, {
      folderId: 'tb',
      includeSubfolders: false,
    });
    expect(tbDirect).toHaveLength(0);

    // Cross-folder tag filter
    const keyWords = filterWordsAdvanced(words, books, memMap, mistakeMap, {
      folderId: 'all',
      tags: ['听写重点'],
    });
    expect(keyWords.map((w) => w.id).sort()).toEqual(['w1', 'w3']);

    // Search matches folder name + mistakes filter
    const onlyMistakeInTutoring = filterWordsAdvanced(words, books, memMap, mistakeMap, {
      folderId: 'all',
      query: '补习班',
      onlyMistakes: true,
    });
    expect(onlyMistakeInTutoring.map((w) => w.id)).toEqual(['w3']);

    expect(normalizeTags(['#听写重点', ' 听写重点 ', '动物', ''])).toEqual(['听写重点', '动物']);
    expect(collectTagStats(words)[0]).toEqual({ tag: '听写重点', count: 2 });
  });
});
