import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lightbulb, RotateCcw, Sparkles, Star, Volume2 } from 'lucide-react';
import type {
  Accent,
  AppSettings,
  ErrorType,
  MemoryState,
  MistakeEntry,
  ReviewLog,
  StudyMode,
  WordItem,
} from '@shared/models';
import { playChime, playSentenceAudio, playWordAudio, unlockAudio } from '@/lib/audioPlayer';
import { db } from '@/lib/db';
import { formatNextReviewFriendly, scheduleNextMemoryState } from '@/lib/fsrs';
import { toggleManualMistakeStar, updateMistakeOnReview } from '@/lib/mistakes';
import { AudioButton } from './AudioButton';
import type { SessionModeChoice } from './KidHome';

interface StudySessionProps {
  title: string;
  words: WordItem[];
  allWords: WordItem[];
  memoryMap: Map<string, MemoryState>;
  mistakeMap: Map<string, MistakeEntry>;
  settings: AppSettings;
  modeChoice: SessionModeChoice;
  onExit: () => void;
  onSettingsAccentChange: (accent: Accent) => void;
  onSessionCompleteSync?: () => void;
}

interface QueueCard {
  uid: string;
  word: WordItem;
  mode: StudyMode;
  isRetry: boolean;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickModeForWord(
  word: WordItem,
  mem: MemoryState | undefined,
  choice: SessionModeChoice,
  idx: number,
  allWordsCount: number,
): StudyMode {
  const canQuiz = allWordsCount >= 2;
  const canTile = /^[a-zA-Z]{2,11}$/.test(word.text.trim());

  if (choice !== 'mixed') {
    if ((choice === 'listen_choice' || choice === 'word_choice') && !canQuiz) return 'flashcard';
    if (choice === 'letter_tiles' && !canTile) return canQuiz ? 'listen_choice' : 'flashcard';
    return choice;
  }

  // Child-friendly mixed mode:
  // New words start with Flashcard (hear + see + understand) or Listen&Pick
  if (!mem || mem.reps === 0) {
    return idx % 3 === 2 && canQuiz ? 'listen_choice' : 'flashcard';
  }
  // Review words rotate playfully through listen -> word choice -> letter tiles -> flashcard
  const pool: StudyMode[] = [];
  if (canQuiz) pool.push('listen_choice', 'word_choice');
  if (canTile) pool.push('letter_tiles');
  pool.push('flashcard');
  return pool[idx % pool.length];
}

function buildOptions(target: WordItem, allWords: WordItem[]): WordItem[] {
  const others = shuffle(
    allWords.filter(
      (w) =>
        !w.deletedAt &&
        w.id !== target.id &&
        w.meaning.trim() &&
        w.meaning.trim() !== target.meaning.trim(),
    ),
  ).slice(0, 3);
  return shuffle([target, ...others]);
}

interface TileItem {
  id: string;
  char: string;
}

export function StudySession({
  title,
  words,
  allWords,
  memoryMap,
  mistakeMap,
  settings,
  modeChoice,
  onExit,
  onSettingsAccentChange,
  onSessionCompleteSync,
}: StudySessionProps) {
  const [accent, setAccent] = useState<Accent>(settings.defaultAccent);
  const [queue, setQueue] = useState<QueueCard[]>(() =>
    words.map((word, idx) => ({
      uid: `${word.id}-0`,
      word,
      mode: pickModeForWord(word, memoryMap.get(word.id), modeChoice, idx, allWords.length),
      isRetry: false,
    })),
  );
  const [cursor, setCursor] = useState(0);
  const [completedPrimary, setCompletedPrimary] = useState(0);
  const [correctPrimary, setCorrectPrimary] = useState(0);
  const [resolvedBanner, setResolvedBanner] = useState<string | null>(null);
  const [nextDueHint, setNextDueHint] = useState<string | null>(null);
  const [sessionWordsSummary, setSessionWordsSummary] = useState<
    Array<{ word: WordItem; correct: boolean }>
  >([]);

  // Flashcard state
  const [flipped, setFlipped] = useState(false);

  // Quiz state (listen_choice / word_choice)
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [quizOutcome, setQuizOutcome] = useState<'idle' | 'correct' | 'wrong'>('idle');

  // Letter tiles state
  const [tilePool, setTilePool] = useState<TileItem[]>([]);
  const [pickedTiles, setPickedTiles] = useState<TileItem[]>([]);
  const [usedHintCount, setUsedHintCount] = useState(0);
  const [tileOutcome, setTileOutcome] = useState<'idle' | 'correct' | 'wrong'>('idle');

  const cardStartedAtRef = useRef<number>(Date.now());
  const currentCard = queue[cursor];
  const isFinished = cursor >= queue.length;

  const quizOptions = useMemo(() => {
    if (!currentCard) return [];
    if (currentCard.mode !== 'listen_choice' && currentCard.mode !== 'word_choice') return [];
    return buildOptions(currentCard.word, allWords);
  }, [currentCard?.uid]);

  // Reset per-card interaction state & auto-play audio
  useEffect(() => {
    if (!currentCard) return;
    cardStartedAtRef.current = Date.now();
    setFlipped(false);
    setSelectedOptionId(null);
    setQuizOutcome('idle');
    setUsedHintCount(0);
    setTileOutcome('idle');
    setNextDueHint(null);

    if (currentCard.mode === 'letter_tiles') {
      const letters = currentCard.word.text.trim().split('');
      const tiles: TileItem[] = shuffle(
        letters.map((char, idx) => ({ id: `${currentCard.uid}-${idx}`, char })),
      );
      setTilePool(tiles);
      setPickedTiles([]);
    }

    if (settings.autoPlayAudio) {
      const timer = setTimeout(() => {
        void playWordAudio(currentCard.word.text, accent, { slow: false });
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [currentCard?.uid]);

  // Trigger sync when session completes
  useEffect(() => {
    if (isFinished) {
      playChime('celebrate', settings.soundEffects);
      onSessionCompleteSync?.();
    }
  }, [isFinished]);

  const handleAccentChange = (next: Accent) => {
    setAccent(next);
    onSettingsAccentChange(next);
  };

  const commitReviewAndAdvance = async (params: {
    rating: 1 | 2 | 3 | 4;
    isCorrect: boolean;
    errorType: ErrorType;
  }) => {
    if (!currentCard) return;
    const { word, mode, isRetry } = currentCard;
    const now = new Date();
    const durationMs = Math.min(120_000, Date.now() - cardStartedAtRef.current);

    if (!isRetry) {
      setCompletedPrimary((c) => c + 1);
      if (params.isCorrect) setCorrectPrimary((c) => c + 1);
      setSessionWordsSummary((prev) => [...prev, { word, correct: params.isCorrect }]);

      // Update FSRS memory state
      const existingMem = await db.memoryStates.get(word.id);
      const nextMem = scheduleNextMemoryState(existingMem, word.id, params.rating, now);
      setNextDueHint(formatNextReviewFriendly(nextMem.dueAt, now));

      // Update Mistake Book state machine
      const existingMistake = await db.mistakes.get(word.id);
      const mistakeUpdate = updateMistakeOnReview(existingMistake, {
        wordId: word.id,
        isCorrect: params.isCorrect,
        rating: params.rating,
        errorType: params.errorType,
        resolveStreak: settings.mistakeResolveStreak,
        now,
      });

      const log: ReviewLog = {
        id: crypto.randomUUID ? crypto.randomUUID() : `log-${Date.now()}-${Math.random()}`,
        wordId: word.id,
        mode,
        rating: params.rating,
        isCorrect: params.isCorrect,
        durationMs,
        reviewedAt: now.toISOString(),
      };

      await db.transaction('rw', [db.memoryStates, db.mistakes, db.reviewLogs], async () => {
        await db.memoryStates.put(nextMem);
        if (mistakeUpdate.entry) {
          await db.mistakes.put(mistakeUpdate.entry);
        }
        await db.reviewLogs.put(log);
      });

      if (mistakeUpdate.justResolved) {
        setResolvedBanner(`🎉 太棒了！成功消灭错题小怪兽「${word.text}」！`);
        setTimeout(() => setResolvedBanner(null), 3200);
      }

      // If missed, insert a gentle retry 2 cards later inside this same session
      if (!params.isCorrect || params.rating === 1) {
        setQueue((prev) => {
          const insertAt = Math.min(prev.length, cursor + 3);
          const retryCard: QueueCard = {
            uid: `${word.id}-retry-${Date.now()}`,
            word,
            mode: mode === 'letter_tiles' ? 'listen_choice' : mode,
            isRetry: true,
          };
          const next = [...prev];
          next.splice(insertAt, 0, retryCard);
          return next;
        });
      }
    }

    setCursor((c) => c + 1);
  };

  // Handlers for Quiz modes
  const handleSelectOption = (option: WordItem) => {
    if (!currentCard || quizOutcome !== 'idle') return;
    unlockAudio();
    setSelectedOptionId(option.id);
    const isCorrect = option.id === currentCard.word.id;
    setQuizOutcome(isCorrect ? 'correct' : 'wrong');
    playChime(isCorrect ? 'correct' : 'gentle', settings.soundEffects);
    void playWordAudio(currentCard.word.text, accent, { slow: false });
  };

  const handleQuizNext = () => {
    if (!currentCard) return;
    const isCorrect = quizOutcome === 'correct';
    const errorType: ErrorType = currentCard.mode === 'listen_choice' ? 'listen' : 'meaning';
    void commitReviewAndAdvance({
      rating: isCorrect ? 3 : 1,
      isCorrect,
      errorType,
    });
  };

  // Handlers for Letter Tiles mode
  const handlePickTile = (tile: TileItem) => {
    if (!currentCard || tileOutcome !== 'idle') return;
    unlockAudio();
    const nextPicked = [...pickedTiles, tile];
    setPickedTiles(nextPicked);
    setTilePool((prev) => prev.filter((t) => t.id !== tile.id));

    const target = currentCard.word.text.trim();
    if (nextPicked.length === target.length) {
      const attempt = nextPicked.map((t) => t.char).join('');
      const isCorrect = attempt.toLowerCase() === target.toLowerCase();
      setTileOutcome(isCorrect ? 'correct' : 'wrong');
      playChime(isCorrect ? 'correct' : 'gentle', settings.soundEffects);
      void playWordAudio(target, accent, { slow: false });
    }
  };

  const handleRemovePickedTile = (tile: TileItem) => {
    if (tileOutcome !== 'idle') return;
    setPickedTiles((prev) => prev.filter((t) => t.id !== tile.id));
    setTilePool((prev) => [...prev, tile]);
  };

  const handleTileHint = () => {
    if (!currentCard || tileOutcome !== 'idle') return;
    const target = currentCard.word.text.trim();
    const nextIdx = pickedTiles.length;
    if (nextIdx >= target.length) return;
    const neededChar = target[nextIdx].toLowerCase();
    const match = tilePool.find((t) => t.char.toLowerCase() === neededChar);
    if (match) {
      setUsedHintCount((c) => c + 1);
      handlePickTile(match);
    }
  };

  const handleTileReset = () => {
    if (!currentCard || tileOutcome === 'correct') return;
    const allTiles = shuffle([...tilePool, ...pickedTiles]);
    setTilePool(allTiles);
    setPickedTiles([]);
    setTileOutcome('idle');
  };

  const handleTileNext = () => {
    const isCorrect = tileOutcome === 'correct';
    const rating: 1 | 2 | 3 = !isCorrect ? 1 : usedHintCount > 0 ? 2 : 3;
    void commitReviewAndAdvance({
      rating,
      isCorrect,
      errorType: 'spelling',
    });
  };

  const handleToggleStarInSummary = async (wordId: string) => {
    const existing = await db.mistakes.get(wordId);
    const updated = toggleManualMistakeStar(existing, wordId);
    await db.mistakes.put(updated);
  };

  // Celebration Screen
  if (isFinished) {
    const total = Math.max(1, completedPrimary);
    const accuracy = Math.round((correctPrimary / total) * 100);
    return (
      <div className="mx-auto max-w-2xl animate-pop">
        <div className="kid-card rounded-3xl p-6 text-center sm:p-8">
          <div className="animate-float mx-auto mb-3 flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-yellow-200 to-amber-300 text-6xl shadow-inner">
            🏆
          </div>
          <h2 className="text-2xl font-black text-stone-800 sm:text-3xl">
            太棒啦，{settings.childName}！
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            本轮完成了 {completedPrimary} 个单词，收获了 {correctPrimary} 颗闪亮星星！
          </p>

          <div className="mx-auto mt-5 grid max-w-md grid-cols-3 gap-3">
            <div className="rounded-2xl bg-amber-50 p-3">
              <div className="text-2xl font-black text-orange-500">{completedPrimary}</div>
              <div className="text-xs font-bold text-stone-500">练习词数</div>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-3">
              <div className="text-2xl font-black text-emerald-600">{accuracy}%</div>
              <div className="text-xs font-bold text-stone-500">正确率</div>
            </div>
            <div className="rounded-2xl bg-yellow-50 p-3">
              <div className="text-2xl font-black text-amber-600">+{correctPrimary} ⭐</div>
              <div className="text-xs font-bold text-stone-500">获得星星</div>
            </div>
          </div>

          <div className="mt-6 text-left">
            <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-stone-400">
              本轮单词回顾（点一下再听读音）
            </h3>
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {sessionWordsSummary.map(({ word, correct }) => {
                const isStarred = mistakeMap.get(word.id)?.status === 'active';
                return (
                  <div
                    key={word.id}
                    className="flex items-center justify-between rounded-2xl border border-amber-100 bg-amber-50/40 px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => void playWordAudio(word.text, accent)}
                      className="flex items-center gap-3 text-left"
                    >
                      <span className="text-2xl">{word.emoji || '✨'}</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-stone-800">{word.text}</span>
                          <span className="font-mono text-xs text-stone-400">
                            {accent === 'uk' ? word.phoneticUK || word.phoneticUS : word.phoneticUS || word.phoneticUK}
                          </span>
                        </div>
                        <div className="text-xs text-stone-500">{word.meaning}</div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          correct
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {correct ? '掌握' : '已入错题本'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleToggleStarInSummary(word.id)}
                        className={`rounded-full p-1.5 ${
                          isStarred ? 'text-amber-500' : 'text-stone-300 hover:text-amber-400'
                        }`}
                        title="加星到重点错题本"
                      >
                        <Star className={`h-4 w-4 ${isStarred ? 'fill-amber-400' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="kid-btn mt-6 w-full rounded-2xl bg-gradient-to-r from-orange-400 to-amber-400 py-4 text-lg font-black text-white shadow-[0_5px_0_rgba(234,88,12,0.28)]"
          >
            回到首页
          </button>
        </div>
      </div>
    );
  }

  const progressPct = Math.min(100, Math.round((cursor / Math.max(1, queue.length)) * 100));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {/* Top Progress Header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onExit}
          className="kid-btn flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-amber-100 bg-white text-stone-600 hover:bg-amber-50"
          title="返回"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex-1">
          <div className="mb-1 flex items-center justify-between text-xs font-bold text-stone-500">
            <span className="flex items-center gap-1.5">
              <span>{title}</span>
              {currentCard.isRetry && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-700">
                  再巩固一次 💪
                </span>
              )}
            </span>
            <span>
              {cursor + 1} / {queue.length}
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-amber-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-orange-400 to-yellow-400 transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Monster Resolved Celebration Toast */}
      {resolvedBanner && (
        <div className="animate-pop rounded-2xl bg-emerald-500 px-4 py-3 text-center text-sm font-extrabold text-white shadow-md">
          {resolvedBanner}
        </div>
      )}

      {/* Main Card Surface */}
      <div key={currentCard.uid} className="kid-card animate-pop rounded-3xl p-5 sm:p-7">
        {/* MODE 1: FLASHCARD */}
        {currentCard.mode === 'flashcard' && (
          <div className="flex flex-col items-center text-center">
            <span className="mb-3 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800">
              🃏 趣味闪卡 · 听一听、读一读
            </span>

            <div className="my-2 text-6xl">{currentCard.word.emoji || '🌟'}</div>
            <div className="mt-1 text-4xl font-black tracking-tight text-stone-800 sm:text-5xl">
              {currentCard.word.text}
            </div>

            <div className="mt-4">
              <AudioButton
                word={currentCard.word.text}
                phoneticUS={currentCard.word.phoneticUS}
                phoneticUK={currentCard.word.phoneticUK}
                accent={accent}
                onAccentChange={handleAccentChange}
                size="lg"
                showBothPhonetics
              />
            </div>

            {!flipped ? (
              <div className="mt-8 w-full">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    setFlipped(true);
                  }}
                  className="kid-btn w-full rounded-2xl bg-sky-500 py-4 text-lg font-black text-white shadow-[0_5px_0_rgba(2,132,199,0.28)] hover:bg-sky-600"
                >
                  👀 翻开看意思
                </button>
              </div>
            ) : (
              <div className="mt-6 w-full animate-pop">
                <div className="rounded-2xl bg-amber-50/80 p-4 text-center">
                  <div className="flex items-center justify-center gap-2">
                    {currentCard.word.pos && (
                      <span className="rounded-lg bg-amber-200/70 px-2 py-0.5 text-xs font-bold text-amber-900">
                        {currentCard.word.pos}
                      </span>
                    )}
                    <span className="text-2xl font-black text-stone-800">
                      {currentCard.word.meaning || '（未填释义）'}
                    </span>
                  </div>

                  {currentCard.word.exampleEn && (
                    <div className="mt-3 rounded-xl bg-white/90 p-3 text-left">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-stone-700">
                            {currentCard.word.exampleEn}
                          </p>
                          {currentCard.word.exampleZh && (
                            <p className="mt-0.5 text-xs text-stone-500">
                              {currentCard.word.exampleZh}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            playSentenceAudio(currentCard.word.exampleEn || '', accent, false)
                          }
                          className="kid-btn shrink-0 rounded-full bg-amber-100 p-2 text-amber-700 hover:bg-amber-200"
                          title="朗读例句"
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <p className="mt-5 text-xs font-bold text-stone-400">
                  你记住这个单词了吗？点下面的按钮告诉我吧：
                </p>

                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      playChime('gentle', settings.soundEffects);
                      void commitReviewAndAdvance({
                        rating: 1,
                        isCorrect: false,
                        errorType: 'meaning',
                      });
                    }}
                    className="kid-btn flex flex-col items-center gap-1 rounded-2xl border-2 border-rose-200 bg-rose-50 py-3.5 text-rose-700 hover:bg-rose-100"
                  >
                    <span className="text-2xl">🌱</span>
                    <span className="text-sm font-black">再学一次</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playChime('correct', settings.soundEffects);
                      void commitReviewAndAdvance({
                        rating: 2,
                        isCorrect: true,
                        errorType: 'meaning',
                      });
                    }}
                    className="kid-btn flex flex-col items-center gap-1 rounded-2xl border-2 border-amber-200 bg-amber-50 py-3.5 text-amber-800 hover:bg-amber-100"
                  >
                    <span className="text-2xl">🤔</span>
                    <span className="text-sm font-black">有点模糊</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playChime('correct', settings.soundEffects);
                      void commitReviewAndAdvance({
                        rating: 3,
                        isCorrect: true,
                        errorType: 'meaning',
                      });
                    }}
                    className="kid-btn flex flex-col items-center gap-1 rounded-2xl border-2 border-emerald-200 bg-emerald-50 py-3.5 text-emerald-700 hover:bg-emerald-100"
                  >
                    <span className="text-2xl">🌟</span>
                    <span className="text-sm font-black">我认识！</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODE 2 & 3: LISTEN & PICK / WORD & PICK */}
        {(currentCard.mode === 'listen_choice' || currentCard.mode === 'word_choice') && (
          <div className="flex flex-col items-center text-center">
            <span className="mb-3 rounded-full bg-sky-100 px-3 py-1 text-xs font-extrabold text-sky-800">
              {currentCard.mode === 'listen_choice'
                ? '🎧 听音选义 · 仔细听，选出正确的意思'
                : '👀 看词选义 · 看看这个单词是什么意思'}
            </span>

            {currentCard.mode === 'word_choice' ? (
              <>
                <div className="mt-2 text-4xl font-black text-stone-800 sm:text-5xl">
                  {currentCard.word.text}
                </div>
                <div className="mt-3">
                  <AudioButton
                    word={currentCard.word.text}
                    phoneticUS={currentCard.word.phoneticUS}
                    phoneticUK={currentCard.word.phoneticUK}
                    accent={accent}
                    onAccentChange={handleAccentChange}
                    size="md"
                  />
                </div>
              </>
            ) : (
              <div className="my-3">
                <AudioButton
                  word={currentCard.word.text}
                  phoneticUS={quizOutcome !== 'idle' ? currentCard.word.phoneticUS : undefined}
                  phoneticUK={quizOutcome !== 'idle' ? currentCard.word.phoneticUK : undefined}
                  accent={accent}
                  onAccentChange={handleAccentChange}
                  size="lg"
                />
                {quizOutcome !== 'idle' && (
                  <div className="mt-3 animate-pop text-3xl font-black text-stone-800">
                    {currentCard.word.text}
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              {quizOptions.map((opt) => {
                const isTarget = opt.id === currentCard.word.id;
                const isSelected = selectedOptionId === opt.id;
                let style =
                  'border-2 border-amber-100 bg-white text-stone-800 hover:border-amber-300 hover:bg-amber-50/50';
                if (quizOutcome !== 'idle') {
                  if (isTarget) {
                    style = 'border-2 border-emerald-400 bg-emerald-50 text-emerald-800';
                  } else if (isSelected && !isTarget) {
                    style = 'animate-wiggle border-2 border-rose-300 bg-rose-50 text-rose-700';
                  } else {
                    style = 'border-2 border-stone-100 bg-stone-50/50 text-stone-400';
                  }
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={quizOutcome !== 'idle'}
                    onClick={() => handleSelectOption(opt)}
                    className={`kid-btn flex min-h-18 items-center gap-3 rounded-2xl px-4 py-3.5 text-left font-extrabold transition ${style}`}
                  >
                    <span className="text-3xl">{opt.emoji || '✨'}</span>
                    <div className="flex-1">
                      <div className="text-base sm:text-lg">{opt.meaning}</div>
                      {quizOutcome !== 'idle' && (
                        <div className="text-xs font-semibold opacity-70">{opt.text}</div>
                      )}
                    </div>
                    {quizOutcome !== 'idle' && isTarget && (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />
                    )}
                  </button>
                );
              })}
            </div>

            {quizOutcome !== 'idle' && (
              <div className="mt-5 w-full animate-pop">
                <div
                  className={`rounded-2xl p-3.5 text-sm font-bold ${
                    quizOutcome === 'correct'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {quizOutcome === 'correct'
                    ? `🌟 答对啦！${currentCard.word.text} 就是「${currentCard.word.meaning}」！`
                    : `没关系～ 正确答案是「${currentCard.word.meaning}」，已经帮你加入错题本，待会再巩固一次！`}
                </div>

                {currentCard.word.exampleEn && (
                  <p className="mt-2 text-xs text-stone-500">
                    例句：{currentCard.word.exampleEn}（{currentCard.word.exampleZh}）
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleQuizNext}
                  className="kid-btn mt-4 w-full rounded-2xl bg-gradient-to-r from-orange-400 to-amber-400 py-3.5 text-base font-black text-white shadow-[0_4px_0_rgba(234,88,12,0.28)]"
                >
                  下一个单词 →
                </button>
              </div>
            )}
          </div>
        )}

        {/* MODE 4: LETTER TILES (趣味字母积木拼词) */}
        {currentCard.mode === 'letter_tiles' && (
          <div className="flex flex-col items-center text-center">
            <span className="mb-3 rounded-full bg-purple-100 px-3 py-1 text-xs font-extrabold text-purple-800">
              🧩 字母积木 · 点一点字母拼出单词
            </span>

            <div className="text-5xl">{currentCard.word.emoji || '✨'}</div>
            <div className="mt-2 text-2xl font-black text-stone-800">
              {currentCard.word.meaning}
            </div>

            <div className="mt-3">
              <AudioButton
                word={currentCard.word.text}
                phoneticUS={currentCard.word.phoneticUS}
                phoneticUK={currentCard.word.phoneticUK}
                accent={accent}
                onAccentChange={handleAccentChange}
                size="md"
              />
            </div>

            {/* Letter Slots */}
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {currentCard.word.text
                .trim()
                .split('')
                .map((_, idx) => {
                  const picked = pickedTiles[idx];
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={!picked || tileOutcome !== 'idle'}
                      onClick={() => picked && handleRemovePickedTile(picked)}
                      className={`flex h-13 w-11 items-center justify-center rounded-2xl border-2 text-2xl font-black transition sm:h-14 sm:w-12 ${
                        tileOutcome === 'correct'
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                          : tileOutcome === 'wrong'
                            ? 'animate-wiggle border-rose-300 bg-rose-50 text-rose-700'
                            : picked
                              ? 'border-amber-400 bg-amber-50 text-stone-800 shadow-[0_3px_0_rgba(245,158,11,0.2)]'
                              : 'border-dashed border-amber-300 bg-amber-50/30 text-transparent'
                      }`}
                    >
                      {picked ? picked.char : '_'}
                    </button>
                  );
                })}
            </div>

            {/* Scrambled Tile Pool */}
            {tileOutcome === 'idle' && (
              <>
                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  {tilePool.map((tile) => (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => handlePickTile(tile)}
                      className="kid-btn flex h-13 w-12 items-center justify-center rounded-2xl border-2 border-sky-200 bg-white text-2xl font-black text-sky-700 shadow-[0_4px_0_rgba(14,165,233,0.18)] hover:bg-sky-50"
                    >
                      {tile.char}
                    </button>
                  ))}
                </div>

                <div className="mt-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleTileHint}
                    className="kid-btn inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-4 py-2 text-xs font-bold text-amber-800 hover:bg-amber-200"
                  >
                    <Lightbulb className="h-4 w-4" />
                    提示一个字母
                  </button>
                  {pickedTiles.length > 0 && (
                    <button
                      type="button"
                      onClick={handleTileReset}
                      className="kid-btn inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-4 py-2 text-xs font-bold text-stone-600 hover:bg-stone-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重新拼
                    </button>
                  )}
                </div>
              </>
            )}

            {tileOutcome !== 'idle' && (
              <div className="mt-5 w-full animate-pop">
                <div
                  className={`rounded-2xl p-3.5 text-sm font-bold ${
                    tileOutcome === 'correct'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {tileOutcome === 'correct' ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4" />
                      拼写满分！{currentCard.word.text}
                    </span>
                  ) : (
                    <span>
                      差一点点哦！正确拼写是{' '}
                      <strong className="font-black text-orange-600">
                        {currentCard.word.text}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="mt-4 flex gap-2.5">
                  {tileOutcome === 'wrong' && (
                    <button
                      type="button"
                      onClick={handleTileReset}
                      className="kid-btn flex-1 rounded-2xl border-2 border-amber-200 bg-white py-3.5 text-sm font-extrabold text-amber-800"
                    >
                      再拼一次看看
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTileNext}
                    className="kid-btn flex-1 rounded-2xl bg-gradient-to-r from-orange-400 to-amber-400 py-3.5 text-base font-black text-white shadow-[0_4px_0_rgba(234,88,12,0.28)]"
                  >
                    下一个单词 →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {nextDueHint && (
        <div className="text-center text-xs text-stone-400">
          科学记忆曲线已记录：{nextDueHint}
        </div>
      )}
    </div>
  );
}
