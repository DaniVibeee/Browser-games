import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type MotionPref = 'full' | 'fast' | 'off';

export interface Prefs {
  /** Animation speed preference. `off` also short-circuits CSS transitions. */
  motion: MotionPref;
  sound: boolean;
  /** 0..1 */
  volume: number;
  /** Tetris horizontal auto-shift delay in ms. */
  das: number;
  /** Tetris auto-repeat rate in ms (0 = instant). */
  arr: number;
}

const KEY = 'cointable.prefs.v1';

function limit(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function defaults(): Prefs {
  let reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    /* ignore */
  }
  return {
    motion: reduced ? 'fast' : 'full',
    sound: true,
    volume: 0.6,
    das: 133,
    arr: 28,
  };
}

function read(): Prefs {
  const base = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      motion: parsed.motion === 'fast' || parsed.motion === 'off' ? parsed.motion : parsed.motion === 'full' ? 'full' : base.motion,
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : base.sound,
      volume: limit(parsed.volume, 0, 1, base.volume),
      das: limit(parsed.das, 40, 300, base.das),
      arr: limit(parsed.arr, 0, 120, base.arr),
    };
  } catch {
    return base;
  }
}

interface PrefsValue {
  prefs: Prefs;
  update: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  reset: () => void;
}

const PrefsContext = createContext<PrefsValue | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(read);

  useEffect(() => {
    document.documentElement.dataset.motion = prefs.motion;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable */
    }
  }, [prefs]);

  const update = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setPrefs((current) => ({ ...current, [key]: value }));
  }, []);

  const reset = useCallback(() => setPrefs(defaults()), []);

  const value = useMemo<PrefsValue>(() => ({ prefs, update, reset }), [prefs, update, reset]);

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs must be used inside PrefsProvider');
  return ctx;
}

/** Multiplier for JS-driven animations, matching the CSS `--motion` variable. */
export function motionScale(prefs: Prefs): number {
  if (prefs.motion === 'off') return 0.0001;
  if (prefs.motion === 'fast') return 0.55;
  return 1;
}
