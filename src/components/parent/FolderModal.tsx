import { useMemo, useState } from 'react';
import { Check, FolderPlus, Layers, X } from 'lucide-react';
import type { FolderColor, FolderKind, WordBook, WordItem } from '@shared/models';
import { db } from '@/lib/db';
import {
  FOLDER_COLOR_CLASSES,
  FOLDER_KIND_META,
  generateBatchUnitBooks,
} from '@/lib/folderTree';
import { FolderPicker } from '../FolderPicker';

interface FolderModalProps {
  initialTab: 'single' | 'batch';
  editingBook?: WordBook | null;
  defaultParentId: string | null;
  books: WordBook[];
  words: WordItem[];
  onClose: () => void;
  onSaved: (createdOrUpdatedId?: string) => void;
}

const EMOJI_OPTIONS = ['🏫', '📘', '📗', '📙', '🎒', '🌟', '📖', '✏️', '🦁', '🎯', '📝', '📂', '🔖', '🚀'];
const COLOR_OPTIONS: Array<{ id: FolderColor; dot: string; name: string }> = [
  { id: 'orange', dot: 'bg-orange-400', name: '暖橙' },
  { id: 'sky', dot: 'bg-sky-400', name: '天蓝' },
  { id: 'purple', dot: 'bg-purple-400', name: '葡萄紫' },
  { id: 'emerald', dot: 'bg-emerald-400', name: '草绿' },
  { id: 'rose', dot: 'bg-rose-400', name: '樱桃粉' },
  { id: 'amber', dot: 'bg-amber-400', name: '阳光黄' },
];

const BATCH_PRESETS = [
  { label: 'Unit 1–6（小学常见）', prefix: 'Unit', start: 1, end: 6 },
  { label: 'Unit 1–8', prefix: 'Unit', start: 1, end: 8 },
  { label: 'Module 1–10（外研）', prefix: 'Module', start: 1, end: 10 },
  { label: 'Week 1–12（补习班）', prefix: 'Week', start: 1, end: 12 },
];

