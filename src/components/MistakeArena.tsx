import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Play, Sparkles, Star } from 'lucide-react';
import type { Accent, AppSettings, MistakeEntry, WordItem } from '@shared/models';
import { db } from '@/lib/db';
import { ERROR_TYPE_LABEL, toggleManualMistakeStar } from '@/lib/mistakes';
import { AudioButton } from './AudioButton';

interface MistakeArenaProps {
  words: WordItem[];
  mistakes: MistakeEntry[];
  settings: AppSettings;
  onBack: () => void;
  onStartMistakeDrill: (mistakeWords: WordItem[]) => void;
  onAccentChange: (accent: Accent) => void;
}

export function MistakeArena({
  words,
  mistakes,
  settings,
  onBack,
  onStartMistakeDrill,
  onAccentChange,
}: MistakeArenaProps) {
  const [tab, setTab] = useState<'active' | 'resolved'>('active');

  const wordMap = new Map(words.filter((w) => !w.deletedAt).map((w) => [w.id, w]));

  const activeItems = mistakes
    .filter((m) => m.status === 'active' && wordMap.has(m.wordId))
    .sort((a, b) => b.wrongCount - a.wrongCount || b.lastWrongAt.localeCompare(a.lastWrongAt))
    .map((m) => ({ mistake: m, word: wordMap.get(m.wordId)! }));

  const resolvedItems = mistakes
    .filter((m) => m.status === 'resolved' && wordMap.has(m.wordId))
    .sort((a, b) => (b.resolvedAt || '').localeCompare(a.resolvedAt || ''))
    .map((m) => ({ mistake: m, word: wordMap.get(m.wordId)! }));

  const handleMarkResolved = async (m: MistakeEntry) => {
    const nowIso = new Date().toISOString();
    await db.mistakes.put({
      ...m,
      status: 'resolved',
      consecutiveCorrect: Math.max(m.consecutiveCorrect, settings.mistakeResolveStreak),
      isManualStar: false,
      resolvedAt: nowIso,
      updatedAt: nowIso,
    });
  };

  const handleReactivate = async (wordId: string) => {
    const existing = await db.mistakes.get(wordId);
    const updated = toggleManualMistakeStar(existing, wordId);
    await db.mistakes.put(updated);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="kid-btn flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-amber-100 bg-white text-stone-600"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl font-black text-stone-800">👾 错题小怪兽</h1>
            <p className="text-xs text-stone-500">
              每个错题连续答对 {settings.mistakeResolveStreak} 次就能自动消灭，放进勋章墙！
            </p>
          </div>
        </div>

        {activeItems.length > 0 && (
          <button
            type="button"
            onClick={() => onStartMistakeDrill(activeItems.map((i) => i.word))}
            className="kid-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-rose-500 to-orange-400 px-5 py-3 text-sm font-black text-white shadow-[0_4px_0_rgba(225,29,72,0.28)]"
          >
            <Play className="h-4 w-4 fill-white" />
            开始消灭 ({activeItems.length})
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 rounded-2xl bg-amber-100/70 p-1.5">
        <button
          type="button"
          onClick={() => setTab('active')}
          className={`flex-1 rounded-xl py-2.5 text-sm font-extrabold transition ${
            tab === 'active' ? 'bg-white text-rose-600 shadow-sm' : 'text-stone-500'
          }`}
        >
          👾 待消灭 ({activeItems.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('resolved')}
          className={`flex-1 rounded-xl py-2.5 text-sm font-extrabold transition ${
            tab === 'resolved' ? 'bg-white text-emerald-600 shadow-sm' : 'text-stone-500'
          }`}
        >
          🏆 已攻克勋章 ({resolvedItems.length})
        </button>
      </div>

      {tab === 'active' ? (
        activeItems.length === 0 ? (
          <div className="kid-card rounded-3xl p-10 text-center">
            <div className="text-5xl">🎉</div>
            <h2 className="mt-3 text-xl font-black text-stone-800">错题小怪兽全被消灭啦！</h2>
            <p className="mt-1 text-sm text-stone-500">
              以后练习中答错或标星的重点词会自动出现在这里。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeItems.map(({ word, mistake }) => (
              <div
                key={word.id}
                className="kid-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-4 sm:p-5"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-3xl">
                    {word.emoji || '👾'}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xl font-black text-stone-800">{word.text}</span>
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                        {mistake.isManualStar && mistake.wrongCount === 0
                          ? '⭐ 重点收藏'
                          : `${ERROR_TYPE_LABEL[mistake.lastErrorType]} · 错 ${mistake.wrongCount} 次`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold text-stone-600">{word.meaning}</p>
                    <div className="mt-2">
                      <AudioButton
                        word={word.text}
                        phoneticUS={word.phoneticUS}
                        phoneticUK={word.phoneticUK}
                        accent={settings.defaultAccent}
                        onAccentChange={onAccentChange}
                        size="sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-[11px] font-bold text-stone-400">消灭进度</div>
                    <div className="mt-0.5 flex items-center justify-end gap-1">
                      {Array.from({ length: settings.mistakeResolveStreak }).map((_, i) => (
                        <span
                          key={i}
                          className={`text-lg ${
                            i < mistake.consecutiveCorrect ? 'opacity-100' : 'opacity-25'
                          }`}
                        >
                          ⭐
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleMarkResolved(mistake)}
                    className="kid-btn inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                    title="手动标记为已掌握"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    已掌握
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : resolvedItems.length === 0 ? (
        <div className="kid-card rounded-3xl p-10 text-center">
          <div className="text-5xl">🏅</div>
          <h2 className="mt-3 text-lg font-extrabold text-stone-700">还没有已攻克的错题勋章</h2>
          <p className="mt-1 text-sm text-stone-500">
            去消灭错题小怪兽，攻克后的单词就会光荣展示在这里！
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {resolvedItems.map(({ word, mistake }) => (
            <div
              key={word.id}
              className="kid-card flex items-center justify-between gap-3 rounded-2xl p-4"
            >
              <div className="flex items-center gap-3">
                <span className="text-3xl">{word.emoji || '🏆'}</span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-black text-stone-800">{word.text}</span>
                    <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                  </div>
                  <p className="text-xs text-stone-500">{word.meaning}</p>
                  <p className="mt-0.5 text-[11px] text-emerald-600">
                    曾错 {mistake.wrongCount} 次 · 已成功攻克
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleReactivate(word.id)}
                className="kid-btn rounded-xl bg-amber-50 p-2 text-amber-600 hover:bg-amber-100"
                title="重新加星复习"
              >
                <Star className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
