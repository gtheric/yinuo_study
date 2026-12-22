import { useMemo, useState } from 'react';
import {
  BarChart3,
  Camera,
  Cloud,
  FolderInput,
  ListPlus,
  Pencil,
  Play,
  PlusCircle,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  MasteryLevel,
  MemoryState,
  MistakeEntry,
  WordBook,
  WordItem,
} from '@shared/models';
import { db } from '@/lib/db';
import {
  buildFolderTree,
  collectTagStats,
  filterWordsAdvanced,
  getFolderBreadcrumbs,
  getFolderFullPath,
  getFolderSubtreeIds,
  normalizeTags,
  type WordSortBy,
} from '@/lib/folderTree';
import { formatNextReviewFriendly, MASTERY_META, type StudyDashboardStats } from '@/lib/fsrs';
import { FolderPicker } from '../FolderPicker';
import { FolderTreeNav } from '../FolderTreeNav';
import { MasteryBadge } from '../MasteryBadge';
import { BatchImportPanel } from './BatchImportPanel';
import { FolderModal } from './FolderModal';
import { OcrImportPanel } from './OcrImportPanel';
import { SettingsSyncPanel } from './SettingsSyncPanel';
import { SingleWordForm } from './SingleWordForm';
import { WordEditModal } from './WordEditModal';

type ParentTab = 'overview' | 'single' | 'batch' | 'ocr' | 'settings';

interface ParentDashboardProps {
  books: WordBook[];
  words: WordItem[];
  memoryMap: Map<string, MemoryState>;
  mistakes: MistakeEntry[];
  stats: StudyDashboardStats;
  settings: AppSettings;
  onTriggerSync: () => void;
  onPracticeWords: (title: string, targetWords: WordItem[]) => void;
}

