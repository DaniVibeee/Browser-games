import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { formatCoins } from '../../chips/stats';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { motionScale, usePrefs } from '../../settings/prefs';
import { sfx } from '../../sound/sound';
import type { BetKind, RAction, RBet, RState } from './logic';
import { betKey, betTotal, colorOf, payoutOf } from './logic';

const SEGMENTS = 37;
const SEG_ANGLE = 360 / SEGMENTS;

const DENOMS = [1, 5, 10, 25, 100];

function polar(angle: number, radius: number): [number, number] {
  const rad = (angle * Math.PI) / 180;
  return [160 + radius * Math.sin(rad), 160 - radius * Math.cos(rad)];
}

function Wheel({ result, spinSeq }: { result: number | null; spinSeq: number }) {
  const { prefs } = usePrefs();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const orbitRef = useRef<HTMLDivElement | null>(null);
  const ballRef = useRef<HTMLDivElement | null>(null);
  const rotation = spinSeq * 1800 - (result !== null ? (result + 0.5) * SEG_ANGLE : 0);

  // The ball orbits counter-clockwise and drops into the pocket just as the
  // wheel's CSS transition finishes, so both land together under the pointer.
  useEffect(() => {
    const orbit = orbitRef.current;
    const ball = ballRef.current;
    const wrap = wrapRef.current;
    if (!orbit || !ball || !wrap) return;

    const paint = (theta: number, radiusUnits: number) => {
      const radiusPx = (radiusUnits / 320) * wrap.clientWidth;
      orbit.style.transform = `rotate(${theta}rad)`;
      ball.style.transform = `translate(-50%, -50%) translateY(${-radiusPx}px)`;
    };

    if (result === null || spinSeq === 0) {
      ball.style.opacity = '0';
      paint(0, 128);
      return;
    }

    ball.style.opacity = '1';
    const duration = 3400 * motionScale(prefs);
    if (duration < 24) {
      paint(0, 126);
      return;
    }

    const startTheta = -Math.PI * 2 * 5;
    const started = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const theta = startTheta * (1 - eased);
      const radius = 150 - (150 - 125) * Math.pow(progress, 1.6);
      paint(theta, radius);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result, spinSeq, prefs]);

  const segments = useMemo(() => {
    return Array.from({ length: SEGMENTS }, (_, n) => {
      const start = n * SEG_ANGLE;
      const end = (n + 1) * SEG_ANGLE;
      const [x1, y1] = polar(start, 150);
      const [x2, y2] = polar(end, 150);
      const mid = start + SEG_ANGLE / 2;
      const [tx, ty] = polar(mid, 116);
      const color = colorOf(n);
      const fill = color === 'green' ? '#1f8a52' : color === 'red' ? '#bf2a3e' : '#161e2b';
      return (
        <g key={n}>
          <path d={`M160 160 L ${x1} ${y1} A 150 150 0 0 1 ${x2} ${y2} Z`} fill={fill} stroke="#090f16" strokeWidth="0.7" />
          <text
            x={tx}
            y={ty}
            fill="#f4f8ff"
            fontSize="9.5"
            fontWeight="700"
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(${mid} ${tx} ${ty})`}
          >
            {n}
          </text>
        </g>
      );
    });
  }, []);

  return (
    <div className="wheel-wrap" ref={wrapRef}>
      <div className="wheel-pointer" />
      <svg className="wheel" viewBox="0 0 320 320" style={{ transform: `rotate(${rotation}deg)` }} aria-hidden>
        <circle cx="160" cy="160" r="156" fill="#0a1622" stroke="#2b3d55" strokeWidth="3" />
        {segments}
        <circle cx="160" cy="160" r="52" fill="#101b28" stroke="#2b3d55" strokeWidth="2" />
      </svg>
      <div className="ball-orbit" ref={orbitRef} aria-hidden>
        <div className="roulette-ball" ref={ballRef} />
      </div>
      <div className={`wheel-center ${result !== null ? colorOf(result) : ''}`}>
        {result !== null ? result : '—'}
      </div>
    </div>
  );
}

export function RouletteView({ state, me, act, cashOut, solo }: GameViewProps<RState, RAction>) {
  const { t } = useI18n();
  const [denom, setDenom] = useState(5);

  const seat = state.seats[me];
  const betting = state.phase === 'betting';
  const isHostSeat = me === 0;
  const myBets = seat?.bets ?? [];
  const myTotal = betTotal(myBets);

  // Solo: a broke human ends the session even if bot seats still have chips.
  useEffect(() => {
    if (!solo || !cashOut || !seat) return;
    if (state.phase === 'betting' && seat.chips === 0) cashOut();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solo, state.phase, seat?.chips]);

  const myChipsOn = (kind: BetKind, n?: number) => {
    const key = betKey({ kind, n });
    return myBets.find((bet) => betKey(bet) === key)?.amount ?? 0;
  };

  // Hot/cold statistics, computed from the spin history (never as predictions).
  const hotCold = useMemo(() => {
    const counts = new Map<number, number>();
    for (const n of state.history) counts.set(n, (counts.get(n) ?? 0) + 1);
    if (counts.size === 0) return { hot: null, cold: null };
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return { hot: sorted[0][0], cold: sorted[sorted.length - 1][0] };
  }, [state.history]);

  const place = (kind: BetKind, n?: number) => {
    if (!seat || !betting) return;
    const key = betKey({ kind, n });
    const onKey = myBets.find((bet) => betKey(bet) === key)?.amount ?? 0;
    const cap = (kind === 'straight' ? state.maxStraight : state.maxOutside) - onKey;
    const amount = Math.min(Math.max(denom, state.minBet), seat.chips, cap);
    if (amount < state.minBet || amount <= 0) return;
    sfx('chip');
    act({ t: 'bet', bet: { kind, n, amount } });
  };

  const canSpin = isHostSeat && betting && state.seats.some((s) => !s.gone && betTotal(s.bets) > 0);

  // Bets that paid out in the current result get a glow + chip collection pulse.
  const winKeys = new Set<string>();
  if (state.phase === 'result' && state.result !== null && seat) {
    for (const bet of myBets) if (payoutOf(bet, state.result) > 0) winKeys.add(betKey(bet));
  }

  const chip = (kind: BetKind, n?: number) => {
    const amount = myChipsOn(kind, n);
    if (amount <= 0) return null;
    const won = winKeys.has(betKey({ kind, n }));
    return (
      <span key={`${amount}-${state.round}`} className={`rt-bet ${won ? 'win' : ''}`}>
        {amount}
      </span>
    );
  };

  const cellClass = (base: string, kind: BetKind, n?: number) =>
    `${base} ${winKeys.has(betKey({ kind, n })) ? 'won' : ''}`;

  const cells: RBet[] = [];
  for (let col = 0; col < 12; col++) {
    for (const row of [3, 2, 1]) {
      cells.push({ kind: 'straight', n: col * 3 + row, amount: 0 });
    }
  }

  return (
    <div className="game-shell">
      <GameBar
        title={t('game.roulette.title')}
        status={t('common.round') + ' ' + state.round}
        right={
          cashOut && seat && seat.chips > 0 && !(betting && myTotal > 0) ? (
            <button className="btn sm" onClick={cashOut}>
              {t('common.cashOut')} · {formatCoins(seat.chips)}
            </button>
          ) : null
        }
      />

      <div className="rt-top">
        <Wheel result={state.result} spinSeq={state.spinSeq} />
        <div className="rt-side">
          <div className="rt-chips">
            <span className="muted small">{t('common.balance')}</span>
            <strong>{formatCoins(seat?.chips ?? 0)}</strong>
          </div>
          <div className="rt-stake">
            <span className="muted small">{t('rt.stake')}</span>
            <strong>{formatCoins(myTotal)}</strong>
          </div>
          <div className="rt-history">
            {state.history.slice(0, 8).map((n, i) => (
              <span key={`${n}-${i}`} className={`rt-hist ${colorOf(n)}`}>
                {n}
              </span>
            ))}
          </div>
          {state.history.length > 0 ? (
            <div className="rt-hot">
              <span>
                {t('rt.hot')}: {hotCold.hot ?? '—'}
              </span>
              <span>
                {t('rt.cold')}: {hotCold.cold ?? '—'}
              </span>
            </div>
          ) : null}
          {state.phase === 'result' && state.result !== null ? (
            <div className="rt-result">
              <span className={`rt-hist ${colorOf(state.result)}`}>{state.result}</span>
              {seat && seat.lastWin > 0 ? (
                <span className="rt-win">+{formatCoins(seat.lastWin)}</span>
              ) : (
                <span className="muted small">{t('rt.noWin')}</span>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="rt-scroll">
        <div className="rt-grid">
          <button
            className={cellClass('rt-cell zero', 'straight', 0)}
            onClick={() => place('straight', 0)}
            disabled={!betting}
            style={{ gridColumn: 1, gridRow: '1 / span 3' }}
          >
            0
            {chip('straight', 0)}
          </button>
          {Array.from({ length: 12 }, (_, col) =>
            [3, 2, 1].map((row) => {
              const n = col * 3 + row;
              const color = colorOf(n);
              return (
                <button
                  key={n}
                  className={cellClass(`rt-cell ${color}`, 'straight', n)}
                  style={{ gridColumn: col + 2, gridRow: 4 - row }}
                  onClick={() => place('straight', n)}
                  disabled={!betting}
                >
                  {n}
                  {chip('straight', n)}
                </button>
              );
            }),
          )}
        </div>
      </div>

      <div className="rt-outside">
        {(
          [
            ['red', t('rt.red'), 'red'],
            ['black', t('rt.black'), 'black'],
            ['odd', t('rt.odd'), ''],
            ['even', t('rt.even'), ''],
            ['dozen', t('rt.dozen1'), '', 1],
            ['dozen', t('rt.dozen2'), '', 2],
            ['dozen', t('rt.dozen3'), '', 3],
          ] as const
        ).map(([kind, label, color, n]) => (
          <button
            key={`${kind}-${n ?? label}`}
            className={cellClass(`rt-out ${color}`, kind as BetKind, n)}
            onClick={() => place(kind as BetKind, n)}
            disabled={!betting}
          >
            {label}
            {chip(kind as BetKind, n)}
          </button>
        ))}
      </div>

      <div className="panel controls">
        <div className="pills">
          {DENOMS.map((value) => (
            <button
              key={value}
              className={`pill ${denom === value ? 'active' : ''}`}
              onClick={() => setDenom(value)}
              disabled={!!seat && value > seat.chips}
            >
              {value}
            </button>
          ))}
        </div>

        <div className="btn-row">
          <button className="btn" onClick={() => act({ t: 'undo' })} disabled={!betting || myBets.length === 0}>
            {t('rt.undo')}
          </button>
          <button className="btn" onClick={() => act({ t: 'clear' })} disabled={!betting || myBets.length === 0}>
            {t('rt.clear')}
          </button>
          {isHostSeat ? (
            state.phase === 'result' ? (
              <button
                className="btn primary"
                onClick={() => {
                  sfx('click');
                  act({ t: 'next' });
                }}
              >
                {t('rt.nextRound')}
              </button>
            ) : (
              <button
                className="btn primary"
                onClick={() => {
                  sfx('ball');
                  act({ t: 'spin' });
                }}
                disabled={!canSpin}
              >
                {t('rt.spin')}
              </button>
            )
          ) : (
            <span className="muted small" style={{ alignSelf: 'center' }}>
              {state.phase === 'result' ? t('common.waitingForHost') : t('rt.waitingSpin')}
            </span>
          )}
        </div>

        {betting && myTotal === 0 ? <p className="hint">{t('rt.placeBet')}</p> : null}
        {betting && seat && seat.chips === 0 ? <p className="hint">{t('rt.spectator')}</p> : null}
        <p className="hint">
          {t('rt.limits', {
            min: state.minBet,
            straight: formatCoins(state.maxStraight),
            outside: formatCoins(state.maxOutside),
          })}
        </p>
      </div>

      {state.seats.length > 1 ? (
        <div className="rt-seats">
          {state.seats.map((s, i) => (
            <span key={i} className={`seat-pill ${i === me ? 'active' : ''}`}>
              <span className="who">{i === me ? t('common.you') : s.name}</span>
              <span className="chips">{formatCoins(s.chips)}</span>
              {betTotal(s.bets) > 0 ? <span className="badge">{betTotal(s.bets)}</span> : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
