import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { SoloProps } from '../registry';
import { GameBar } from '../../ui/GameBar';
import { formatCoins } from '../../chips/stats';
import { sfx } from '../../sound/sound';
import type { Fish } from './logic';
import {
  BITE_WINDOW_MS,
  inZone,
  MAX_STRIKES,
  pickFish,
  POWER_PERIOD_MS,
  randomZone,
  triangle,
} from './logic';

type Phase = 'idle' | 'power' | 'waiting' | 'bite' | 'reeling' | 'caught' | 'lost';

function FishArt({ color }: { color: string }) {
  return (
    <svg className="fish-art" viewBox="0 0 120 70" aria-hidden>
      <path
        d="M8 35c14-18 36-24 56-17 9 3 16 9 20 17-4 8-11 14-20 17-20 7-42 1-56-17Z"
        fill={color}
        stroke="rgba(0,0,0,0.3)"
        strokeWidth="2"
      />
      <path d="M84 35l22-13v26L84 35Z" fill={color} stroke="rgba(0,0,0,0.3)" strokeWidth="2" />
      <circle cx="36" cy="29" r="3.6" fill="#0d1b2a" />
      <path d="M20 35c6-3 12-3 18 0-6 4-12 4-18 0Z" fill="#fff" opacity="0.35" />
    </svg>
  );
}

