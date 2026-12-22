import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { WordBook } from '@shared/models';
import { FOLDER_COLOR_CLASSES, type FolderNode } from '@/lib/folderTree';

interface FolderTreeNavProps {
  roots: FolderNode[];
  totalWordsCount: number;
  selectedFolderId: string; // 'all' or bookId
  onSelectFolder: (folderId: string) => void;
  editable?: boolean;
  onCreateFolder?: (parentId: string | null) => void;
  onBatchCreateUnits?: (parentId: string | null) => void;
  onEditFolder?: (book: WordBook) => void;
  onDeleteFolder?: (book: WordBook) => void;
}

export function FolderTreeNav({
  roots,
  totalWordsCount,
  selectedFolderId,
  onSelectFolder,
  editable = false,
  onCreateFolder,
  onBatchCreateUnits,
  onEditFolder,
  onDeleteFolder,
}: FolderTreeNavProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNode = (node: FolderNode) => {
    const { book, children, depth, totalWordCount } = node;
    const isSelected = selectedFolderId === book.id;
    const isCollapsed = Boolean(collapsed[book.id]);
    const colorStyle = FOLDER_COLOR_CLASSES[book.color || 'amber'];

    return (
      <div key={book.id} className="select-none">
        <div
          className={`group flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-bold transition ${
            isSelected
              ? `${colorStyle.activeBg} shadow-xs`
              : 'text-stone-700 hover:bg-amber-50'
          }`}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (children.length > 0) toggleCollapse(book.id);
            }}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${
              children.length > 0
                ? isSelected
                  ? 'text-white/90 hover:bg-white/20'
                  : 'text-stone-400 hover:bg-amber-100'
                : 'invisible'
            }`}
            aria-label={isCollapsed ? '展开子目录' : '折叠子目录'}
          >
            {isCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectFolder(book.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <span className="shrink-0 text-base">{book.coverEmoji || '📁'}</span>
            <span className="truncate">{book.title}</span>
          </button>

          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
              isSelected ? 'bg-white/25 text-white' : 'bg-stone-100 text-stone-500'
            }`}
          >
            {totalWordCount}
          </span>

          {editable && (
            <div
              className={`ml-0.5 flex shrink-0 items-center gap-0.5 ${
                isSelected ? 'opacity-100' : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100'
              } transition`}
            >
              {onCreateFolder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCreateFolder(book.id);
                  }}
                  title="在此目录下新建子目录"
                  className={`rounded p-1 ${
                    isSelected ? 'hover:bg-white/20' : 'text-stone-400 hover:bg-amber-100 hover:text-orange-600'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
              {onEditFolder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditFolder(book);
                  }}
                  title="编辑/移动目录"
                  className={`rounded p-1 ${
                    isSelected ? 'hover:bg-white/20' : 'text-stone-400 hover:bg-amber-100 hover:text-sky-600'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              {onDeleteFolder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFolder(book);
                  }}
                  title="删除目录"
                  className={`rounded p-1 ${
                    isSelected ? 'hover:bg-white/20' : 'text-stone-400 hover:bg-rose-100 hover:text-rose-600'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {!isCollapsed && children.length > 0 && (
          <div className="mt-0.5 space-y-0.5">{children.map(renderNode)}</div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => onSelectFolder('all')}
        className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-extrabold transition ${
          selectedFolderId === 'all'
            ? 'bg-orange-500 text-white shadow-xs'
            : 'bg-amber-50/70 text-stone-700 hover:bg-amber-100/70'
        }`}
      >
        <span className="flex items-center gap-2">
          <span className="text-base">📚</span>
          <span>全部词库</span>
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] ${
            selectedFolderId === 'all' ? 'bg-white/25 text-white' : 'bg-white text-stone-500'
          }`}
        >
          {totalWordsCount}
        </span>
      </button>

      <div className="max-h-96 space-y-0.5 overflow-y-auto pr-0.5">
        {roots.map(renderNode)}
        {roots.length === 0 && (
          <div className="rounded-xl border border-dashed border-amber-200 p-3 text-center text-xs text-stone-400">
            还没有目录，点击下方新建分类吧
          </div>
        )}
      </div>

      {editable && (
        <div className="mt-1 grid grid-cols-2 gap-1.5 border-t border-amber-100 pt-2.5">
          {onCreateFolder && (
            <button
              type="button"
              onClick={() => onCreateFolder(null)}
              className="kid-btn inline-flex items-center justify-center gap-1 rounded-xl bg-amber-100 px-2.5 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-200"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              新建分类
            </button>
          )}
          {onBatchCreateUnits && (
            <button
              type="button"
              onClick={() =>
                onBatchCreateUnits(selectedFolderId === 'all' ? null : selectedFolderId)
              }
              className="kid-btn inline-flex items-center justify-center gap-1 rounded-xl bg-sky-100 px-2.5 py-2 text-xs font-extrabold text-sky-800 hover:bg-sky-200"
            >
              <Layers className="h-3.5 w-3.5" />
              批量 Unit
            </button>
          )}
        </div>
      )}
    </div>
  );
}
