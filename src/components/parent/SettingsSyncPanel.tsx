import { useState } from 'react';
import { Cloud, CloudOff, Download, Loader2, RefreshCw, Save, Upload } from 'lucide-react';
import type { AppSettings, SyncBundle } from '@shared/models';
import { db, updateSettings } from '@/lib/db';
import { pairAndSyncFamily, runBidirectionalSync } from '@/lib/syncClient';

interface SettingsSyncPanelProps {
  settings: AppSettings;
}

export function SettingsSyncPanel({ settings }: SettingsSyncPanelProps) {
  const [childName, setChildName] = useState(settings.childName);
  const [defaultAccent, setDefaultAccent] = useState(settings.defaultAccent);
  const [dailyNewLimit, setDailyNewLimit] = useState(settings.dailyNewLimit);
  const [dailyReviewLimit, setDailyReviewLimit] = useState(settings.dailyReviewLimit);
  const [mistakeResolveStreak, setMistakeResolveStreak] = useState(settings.mistakeResolveStreak);
  const [autoPlayAudio, setAutoPlayAudio] = useState(settings.autoPlayAudio);
  const [soundEffects, setSoundEffects] = useState(settings.soundEffects);
  const [parentPasscode, setParentPasscode] = useState(settings.parentPasscode ?? '1234');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Sync pairing state
  const [familyCode, setFamilyCode] = useState(settings.familyCode || '');
  const [passcode, setPasscode] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      childName: childName.trim() || '一诺',
      defaultAccent,
      dailyNewLimit: Math.max(1, Math.min(30, Number(dailyNewLimit) || 6)),
      dailyReviewLimit: Math.max(5, Math.min(80, Number(dailyReviewLimit) || 18)),
      mistakeResolveStreak: Math.max(1, Math.min(5, Number(mistakeResolveStreak) || 2)),
      autoPlayAudio,
      soundEffects,
      parentPasscode: parentPasscode.trim(),
    });
    setSavedNotice('✅ 学习设置已保存');
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncError(null);
    setSyncNotice(null);
    setSyncing(true);
    try {
      const res = await pairAndSyncFamily(familyCode, passcode);
      setPasscode('');
      setSyncNotice(
        `${res.created ? '已创建' : '已加入'}家庭空间（${
          res.storageMode === 'postgres' ? 'PostgreSQL 云库' : '服务端本地存储'
        }），双向同步完成（拉取 ${res.syncResult.pulledWords} 词，上传 ${res.syncResult.pushedWords} 词）！`,
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '同步配对失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleManualSync = async () => {
    setSyncError(null);
    setSyncNotice(null);
    setSyncing(true);
    try {
      const res = await runBidirectionalSync(false);
      setSyncNotice(
        `✅ 同步成功！本次拉取 ${res.pulledWords} 词，上传 ${res.pushedWords} 词。`,
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '同步失败，请检查网络连接');
    } finally {
      setSyncing(false);
    }
  };

  const handleUnlink = async () => {
    await updateSettings({ familyCode: undefined, familyToken: undefined, lastSyncedAt: null });
    setFamilyCode('');
    setSyncNotice('已解绑家庭同步（本地数据完整保留）');
  };

  const handleExportJson = async () => {
    const [books, words, memoryStates, mistakes, reviewLogs] = await Promise.all([
      db.books.toArray(),
      db.words.toArray(),
      db.memoryStates.toArray(),
      db.mistakes.toArray(),
      db.reviewLogs.toArray(),
    ]);
    const bundle: SyncBundle = { books, words, memoryStates, mistakes, reviewLogs };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yinuo-study-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bundle = JSON.parse(await file.text()) as SyncBundle;
      await db.transaction(
        'rw',
        [db.books, db.words, db.memoryStates, db.mistakes, db.reviewLogs],
        async () => {
          if (bundle.books?.length) await db.books.bulkPut(bundle.books);
          if (bundle.words?.length) await db.words.bulkPut(bundle.words);
          if (bundle.memoryStates?.length) await db.memoryStates.bulkPut(bundle.memoryStates);
          if (bundle.mistakes?.length) await db.mistakes.bulkPut(bundle.mistakes);
          if (bundle.reviewLogs?.length) await db.reviewLogs.bulkPut(bundle.reviewLogs);
        },
      );
      setSyncNotice(`✅ 已从备份恢复 ${bundle.words?.length || 0} 个单词及学习曲线记录！`);
    } catch {
      setSyncError('备份文件格式不正确');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Learning Preferences */}
      <form onSubmit={handleSaveSettings} className="kid-card space-y-4 rounded-3xl p-5 sm:p-6">
        <h2 className="text-lg font-black text-stone-800">🎛️ 学习节奏与发音偏好</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">孩子昵称</label>
            <input
              type="text"
              value={childName}
              onChange={(e) => setChildName(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm font-bold"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">默认发音与音标偏好</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDefaultAccent('us')}
                className={`flex-1 rounded-xl border-2 py-2 text-sm font-bold ${
                  defaultAccent === 'us'
                    ? 'border-orange-400 bg-orange-50 text-orange-700'
                    : 'border-amber-100 bg-white text-stone-500'
                }`}
              >
                🇺🇸 美式为主
              </button>
              <button
                type="button"
                onClick={() => setDefaultAccent('uk')}
                className={`flex-1 rounded-xl border-2 py-2 text-sm font-bold ${
                  defaultAccent === 'uk'
                    ? 'border-orange-400 bg-orange-50 text-orange-700'
                    : 'border-amber-100 bg-white text-stone-500'
                }`}
              >
                🇬🇧 英式为主
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">
              每日新词上限（小学低年级推荐 5–8 个）
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm font-bold"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">
              每日复习上限（防积压护眼，推荐 15–20 个）
            </label>
            <input
              type="number"
              min={5}
              max={80}
              value={dailyReviewLimit}
              onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
              className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm font-bold"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">
              错题消灭条件（连续答对几次移出活跃错题本）
            </label>
            <select
              value={mistakeResolveStreak}
              onChange={(e) => setMistakeResolveStreak(Number(e.target.value))}
              className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2 text-sm font-bold"
            >
              <option value={1}>连对 1 次消灭</option>
              <option value={2}>连对 2 次消灭（推荐）</option>
              <option value={3}>连对 3 次消灭（更扎实）</option>
            </select>
          </div>

          <div className="flex flex-col justify-center gap-2 pt-2 text-sm">
            <label className="flex items-center gap-2 font-bold text-stone-700">
              <input
                type="checkbox"
                checked={autoPlayAudio}
                onChange={(e) => setAutoPlayAudio(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
              切题时自动播放单词发音
            </label>
            <label className="flex items-center gap-2 font-bold text-stone-700">
              <input
                type="checkbox"
                checked={soundEffects}
                onChange={(e) => setSoundEffects(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
              开启答对柔和提示音与通关欢呼音效
            </label>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-bold text-stone-600">
              🔒 家长工作台进入密码（防小朋友误点，留空则关闭密码保护）
            </label>
            <input
              type="text"
              value={parentPasscode}
              onChange={(e) => setParentPasscode(e.target.value)}
              placeholder="默认 1234，可改成任意数字或密码"
              className="w-full max-w-xs rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm font-bold tracking-wider outline-none focus:border-orange-400"
            />
          </div>
        </div>

        {savedNotice && (
          <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700">
            {savedNotice}
          </div>
        )}

        <button
          type="submit"
          className="kid-btn inline-flex items-center gap-2 rounded-2xl bg-orange-500 px-6 py-3 text-sm font-black text-white shadow-[0_3px_0_rgba(194,65,12,0.3)]"
        >
          <Save className="h-4 w-4" />
          保存设置
        </button>
      </form>

      {/* Lightweight Family Cloud Sync */}
      <div className="kid-card space-y-4 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-stone-800">☁️ 家庭多设备轻量云同步</h2>
            <p className="text-xs text-stone-500">
              家长电脑/手机与女儿 iPad 输入相同「家庭口令 + 密码」，即可双向同步词库、记忆曲线和错题本
            </p>
          </div>
          {settings.familyCode && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-700">
              <Cloud className="h-3.5 w-3.5" />
              已绑定：{settings.familyCode}
            </span>
          )}
        </div>

        {settings.familyCode && settings.familyToken ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50/70 p-4">
            <div className="text-xs text-emerald-900">
              <div className="font-extrabold">当前家庭空间：{settings.familyCode}</div>
              <div className="mt-0.5 text-emerald-700">
                上次同步：
                {settings.lastSyncedAt
                  ? new Date(settings.lastSyncedAt).toLocaleString('zh-CN')
                  : '尚未同步'}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleManualSync()}
                className="kid-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                立即同步
              </button>
              <button
                type="button"
                onClick={() => void handleUnlink()}
                className="kid-btn inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-bold text-stone-500 hover:text-rose-600"
              >
                <CloudOff className="h-3.5 w-3.5" />
                解绑
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePair} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={familyCode}
              onChange={(e) => setFamilyCode(e.target.value)}
              placeholder="家庭口令（如 yinuo-home）"
              className="rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2.5 text-sm font-bold"
            />
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="家庭密码（至少 4 位）"
              className="rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2.5 text-sm font-bold"
            />
            <button
              type="submit"
              disabled={syncing || !familyCode.trim() || !passcode.trim()}
              className="kid-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-black text-white hover:bg-sky-600 disabled:opacity-50"
            >
              {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4" />}
              创建 / 加入家庭同步
            </button>
          </form>
        )}

        {syncError && (
          <div className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
            {syncError}
          </div>
        )}
        {syncNotice && (
          <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700">
            {syncNotice}
          </div>
        )}
      </div>

      {/* Full JSON Backup / Restore */}
      <div className="kid-card flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
        <div>
          <h3 className="text-sm font-black text-stone-800">💾 完整数据本地备份与恢复（含记忆曲线与错题记录）</h3>
          <p className="text-xs text-stone-500">随时可导出 JSON 存档，换浏览器也不怕丢进度</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="kid-btn inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-200"
          >
            <Download className="h-3.5 w-3.5" />
            导出 JSON 备份
          </button>
          <label className="kid-btn inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-stone-100 px-3.5 py-2 text-xs font-extrabold text-stone-700 hover:bg-stone-200">
            <Upload className="h-3.5 w-3.5" />
            从 JSON 恢复
            <input type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          </label>
        </div>
      </div>
    </div>
  );
}
