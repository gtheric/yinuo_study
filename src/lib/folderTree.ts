import type {
  FolderColor,
  FolderKind,
  MasteryLevel,
  MemoryState,
  MistakeEntry,
  WordBook,
  WordItem,
} from '@shared/models';
import { getMasteryLevel } from './fsrs';

export interface FolderNode {
  book: WordBook;
  depth: number;
  pathTitles: string[];
  fullPath: string;
  directWordCount: number;
  totalWordCount: number;
  children: FolderNode[];
}

export const FOLDER_KIND_META: Record<
  FolderKind,
  { label: string; defaultEmoji: string; defaultColor: FolderColor; hint: string }
> = {
  textbook: {
    label: '校内课本',
    defaultEmoji: '🏫',
    defaultColor: 'orange',
    hint: '适合按学期/册次分类，如「三年级上册 PEP」',
  },
  unit: {
    label: '课本单元',
    defaultEmoji: '📘',
    defaultColor: 'sky',
    hint: '适合具体单元，如「Unit 1」「Module 2」',
  },
  tutoring: {
    label: '课外补习班',
    defaultEmoji: '🎒',
    defaultColor: 'purple',
    hint: '适合机构课程、周次或班次单词',
  },
  daily: {
    label: '日常积累',
    defaultEmoji: '🌟',
    defaultColor: 'emerald',
    hint: '适合绘本阅读、动画、生活高频词',
  },
  custom: {
    label: '自定义分类',
    defaultEmoji: '📂',
    defaultColor: 'amber',
    hint: '任意自定义专题，如「期中复习」「动物专题」',
  },
};

export const FOLDER_COLOR_CLASSES: Record<
  FolderColor,
  { badge: string; softBg: string; border: string; activeBg: string; text: string }
> = {
  orange: {
    badge: 'bg-orange-100 text-orange-700',
    softBg: 'bg-orange-50/70',
    border: 'border-orange-200',
    activeBg: 'bg-orange-500 text-white',
    text: 'text-orange-600',
  },
  sky: {
    badge: 'bg-sky-100 text-sky-700',
    softBg: 'bg-sky-50/70',
    border: 'border-sky-200',
    activeBg: 'bg-sky-500 text-white',
    text: 'text-sky-600',
  },
  emerald: {
    badge: 'bg-emerald-100 text-emerald-700',
    softBg: 'bg-emerald-50/70',
    border: 'border-emerald-200',
    activeBg: 'bg-emerald-500 text-white',
    text: 'text-emerald-600',
  },
  purple: {
    badge: 'bg-purple-100 text-purple-700',
    softBg: 'bg-purple-50/70',
    border: 'border-purple-200',
    activeBg: 'bg-purple-500 text-white',
    text: 'text-purple-600',
  },
  rose: {
    badge: 'bg-rose-100 text-rose-700',
    softBg: 'bg-rose-50/70',
    border: 'border-rose-200',
    activeBg: 'bg-rose-500 text-white',
    text: 'text-rose-600',
  },
  amber: {
    badge: 'bg-amber-100 text-amber-800',
    softBg: 'bg-amber-50/70',
    border: 'border-amber-200',
    activeBg: 'bg-amber-500 text-white',
    text: 'text-amber-700',
  },
};

export const RECOMMENDED_TAGS = [
  '听写重点',
  '必背',
  '易混词',
  '期末复习',
  '动物',
  '水果食物',
  '校园文具',
  '自然天气',
  '绘本生词',
  '自然拼读',
];

