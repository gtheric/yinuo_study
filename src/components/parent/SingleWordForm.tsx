import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Sparkles, Volume2 } from 'lucide-react';
import type { WordBook, WordItem } from '@shared/models';
import { lookupDictWord } from '@/lib/api';
import { playWordAudio, unlockAudio } from '@/lib/audioPlayer';
import { db } from '@/lib/db';
import { collectTagStats, normalizeTags } from '@/lib/folderTree';
import { createInitialMemoryState } from '@/lib/fsrs';
import { FolderPicker } from '../FolderPicker';
import { TagInput } from '../TagInput';

interface SingleWordFormProps {
  books: WordBook[];
  existingWords: WordItem[];
  defaultBookId?: string;
  onSaved: () => void;
}

const EMOJI_CHOICES = ['🍎', '🐱', '🐶', '🐘', '🌈', '☀️', '✏️', '📖', '🚗', '🌸', '⭐', '🎵', '😄', '🏠', '✨'];

export function SingleWordForm({
  books,
  existingWords,
  defaultBookId,
  onSaved,
}: SingleWordFormProps) {
  const activeBooks = useMemo(
    () => books.filter((b) => !b.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [books],
  );
  const existingTags = useMemo(
    () => collectTagStats(existingWords).map((t) => t.tag),
    [existingWords],
  );

  const [bookId, setBookId] = useState(defaultBookId || activeBooks[0]?.id || '');
  const [newSubFolderTitle, setNewSubFolderTitle] = useState('');
  const [text, setText] = useState('');
  const [phoneticUS, setPhoneticUS] = useState('');
  const [phoneticUK, setPhoneticUK] = useState('');
  const [pos, setPos] = useState('');
  const [meaning, setMeaning] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleZh, setExampleZh] = useState('');
  const [emoji, setEmoji] = useState('✨');
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (defaultBookId && activeBooks.some((b) => b.id === defaultBookId)) {
      setBookId(defaultBookId);
    } else if (!bookId && activeBooks[0]) {
      setBookId(activeBooks[0].id);
    }
  }, [defaultBookId, activeBooks]);

  const duplicateInBook = existingWords.find(
    (w) =>
      !w.deletedAt &&
      w.bookId === bookId &&
      w.text.trim().toLowerCase() === text.trim().toLowerCase(),
  );

  const handleAutoLookup = async () => {
    const cleaned = text.trim();
    if (!cleaned) return;
    setLookingUp(true);
    setNotice(null);
    try {
      const res = await lookupDictWord(cleaned);
      setText(res.text || cleaned);
      if (res.phoneticUS) setPhoneticUS(res.phoneticUS);
      if (res.phoneticUK) setPhoneticUK(res.phoneticUK);
      if (res.pos) setPos(res.pos);
      if (res.meaning) setMeaning(res.meaning);
      if (res.exampleEn) setExampleEn(res.exampleEn);
      if (res.exampleZh) setExampleZh(res.exampleZh);
      if (res.emoji) setEmoji(res.emoji);
      setNotice(
        res.source === 'builtin'
          ? '已从小学核心词库瞬时补全音标、释义与例句'
          : res.source === 'online'
            ? '已联网自动补全音标与释义，可按课本微调'
            : '未查到自动释义，请手动补充中文意思',
      );
    } catch {
      setNotice('当前离线或查词超时，可直接手动填写保存');
    } finally {
      setLookingUp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) {
      setNotice('请先输入英文单词');
      return;
    }
    setSaving(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      let targetBookId = bookId;

      if (newSubFolderTitle.trim()) {
        const parentId = bookId || null;
        const siblings = activeBooks.filter((b) => (b.parentId ?? null) === parentId);
        const createdId = `book-${Date.now()}`;
        await db.books.put({
          id: createdId,
          parentId,
          title: newSubFolderTitle.trim(),
          coverEmoji: parentId ? '📘' : '📂',
          color: parentId ? 'sky' : 'orange',
          kind: parentId ? 'unit' : 'custom',
          sortOrder: siblings.reduce((m, b) => Math.max(m, b.sortOrder), -1) + 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        });
        targetBookId = createdId;
        setBookId(createdId);
        setNewSubFolderTitle('');
      } else if (!targetBookId) {
        const createdId = `book-${Date.now()}`;
        await db.books.put({
          id: createdId,
          parentId: null,
          title: '日常积累',
          coverEmoji: '🌟',
          color: 'emerald',
          kind: 'daily',
          sortOrder: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        });
        targetBookId = createdId;
        setBookId(createdId);
      }

      const id =
        duplicateInBook?.id || `w-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const item: WordItem = {
        id,
        bookId: targetBookId,
        text: cleaned,
        phoneticUS: phoneticUS.trim(),
        phoneticUK: phoneticUK.trim(),
        meaning: meaning.trim() || '（待补充释义）',
        pos: pos.trim() || undefined,
        exampleEn: exampleEn.trim() || undefined,
        exampleZh: exampleZh.trim() || undefined,
        emoji: emoji.trim() || '✨',
        tags: normalizeTags(tags),
        notes: notes.trim() || undefined,
        createdAt: duplicateInBook?.createdAt || nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      };

      await db.transaction('rw', [db.words, db.memoryStates], async () => {
        await db.words.put(item);
        const existingMem = await db.memoryStates.get(id);
        if (!existingMem) {
          await db.memoryStates.put(createInitialMemoryState(id, now));
        }
      });

      setNotice(`✅ 已保存「${item.text}」到目标目录！`);
      setText('');
      setPhoneticUS('');
      setPhoneticUK('');
      setPos('');
      setMeaning('');
      setExampleEn('');
      setExampleZh('');
      setNotes('');
      setEmoji('✨');
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="kid-card space-y-4 rounded-3xl p-5 sm:p-6">
      <div>
        <h2 className="text-lg font-black text-stone-800">单个录入（自动查词 + 精准归类）</h2>
        <p className="text-xs text-stone-500">
          支持选择任意多级目录（如 校内课本 / 二年级上 / Unit 1）并打上跨单元标签
        </p>
      </div>

      {/* Folder Tree Picker + Inline Subfolder Create */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FolderPicker
          books={books}
          words={existingWords}
          value={bookId}
          onChange={setBookId}
          label="归属分类 / 目录"
        />
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">
            或在选中目录下新建子目录（选填）
          </label>
          <input
            type="text"
            value={newSubFolderTitle}
            onChange={(e) => setNewSubFolderTitle(e.target.value)}
            placeholder="例如：Unit 3、第4周作业、绘本生词"
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-400"
          />
          <div className="mt-1 text-[11px] text-stone-400">
            填写后将自动在左侧选定目录下创建子文件夹并存入
          </div>
        </div>
      </div>

      {/* Word + Auto Lookup */}
      <div>
        <label className="mb-1 block text-xs font-bold text-stone-600">英文单词 *</label>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !meaning) {
                e.preventDefault();
                void handleAutoLookup();
              }
            }}
            placeholder="输入单词，如 butterfly"
            className="min-w-48 flex-1 rounded-xl border-2 border-amber-200 bg-white px-3.5 py-2.5 text-base font-bold outline-none focus:border-orange-400"
          />
          <button
            type="button"
            disabled={lookingUp || !text.trim()}
            onClick={() => void handleAutoLookup()}
            className="kid-btn inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-amber-500 disabled:opacity-50"
          >
            {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            自动补全
          </button>
          {text.trim() && (
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                void playWordAudio(text.trim(), 'us');
              }}
              className="kid-btn inline-flex items-center gap-1 rounded-xl bg-sky-100 px-3 py-2.5 text-xs font-bold text-sky-700 hover:bg-sky-200"
              title="试听美式发音"
            >
              <Volume2 className="h-4 w-4" />美
            </button>
          )}
          {text.trim() && (
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                void playWordAudio(text.trim(), 'uk');
              }}
              className="kid-btn inline-flex items-center gap-1 rounded-xl bg-indigo-100 px-3 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-200"
              title="试听英式发音"
            >
              <Volume2 className="h-4 w-4" />英
            </button>
          )}
        </div>
        {duplicateInBook && (
          <p className="mt-1 text-xs font-bold text-amber-600">
            提示：当前目录已有「{duplicateInBook.text}」，保存将会更新该词内容。
          </p>
        )}
      </div>

      {/* Meaning + POS */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-bold text-stone-600">中文释义 *</label>
          <input
            type="text"
            value={meaning}
            onChange={(e) => setMeaning(e.target.value)}
            placeholder="例如：蝴蝶"
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-amber-400"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">词性（选填）</label>
          <input
            type="text"
            value={pos}
            onChange={(e) => setPos(e.target.value)}
            placeholder="n. / v. / adj."
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Tags */}
      <TagInput value={tags} onChange={setTags} existingTags={existingTags} />

      {/* Dual Phonetics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">美式音标 (US)</label>
          <input
            type="text"
            value={phoneticUS}
            onChange={(e) => setPhoneticUS(e.target.value)}
            placeholder="/ˈbʌt̬.ɚ.flaɪ/"
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 font-mono text-sm outline-none focus:border-amber-400"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">英式音标 (UK)</label>
          <input
            type="text"
            value={phoneticUK}
            onChange={(e) => setPhoneticUK(e.target.value)}
            placeholder="/ˈbʌt.ə.flaɪ/"
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 font-mono text-sm outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Example + Notes */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">儿童例句（英文）</label>
          <input
            type="text"
            value={exampleEn}
            onChange={(e) => setExampleEn(e.target.value)}
            placeholder="A pretty butterfly flies by."
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm outline-none focus:border-amber-400"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">例句中文翻译</label>
          <input
            type="text"
            value={exampleZh}
            onChange={(e) => setExampleZh(e.target.value)}
            placeholder="一只漂亮的蝴蝶飞过。"
            className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm outline-none focus:border-amber-400"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-bold text-stone-600">家长备注 / 拼读提示（选填）</label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="例如：butter + fly，联想记忆"
          className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm outline-none focus:border-amber-400"
        />
      </div>

      {/* Emoji Anchor */}
      <div>
        <label className="mb-1.5 block text-xs font-bold text-stone-600">配图小图标</label>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            className="w-12 rounded-xl border-2 border-amber-200 bg-white py-1.5 text-center text-xl outline-none"
          />
          {EMOJI_CHOICES.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`rounded-xl px-2 py-1 text-lg transition ${
                emoji === em ? 'bg-amber-200' : 'bg-amber-50 hover:bg-amber-100'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
          {notice}
        </div>
      )}

      <button
        type="submit"
        disabled={saving || !text.trim()}
        className="kid-btn inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-base font-black text-white shadow-[0_4px_0_rgba(234,88,12,0.28)] disabled:opacity-50"
      >
        <Check className="h-5 w-5" />
        {saving ? '保存中...' : '保存到词库'}
      </button>
    </form>
  );
}
