import { useMemo, useState } from 'react';
import { ArrowLeft, Play, Search, Star, Tag } from 'lucide-react';
import type {
  Accent,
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
} from '@/lib/folderTree';
import { formatNextReviewFriendly, MASTERY_META } from '@/lib/fsrs';
import { toggleManualMistakeStar } from '@/lib/mistakes';
import { AudioButton } from './AudioButton';
import { FolderTreeNav } from './FolderTreeNav';
import { MasteryBadge } from './MasteryBadge';

interface WordLibraryProps {
  books: WordBook[];
  words: WordItem[];
  memoryMap: Map<string, MemoryState>;
  mistakeMap: Map<string, MistakeEntry>;
  settings: AppSettings;
  initialFolderId?: string;
  onBack: () => void;
  onPracticeWords: (title: string, targetWords: WordItem[]) => void;
  onAccentChange: (accent: Accent) => void;
}

export function WordLibrary({
  books,
  words,
  memoryMap,
  mistakeMap,
  settings,
  initialFolderId = 'all',
  onBack,
  onPracticeWords,
  onAccentChange,
}: WordLibraryProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>(initialFolderId);
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [masteryFilter, setMasteryFilter] = useState<'all' | MasteryLevel>('all');
  const [onlyMistakes, setOnlyMistakes] = useState(false);

  const activeWords = useMemo(() => words.filter((w) => !w.deletedAt), [words]);
  const folderRoots = useMemo(() => buildFolderTree(books, words), [books, words]);
  const tagStats = useMemo(() => collectTagStats(words), [words]);
  const breadcrumbs = useMemo(
    () => (selectedFolderId === 'all' ? [] : getFolderBreadcrumbs(books, selectedFolderId)),
    [books, selectedFolderId],
  );

  const filteredWords = useMemo(
    () =>
      filterWordsAdvanced(words, books, memoryMap, mistakeMap, {
        folderId: selectedFolderId,
        includeSubfolders: true,
        query,
        tags: selectedTags,
        mastery: masteryFilter,
        onlyMistakes,
      }),
    [words, books, memoryMap, mistakeMap, selectedFolderId, query, selectedTags, masteryFilter, onlyMistakes],
  );

  const currentPracticeTitle =
    breadcrumbs.length > 0
      ? `${breadcrumbs[breadcrumbs.length - 1].title} 练习`
      : selectedTags.length > 0
        ? `#${selectedTags[0]} 专项练`
        : '全部单词自由练';

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleStar = async (wordId: string) => {
    const existing = await db.mistakes.get(wordId);
    const updated = toggleManualMistakeStar(existing, wordId);
    await db.mistakes.put(updated);
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="kid-btn flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-amber-100 bg-white text-stone-600"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl font-black text-stone-800">🌈 单词宝库</h1>
            <p className="text-xs text-stone-500">
              按课本单元、补习班或标签查找单词，点开就能听发音和专项刷题
            </p>
          </div>
        </div>

        {filteredWords.length > 0 && (
          <button
            type="button"
            onClick={() => onPracticeWords(currentPracticeTitle, filteredWords.slice(0, 20))}
            className="kid-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-500 px-5 py-3 text-sm font-black text-white shadow-[0_4px_0_rgba(2,132,199,0.28)]"
          >
            <Play className="h-4 w-4 fill-white" />
            练习当前词单 ({Math.min(20, filteredWords.length)})
          </button>
        )}
      </div>

      {/* Split Layout: Folder Tree + Word Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Folder Tree */}
        <aside className="kid-card rounded-3xl p-4 lg:col-span-4">
          <h2 className="mb-2.5 text-sm font-black text-stone-700">📂 按分类浏览</h2>
          <FolderTreeNav
            roots={folderRoots}
            totalWordsCount={activeWords.length}
            selectedFolderId={selectedFolderId}
            onSelectFolder={setSelectedFolderId}
          />
        </aside>

        {/* Right: Filters + Cards */}
        <section className="flex flex-col gap-3.5 lg:col-span-8">
          {/* Breadcrumb + Search + Filters */}
          <div className="kid-card space-y-3 rounded-3xl p-4">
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
                共 {filteredWords.length} 个词
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="relative sm:col-span-6">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索英文、中文、标签或单元..."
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
              <button
                type="button"
                onClick={() => setOnlyMistakes((v) => !v)}
                className={`rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition sm:col-span-3 ${
                  onlyMistakes
                    ? 'border-rose-400 bg-rose-50 text-rose-600'
                    : 'border-amber-100 bg-white text-stone-600'
                }`}
              >
                👾 仅看错题
              </button>
            </div>

            {tagStats.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-stone-400">
                  <Tag className="h-3 w-3" />
                  标签：
                </span>
                {tagStats.slice(0, 14).map(({ tag, count }) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                        active
                          ? 'bg-orange-500 text-white'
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
                    清空
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Word Cards Grid */}
          {filteredWords.length === 0 ? (
            <div className="kid-card rounded-3xl p-10 text-center text-sm text-stone-500">
              当前分类或筛选条件下还没有单词哦～
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {filteredWords.map((word) => {
                const mem = memoryMap.get(word.id);
                const mistake = mistakeMap.get(word.id);
                const isActiveMistake = mistake?.status === 'active';
                const folderPath = getFolderFullPath(books, word.bookId);
                return (
                  <div key={word.id} className="kid-card flex flex-col justify-between rounded-3xl p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-3xl">
                          {word.emoji || '✨'}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xl font-black text-stone-800">{word.text}</span>
                            {word.pos && (
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-bold text-stone-500">
                                {word.pos}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-sm font-bold text-stone-600">{word.meaning}</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleStar(word.id)}
                        className={`rounded-full p-1.5 transition ${
                          isActiveMistake
                            ? 'bg-rose-50 text-amber-500'
                            : 'text-stone-300 hover:text-amber-400'
                        }`}
                        title={isActiveMistake ? '已在错题/重点本中' : '加入重点错题本'}
                      >
                        <Star className={`h-4 w-4 ${isActiveMistake ? 'fill-amber-400' : ''}`} />
                      </button>
                    </div>

                    {/* Folder Path + Tags */}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-500">
                        📁 {folderPath}
                      </span>
                      {(word.tags || []).map((t) => (
                        <span
                          key={t}
                          className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-600"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>

                    {word.exampleEn && (
                      <div className="mt-2 rounded-xl bg-amber-50/50 px-3 py-2 text-xs text-stone-600">
                        <div className="font-semibold">{word.exampleEn}</div>
                        {word.exampleZh && <div className="text-stone-400">{word.exampleZh}</div>}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-amber-100/80 pt-2.5">
                      <AudioButton
                        word={word.text}
                        phoneticUS={word.phoneticUS}
                        phoneticUK={word.phoneticUK}
                        accent={settings.defaultAccent}
                        onAccentChange={onAccentChange}
                        size="sm"
                      />
                      <div className="flex items-center gap-2">
                        <MasteryBadge memory={mem} />
                        {mem && mem.reps > 0 && (
                          <span className="text-[11px] text-stone-400">
                            {formatNextReviewFriendly(mem.dueAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
