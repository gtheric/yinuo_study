import { Volume2 } from 'lucide-react';
import type { Accent } from '@shared/models';
import { playWordAudio, unlockAudio } from '@/lib/audioPlayer';

interface AudioButtonProps {
  word: string;
  phoneticUS?: string;
  phoneticUK?: string;
  accent: Accent;
  onAccentChange?: (next: Accent) => void;
  size?: 'sm' | 'md' | 'lg';
  showBothPhonetics?: boolean;
}

export function AudioButton({
  word,
  phoneticUS,
  phoneticUK,
  accent,
  onAccentChange,
  size = 'md',
  showBothPhonetics = false,
}: AudioButtonProps) {
  const activePhonetic = accent === 'uk' ? phoneticUK || phoneticUS : phoneticUS || phoneticUK;

  const handlePlay = (slow = false, overrideAccent?: Accent) => {
    unlockAudio();
    void playWordAudio(word, overrideAccent ?? accent, { slow });
  };

  if (size === 'sm') {
    return (
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handlePlay(false);
          }}
          className="kid-btn inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-200"
          title="标准朗读"
        >
          <Volume2 className="h-3.5 w-3.5" />
          <span>{accent === 'uk' ? '英' : '美'}</span>
          {activePhonetic && <span className="font-mono font-normal">{activePhonetic}</span>}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handlePlay(true);
          }}
          className="kid-btn inline-flex items-center rounded-full bg-sky-100 px-2 py-1 text-xs font-bold text-sky-700 hover:bg-sky-200"
          title="慢速跟读"
        >
          🐢
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => handlePlay(false)}
          className={`kid-btn inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-orange-400 to-amber-400 font-bold text-white shadow-[0_4px_0_rgba(234,88,12,0.28)] hover:brightness-105 ${
            size === 'lg' ? 'px-6 py-3 text-lg' : 'px-4 py-2 text-sm'
          }`}
        >
          <Volume2 className={size === 'lg' ? 'h-6 w-6' : 'h-4 w-4'} />
          <span>{size === 'lg' ? '听一听' : '读一读'}</span>
        </button>

        <button
          type="button"
          onClick={() => handlePlay(true)}
          className={`kid-btn inline-flex items-center gap-1.5 rounded-full bg-sky-100 font-bold text-sky-800 shadow-[0_3px_0_rgba(14,116,144,0.16)] hover:bg-sky-200 ${
            size === 'lg' ? 'px-4 py-3 text-base' : 'px-3.5 py-2 text-sm'
          }`}
          title="慢速清晰跟读"
        >
          <span>🐢</span>
          <span>慢一点</span>
        </button>

        {onAccentChange && (
          <div className="inline-flex rounded-full bg-amber-100/80 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                onAccentChange('us');
                handlePlay(false, 'us');
              }}
              className={`rounded-full px-2.5 py-1 transition ${
                accent === 'us' ? 'bg-white text-orange-600 shadow-sm' : 'text-amber-800/70'
              }`}
            >
              美
            </button>
            <button
              type="button"
              onClick={() => {
                onAccentChange('uk');
                handlePlay(false, 'uk');
              }}
              className={`rounded-full px-2.5 py-1 transition ${
                accent === 'uk' ? 'bg-white text-orange-600 shadow-sm' : 'text-amber-800/70'
              }`}
            >
              英
            </button>
          </div>
        )}
      </div>

      {showBothPhonetics ? (
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-stone-500">
          {phoneticUS && (
            <button
              type="button"
              onClick={() => handlePlay(false, 'us')}
              className="rounded-full bg-stone-100 px-2.5 py-0.5 font-mono hover:bg-amber-100"
            >
              美 {phoneticUS}
            </button>
          )}
          {phoneticUK && (
            <button
              type="button"
              onClick={() => handlePlay(false, 'uk')}
              className="rounded-full bg-stone-100 px-2.5 py-0.5 font-mono hover:bg-amber-100"
            >
              英 {phoneticUK}
            </button>
          )}
        </div>
      ) : (
        activePhonetic && (
          <span className="font-mono text-sm text-stone-500">
            {accent === 'uk' ? '英 ' : '美 '}
            {activePhonetic}
          </span>
        )
      )}
    </div>
  );
}
