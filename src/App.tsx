import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Cloud, RefreshCw, Settings2, Sparkles } from 'lucide-react';
import type { Accent, WordItem } from '@shared/models';
import { KidHome, type SessionModeChoice } from '@/components/KidHome';
import { MistakeArena } from '@/components/MistakeArena';
import { ParentGateModal } from '@/components/ParentGateModal';
import { ParentDashboard } from '@/components/parent/ParentDashboard';
import { StudySession } from '@/components/StudySession';
import { WordLibrary } from '@/components/WordLibrary';
import { db, DEFAULT_SETTINGS, updateSettings } from '@/lib/db';
import { buildFolderTree } from '@/lib/folderTree';
import { buildDailyStudyQueue, computeDashboardStats } from '@/lib/fsrs';
import { ensureInitialData } from '@/lib/seed';
import { runBidirectionalSync } from '@/lib/syncClient';

type Screen =
  | { name: 'home' }
  | { name: 'study'; title: string; words: WordItem[]; modeChoice: SessionModeChoice }
  | { name: 'mistakes' }
  | { name: 'library'; folderId?: string }
  | { name: 'parent' };

export function App() {
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [selectedMode, setSelectedMode] = useState<SessionModeChoice>('mixed');
  const [syncBadge, setSyncBadge] = useState<'idle' | 'syncing' | 'ok' | 'err'>('idle');
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [showParentGate, setShowParentGate] = useState(false);
  const lastSyncAttemptRef = useRef<number>(0);

  useEffect(() => {
    void ensureInitialData().then(() => setReady(true));
  }, []);

  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const words = useLiveQuery(() => db.words.toArray(), []) ?? [];
  const memoryList = useLiveQuery(() => db.memoryStates.toArray(), []) ?? [];
  const mistakes = useLiveQuery(() => db.mistakes.toArray(), []) ?? [];
  const reviewLogs = useLiveQuery(() => db.reviewLogs.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('singleton'), []) ?? DEFAULT_SETTINGS;

  const memoryMap = useMemo(
    () => new Map(memoryList.map((m) => [m.wordId, m])),
    [memoryList],
  );
  const mistakeMap = useMemo(
    () => new Map(mistakes.map((m) => [m.wordId, m])),
    [mistakes],
  );

  const dailyQueue = useMemo(
    () => buildDailyStudyQueue(words, memoryMap, mistakeMap, reviewLogs, settings),
    [words, memoryMap, mistakeMap, reviewLogs, settings],
  );

  const stats = useMemo(
    () => computeDashboardStats(words, memoryMap, reviewLogs),
    [words, memoryMap, reviewLogs],
  );

  const folderRoots = useMemo(() => buildFolderTree(books, words), [books, words]);

  const activeMistakeCount = useMemo(() => {
    const activeWordIds = new Set(words.filter((w) => !w.deletedAt).map((w) => w.id));
    return mistakes.filter((m) => m.status === 'active' && activeWordIds.has(m.wordId)).length;
  }, [words, mistakes]);

  const triggerBackgroundSync = useCallback(async (force = false) => {
    if (!settings.familyCode || !settings.familyToken) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const nowMs = Date.now();
    if (!force && nowMs - lastSyncAttemptRef.current < 10_000) return;
    lastSyncAttemptRef.current = nowMs;

    setSyncBadge('syncing');
    try {
      const res = await runBidirectionalSync(false);
      setSyncBadge('ok');
      if (res.pulledWords > 0) {
        setSyncToast(`☁️ 已同步 ${res.pulledWords} 个更新单词`);
        setTimeout(() => setSyncToast(null), 3000);
      }
      setTimeout(() => setSyncBadge('idle'), 2500);
    } catch {
      setSyncBadge('err');
    }
  }, [settings.familyCode, settings.familyToken]);

  useEffect(() => {
    if (ready && settings.familyCode && settings.familyToken) {
      void triggerBackgroundSync(true);
    }
  }, [ready, settings.familyCode]);

  // Auto-sync when returning to foreground on iPad/iPhone PWA (e.g. right after AI imports new words)
  useEffect(() => {
    if (!ready || !settings.familyCode || !settings.familyToken) return;
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void triggerBackgroundSync(false);
      }
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [ready, settings.familyCode, settings.familyToken, triggerBackgroundSync]);

  const activeParentPasscode = settings.parentPasscode ?? '1234';

  const handleOpenParent = () => {
    if (!activeParentPasscode) {
      setScreen({ name: 'parent' });
      return;
    }
    setShowParentGate(true);
  };

  const handleAccentChange = (accent: Accent) => {
    void updateSettings({ defaultAccent: accent });
  };

  const handleStartExtraPractice = () => {
    const active = words.filter((w) => !w.deletedAt);
    if (active.length === 0) return;
    const shuffled = [...active].sort(() => Math.random() - 0.5).slice(0, 8);
    setScreen({
      name: 'study',
      title: '自由加练小冒险',
      words: shuffled,
      modeChoice: selectedMode,
    });
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fff9f0]">
        <div className="text-center">
          <div className="animate-float text-5xl">🐳</div>
          <p className="mt-2 text-sm font-bold text-stone-500">正在打开一诺单词岛...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fff9f0] safe-top safe-bottom">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-amber-100/90 bg-[#fff9f0]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={() => setScreen({ name: 'home' })}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-400 to-amber-400 text-xl shadow-sm">
              🐳
            </span>
            <div>
              <div className="text-base font-black leading-tight text-stone-800">一诺单词岛</div>
              <div className="text-[11px] font-semibold text-stone-400">Yinuo Study</div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {settings.familyCode && (
              <button
                type="button"
                onClick={() => void triggerBackgroundSync(true)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-xs font-bold text-stone-600 shadow-xs ring-1 ring-amber-100 hover:bg-amber-50"
                title="点击立即同步云端"
              >
                {syncBadge === 'syncing' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-500" />
                ) : (
                  <Cloud
                    className={`h-3.5 w-3.5 ${
                      syncBadge === 'err' ? 'text-rose-500' : 'text-emerald-500'
                    }`}
                  />
                )}
                <span className="hidden sm:inline">
                  {syncBadge === 'syncing' ? '同步中' : '已连云端'}
                </span>
              </button>
            )}

            {screen.name === 'parent' ? (
              <button
                type="button"
                onClick={() => setScreen({ name: 'home' })}
                className="kid-btn inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-orange-400 to-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm"
              >
                <Sparkles className="h-3.5 w-3.5" />
                回到孩子乐园
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenParent}
                className="kid-btn inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-white px-3.5 py-1.5 text-xs font-extrabold text-stone-600 hover:bg-amber-50"
              >
                <Settings2 className="h-3.5 w-3.5 text-orange-500" />
                家长工作台
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="px-4 py-5 sm:py-6">
        {syncToast && (
          <div className="mx-auto mb-4 max-w-4xl animate-pop rounded-2xl bg-emerald-500 px-4 py-2.5 text-center text-xs font-extrabold text-white shadow-sm">
            {syncToast}
          </div>
        )}
        {screen.name === 'home' && (
          <KidHome
            settings={settings}
            dailyQueue={dailyQueue}
            stats={stats}
            folderRoots={folderRoots}
            activeMistakeCount={activeMistakeCount}
            selectedMode={selectedMode}
            onSelectMode={setSelectedMode}
            onStartDaily={() =>
              setScreen({
                name: 'study',
                title: '今日小任务',
                words: dailyQueue.queue,
                modeChoice: selectedMode,
              })
            }
            onStartExtraPractice={handleStartExtraPractice}
            onOpenMistakes={() => setScreen({ name: 'mistakes' })}
            onOpenLibrary={(folderId) => setScreen({ name: 'library', folderId })}
          />
        )}

        {screen.name === 'study' && (
          <StudySession
            title={screen.title}
            words={screen.words}
            allWords={words}
            memoryMap={memoryMap}
            mistakeMap={mistakeMap}
            settings={settings}
            modeChoice={screen.modeChoice}
            onExit={() => setScreen({ name: 'home' })}
            onSettingsAccentChange={handleAccentChange}
            onSessionCompleteSync={() => void triggerBackgroundSync(true)}
          />
        )}

        {screen.name === 'mistakes' && (
          <MistakeArena
            words={words}
            mistakes={mistakes}
            settings={settings}
            onBack={() => setScreen({ name: 'home' })}
            onStartMistakeDrill={(mistakeWords) =>
              setScreen({
                name: 'study',
                title: '消灭错题小怪兽',
                words: mistakeWords,
                modeChoice: selectedMode,
              })
            }
            onAccentChange={handleAccentChange}
          />
        )}

        {screen.name === 'library' && (
          <WordLibrary
            books={books}
            words={words}
            memoryMap={memoryMap}
            mistakeMap={mistakeMap}
            settings={settings}
            initialFolderId={screen.folderId || 'all'}
            onBack={() => setScreen({ name: 'home' })}
            onPracticeWords={(title, targetWords) =>
              setScreen({
                name: 'study',
                title,
                words: targetWords,
                modeChoice: selectedMode,
              })
            }
            onAccentChange={handleAccentChange}
          />
        )}

        {screen.name === 'parent' && (
          <ParentDashboard
            books={books}
            words={words}
            memoryMap={memoryMap}
            mistakes={mistakes}
            stats={stats}
            settings={settings}
            onTriggerSync={() => void triggerBackgroundSync(true)}
            onPracticeWords={(title, targetWords) =>
              setScreen({
                name: 'study',
                title,
                words: targetWords,
                modeChoice: selectedMode,
              })
            }
          />
        )}
      </main>

      {showParentGate && (
        <ParentGateModal
          expectedPasscode={activeParentPasscode}
          onSuccess={() => {
            setShowParentGate(false);
            setScreen({ name: 'parent' });
          }}
          onCancel={() => setShowParentGate(false)}
        />
      )}
    </div>
  );
}
