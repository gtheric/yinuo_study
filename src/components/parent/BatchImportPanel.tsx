import { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileUp, Loader2, Sparkles, Trash2 } from 'lucide-react';
import type { WordBook, WordItem } from '@shared/models';
import { lookupDictBatch } from '@/lib/api';
import { exportWordsToCsv, parseBatchText } from '@/lib/batchParser';
import { db } from '@/lib/db';
import { collectTagStats, normalizeTags } from '@/lib/folderTree';
import { createInitialMemoryState } from '@/lib/fsrs';
import { FolderPicker } from '../FolderPicker';
import { TagInput } from '../TagInput';

interface BatchImportPanelProps {
  books: WordBook[];
  existingWords: WordItem[];
  defaultBookId?: string;
  onImported: () => void;
}

interface PreviewRow {
  selected: boolean;
  text: string;
  meaning: string;
  phoneticUS: string;
  phoneticUK: string;
  pos: string;
  exampleEn: string;
  exampleZh: string;
  emoji: string;
  isDuplicate: boolean;
}

const SAMPLE_PASTE = `Unit 1 School Things
1. ruler 尺子
2. pencil 铅笔
3. eraser 橡皮
4. crayon 蜡笔
5. schoolbag 书包
6. teacher 老师`;

export function BatchImportPanel({
  books,
  existingWords,
  defaultBookId,
  onImported,
}: BatchImportPanelProps) {
  const activeBooks = useMemo(
    () => books.filter((b) => !b.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [books],
  );
  const existingTags = useMemo(
    () => collectTagStats(existingWords).map((t) => t.tag),
    [existingWords],
  );

  const [rawText, setRawText] = useState('');
  const [bookId, setBookId] = useState(defaultBookId || activeBooks[0]?.id || '');
  const [newSubFolderTitle, setNewSubFolderTitle] = useState('');
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (defaultBookId && activeBooks.some((b) => b.id === defaultBookId)) {
      setBookId(defaultBookId);
    } else if (!bookId && activeBooks[0]) {
      setBookId(activeBooks[0].id);
    }
  }, [defaultBookId, activeBooks]);

  const handleParseAndEnrich = async (inputText = rawText) => {
    const parsed = parseBatchText(inputText);
    if (parsed.items.length === 0) {
      setMessage('没有识别到有效英文单词，请检查格式（例如每行一个单词或“apple 苹果”）');
      return;
    }

    if (parsed.unitHint && !newSubFolderTitle) {
      setNewSubFolderTitle(parsed.unitHint);
    }

    setLoading(true);
    setMessage(null);
    try {
      const enriched = await lookupDictBatch(parsed.items.map((i) => i.text));
      const existingSet = new Set(
        existingWords
          .filter((w) => !w.deletedAt && (!bookId || w.bookId === bookId))
          .map((w) => w.text.toLowerCase()),
      );

      const preview: PreviewRow[] = parsed.items.map((item, idx) => {
        const dict = enriched[idx];
        const isDuplicate = existingSet.has(item.text.toLowerCase());
        return {
          selected: !isDuplicate,
          text: item.text,
          meaning: item.meaning || dict?.meaning || '',
          phoneticUS: dict?.phoneticUS || item.phonetic || '',
          phoneticUK: dict?.phoneticUK || item.phonetic || '',
          pos: dict?.pos || '',
          exampleEn: item.exampleEn || dict?.exampleEn || '',
          exampleZh: dict?.exampleZh || '',
          emoji: dict?.emoji || '✨',
          isDuplicate,
        };
      });

      setRows(preview);
      setMessage(
        `已解析 ${preview.length} 个单词并自动补全音标与释义${
          parsed.skippedCount > 0 ? `（自动跳过 ${parsed.skippedCount} 条重复/无效行）` : ''
        }，请核对目标目录与标签后点击导入。`,
      );
    } catch {
      setMessage('自动补全失败，但你仍可直接手动编辑后导入');
      setRows(
        parsed.items.map((item) => ({
          selected: true,
          text: item.text,
          meaning: item.meaning,
          phoneticUS: item.phonetic || '',
          phoneticUK: item.phonetic || '',
          pos: '',
          exampleEn: item.exampleEn || '',
          exampleZh: '',
          emoji: '✨',
          isDuplicate: false,
        })),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
    void handleParseAndEnrich(text);
    e.target.value = '';
  };

  const handleExportCsv = () => {
    const csv = exportWordsToCsv(books, existingWords);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yinuo-words-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSelected = async () => {
    const chosen = rows.filter((r) => r.selected && r.text.trim());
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
          coverEmoji: parentId ? '📘' : '📗',
          color: parentId ? 'sky' : 'emerald',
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
          title: '批量导入词单',
          coverEmoji: '📗',
          color: 'emerald',
          kind: 'custom',
          sortOrder: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        });
        targetBookId = createdId;
        setBookId(createdId);
      }

      const normalizedBatchTags = normalizeTags(batchTags);
      const newWords: WordItem[] = chosen.map((r, idx) => ({
        id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        bookId: targetBookId,
        text: r.text.trim(),
        phoneticUS: r.phoneticUS.trim(),
        phoneticUK: r.phoneticUK.trim(),
        meaning: r.meaning.trim() || '（待补充释义）',
        pos: r.pos.trim() || undefined,
        exampleEn: r.exampleEn.trim() || undefined,
        exampleZh: r.exampleZh.trim() || undefined,
        emoji: r.emoji.trim() || '✨',
        tags: normalizedBatchTags,
        createdAt: new Date(now.getTime() + idx * 100).toISOString(),
        updatedAt: nowIso,
        deletedAt: null,
      }));

      await db.transaction('rw', [db.words, db.memoryStates], async () => {
        await db.words.bulkPut(newWords);
        await db.memoryStates.bulkPut(newWords.map((w) => createInitialMemoryState(w.id, now)));
      });

      setMessage(`🎉 成功批量导入 ${newWords.length} 个单词！`);
      setRows([]);
      setRawText('');
      onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="kid-card space-y-4 rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-stone-800">批量录入 / CSV 导入导出</h2>
          <p className="text-xs text-stone-500">
            粘贴老师发的词单或导入 CSV，支持直接归入任意多级目录并批量打上标签
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <label className="kid-btn inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100">
            <FileUp className="h-3.5 w-3.5" />
            导入 CSV/TXT
            <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleExportCsv}
            className="kid-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" />
            导出全量 CSV
          </button>
        </div>
      </div>

      {/* Textarea */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="text-xs font-bold text-stone-600">粘贴单词列表（每行一个）</label>
          <button
            type="button"
            onClick={() => setRawText(SAMPLE_PASTE)}
            className="text-xs font-bold text-orange-600 hover:underline"
          >
            填入示例格式
          </button>
        </div>
        <textarea
          rows={6}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={'例如：\nUnit 1\n1. ruler 尺子\n2. pencil 铅笔\nbanana 香蕉'}
          className="w-full rounded-2xl border-2 border-amber-100 bg-amber-50/30 p-3.5 font-mono text-sm outline-none focus:border-amber-400 focus:bg-white"
        />
      </div>

      <button
        type="button"
        disabled={loading || !rawText.trim()}
        onClick={() => void handleParseAndEnrich()}
        className="kid-btn inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 py-3 text-sm font-black text-white shadow-[0_4px_0_rgba(217,119,6,0.25)] hover:bg-amber-500 disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {loading ? '正在查词补全双音标与释义...' : '解析并自动补全音标与释义'}
      </button>

      {message && (
        <div className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
          {message}
        </div>
      )}

      {/* Preview Table */}
      {rows.length > 0 && (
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
                或在选中目录下新建子目录（自动填入识别到的单元名）
              </label>
              <input
                type="text"
                value={newSubFolderTitle}
                onChange={(e) => setNewSubFolderTitle(e.target.value)}
                placeholder="留空则直接导入左侧目录"
                className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <TagInput
            value={batchTags}
            onChange={setBatchTags}
            existingTags={existingTags}
            label="为本批单词统一打标签（选填，例如 听写重点 / 补习班）"
          />

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {rows.map((row, idx) => (
              <div
                key={`${row.text}-${idx}`}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-100 bg-white p-2.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={row.selected}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, selected: e.target.checked } : r)),
                    )
                  }
                  className="h-4 w-4 accent-orange-500"
                />
                <span className="text-xl">{row.emoji}</span>
                <input
                  type="text"
                  value={row.text}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, text: e.target.value } : r)),
                    )
                  }
                  className="w-28 rounded-lg border border-stone-200 px-2 py-1 font-bold"
                />
                <input
                  type="text"
                  value={row.meaning}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, meaning: e.target.value } : r)),
                    )
                  }
                  placeholder="中文释义"
                  className="min-w-28 flex-1 rounded-lg border border-stone-200 px-2 py-1"
                />
                <span className="font-mono text-xs text-stone-400">
                  {row.phoneticUS || row.phoneticUK || '无音标'}
                </span>
                {row.isDuplicate && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                    已有
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={importing || rows.filter((r) => r.selected).length === 0}
            onClick={() => void handleImportSelected()}
            className="kid-btn inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-base font-black text-white shadow-[0_4px_0_rgba(234,88,12,0.28)] disabled:opacity-50"
          >
            <Check className="h-5 w-5" />
            {importing
              ? '导入中...'
              : `一键导入选中的 ${rows.filter((r) => r.selected).length} 个单词`}
          </button>
        </div>
      )}
    </div>
  );
}