export function ParentDashboard({
  books,
  words,
  memoryMap,
  mistakes,
  stats,
  settings,
  onTriggerSync,
  onPracticeWords,
}: ParentDashboardProps) {
  const [tab, setTab] = useState<ParentTab>('overview');

  // Folder & filter state
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [masteryFilter, setMasteryFilter] = useState<'all' | MasteryLevel>('all');
  const [onlyMistakes, setOnlyMistakes] = useState(false);
  const [sortBy, setSortBy] = useState<WordSortBy>('created_desc');

  // Modals
  const [folderModal, setFolderModal] = useState<{
    open: boolean;
    initialTab: 'single' | 'batch';
    defaultParentId: string | null;
    editingBook?: WordBook | null;
  } | null>(null);
  const [deletingBook, setDeletingBook] = useState<WordBook | null>(null);
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);

  // Bulk selection & organize
  const [selectedWordIds, setSelectedWordIds] = useState<Set<string>>(new Set());
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkMoveTarget, setBulkMoveTarget] = useState('');
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');

  const activeWords = useMemo(() => words.filter((w) => !w.deletedAt), [words]);
  const activeMistakes = useMemo(
    () => mistakes.filter((m) => m.status === 'active'),
    [mistakes],
  );
  const mistakeMap = useMemo(
    () => new Map(mistakes.map((m) => [m.wordId, m])),
    [mistakes],
  );

  const folderRoots = useMemo(() => buildFolderTree(books, words), [books, words]);
  const tagStats = useMemo(() => collectTagStats(words), [words]);
  const existingTagNames = useMemo(() => tagStats.map((t) => t.tag), [tagStats]);

  const breadcrumbs = useMemo(
    () => (selectedFolderId === 'all' ? [] : getFolderBreadcrumbs(books, selectedFolderId)),
    [books, selectedFolderId],
  );

  const visibleWords = useMemo(
    () =>
      filterWordsAdvanced(words, books, memoryMap, mistakeMap, {
        folderId: selectedFolderId,
        includeSubfolders,
        query,
        tags: selectedTags,
        mastery: masteryFilter,
        onlyMistakes,
        sortBy,
      }),
    [
      words,
      books,
      memoryMap,
      mistakeMap,
      selectedFolderId,
      includeSubfolders,
      query,
      selectedTags,
      masteryFilter,
      onlyMistakes,
      sortBy,
    ],
  );

  const toggleTagFilter = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const toggleSelectWord = (id: string) => {
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (visibleWords.length > 0 && visibleWords.every((w) => selectedWordIds.has(w.id))) {
      setSelectedWordIds(new Set());
    } else {
      setSelectedWordIds(new Set(visibleWords.map((w) => w.id)));
    }
  };

  const handleConfirmDeleteFolder = async (strategy: 'keep_words' | 'delete_all') => {
    if (!deletingBook) return;
    const nowIso = new Date().toISOString();
    const subtreeIds = getFolderSubtreeIds(books, deletingBook.id);

    await db.transaction('rw', [db.books, db.words], async () => {
      if (strategy === 'delete_all') {
        for (const b of books) {
          if (!b.deletedAt && subtreeIds.has(b.id)) {
            await db.books.put({ ...b, deletedAt: nowIso, updatedAt: nowIso });
          }
        }
        for (const w of activeWords) {
          if (subtreeIds.has(w.bookId)) {
            await db.words.put({ ...w, deletedAt: nowIso, updatedAt: nowIso });
          }
        }
      } else {
        // Safe mode: promote direct child folders to deletingBook.parentId, move words up to parentId (or a fallback root folder)
        const fallbackParentId = deletingBook.parentId ?? null;
        let moveWordsToId = fallbackParentId;
        if (!moveWordsToId) {
          const otherRoot = books.find((b) => !b.deletedAt && b.id !== deletingBook.id);
          if (otherRoot) {
            moveWordsToId = otherRoot.id;
          } else {
            const rescueId = `book-${Date.now()}-rescue`;
            await db.books.put({
              id: rescueId,
              parentId: null,
              title: '未归类单词',
              coverEmoji: '📂',
              color: 'amber',
              kind: 'custom',
              sortOrder: 0,
              createdAt: nowIso,
              updatedAt: nowIso,
              deletedAt: null,
            });
            moveWordsToId = rescueId;
          }
        }

        // Promote child folders up one level
        for (const b of books) {
          if (!b.deletedAt && b.parentId === deletingBook.id) {
            await db.books.put({ ...b, parentId: fallbackParentId, updatedAt: nowIso });
          }
        }
        // Move words directly inside deleted folder
        for (const w of activeWords) {
          if (w.bookId === deletingBook.id) {
            await db.words.put({ ...w, bookId: moveWordsToId, updatedAt: nowIso });
          }
        }
        await db.books.put({ ...deletingBook, deletedAt: nowIso, updatedAt: nowIso });
      }
    });

    if (selectedFolderId !== 'all' && subtreeIds.has(selectedFolderId)) {
      setSelectedFolderId(deletingBook.parentId || 'all');
    }
    setDeletingBook(null);
    onTriggerSync();
  };

  const handleBulkMove = async () => {
    if (!bulkMoveTarget || selectedWordIds.size === 0) return;
    const nowIso = new Date().toISOString();
    await db.transaction('rw', [db.words], async () => {
      for (const w of activeWords) {
        if (selectedWordIds.has(w.id)) {
          await db.words.put({ ...w, bookId: bulkMoveTarget, updatedAt: nowIso });
        }
      }
    });
    setSelectedWordIds(new Set());
    setBulkMoveOpen(false);
    onTriggerSync();
  };

  const handleBulkAddTags = async () => {
    const tagsToAdd = normalizeTags(bulkTagInput.split(/[,，、;\s]+/));
    if (tagsToAdd.length === 0 || selectedWordIds.size === 0) return;
    const nowIso = new Date().toISOString();
    await db.transaction('rw', [db.words], async () => {
      for (const w of activeWords) {
        if (selectedWordIds.has(w.id)) {
          await db.words.put({
            ...w,
            tags: normalizeTags([...(w.tags || []), ...tagsToAdd]),
            updatedAt: nowIso,
          });
        }
      }
    });
    setBulkTagInput('');
    setBulkTagOpen(false);
    setSelectedWordIds(new Set());
    onTriggerSync();
  };

  const handleBulkDeleteWords = async () => {
    if (selectedWordIds.size === 0) return;
    if (!window.confirm(`确定要删除选中的 ${selectedWordIds.size} 个单词吗？`)) return;
    const nowIso = new Date().toISOString();
    await db.transaction('rw', [db.words], async () => {
      for (const w of activeWords) {
        if (selectedWordIds.has(w.id)) {
          await db.words.put({ ...w, deletedAt: nowIso, updatedAt: nowIso });
        }
      }
    });
    setSelectedWordIds(new Set());
    onTriggerSync();
  };

  const handleDeleteSingleWord = async (word: WordItem) => {
    const nowIso = new Date().toISOString();
    await db.words.put({ ...word, deletedAt: nowIso, updatedAt: nowIso });
    onTriggerSync();
  };

  const maxDayCount = Math.max(1, ...stats.recentDays.map((d) => d.count));

  const tabs: Array<{ id: ParentTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: '目录与词库', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'single', label: '单个录入', icon: <PlusCircle className="h-4 w-4" /> },
    { id: 'batch', label: '批量导入', icon: <ListPlus className="h-4 w-4" /> },
    { id: 'ocr', label: '拍照 OCR', icon: <Camera className="h-4 w-4" /> },
    { id: 'settings', label: '设置与同步', icon: <Cloud className="h-4 w-4" /> },
  ];

  const defaultImportBookId = selectedFolderId === 'all' ? undefined : selectedFolderId;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-stone-800 sm:text-2xl">👨‍👩‍👧 家长工作台</h1>
          <p className="text-xs text-stone-500">
            多级文件夹分类（课本 Unit 1–6 / 课外补习班 / 日常积累）+ 跨目录标签检索 + 记忆进度管理
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl bg-amber-100/70 p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-extrabold transition sm:text-sm ${
              tab === t.id
                ? 'bg-white text-orange-600 shadow-sm'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          {/* Quick KPIs + 14-day compact bar */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="kid-card rounded-2xl p-4">
              <div className="text-xs font-bold text-stone-400">总单词数</div>
              <div className="mt-1 text-2xl font-black text-stone-800">{stats.totalWords}</div>
            </div>
            <div className="kid-card rounded-2xl p-4">
              <div className="text-xs font-bold text-stone-400">今日练习 / 正确率</div>
              <div className="mt-1 text-2xl font-black text-emerald-600">
                {stats.todayReviewedCount} 次{' '}
                <span className="text-sm font-bold text-stone-400">({stats.todayCorrectRate}%)</span>
              </div>
            </div>
            <div className="kid-card rounded-2xl p-4">
              <div className="text-xs font-bold text-stone-400">待消灭错题</div>
              <div className="mt-1 text-2xl font-black text-rose-500">{activeMistakes.length}</div>
            </div>
            <div className="kid-card rounded-2xl p-4">
              <div className="text-xs font-bold text-stone-400">熟练 + 永久掌握</div>
              <div className="mt-1 text-2xl font-black text-amber-600">
                {stats.masteryCounts.familiar + stats.masteryCounts.mastered}
              </div>
            </div>
          </div>

          {/* Split-Pane Folder Tree + Advanced Word Manager */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left Sidebar: Multi-level Folder Tree */}
            <aside className="kid-card rounded-3xl p-4 lg:col-span-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-sm font-black text-stone-800">🗂️ 词库分类目录</h2>
                <span className="text-[11px] text-stone-400">支持多级嵌套</span>
              </div>
              <FolderTreeNav
                roots={folderRoots}
                totalWordsCount={activeWords.length}
                selectedFolderId={selectedFolderId}
                onSelectFolder={(id) => {
                  setSelectedFolderId(id);
                  setSelectedWordIds(new Set());
                }}
                editable
                onCreateFolder={(parentId) =>
                  setFolderModal({ open: true, initialTab: 'single', defaultParentId: parentId })
                }
                onBatchCreateUnits={(parentId) =>
                  setFolderModal({ open: true, initialTab: 'batch', defaultParentId: parentId })
                }
                onEditFolder={(book) =>
                  setFolderModal({
                    open: true,
                    initialTab: 'single',
                    defaultParentId: book.parentId ?? null,
                    editingBook: book,
                  })
                }
                onDeleteFolder={(book) => setDeletingBook(book)}
              />
            </aside>

            {/* Right Pane: Breadcrumb + Filters + Bulk Actions + Word Table */}
            <section className="kid-card flex flex-col gap-3.5 rounded-3xl p-4 sm:p-5 lg:col-span-8">
              {/* Breadcrumb & Quick Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-3">
                <div className="flex flex-wrap items-center gap-1 text-xs font-extrabold text-stone-600">
                  <button
                    type="button"
                    onClick={() => setSelectedFolderId('all')}
                    className="rounded-lg px-1.5 py-0.5 hover:bg-amber-50 hover:text-orange-600"
                  >
                    📚 全部词库
                  </button>
                  {breadcrumbs.map((b) => (
                    <span key={b.id} className="inline-flex items-center gap-1">
                      <span className="text-stone-300">/</span>
                      <button
                        type="button"
                        onClick={() => setSelectedFolderId(b.id)}
                        className="rounded-lg px-1.5 py-0.5 hover:bg-amber-50 hover:text-orange-600"
                      >
                        {b.coverEmoji} {b.title}
                      </button>
                    </span>
                  ))}
                  <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">
                    {visibleWords.length} 词
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedFolderId !== 'all' && (
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-stone-50 px-2 py-1 text-[11px] font-bold text-stone-600">
                      <input
                        type="checkbox"
                        checked={includeSubfolders}
                        onChange={(e) => setIncludeSubfolders(e.target.checked)}
                        className="h-3.5 w-3.5 accent-orange-500"
                      />
                      含子目录
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('single')}
                    className="kid-btn inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-200"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    录词到此
                  </button>
                  {visibleWords.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const title =
                          breadcrumbs.length > 0
                            ? `${breadcrumbs[breadcrumbs.length - 1].title} 专项练`
                            : '筛选词单专项练';
                        onPracticeWords(title, visibleWords.slice(0, 25));
                      }}
                      className="kid-btn inline-flex items-center gap-1 rounded-xl bg-sky-500 px-2.5 py-1.5 text-xs font-extrabold text-white hover:bg-sky-600"
                    >
                      <Play className="h-3 w-3 fill-white" />
                      专项练习
                    </button>
                  )}
                </div>
              </div>

              {/* Search + Multi-criteria Filters */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="relative sm:col-span-5">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜单词 / 释义 / 标签 / 目录..."
                    className="w-full rounded-xl border-2 border-amber-100 bg-white py-2 pl-9 pr-3 text-xs font-semibold outline-none focus:border-amber-400"
                  />
                </div>
                <select
                  value={masteryFilter}
                  onChange={(e) => setMasteryFilter(e.target.value as 'all' | MasteryLevel)}
                  className="rounded-xl border-2 border-amber-100 bg-white px-2.5 py-2 text-xs font-bold text-stone-700 sm:col-span-3"
                >
                  <option value="all">全部熟练度</option>
                  {(['new', 'learning', 'young', 'familiar', 'mastered'] as const).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {MASTERY_META[lvl].emoji} {MASTERY_META[lvl].label}
                    </option>
                  ))}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as WordSortBy)}
                  className="rounded-xl border-2 border-amber-100 bg-white px-2.5 py-2 text-xs font-bold text-stone-700 sm:col-span-2"
                >
                  <option value="created_desc">最新录入</option>
                  <option value="alpha_asc">A-Z 排序</option>
                  <option value="due_asc">最早复习</option>
                  <option value="wrong_desc">错次最多</option>
                </select>
                <button
                  type="button"
                  onClick={() => setOnlyMistakes((v) => !v)}
                  className={`rounded-xl border-2 px-2.5 py-2 text-xs font-extrabold transition sm:col-span-2 ${
                    onlyMistakes
                      ? 'border-rose-400 bg-rose-50 text-rose-600'
                      : 'border-amber-100 bg-white text-stone-600 hover:bg-rose-50/40'
                  }`}
                >
                  👾 仅错题
                </button>
              </div>

              {/* Tag Filter Ribbon */}
              {tagStats.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-stone-400">
                    <Tag className="h-3 w-3" />
                    标签：
                  </span>
                  {tagStats.slice(0, 16).map(({ tag, count }) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTagFilter(tag)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                          active
                            ? 'bg-orange-500 text-white shadow-xs'
                            : 'bg-amber-50 text-stone-600 hover:bg-amber-100'
                        }`}
                      >
                        #{tag} ({count})
                      </button>
                    );
                  })}
                  {selectedTags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTags([])}
                      className="text-[11px] font-bold text-stone-400 hover:text-rose-500"
                    >
                      清空标签
                    </button>
                  )}
                </div>
              )}

              {/* Bulk Action Bar */}
              {selectedWordIds.size > 0 && (
                <div className="animate-pop space-y-2 rounded-2xl border-2 border-orange-200 bg-orange-50/80 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-orange-800">
                      已勾选 {selectedWordIds.size} 个单词
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setBulkMoveOpen((v) => !v);
                          setBulkTagOpen(false);
                          if (!bulkMoveTarget) {
                            setBulkMoveTarget(
                              books.find((b) => !b.deletedAt)?.id || '',
                            );
                          }
                        }}
                        className="kid-btn inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-extrabold text-sky-700 shadow-xs"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                        移动到目录
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkTagOpen((v) => !v);
                          setBulkMoveOpen(false);
                        }}
                        className="kid-btn inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-extrabold text-amber-800 shadow-xs"
                      >
                        <Tag className="h-3.5 w-3.5" />
                        批量打标签
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBulkDeleteWords()}
                        className="kid-btn inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-extrabold text-rose-600 shadow-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        批量删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedWordIds(new Set())}
                        className="rounded-xl px-2 py-1.5 text-xs font-bold text-stone-500"
                      >
                        取消勾选
                      </button>
                    </div>
                  </div>

                  {bulkMoveOpen && (
                    <div className="flex flex-wrap items-end gap-2 pt-1">
                      <div className="min-w-48 flex-1">
                        <FolderPicker
                          books={books}
                          words={words}
                          value={bulkMoveTarget}
                          onChange={setBulkMoveTarget}
                          showBreadcrumb={false}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleBulkMove()}
                        className="kid-btn rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-black text-white"
                      >
                        确认移动
                      </button>
                    </div>
                  )}

                  {bulkTagOpen && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={bulkTagInput}
                        onChange={(e) => setBulkTagInput(e.target.value)}
                        placeholder="输入一个或多个标签（空格或逗号分隔），如 听写重点 期中"
                        className="min-w-48 flex-1 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => void handleBulkAddTags()}
                        className="kid-btn rounded-xl bg-orange-500 px-4 py-2 text-xs font-black text-white"
                      >
                        确认打标签
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Word Table */}
              <div className="max-h-[460px] overflow-y-auto rounded-2xl border border-amber-100">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="sticky top-0 z-10 bg-amber-50/95 text-stone-500">
                    <tr>
                      <th className="w-9 px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={
                            visibleWords.length > 0 &&
                            visibleWords.every((w) => selectedWordIds.has(w.id))
                          }
                          onChange={toggleSelectAllVisible}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </th>
                      <th className="px-2 py-2.5">单词 / 归类</th>
                      <th className="px-2 py-2.5">释义</th>
                      <th className="px-2 py-2.5">记忆进度</th>
                      <th className="px-3 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-50 bg-white">
                    {visibleWords.map((w) => {
                      const mem = memoryMap.get(w.id);
                      const checked = selectedWordIds.has(w.id);
                      const folderPath = getFolderFullPath(books, w.bookId);
                      return (
                        <tr
                          key={w.id}
                          className={checked ? 'bg-orange-50/40' : 'hover:bg-amber-50/30'}
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectWord(w.id)}
                              className="h-4 w-4 accent-orange-500"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-1.5 font-extrabold text-stone-800">
                              <span>{w.emoji || '✨'}</span>
                              <span>{w.text}</span>
                              <span className="font-mono text-[11px] font-normal text-stone-400">
                                {w.phoneticUS || w.phoneticUK || ''}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-500">
                                {folderPath}
                              </span>
                              {(w.tags || []).map((t) => (
                                <span
                                  key={t}
                                  className="rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-orange-600"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-stone-700">{w.meaning}</td>
                          <td className="px-2 py-2.5">
                            <div className="flex flex-col items-start gap-0.5">
                              <MasteryBadge memory={mem} />
                              {mem && mem.reps > 0 && (
                                <span className="text-[10px] text-stone-400">
                                  {formatNextReviewFriendly(mem.dueAt)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setEditingWord(w)}
                              className="rounded-lg p-1.5 text-stone-400 hover:bg-sky-50 hover:text-sky-600"
                              title="编辑单词与归类"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSingleWord(w)}
                              className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                              title="删除单词"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {visibleWords.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-xs text-stone-400">
                          当前筛选条件下暂无单词，可切换左侧目录、清空筛选或点上方「录词到此」添加。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* 14-day Activity Bar Chart */}
          <div className="kid-card rounded-3xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black text-stone-700">📅 近 14 天打卡记录</h2>
              <span className="text-xs font-bold text-orange-500">
                已连续学习 {stats.streakDays} 天
              </span>
            </div>
            <div className="grid grid-cols-14 items-end gap-1.5 pt-2">
              {stats.recentDays.map((day) => {
                const heightPct =
                  day.count > 0 ? Math.max(16, Math.round((day.count / maxDayCount) * 100)) : 6;
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1">
                    <div className="flex h-16 w-full items-end justify-center">
                      <div
                        title={`${day.date}: ${day.count} 次`}
                        className={`w-full max-w-5 rounded-t-lg transition-all ${
                          day.count > 0
                            ? 'bg-gradient-to-t from-orange-400 to-amber-300'
                            : 'bg-stone-100'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-semibold text-stone-400">{day.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'single' && (
        <SingleWordForm
          books={books}
          existingWords={words}
          defaultBookId={defaultImportBookId}
          onSaved={onTriggerSync}
        />
      )}

      {tab === 'batch' && (
        <BatchImportPanel
          books={books}
          existingWords={words}
          defaultBookId={defaultImportBookId}
          onImported={onTriggerSync}
        />
      )}

      {tab === 'ocr' && (
        <OcrImportPanel
          books={books}
          existingWords={words}
          defaultBookId={defaultImportBookId}
          onImported={onTriggerSync}
        />
      )}

      {tab === 'settings' && <SettingsSyncPanel settings={settings} />}

      {/* Create / Edit / Batch Unit Folder Modal */}
      {folderModal?.open && (
        <FolderModal
          initialTab={folderModal.initialTab}
          editingBook={folderModal.editingBook}
          defaultParentId={folderModal.defaultParentId}
          books={books}
          words={words}
          onClose={() => setFolderModal(null)}
          onSaved={(id) => {
            if (id) setSelectedFolderId(id);
            onTriggerSync();
          }}
        />
      )}

      {/* Safe Folder Delete Dialog */}
      {deletingBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="kid-card animate-pop w-full max-w-md space-y-4 rounded-3xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-stone-800">
                删除目录「{deletingBook.title}」
              </h3>
              <button
                type="button"
                onClick={() => setDeletingBook(null)}
                className="rounded-xl p-1 text-stone-400 hover:bg-amber-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-stone-600">
              为防止误删已录好的单词，请选择删除方式：
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleConfirmDeleteFolder('keep_words')}
                className="kid-btn w-full rounded-2xl border-2 border-amber-200 bg-amber-50 px-4 py-3 text-left text-xs font-extrabold text-amber-900 hover:bg-amber-100"
              >
                🛡️ 仅删除此目录（子目录和单词自动保留并上移）
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteFolder('delete_all')}
                className="kid-btn w-full rounded-2xl border-2 border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs font-extrabold text-rose-700 hover:bg-rose-100"
              >
                🗑️ 连同所有子目录和里面的单词一并删除
              </button>
              <button
                type="button"
                onClick={() => setDeletingBook(null)}
                className="w-full rounded-2xl py-2.5 text-xs font-bold text-stone-400 hover:text-stone-600"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Word Edit Modal */}
      {editingWord && (
        <WordEditModal
          word={editingWord}
          books={books}
          allWords={words}
          existingTags={existingTagNames}
          onClose={() => setEditingWord(null)}
          onSaved={onTriggerSync}
        />
      )}
    </div>
  );
}
