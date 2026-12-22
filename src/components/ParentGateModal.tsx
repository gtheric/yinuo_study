import { useEffect, useRef, useState } from 'react';
import { Lock, X } from 'lucide-react';

interface ParentGateModalProps {
  expectedPasscode: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export function ParentGateModal({
  expectedPasscode,
  onSuccess,
  onCancel,
}: ParentGateModalProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim() === expectedPasscode) {
      onSuccess();
      return;
    }
    setError(true);
    setValue('');
    inputRef.current?.focus();
    setTimeout(() => setError(false), 600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      onClick={onCancel}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`kid-card animate-pop w-full max-w-sm space-y-4 rounded-3xl p-6 text-center ${
          error ? 'animate-wiggle' : ''
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-1.5 text-sm font-black text-stone-800">
            <Lock className="h-4 w-4 text-orange-500" />
            家长验证
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl p-1 text-stone-400 hover:bg-amber-50 hover:text-stone-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-xs text-stone-500">
          这里是爸爸妈妈管理词库的地方，请输入家长密码进入
        </p>

        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(false);
          }}
          placeholder="请输入家长密码"
          className={`w-full rounded-2xl border-2 px-4 py-3 text-center text-lg font-black tracking-widest outline-none transition ${
            error
              ? 'border-rose-400 bg-rose-50 text-rose-700'
              : 'border-amber-200 bg-white text-stone-800 focus:border-orange-400'
          }`}
        />

        {error && (
          <div className="text-xs font-bold text-rose-600">
            密码不对哦，请找爸爸妈妈输入
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-2xl border-2 border-amber-100 bg-white py-2.5 text-sm font-bold text-stone-500 hover:bg-amber-50"
          >
            返回乐园
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="kid-btn flex-1 rounded-2xl bg-gradient-to-r from-orange-400 to-amber-400 py-2.5 text-sm font-black text-white shadow-[0_3px_0_rgba(234,88,12,0.28)] disabled:opacity-50"
          >
            确认进入
          </button>
        </div>
      </form>
    </div>
  );
}
