import type { MemoryState } from '@shared/models';
import { getMasteryLevel, MASTERY_META } from '@/lib/fsrs';

export function MasteryBadge({ memory }: { memory?: MemoryState }) {
  const level = getMasteryLevel(memory);
  const meta = MASTERY_META[level];
  return (
    <span
      title={meta.tip}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${meta.colorClass}`}
    >
      <span>{meta.emoji}</span>
      <span>{meta.label}</span>
    </span>
  );
}
