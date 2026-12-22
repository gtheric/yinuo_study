import { BookOpen, Flame, Play, Sparkles, Star } from 'lucide-react';
import type { AppSettings, StudyMode } from '@shared/models';
import { FOLDER_COLOR_CLASSES, type FolderNode } from '@/lib/folderTree';
import { MASTERY_META, type DailyQueueResult, type StudyDashboardStats } from '@/lib/fsrs';
import { unlockAudio } from '@/lib/audioPlayer';

export type SessionModeChoice = 'mixed' | StudyMode;

interface KidHomeProps {
  settings: AppSettings;
  dailyQueue: DailyQueueResult;
  stats: StudyDashboardStats;
  folderRoots: FolderNode[];
  activeMistakeCount: number;
  selectedMode: SessionModeChoice;
  onSelectMode: (mode: SessionModeChoice) => void;
  onStartDaily: () => void;
  onStartExtraPractice: () => void;
  onOpenMistakes: () => void;
  onOpenLibrary: (folderId?: string) => void;
}

const MODE_OPTIONS: Array<{ id: SessionModeChoice; emoji: string; label: string }> = [
  { id: 'mixed', emoji: '🎲', label: '智能混合' },
  { id: 'listen_choice', emoji: '🎧', label: '听音选义' },
  { id: 'word_choice', emoji: '👀', label: '看词选义' },
  { id: 'flashcard', emoji: '🃏', label: '趣味闪卡' },
  { id: 'letter_tiles', emoji: '🧩', label: '字母积木' },
];

