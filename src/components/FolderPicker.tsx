import { useMemo } from 'react';
import type { WordBook, WordItem } from '@shared/models';
import {
  buildFolderTree,
  canMoveFolder,
  flattenFolderTree,
  getFolderFullPath,
} from '@/lib/folderTree';

interface FolderPickerProps {
  books: WordBook[];
  words?: WordItem[];
  value: string; // bookId or '' for root
  onChange: (folderId: string) => void;
  allowRoot?: boolean;
  rootLabel?: string;
  excludeFolderId?: string;
  label?: string;
  showBreadcrumb?: boolean;
}

export function FolderPicker({
  books,
  words = [],
  value,
  onChange,
  allowRoot = false,
  rootLabel = '🌐 作为顶层分类（无上级目录）',
  excludeFolderId,
  label,
  showBreadcrumb = true,
}: FolderPickerProps) {
  const flatNodes = useMemo(() => {
    const roots = buildFolderTree(books, words);
    return flattenFolderTree(roots).filter(
      (n) => !excludeFolderId || canMoveFolder(books, excludeFolderId, n.book.id),
    );
  }, [books, words, excludeFolderId]);

  const breadcrumb = useMemo(() => {
    if (!value) return allowRoot ? '顶层根目录' : '';
    return getFolderFullPath(books, value);
  }, [books, value, allowRoot]);

  return (
    <div>
      {label && <label className="mb-1 block text-xs font-bold text-stone-600">{label}</label>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border-2 border-amber-100 bg-white px-3 py-2.5 text-sm font-semibold text-stone-800 outline-none focus:border-amber-400"
      >
        {allowRoot && <option value="">{rootLabel}</option>}
        {flatNodes.map((node) => {
          const indent = node.depth > 0 ? `${'　'.repeat(node.depth)}└─ ` : '';
          return (
            <option key={node.book.id} value={node.book.id}>
              {indent}
              {node.book.coverEmoji} {node.book.title}
              {words.length > 0 ? ` (${node.totalWordCount})` : ''}
            </option>
          );
        })}
      </select>
      {showBreadcrumb && breadcrumb && (
        <div className="mt-1 truncate text-[11px] font-semibold text-stone-400">
          当前路径：{breadcrumb}
        </div>
      )}
    </div>
  );
}
