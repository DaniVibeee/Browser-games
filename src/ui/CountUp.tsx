import { useEffect, useState } from 'react';
import { motionScale, usePrefs } from '../settings/prefs';

interface CountUpProps {
  value: number;
  duration?: number;
  /** Receives the currently animated value. */
  format?: (value: number) => string;
}

/** Counts a number up (or down) to `value` with an ease-out curve. */
export function CountUp({ value, duration = 700, format }: CountUpProps) {
  const { prefs } = usePrefs();
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const scaled = duration * motionScale(prefs);
    if (scaled < 8) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / scaled);
      const eased = 1 - Math.pow(1 - progress, 3);
      setShown(value * eased);
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, prefs]);

  return <>{format ? format(shown) : Math.round(shown)}</>;
}
