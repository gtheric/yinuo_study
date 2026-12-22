import { useEffect, useMemo, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import type { OcrWordCandidate, WordBook, WordItem } from '@shared/models';
import { fetchOcrStatus, parseTextbookPhoto } from '@/lib/api';
import { db } from '@/lib/db';
import { collectTagStats, normalizeTags } from '@/lib/folderTree';
import { createInitialMemoryState } from '@/lib/fsrs';
import { FolderPicker } from '../FolderPicker';
import { TagInput } from '../TagInput';

interface OcrImportPanelProps {
  books: WordBook[];
  existingWords: WordItem[];
  defaultBookId?: string;
  onImported: () => void;
}

interface EditableCandidate extends OcrWordCandidate {
  selected: boolean;
  isDuplicate: boolean;
}

async function compressImageToDataUrl(file: Blob, maxSide = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片格式不支持'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function OcrImportPanel({
  books,
  existingWords,
  defaultBookId,
  onImported,
}: OcrImportPanelProps) {
  const activeBooks = useMemo(
    () => books.filter((b) => !b.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [books],
  );
  const existingTags = useMemo(
    () => collectTagStats(existingWords).map((t) => t.tag),
    [existingWords],
  );

  const [ocrStatus, setOcrStatus] = useState<{ configured: boolean; model: string | null } | null>(
    null,
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [bookId, setBookId] = useState(defaultBookId || activeBooks[0]?.id || '');
  const [newSubFolderTitle, setNewSubFolderTitle] = useState('');
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void fetchOcrStatus().then(setOcrStatus);
  }, []);

  useEffect(() => {
    if (defaultBookId && activeBooks.some((b) => b.id === defaultBookId)) {
      setBookId(defaultBookId);
    } else if (!bookId && activeBooks[0]) {
      setBookId(activeBooks[0].id);
    }
  }, [defaultBookId, activeBooks]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            void processImageBlob(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [bookId, existingWords]);

  const processImageBlob = async (file: Blob) => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPreviewUrl(dataUrl);
      const result = await parseTextbookPhoto(dataUrl);
      if (result.unitHint && !newSubFolderTitle) {
        setNewSubFolderTitle(result.unitHint);
      }
      const existingSet = new Set(
        existingWords.filter((w) => !w.deletedAt).map((w) => w.text.toLowerCase()),
      );
      const list: EditableCandidate[] = result.words.map((w) => {
        const isDuplicate = existingSet.has(w.text.toLowerCase());
        return {
          ...w,
          selected: !isDuplicate,
          isDuplicate,
        };
      });
      setCandidates(list);
      setNotice(
        list.length > 0
          ? `识别出 ${list.length} 个课本单词并已补全美/英双音标，选好目录与标签后即可导入。`
          : '图片里没有识别到单词，请换一张更清晰的课本单词表照片重试。',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '拍照识别失败');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processImageBlob(file);
    e.target.value = '';
  };

  const handleImport = async () => {
    const chosen = candidates.filter((c) => c.selected && c.text.trim());
    if (chosen.length === 0) return;

    setImporting(true);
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
          coverEmoji: '📘',
          color: 'sky',
          kind: 'unit',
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
          title: '课本拍照导入',
          coverEmoji: '📸',
          color: 'orange',
          kind: 'textbook',
          sortOrder: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        });
        targetBookId = createdId;
        setBookId(createdId);
      }

      const normalizedBatchTags = normalizeTags(batchTags);
      const items: WordItem[] = chosen.map((c, idx) => ({
        id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        bookId: targetBookId,
        text: c.text.trim(),
        phoneticUS: c.phoneticUS?.trim() || '',
        phoneticUK: c.phoneticUK?.trim() || '',
        meaning: c.meaning.trim() || '（待补充释义）',
        pos: c.pos?.trim() || undefined,
        exampleEn: c.exampleEn?.trim() || undefined,
        exampleZh: c.exampleZh?.trim() || undefined,
        emoji: c.emoji?.trim() || '✨',
        tags: normalizedBatchTags,
        createdAt: new Date(now.getTime() + idx * 100).toISOString(),
        updatedAt: nowIso,
        deletedAt: null,
      }));

      await db.transaction('rw', [db.words, db.memoryStates], async () => {
        await db.words.bulkPut(items);
        await db.memoryStates.bulkPut(items.map((w) => createInitialMemoryState(w.id, now)));
      });

      setNotice(`🎉 成功导入 ${items.length} 个课本单词！`);
      setCandidates([]);
      setPreviewUrl(null);
      onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="kid-card space-y-4 rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-stone-800">📷 拍照 OCR 导入课本单词表</h2>
          <p className="text-xs text-stone-500">
            手机拍照或电脑粘贴截图（Cmd+V），自动识别单元名和词表并归入指定目录
          </p>
        </div>
        {ocrStatus && (
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              ocrStatus.configured
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {ocrStatus.configured ? `✅ 已接入：${ocrStatus.model}` : '⚙️ 待配置视觉模型 Key'}
          </span>
        )}
      </div>

      {ocrStatus && !ocrStatus.configured && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-900">
          <div className="font-extrabold">如何启用拍照 OCR（通用 OpenAI 兼容视觉接口）：</div>
          <p className="mt-1 leading-relaxed text-amber-800">
            在项目根目录 <code className="rounded bg-white px-1.5 py-0.5">.env</code> 中配置以下 3
            项后重启服务即可，自由支持通义千问 VL（DashScope）、豆包视觉、Gemini 或 OpenAI：
          </p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-stone-900 p-3 text-[11px] text-amber-200">
{`OCR_API_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
OCR_API_KEY=sk-你的Key
OCR_MODEL=qwen-vl-max`}
          </pre>
        </div>
      )}

      {/* Upload / Camera Dropzone */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="kid-btn flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50/50 p-6 text-center hover:bg-orange-50">
          <Camera className="h-8 w-8 text-orange-500" />
          <span className="text-sm font-extrabold text-orange-700">手机拍照识别课本</span>
          <span className="text-xs text-stone-500">自动压缩上传，过滤页码和序号</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        <label className="kid-btn flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/50 p-6 text-center hover:bg-sky-50">
          <ImagePlus className="h-8 w-8 text-sky-500" />
          <span className="text-sm font-extrabold text-sky-700">选择相册图片 / 粘贴截图</span>
          <span className="text-xs text-stone-500">支持 JPG / PNG / WebP（可直接 Cmd+V）</span>
          <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
        </label>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-amber-50 py-6 text-sm font-bold text-amber-800">
          <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
          正在识别课本单词表并自动补全美/英音标...
        </div>
      )}

      {previewUrl && (
        <div className="overflow-hidden rounded-2xl border border-amber-100 bg-stone-50 p-2">
          <img
            src={previewUrl}
            alt="课本照片预览"
            className="mx-auto max-h-56 rounded-xl object-contain"
          />
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-700">
          {notice}
        </div>
      )}

      {candidates.length > 0 && (
        <div className="space-y-4 border-t-2 border-amber-100 pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FolderPicker
              books={books}
              words={existingWords}
              value={bookId}
              onChange={setBookId}
              label="导入到目标目录"
            />
            <div>
              <label className="mb-1 block text-xs font-bold text-stone-600">
                或在选中目录下新建子单元（自动识别单元名）
              </label>
              <input
                type="text"
                value={newSubFolderTitle}
                onChange={(e) => setNewSubFolderTitle(e.target.value)}
                placeholder="例如：Unit 3（留空则直接放进左侧目录）"
                className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <TagInput
            value={batchTags}
            onChange={setBatchTags}
            existingTags={existingTags}
            label="为本批课本词打标签（选填）"
          />

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {candidates.map((item, idx) => (
              <div
                key={`${item.text}-${idx}`}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-100 bg-white p-2.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={item.selected}
                  onChange={(e) =>
                    setCandidates((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, selected: e.target.checked } : c)),
                    )
                  }
                  className="h-4 w-4 accent-orange-500"
                />
                <span className="text-xl">{item.emoji || '✨'}</span>
                <input
                  type="text"
                  value={item.text}
                  onChange={(e) =>
                    setCandidates((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, text: e.target.value } : c)),
                    )
                  }
                  className="w-28 rounded-lg border border-stone-200 px-2 py-1 font-bold"
                />
                <input
                  type="text"
                  value={item.meaning}
                  onChange={(e) =>
                    setCandidates((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, meaning: e.target.value } : c)),
                    )
                  }
                  className="min-w-28 flex-1 rounded-lg border border-stone-200 px-2 py-1"
                />
                <span className="font-mono text-xs text-stone-400">
                  {item.phoneticUS || item.phoneticUK || ''}
                </span>
                {item.isDuplicate && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                    已有
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setCandidates((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={importing || candidates.filter((c) => c.selected).length === 0}
            onClick={() => void handleImport()}
            className="kid-btn inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-base font-black text-white shadow-[0_4px_0_rgba(234,88,12,0.28)] disabled:opacity-50"
          >
            <Check className="h-5 w-5" />
            {importing
              ? '导入中...'
              : `一键导入 ${candidates.filter((c) => c.selected).length} 个识别单词`}
          </button>
        </div>
      )}
    </div>
  );
}