export function FolderModal({
  initialTab,
  editingBook,
  defaultParentId,
  books,
  words,
  onClose,
  onSaved,
}: FolderModalProps) {
  const isEditing = Boolean(editingBook);
  const [tab, setTab] = useState<'single' | 'batch'>(isEditing ? 'single' : initialTab);

  // Single create/edit state
  const [title, setTitle] = useState(editingBook?.title || '');
  const [parentId, setParentId] = useState<string>(
    editingBook ? editingBook.parentId || '' : defaultParentId || '',
  );
  const [kind, setKind] = useState<FolderKind>(
    editingBook?.kind || (defaultParentId ? 'unit' : 'textbook'),
  );
  const [coverEmoji, setCoverEmoji] = useState(
    editingBook?.coverEmoji || FOLDER_KIND_META[defaultParentId ? 'unit' : 'textbook'].defaultEmoji,
  );
  const [color, setColor] = useState<FolderColor>(
    editingBook?.color || FOLDER_KIND_META[defaultParentId ? 'unit' : 'textbook'].defaultColor,
  );
  const [description, setDescription] = useState(editingBook?.description || '');

  // Batch Unit generator state
  const [batchParentId, setBatchParentId] = useState<string>(defaultParentId || '');
  const [newParentTitle, setNewParentTitle] = useState('');
  const [prefix, setPrefix] = useState('Unit');
  const [startNum, setStartNum] = useState(1);
  const [endNum, setEndNum] = useState(6);
  const [batchEmoji, setBatchEmoji] = useState('📘');
  const [batchColor, setBatchColor] = useState<FolderColor>('sky');

  const [saving, setSaving] = useState(false);

  const handleSelectKind = (nextKind: FolderKind) => {
    setKind(nextKind);
    if (!isEditing) {
      setCoverEmoji(FOLDER_KIND_META[nextKind].defaultEmoji);
      setColor(FOLDER_KIND_META[nextKind].defaultColor);
    }
  };

  const batchPreview = useMemo(() => {
    const s = Math.max(1, Math.min(startNum, endNum));
    const e = Math.min(s + 20, Math.max(startNum, endNum));
    const p = prefix.trim() || 'Unit';
    const arr: string[] = [];
    for (let i = s; i <= e; i++) {
      arr.push(p.endsWith('第') ? `${p}${i}单元` : `${p} ${i}`);
    }
    return arr;
  }, [prefix, startNum, endNum]);

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const targetParent = parentId || null;

      if (editingBook) {
        await db.books.put({
          ...editingBook,
          parentId: targetParent,
          title: title.trim(),
          description: description.trim() || undefined,
          coverEmoji: coverEmoji.trim() || '📁',
          color,
          kind,
          updatedAt: nowIso,
        });
        onSaved(editingBook.id);
      } else {
        const siblings = books.filter(
          (b) => !b.deletedAt && (b.parentId ?? null) === targetParent,
        );
        const sortOrder = siblings.reduce((m, b) => Math.max(m, b.sortOrder), -1) + 1;
        const id = `book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await db.books.put({
          id,
          parentId: targetParent,
          title: title.trim(),
          description: description.trim() || undefined,
          coverEmoji: coverEmoji.trim() || '📁',
          color,
          kind,
          sortOrder,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        });
        onSaved(id);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      let resolvedParentId: string | null = batchParentId || null;
      const toInsert: WordBook[] = [];

      if (newParentTitle.trim()) {
        const siblings = books.filter(
          (b) => !b.deletedAt && (b.parentId ?? null) === resolvedParentId,
        );
        const parentBook: WordBook = {
          id: `book-${now.getTime()}-p`,
          parentId: resolvedParentId,
          title: newParentTitle.trim(),
          coverEmoji: '🏫',
          color: 'orange',
          kind: 'textbook',
          sortOrder: siblings.reduce((m, b) => Math.max(m, b.sortOrder), -1) + 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        };
        toInsert.push(parentBook);
        resolvedParentId = parentBook.id;
      }

      const generated = generateBatchUnitBooks({
        parentId: resolvedParentId,
        prefix,
        start: startNum,
        end: endNum,
        coverEmoji: batchEmoji,
        color: batchColor,
        existingBooks: [...books, ...toInsert],
        now,
      });

      toInsert.push(...generated);
      if (toInsert.length > 0) {
        await db.books.bulkPut(toInsert);
      }
      onSaved(resolvedParentId || generated[0]?.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <div className="kid-card animate-pop max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-stone-800">
            {isEditing ? `编辑目录 · ${editingBook?.title}` : '目录与分类管理'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-stone-400 hover:bg-amber-50 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!isEditing && (
          <div className="mt-3 flex gap-1.5 rounded-2xl bg-amber-100/70 p-1">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold ${
                tab === 'single' ? 'bg-white text-orange-600 shadow-xs' : 'text-stone-600'
              }`}
            >
              <FolderPlus className="h-3.5 w-3.5" />
              新建单个目录
            </button>
            <button
              type="button"
              onClick={() => setTab('batch')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold ${
                tab === 'batch' ? 'bg-white text-sky-600 shadow-xs' : 'text-stone-600'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              ⚡ 一键生成 Unit 1–6
            </button>
          </div>
        )}

        {tab === 'single' ? (
          <form onSubmit={handleSaveSingle} className="mt-4 space-y-4">
            {/* Kind Presets */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-stone-600">分类类型</label>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(FOLDER_KIND_META) as FolderKind[]).map((k) => {
                  const meta = FOLDER_KIND_META[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleSelectKind(k)}
                      className={`inline-flex items-center gap-1 rounded-xl border-2 px-2.5 py-1.5 text-xs font-bold transition ${
                        kind === k
                          ? 'border-orange-400 bg-orange-50 text-orange-700'
                          : 'border-amber-100 bg-white text-stone-600'
                      }`}
                    >
                      <span>{meta.defaultEmoji}</span>
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] text-stone-400">{FOLDER_KIND_META[kind].hint}</p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-600">目录名称 *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：二年级上册 PEP、Unit 1、新东方春季班"
                className="w-full rounded-xl border-2 border-amber-200 bg-white px-3.5 py-2.5 text-sm font-bold outline-none focus:border-orange-400"
              />
            </div>

            <FolderPicker
              books={books}
              words={words}
              value={parentId}
              onChange={setParentId}
              allowRoot
              excludeFolderId={editingBook?.id}
              label="上级目录（支持多级嵌套）"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-600">图标</label>
                <div className="flex flex-wrap gap-1">
                  {EMOJI_OPTIONS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setCoverEmoji(em)}
                      className={`rounded-lg px-1.5 py-1 text-base ${
                        coverEmoji === em ? 'bg-amber-200' : 'bg-amber-50 hover:bg-amber-100'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-stone-600">主题色</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setColor(c.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border-2 px-2.5 py-1 text-xs font-bold ${
                        color === c.id ? 'border-stone-700 bg-white' : 'border-transparent bg-stone-50'
                      }`}
                    >
                      <span className={`h-3 w-3 rounded-full ${c.dot}`} />
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-600">备注说明（选填）</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="例如：期中前必背词汇"
                className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm outline-none focus:border-amber-400"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-2xl border-2 border-amber-100 bg-white py-3 text-sm font-bold text-stone-600"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="kid-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-orange-500 py-3 text-sm font-black text-white shadow-[0_3px_0_rgba(194,65,12,0.3)] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {isEditing ? '保存修改' : '创建目录'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSaveBatch} className="mt-4 space-y-4">
            <p className="rounded-2xl bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-sky-800">
              适合新学期开课或报补习班时，一次性在某个目录下批量建好 Unit 1–6、Module 1–10 或 Week 1–12！
            </p>

            <FolderPicker
              books={books}
              words={words}
              value={batchParentId}
              onChange={setBatchParentId}
              allowRoot
              rootLabel="🌐 放在顶层目录"
              label="放在哪个上级目录下？"
            />

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-600">
                顺手新建学期/课程父目录（选填，例如「三年级上册 PEP」）
              </label>
              <input
                type="text"
                value={newParentTitle}
                onChange={(e) => setNewParentTitle(e.target.value)}
                placeholder="留空则直接建在上面选中的目录内"
                className="w-full rounded-xl border-2 border-amber-100 bg-white px-3.5 py-2 text-sm outline-none focus:border-sky-400"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {BATCH_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setPrefix(p.prefix);
                    setStartNum(p.start);
                    setEndNum(p.end);
                  }}
                  className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 hover:bg-amber-200"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-600">前缀</label>
                <input
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-600">起始序号</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={startNum}
                  onChange={(e) => setStartNum(Number(e.target.value))}
                  className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-600">结束序号</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={endNum}
                  onChange={(e) => setEndNum(Number(e.target.value))}
                  className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-stone-600">图标与颜色：</span>
              {['📘', '📗', '📙', '📝', '🎒'].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setBatchEmoji(em)}
                  className={`rounded-lg px-2 py-1 ${batchEmoji === em ? 'bg-sky-200' : 'bg-stone-100'}`}
                >
                  {em}
                </button>
              ))}
              {COLOR_OPTIONS.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setBatchColor(c.id)}
                  className={`h-6 w-6 rounded-full ${c.dot} ${
                    batchColor === c.id ? 'ring-2 ring-stone-700 ring-offset-2' : ''
                  }`}
                />
              ))}
            </div>

            <div className="rounded-2xl bg-amber-50/70 p-3">
              <div className="mb-1.5 text-[11px] font-bold text-stone-500">
                将自动生成以下 {batchPreview.length} 个子目录（已有重名会自动跳过）：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {batchPreview.map((name) => (
                  <span
                    key={name}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${FOLDER_COLOR_CLASSES[batchColor].badge}`}
                  >
                    {batchEmoji} {name}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-2xl border-2 border-amber-100 bg-white py-3 text-sm font-bold text-stone-600"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="kid-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-sky-500 py-3 text-sm font-black text-white shadow-[0_3px_0_rgba(2,132,199,0.3)] disabled:opacity-50"
              >
                <Layers className="h-4 w-4" />
                一键生成 {batchPreview.length} 个目录
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