export function buildFolderTree(books: WordBook[], words: WordItem[]): FolderNode[] {
  const activeBooks = books.filter((b) => !b.deletedAt);
  const bookById = new Map(activeBooks.map((b) => [b.id, b]));

  const directCountMap = new Map<string, number>();
  for (const w of words) {
    if (w.deletedAt) continue;
    directCountMap.set(w.bookId, (directCountMap.get(w.bookId) || 0) + 1);
  }

  const childrenMap = new Map<string | null, WordBook[]>();
  for (const b of activeBooks) {
    const parentId = b.parentId && bookById.has(b.parentId) && b.parentId !== b.id ? b.parentId : null;
    const list = childrenMap.get(parentId) || [];
    list.push(b);
    childrenMap.set(parentId, list);
  }

  for (const list of childrenMap.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  }

  const visited = new Set<string>();

  function buildNode(book: WordBook, depth: number, ancestorTitles: string[]): FolderNode {
    visited.add(book.id);
    const pathTitles = [...ancestorTitles, book.title];
    const rawChildren = (childrenMap.get(book.id) || []).filter((c) => !visited.has(c.id));
    const children = rawChildren.map((child) => buildNode(child, depth + 1, pathTitles));
    const directWordCount = directCountMap.get(book.id) || 0;
    const totalWordCount =
      directWordCount + children.reduce((sum, child) => sum + child.totalWordCount, 0);

    return {
      book,
      depth,
      pathTitles,
      fullPath: pathTitles.join(' / '),
      directWordCount,
      totalWordCount,
      children,
    };
  }

  const roots = (childrenMap.get(null) || []).map((b) => buildNode(b, 0, []));

  // Safeguard: if any books formed a disconnected cycle, attach them as roots so no data is hidden
  for (const b of activeBooks) {
    if (!visited.has(b.id)) {
      roots.push(buildNode(b, 0, []));
    }
  }

  return roots;
}

export function flattenFolderTree(roots: FolderNode[]): FolderNode[] {
  const out: FolderNode[] = [];
  function walk(nodes: FolderNode[]) {
    for (const n of nodes) {
      out.push(n);
      walk(n.children);
    }
  }
  walk(roots);
  return out;
}

export function getFolderSubtreeIds(books: WordBook[], folderId: string): Set<string> {
  const activeBooks = books.filter((b) => !b.deletedAt);
  const childrenByParent = new Map<string, string[]>();
  for (const b of activeBooks) {
    if (!b.parentId) continue;
    const list = childrenByParent.get(b.parentId) || [];
    list.push(b.id);
    childrenByParent.set(b.parentId, list);
  }

  const result = new Set<string>();
  const stack = [folderId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const childId of childrenByParent.get(id) || []) {
      stack.push(childId);
    }
  }
  return result;
}

export function getFolderBreadcrumbs(books: WordBook[], folderId: string): WordBook[] {
  const activeMap = new Map(books.filter((b) => !b.deletedAt).map((b) => [b.id, b]));
  const chain: WordBook[] = [];
  const seen = new Set<string>();
  let curr = activeMap.get(folderId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    chain.unshift(curr);
    curr = curr.parentId ? activeMap.get(curr.parentId) : undefined;
  }
  return chain;
}

export function getFolderFullPath(books: WordBook[], folderId: string): string {
  const crumbs = getFolderBreadcrumbs(books, folderId);
  return crumbs.map((b) => b.title).join(' / ') || '未归类';
}

export function canMoveFolder(
  books: WordBook[],
  folderId: string,
  targetParentId: string | null,
): boolean {
  if (!targetParentId) return true;
  if (folderId === targetParentId) return false;
  const subtree = getFolderSubtreeIds(books, folderId);
  return !subtree.has(targetParentId);
}

export interface BatchUnitParams {
  parentId: string | null;
  prefix: string; // e.g. "Unit", "Lesson", "Week"
  start: number;
  end: number;
  coverEmoji?: string;
  color?: FolderColor;
  existingBooks: WordBook[];
  now?: Date;
}

