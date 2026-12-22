import type { Accent } from '@shared/models';
import { db } from './db';

let sharedAudio: HTMLAudioElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let currentObjectUrl: string | null = null;

function getAudioElement(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

export function unlockAudio(): void {
  try {
    if (typeof window === 'undefined') return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx && !sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

export function speakWithWebSpeech(text: string, accent: Accent, slow = false): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    utter.rate = slow ? 0.68 : 0.92;
    utter.pitch = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = accent === 'uk' ? 'en-gb' : 'en-us';
    const match =
      voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (match) utter.voice = match;

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export async function playWordAudio(
  word: string,
  accent: Accent,
  options: { slow?: boolean } = {},
): Promise<void> {
  const cleaned = word.trim();
  if (!cleaned) return;
  const slow = Boolean(options.slow);
  const cacheKey = `${accent}:${cleaned.toLowerCase()}`;

  try {
    let blob: Blob | null = null;
    const cached = await db.audioCache.get(cacheKey);
    if (cached?.blob && cached.blob.size > 200) {
      blob = cached.blob;
    } else if (typeof navigator === 'undefined' || navigator.onLine) {
      const url = `/api/dict/audio?word=${encodeURIComponent(cleaned)}&accent=${accent}`;
      const res = await fetch(url);
      if (res.ok) {
        const fetchedBlob = await res.blob();
        if (fetchedBlob.size > 200) {
          blob = fetchedBlob;
          db.audioCache
            .put({ key: cacheKey, blob: fetchedBlob, updatedAt: new Date().toISOString() })
            .catch(() => undefined);
        }
      }
    }

    if (blob) {
      const audio = getAudioElement();
      audio.pause();
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
      }
      currentObjectUrl = URL.createObjectURL(blob);
      audio.src = currentObjectUrl;
      audio.playbackRate = slow ? 0.72 : 1.0;
      await audio.play();
      return;
    }
  } catch {
    // fallback to browser TTS
  }

  speakWithWebSpeech(cleaned, accent, slow);
}

export function playSentenceAudio(sentence: string, accent: Accent, slow = false): void {
  const cleaned = sentence.trim();
  if (!cleaned) return;
  speakWithWebSpeech(cleaned, accent, slow);
}

export function playChime(type: 'correct' | 'gentle' | 'celebrate', enabled = true): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const notes =
      type === 'correct'
        ? [523.25, 659.25] // C5 -> E5 warm chime
        : type === 'celebrate'
          ? [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6
          : [349.23, 311.13]; // soft gentle nudge

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.25);
    });
  } catch {
    // ignore audio synth errors
  }
}
