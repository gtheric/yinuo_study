import { useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';
import { normalizeTags, RECOMMENDED_TAGS } from '@/lib/folderTree';

interface TagInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  existingTags?: string[];
  label?: string;
  placeholder?: string;
}

export function TagInput({
  value,
  onChange,
  existingTags = [],
  label = '标签（便于跨单元快速筛选，如 听写重点 / 动物）',
  placeholder = '输入标签按回车添加，例如 听写重点',
}: TagInputProps) {
  const [draft, setDraft] = useState('');

  const addTag = (raw: string) => {
    const parts = raw.split(/[,，、;\s]+/).filter(Boolean);
    if (parts.length === 0) return;
    onChange(normalizeTags([...value, ...parts]));
    setDraft('');
  };

  const removeTag = (tag: string) => {
    onChange(value.filter((t) => t !== tag));
  };

  const suggestions = normalizeTags([...existingTags, ...RECOMMENDED_TAGS])
    .filter((t) => !value.some((cur) => cur.toLowerCase() === t.toLowerCase()))
    .slice(0, 10);

  return (
    <div className="space-y-2">
      {label && (
        <label className="flex items-center gap-1 text-xs font-bold text-stone-600">
          <Tag className="h-3.5 w-3.5 text-amber-500" />
          <span>{label}</span>
        </label>
      )}

      {/* Selected Tags + Input */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-amber-100 bg-white px-2.5 py-2 focus-within:border-amber-400">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-extrabold text-orange-700"
          >
            #{tag}
            <button
              type="button"
              onClick={() => removeTag(tag)}
              className="rounded-full hover:bg-orange-200"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <div className="flex min-w-36 flex-1 items-center gap-1">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addTag(draft);
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent px-1 py-0.5 text-xs font-semibold outline-none"
          />
          {draft.trim() && (
            <button
              type="button"
              onClick={() => addTag(draft)}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-amber-400 px-2 py-1 text-[11px] font-bold text-white"
            >
              <Plus className="h-3 w-3" />
              添加
            </button>
          )}
        </div>
      </div>

      {/* Quick Suggestions */}
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-stone-400">快捷标签：</span>
          {suggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => addTag(tag)}
              className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-stone-600 hover:bg-amber-100 hover:text-orange-700"
            >
              + {tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