export function generateBatchUnitBooks(params: BatchUnitParams): WordBook[] {
  const now = params.now ?? new Date();
  const start = Math.max(1, Math.min(params.start, params.end));
  const end = Math.min(start + 30, Math.max(params.start, params.end));
  const prefix = params.prefix.trim() || 'Unit';

  const siblings = params.existingBooks.filter(
    (b) => !b.deletedAt && (b.parentId ?? null) === params.parentId,
  );
  const existingTitles = new Set(siblings.map((b) => b.title.trim().toLowerCase()));
  let nextOrder = siblings.reduce((max, b) => Math.max(max, b.sortOrder), -1) + 1;

  const created: WordBook[] = [];
  for (let i = start; i <= end; i++) {
    const title = prefix.endsWith('第') ? `${prefix}${i}单元` : `${prefix} ${i}`;
    if (existingTitles.has(title.toLowerCase())) continue;
    const ts = new Date(now.getTime() + created.length * 10).toISOString();
    created.push({
      id: `book-${now.getTime()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      parentId: params.parentId,
      title,
      coverEmoji: params.coverEmoji || '📘',
      color: params.color || 'sky',
      kind: 'unit',
      sortOrder: nextOrder++,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
  }
  return created;
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().replace(/^#+/, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function collectTagStats(words: WordItem[]): Array<{ tag: string; count: number }> {
  const map = new Map<string, number>();
  for (const w of words) {
    if (w.deletedAt) continue;
    for (const tag of w.tags || []) {
      const t = tag.trim();
      if (!t) continue;
      map.set(t, (map.get(t) || 0) + 1);
    }
  }
  return Array.from(map.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

export type WordSortBy = 'created_desc' | 'alpha_asc' | 'due_asc' | 'wrong_desc';

export interface WordFilterCriteria {
  folderId: string; // 'all' or specific bookId
  includeSubfolders?: boolean;
  query?: string;
  tags?: string[];
  mastery?: 'all' | MasteryLevel;
  onlyMistakes?: boolean;
  sortBy?: WordSortBy;
}

export function filterWordsAdvanced(
  words: WordItem[],
  books: WordBook[],
  memoryMap: Map<string, MemoryState>,
  mistakeMap: Map<string, MistakeEntry>,
  criteria: WordFilterCriteria,
): WordItem[] {
  const includeSubfolders = criteria.includeSubfolders ?? true;
  const allowedBookIds =
    criteria.folderId === 'all'
      ? null
      : includeSubfolders
        ? getFolderSubtreeIds(books, criteria.folderId)
        : new Set([criteria.folderId]);

  const pathCache = new Map<string, string>();
  const getPath = (bookId: string) => {
    let p = pathCache.get(bookId);
    if (p === undefined) {
      p = getFolderFullPath(books, bookId).toLowerCase();
      pathCache.set(bookId, p);
    }
    return p;
  };

  const q = (criteria.query || '').trim().toLowerCase();
  const requiredTags = (criteria.tags || []).map((t) => t.toLowerCase());

  const filtered = words.filter((w) => {
    if (w.deletedAt) return false;
    if (allowedBookIds && !allowedBookIds.has(w.bookId)) return false;

    if (criteria.onlyMistakes) {
      const m = mistakeMap.get(w.id);
      if (!m || m.status !== 'active') return false;
    }

    if (criteria.mastery && criteria.mastery !== 'all') {
      if (getMasteryLevel(memoryMap.get(w.id)) !== criteria.mastery) return false;
    }

    if (requiredTags.length > 0) {
      const wordTags = new Set((w.tags || []).map((t) => t.toLowerCase()));
      for (const req of requiredTags) {
        if (!wordTags.has(req)) return false;
      }
    }

    if (q) {
      const haystack = [
        w.text,
        w.meaning,
        w.phoneticUS,
        w.phoneticUK,
        w.notes || '',
        ...(w.tags || []),
        getPath(w.bookId),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sortBy = criteria.sortBy || 'created_desc';
  return filtered.sort((a, b) => {
    if (sortBy === 'alpha_asc') {
      return a.text.localeCompare(b.text, 'en', { sensitivity: 'base' });
    }
    if (sortBy === 'due_asc') {
      const dueA = memoryMap.get(a.id)?.dueAt || '9999-12-31';
      const dueB = memoryMap.get(b.id)?.dueAt || '9999-12-31';
      return dueA.localeCompare(dueB);
    }
    if (sortBy === 'wrong_desc') {
      const wA = mistakeMap.get(a.id)?.wrongCount || 0;
      const wB = mistakeMap.get(b.id)?.wrongCount || 0;
      return wB - wA || a.text.localeCompare(b.text);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}