export function FishingSolo({ onFinish }: SoloProps) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('idle');
  const [earned, setEarned] = useState(0);
  const [catches, setCatches] = useState(0);
  const [power, setPower] = useState(0);
  const [fish, setFish] = useState<Fish | null>(null);
  const [progress, setProgress] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const [zone, setZone] = useState(() => randomZone());
  const [message, setMessage] = useState('');
  const [reelKey, setReelKey] = useState(0);
  const [castSeq, setCastSeq] = useState(0);

  const phaseRef = useRef<Phase>('idle');
  const startRef = useRef(0);
  const biteTimer = useRef<number | null>(null);
  const timers = useRef<number[]>([]);
  const finishedRef = useRef(false);

  const setPhaseSafe = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      if (biteTimer.current) window.clearTimeout(biteTimer.current);
    },
    [],
  );

  const cast = () => {
    setMessage('');
    setFish(null);
    setProgress(0);
    setStrikes(0);
    startRef.current = performance.now();
    setPhaseSafe('power');
  };

  const lockPower = () => {
    const value = triangle((performance.now() - startRef.current) / POWER_PERIOD_MS);
    setPower(value);
    setCastSeq((seq) => seq + 1);
    sfx('swish');
    setPhaseSafe('waiting');

    const delay = 850 + Math.random() * 2100;
    const chosen = pickFish(value);
    later(() => {
      if (phaseRef.current !== 'waiting') return;
      setFish(chosen);
      setZone(randomZone());
      sfx('splash');
      setPhaseSafe('bite');
      biteTimer.current = later(() => {
        if (phaseRef.current !== 'bite') return;
        sfx('lose');
        setPhaseSafe('lost');
        setMessage(t('fish.gotAway'));
      }, BITE_WINDOW_MS);
    }, delay);
  };

  const hook = () => {
    if (biteTimer.current) {
      window.clearTimeout(biteTimer.current);
      biteTimer.current = null;
    }
    if (!fish) return;
    sfx('pop');
    setProgress(0);
    setStrikes(0);
    setZone(randomZone());
    startRef.current = performance.now();
    setReelKey((key) => key + 1);
    setPhaseSafe('reeling');
  };

  const reel = () => {
    if (!fish || phaseRef.current !== 'reeling') return;
    const position = (((performance.now() - startRef.current) / fish.period) % 1) * 100;
    sfx('reel');

    if (inZone(position, zone)) {
      const next = progress + 1;
      if (next >= fish.hits) {
        sfx('chip');
        setEarned((value) => value + fish.value);
        setCatches((count) => count + 1);
        setProgress(next);
        setPhaseSafe('caught');
      } else {
        setProgress(next);
        setZone(randomZone());
      }
    } else {
      const next = strikes + 1;
      if (next >= MAX_STRIKES) {
        sfx('lose');
        setPhaseSafe('lost');
        setMessage(t('fish.escaped'));
      } else {
        setStrikes(next);
        setZone(randomZone());
      }
    }
  };

  const cashOut = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinish({ chips: 0, earned });
  };

  const active = phase === 'reeling' && fish ? fish : null;

  return (
    <main className="main">
      <div className="game-shell">
        <GameBar
          title={t('game.fishing.title')}
          status={`${t('fish.caughtCount')}: ${catches}`}
          right={
            <button className="btn sm gold" onClick={cashOut}>
              {t('common.cashOut')} · {formatCoins(earned)}
            </button>
          }
        />

        <div className="fish-scene">
          <div className="fish-sky" />
          <div className="fish-water">
            <div className="fish-ripple" />
            {phase !== 'idle' && phase !== 'power' ? (
              <div
                key={castSeq}
                className={`fish-cast ${phase === 'waiting' ? 'flying' : ''}`}
                style={{ left: `${22 + power * 52}%` }}
              >
                <div className={`fish-bobber ${phase === 'bite' ? 'bite' : ''}`}>
                  <span className="fish-ring" />
                </div>
              </div>
            ) : null}
            {phase === 'caught' && fish ? <FishArt color={fish.color} /> : null}
          </div>
        </div>

        <div className="panel controls">
          {phase === 'idle' ? (
            <>
              <button className="btn primary lg block" onClick={cast}>
                {t('fish.cast')}
              </button>
              <p className="hint center">{t('fish.hint')}</p>
            </>
          ) : null}

          {phase === 'power' ? (
            <>
              <div className="fish-meter">
                <div className="fish-power-anim" style={{ animationDuration: `${POWER_PERIOD_MS}ms` }} />
              </div>
              <button className="btn primary lg block" onClick={lockPower}>
                {t('fish.lockPower')}
              </button>
            </>
          ) : null}

          {phase === 'waiting' ? (
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <span className="dot" />
              <span className="muted">{t('fish.waiting')}</span>
            </div>
          ) : null}

          {phase === 'bite' ? (
            <>
              <div className="fish-bite-bar">
                <div className="fish-bite-anim" style={{ animationDuration: `${BITE_WINDOW_MS}ms` }} />
              </div>
              <button className="btn gold lg block" onClick={hook}>
                {t('fish.hook')}
              </button>
            </>
          ) : null}

          {active ? (
            <>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <span className="badge">{t(active.nameKey)}</span>
                <span className="spacer" />
                <span className="muted small">
                  {t('fish.hits')}: {progress}/{active.hits} · {t('fish.strikes')}: {strikes}/{MAX_STRIKES}
                </span>
              </div>

              <div className="fish-meter reel">
                <div
                  className="fish-zone"
                  style={{ left: `${zone.start}%`, width: `${zone.width}%` }}
                />
                <div
                  key={reelKey}
                  className="fish-marker"
                  style={{ animationDuration: `${active.period}ms` }}
                />
              </div>

              <button className="btn primary lg block" onClick={reel}>
                {t('fish.reel')}
              </button>
            </>
          ) : null}

          {phase === 'caught' && fish ? (
            <>
              <div className="fish-result">
                <strong>{t(fish.nameKey)}</strong>
                <span className="fish-win">+{fish.value}</span>
              </div>
              <div className="btn-row">
                <button className="btn primary" onClick={cast}>
                  {t('fish.castAgain')}
                </button>
                <button className="btn" onClick={cashOut}>
                  {t('fish.finish')}
                </button>
              </div>
            </>
          ) : null}

          {phase === 'lost' ? (
            <>
              <div className="fish-result">
                <strong>{message || t('fish.escaped')}</strong>
              </div>
              <button className="btn primary lg block" onClick={cast}>
                {t('fish.castAgain')}
              </button>
            </>
          ) : null}
        </div>

        <div className="row" style={{ justifyContent: 'center', gap: 16 }}>
          <span className="chip-count">+{formatCoins(earned)}</span>
          <span className="muted small">{t('fish.session')}</span>
        </div>
      </div>
    </main>
  );
}
