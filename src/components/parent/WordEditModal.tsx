import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { WordBook, WordItem } from '@shared/models';
import { db } from '@/lib/db';
import { normalizeTags } from '@/lib/folderTree';
import { FolderPicker } from '../FolderPicker';
import { TagInput } from '../TagInput';

interface WordEditModalProps {
  word: WordItem;
  books: WordBook[];
  allWords: WordItem[];
  existingTags: string[];
  onClose: () => void;
  onSaved: () => void;
}

export function WordEditModal({
  word,
  books,
  allWords,
  existingTags,
  onClose,
  onSaved,
}: WordEditModalProps) {
  const [bookId, setBookId] = useState(word.bookId);
  const [text, setText] = useState(word.text);
  const [meaning, setMeaning] = useState(word.meaning);
  const [pos, setPos] = useState(word.pos || '');
  const [phoneticUS, setPhoneticUS] = useState(word.phoneticUS);
  const [phoneticUK, setPhoneticUK] = useState(word.phoneticUK);
  const [exampleEn, setExampleEn] = useState(word.exampleEn || '');
  const [exampleZh, setExampleZh] = useState(word.exampleZh || '');
  const [emoji, setEmoji] = useState(word.emoji || '✨');
  const [tags, setTags] = useState<string[]>(word.tags || []);
  const [notes, setNotes] = useState(word.notes || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    try {
      await db.words.put({
        ...word,
        bookId,
        text: text.trim(),
        meaning: meaning.trim() || '（待补充释义）',
        pos: pos.trim() || undefined,
        phoneticUS: phoneticUS.trim(),
        phoneticUK: phoneticUK.trim(),
        exampleEn: exampleEn.trim() || undefined,
        exampleZh: exampleZh.trim() || undefined,
        emoji: emoji.trim() || '✨',
        tags: normalizeTags(tags),
        notes: notes.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSave}
        className="kid-card animate-pop max-h-[90vh] w-full max-w-lg space-y-3.5 overflow-y-auto rounded-3xl p-5 sm:p-6"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-stone-800">编辑单词与归类</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-stone-400 hover:bg-amber-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <FolderPicker
          books={books}
          words={allWords}
          value={bookId}
          onChange={setBookId}
          label="所在目录 / 单元"
        />

        <div className="grid grid-cols-3 gap-2.5">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-bold text-stone-600">英文单词 *</label>
            <input
              type="text"
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-200 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">图标</label>
            <input
              type="text"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-2 text-center text-base"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-bold text-stone-600">中文释义</label>
            <input
              type="text"
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-2 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">词性</label>
            <input
              type="text"
              value={pos}
              onChange={(e) => setPos(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">美式音标</label>
            <input
              type="text"
              value={phoneticUS}
              onChange={(e) => setPhoneticUS(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">英式音标</label>
            <input
              type="text"
              value={phoneticUK}
              onChange={(e) => setPhoneticUK(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-1.5 font-mono text-xs"
            />
          </div>
        </div>

        <TagInput value={tags} onChange={setTags} existingTags={existingTags} />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">英文例句</label>
            <input
              type="text"
              value={exampleEn}
              onChange={(e) => setExampleEn(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-600">例句翻译</label>
            <input
              type="text"
              value={exampleZh}
              onChange={(e) => setExampleZh(e.target.value)}
              className="w-full rounded-xl border-2 border-amber-100 px-3 py-1.5 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-stone-600">家长记忆备注（如自然拼读拆解）</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="例如：el-e-phant，ph 发 /f/ 音"
            className="w-full rounded-xl border-2 border-amber-100 px-3 py-1.5 text-xs"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-2xl border-2 border-amber-100 bg-white py-2.5 text-sm font-bold text-stone-600"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="kid-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-orange-500 py-2.5 text-sm font-black text-white"
          >
            <Check className="h-4 w-4" />
            保存修改
          </button>
        </div>
      </form>
    </div>
  );
}