export function KidHome({
  settings,
  dailyQueue,
  stats,
  folderRoots,
  activeMistakeCount,
  selectedMode,
  onSelectMode,
  onStartDaily,
  onStartExtraPractice,
  onOpenMistakes,
  onOpenLibrary,
}: KidHomeProps) {
  const missionTotal = dailyQueue.queue.length;
  const allDoneToday = missionTotal === 0 && stats.totalWords > 0;
  const totalNonZero = Math.max(1, stats.totalWords);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      {/* Greeting + Streak & Stars */}
      <div className="kid-card relative overflow-hidden rounded-3xl p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-amber-200/40 blur-2xl" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="animate-float flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-200 to-blue-300 text-4xl shadow-inner">
              🐳
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-stone-800 sm:text-2xl">
                Hi，{settings.childName}！
              </h1>
              <p className="mt-0.5 text-sm text-stone-500">
                {allDoneToday
                  ? '今天的小任务已经通关啦，你真棒！'
                  : '小鲸鱼陪你一起轻松记单词吧～'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-2xl bg-orange-50 px-3.5 py-2 text-sm font-extrabold text-orange-600">
              <Flame className="h-4 w-4 fill-orange-500 text-orange-500" />
              <span>{stats.streakDays} 天连胜</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-2xl bg-yellow-50 px-3.5 py-2 text-sm font-extrabold text-amber-700">
              <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
              <span>{stats.totalStars} 颗星</span>
            </div>
          </div>
        </div>
      </div>

      {/* Hero Today's Mission Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-orange-400 via-amber-400 to-yellow-400 p-6 text-white shadow-[0_8px_0_rgba(234,88,12,0.22)]">
        <div className="pointer-events-none absolute -bottom-10 -right-6 text-[120px] opacity-15">
          ✨
        </div>
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/25 px-3 py-1 text-xs font-bold backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5" />
              科学记忆曲线 · 今日小任务
            </span>
            <span className="text-xs font-bold text-white/90">
              今日已练 {stats.todayReviewedCount} 次
            </span>
          </div>

          {stats.totalWords === 0 ? (
            <div>
              <h2 className="text-2xl font-extrabold">词库还是空的哦</h2>
              <p className="mt-1 text-sm text-white/90">
                请爸爸妈妈点击右上角「家长工作台」录入第一批单词吧！
              </p>
            </div>
          ) : allDoneToday ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-2xl font-extrabold">🎉 今天任务全部完成啦！</h2>
                <p className="mt-1 text-sm text-white/95">
                  大脑正在悄悄记住这些单词，明天再来继续浇水哦～
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  onStartExtraPractice();
                }}
                className="kid-btn inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-base font-extrabold text-orange-600 shadow-md hover:bg-amber-50"
              >
                <Play className="h-5 w-5 fill-orange-500" />
                再玩一轮巩固
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-3xl font-black tracking-tight">
                  准备挑战 {missionTotal} 个单词
                </h2>
                <div className="mt-2 flex flex-wrap gap-2 text-sm font-bold">
                  <span className="rounded-xl bg-white/25 px-3 py-1">
                    🌱 新朋友 {dailyQueue.newWords.length} 个
                  </span>
                  <span className="rounded-xl bg-white/25 px-3 py-1">
                    🔄 温故复习 {dailyQueue.dueReviewWords.length} 个
                  </span>
                  {dailyQueue.totalDueBacklog > dailyQueue.dueReviewWords.length && (
                    <span className="rounded-xl bg-white/20 px-3 py-1 text-xs">
                      已自动限流护眼，剩余平滑分摊到明天
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  onStartDaily();
                }}
                className="kid-btn inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-7 py-4 text-lg font-black text-orange-600 shadow-[0_5px_0_rgba(180,83,9,0.2)] hover:bg-amber-50"
              >
                <Play className="h-5 w-5 fill-orange-500" />
                开始小冒险
              </button>
            </div>
          )}

          {/* Mode Selector Pills */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="mr-1 text-xs font-bold text-white/90">玩法：</span>
            {MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectMode(opt.id)}
                className={`kid-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition ${
                  selectedMode === opt.id
                    ? 'bg-white text-orange-600 shadow-sm'
                    : 'bg-white/20 text-white hover:bg-white/30'
                }`}
              >
                <span>{opt.emoji}</span>
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Two Secondary Action Cards: Mistake Monsters + Word Library */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            unlockAudio();
            onOpenMistakes();
          }}
          className="kid-card kid-btn group flex items-center justify-between rounded-3xl p-5 text-left transition hover:border-rose-300"
        >
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-3xl transition group-hover:scale-105">
              👾
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-extrabold text-stone-800">错题小怪兽</h3>
                {activeMistakeCount > 0 && (
                  <span className="rounded-full bg-rose-500 px-2.5 py-0.5 text-xs font-extrabold text-white">
                    {activeMistakeCount}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-stone-500">
                {activeMistakeCount > 0
                  ? `连续答对 ${settings.mistakeResolveStreak} 次就能消灭它们！`
                  : '太棒啦，当前没有待消灭的错题 🎉'}
              </p>
            </div>
          </div>
          <span className="text-xl text-stone-300 group-hover:translate-x-1 group-hover:text-rose-400">
            →
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            unlockAudio();
            onOpenLibrary('all');
          }}
          className="kid-card kid-btn group flex items-center justify-between rounded-3xl p-5 text-left transition hover:border-sky-300"
        >
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-100 text-3xl transition group-hover:scale-105">
              🌈
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-extrabold text-stone-800">单词宝库</h3>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-700">
                  <BookOpen className="h-3 w-3" />
                  {stats.totalWords}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-stone-500">点开听读音、按课本单元自由练习</p>
            </div>
          </div>
          <span className="text-xl text-stone-300 group-hover:translate-x-1 group-hover:text-sky-500">
            →
          </span>
        </button>
      </div>

      {/* Quick Category Shortcuts */}
      {folderRoots.length > 0 && (
        <div className="kid-card rounded-3xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-stone-700">📂 按分类直达练习</h3>
            <button
              type="button"
              onClick={() => onOpenLibrary('all')}
              className="text-xs font-bold text-orange-500 hover:underline"
            >
              查看全部目录 →
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {folderRoots.slice(0, 6).map((node) => {
              const colorStyle = FOLDER_COLOR_CLASSES[node.book.color || 'amber'];
              return (
                <button
                  key={node.book.id}
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    onOpenLibrary(node.book.id);
                  }}
                  className={`kid-btn flex items-center justify-between rounded-2xl border-2 px-3.5 py-3 text-left transition ${colorStyle.border} ${colorStyle.softBg}`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="text-2xl">{node.book.coverEmoji}</span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-stone-800">
                        {node.book.title}
                      </div>
                      <div className="text-[11px] font-semibold text-stone-500">
                        {node.children.length > 0
                          ? `${node.children.length} 个子目录 · `
                          : ''}
                        {node.totalWordCount} 词
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Cute Memory Garden Progress */}
      <div className="kid-card rounded-3xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-stone-700">🌻 我的单词小花园（记忆成长）</h3>
          <span className="text-xs text-stone-400">共 {stats.totalWords} 个词</span>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {(['new', 'learning', 'young', 'familiar', 'mastered'] as const).map((level) => {
            const meta = MASTERY_META[level];
            const count = stats.masteryCounts[level];
            const pct = Math.round((count / totalNonZero) * 100);
            return (
              <div
                key={level}
                className="flex flex-col items-center rounded-2xl bg-amber-50/60 px-2 py-3 text-center"
              >
                <span className="text-2xl">{meta.emoji}</span>
                <span className="mt-1 text-lg font-black text-stone-800">{count}</span>
                <span className="text-[11px] font-bold text-stone-500">{meta.label}</span>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-amber-100">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{ width: `${Math.max(count > 0 ? 12 : 0, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
