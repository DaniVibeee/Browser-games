import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { formatCoins } from '../../chips/stats';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { motionScale, usePrefs } from '../../settings/prefs';
import { sfx } from '../../sound/sound';
import type { BetKind, CallId, RAction, RBet, RState } from './logic';
import {
  betKey,
  betTotal,
  CALL_UNITS,
  callNumbers,
  colorOf,
  payoutOf,
  WHEEL_ORDER,
} from './logic';

const SEGMENTS = 37;
const SEG_ANGLE = 360 / SEGMENTS;

const DENOMS = [1, 5, 10, 25, 100];
const CALL_IDS: Exclude<CallId, 'neighbors'>[] = ['voisins', 'tiers', 'orphelins'];
const FAV_STORAGE_KEY = 'cointable.roulette.favorites.v1';

interface Favorite {
  id: string;
  bets: RBet[];
}

function loadFavorites(): Favorite[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const out: Favorite[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || !Array.isArray(entry.bets)) continue;
      const bets: RBet[] = [];
      for (const b of entry.bets) {
        if (!b || typeof b !== 'object') continue;
        const kind = b.kind;
        const amount = Math.floor(Number(b.amount));
        if (
          (kind !== 'straight' && kind !== 'red' && kind !== 'black' && kind !== 'odd' && kind !== 'even' && kind !== 'dozen' && kind !== 'call') ||
          !Number.isFinite(amount) ||
          amount <= 0
        ) {
          continue;
        }
        const bet: RBet = { kind, amount };
        if (kind === 'straight' || kind === 'dozen' || (kind === 'call' && b.call === 'neighbors')) {
          if (!Number.isInteger(b.n)) continue;
          bet.n = b.n;
        }
        if (kind === 'call') {
          if (!b.call || !(b.call in CALL_UNITS)) continue;
          bet.call = b.call;
        }
        bets.push(bet);
      }
      if (bets.length) out.push({ id: String(entry.id ?? `${out.length}`), bets });
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

function polar(angle: number, radius: number): [number, number] {
  const rad = (angle * Math.PI) / 180;
  return [160 + radius * Math.sin(rad), 160 - radius * Math.cos(rad)];
}

function Wheel({ result, spinSeq }: { result: number | null; spinSeq: number }) {
  const { prefs } = usePrefs();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const orbitRef = useRef<HTMLDivElement | null>(null);
  const ballRef = useRef<HTMLDivElement | null>(null);
  // Real European wheel order (same as the classic roulette layout):
  // 0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5,
  // 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26 — clockwise from the top.
  // The ball therefore lands on the true pocket index of the drawn number.
  const resultIndex = result !== null ? Math.max(0, WHEEL_ORDER.indexOf(result)) : 0;
  const rotation = spinSeq * 1800 - (result !== null ? (resultIndex + 0.5) * SEG_ANGLE : 0);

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
    return WHEEL_ORDER.map((number, index) => {
      const start = index * SEG_ANGLE;
      const end = (index + 1) * SEG_ANGLE;
      const [x1, y1] = polar(start, 150);
      const [x2, y2] = polar(end, 150);
      const mid = start + SEG_ANGLE / 2;
      const [tx, ty] = polar(mid, 116);
      const color = colorOf(number);
      const fill = color === 'green' ? '#1f8a52' : color === 'red' ? '#bf2a3e' : '#161e2b';
      return (
        <g key={number}>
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
            {number}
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
  const [favorites, setFavorites] = useState<Favorite[]>(loadFavorites);
  const lastBetsRef = useRef<RBet[]>([]);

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

  // Remember the bets of the last spin for Rebet / Double.
  const prevSpin = useRef(state.spinSeq);
  useEffect(() => {
    if (state.spinSeq !== prevSpin.current) {
      prevSpin.current = state.spinSeq;
      const placed = state.seats[me]?.bets ?? [];
      if (placed.length) lastBetsRef.current = placed.map((bet) => ({ ...bet }));
    }
  }, [state.spinSeq, state.seats, me]);

  useEffect(() => {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      /* storage may be unavailable */
    }
  }, [favorites]);

  const myChipsOn = (kind: RBet['kind'], n?: number, call?: CallId) => {
    const key = betKey({ kind, n, call });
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

  const placeCall = (call: CallId, n?: number) => {
    if (!seat || !betting) return;
    if (call === 'neighbors' && (n === undefined || n < 0 || n > 36)) return;
    const key = betKey({ kind: 'call', call, n: call === 'neighbors' ? n : undefined });
    const onKey = myBets.find((bet) => betKey(bet) === key)?.amount ?? 0;
    const units = CALL_UNITS[call];
    const capLeft = state.maxOutside - onKey;
    // One chip per unit; the chip value must cover the minimum bet.
    const unitValue = Math.min(
      Math.max(denom, state.minBet),
      Math.floor(seat.chips / units),
      Math.floor(capLeft / units),
    );
    if (unitValue < state.minBet) return;
    const amount = unitValue * units;
    sfx('chip');
    act({ t: 'bet', bet: { kind: 'call', call, n: call === 'neighbors' ? n : undefined, amount } });
  };

  const placeBatch = (bets: RBet[], multiplier = 1) => {
    if (!seat || !betting) return;
    for (const bet of bets) {
      sfx('chip');
      act({
        t: 'bet',
        bet: {
          kind: bet.kind,
          n: bet.n,
          call: bet.call,
          amount: bet.amount * multiplier,
        },
      });
    }
  };

  const saveFavorite = () => {
    if (!myBets.length) return;
    const bets = myBets.map((bet) => ({ kind: bet.kind, n: bet.n, call: bet.call, amount: bet.amount }));
    setFavorites((current) => [
      ...current.slice(-7),
      { id: `${Date.now()}-${current.length}`, bets },
    ]);
    sfx('pop');
  };

  const removeFavorite = (id: string) => {
    setFavorites((current) => current.filter((fav) => fav.id !== id));
  };

  const favSummary = (fav: Favorite): string => {
    const parts = fav.bets.slice(0, 2).map((bet) => {
      if (bet.kind === 'call') {
        if (bet.call === 'neighbors') return `±2 · ${bet.n}`;
        return t(`rt.${bet.call}`);
      }
      if (bet.kind === 'straight') return String(bet.n);
      if (bet.kind === 'dozen') return t(`rt.dozen${bet.n}`);
      return t(`rt.${bet.kind}`);
    });
    const total = betTotal(fav.bets);
    const more = fav.bets.length > 2 ? ` +${fav.bets.length - 2}` : '';
    return `${parts.join(' · ')}${more} — ${formatCoins(total)}`;
  };

  const canSpin = isHostSeat && betting && state.seats.some((s) => !s.gone && betTotal(s.bets) > 0);
  const canRebet = betting && myBets.length === 0 && lastBetsRef.current.length > 0;

  // Bets that paid out in the current result get a glow + chip collection pulse.
  const winKeys = new Set<string>();
  if (state.phase === 'result' && state.result !== null && seat) {
    for (const bet of myBets) if (payoutOf(bet, state.result) > 0) winKeys.add(betKey(bet));
  }

  const chip = (kind: RBet['kind'], n?: number, call?: CallId) => {
    const amount = myChipsOn(kind, n, call);
    if (amount <= 0) return null;
    const won = winKeys.has(betKey({ kind, n, call }));
    return (
      <span key={`${amount}-${state.round}`} className={`rt-bet ${won ? 'win' : ''}`}>
        {amount}
      </span>
    );
  };

  const cellClass = (base: string, kind: RBet['kind'], n?: number, call?: CallId) =>
    `${base} ${winKeys.has(betKey({ kind, n, call })) ? 'won' : ''}`;

  const callUnitCost = (units: number) => Math.max(denom, state.minBet) * units;

  const lastWinCall = (call: CallId, n?: number) => {
    if (state.phase !== 'result' || state.result === null) return false;
    return winKeys.has(betKey({ kind: 'call', call, n }));
  };

  const spinControl = isHostSeat ? (
    state.phase === 'result' ? (
      <button
        className="btn primary lg block rt-spin-btn"
        onClick={() => {
          sfx('click');
          act({ t: 'next' });
        }}
      >
        {t('rt.nextRound')}
      </button>
    ) : (
      <button
        className="btn primary lg block rt-spin-btn"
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
    <span className="muted small rt-waiting">
      {state.phase === 'result' ? t('common.waitingForHost') : t('rt.waitingSpin')}
    </span>
  );

  return (
    <div className="game-shell rt-shell">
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

      <div className="rt-layout">
        <aside className="rt-left">
          <div className="rt-wheel-card">
            <Wheel result={state.result} spinSeq={state.spinSeq} />
          </div>

          <div className="rt-side">
            <div className="rt-meters">
              <div className="rt-chips">
                <span className="muted small">{t('common.balance')}</span>
                <strong>{formatCoins(seat?.chips ?? 0)}</strong>
              </div>
              <div className="rt-stake">
                <span className="muted small">{t('rt.stake')}</span>
                <strong>{formatCoins(myTotal)}</strong>
              </div>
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
            <div className="rt-spin-slot">{spinControl}</div>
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
        </aside>

        <section className="rt-right">
          <div className="rt-felt">
            <div className="rt-felt-rail">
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
                    className={`${cellClass(`rt-out ${color}`, kind as BetKind, n)} ${
                      kind === 'dozen' ? 'rt-out-dozen' : ''
                    }`}
                    onClick={() => place(kind as BetKind, n)}
                    disabled={!betting}
                  >
                    {label}
                    {chip(kind as BetKind, n)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <section className="rt-rack">
            <div className="rt-rack-panel rt-rack-track">
              <div className="rt-rack-title">
                <span>{t('rt.racetrack')}</span>
                <span className="rt-rack-hint">{t('rt.neighborsHint')}</span>
              </div>
              <div className="rt-track" role="group" aria-label={t('rt.neighbors')}>
                {WHEEL_ORDER.map((n) => {
                  const has = myChipsOn('call', n, 'neighbors') > 0;
                  return (
                    <button
                      key={n}
                      type="button"
                      className={[
                        'rt-track-num',
                        colorOf(n),
                        has ? 'has-bet' : '',
                        lastWinCall('neighbors', n) ? 'won' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      disabled={!betting}
                      onClick={() => placeCall('neighbors', n)}
                      title={t('rt.neighborsOf', { n })}
                      aria-label={t('rt.neighborsOf', { n })}
                    >
                      {n}
                      {has ? (
                        <span className="rt-track-chip">
                          {myChipsOn('call', n, 'neighbors') / CALL_UNITS.neighbors}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rt-rack-panel rt-rack-calls">
              <div className="rt-rack-title">
                <span>{t('rt.callBets')}</span>
                <span className="rt-rack-hint">{t('rt.callHint')}</span>
              </div>
              <div className="rt-calls">
                {CALL_IDS.map((call) => {
                  const bet = myBets.find((b) => b.kind === 'call' && b.call === call);
                  return (
                    <button
                      key={call}
                      type="button"
                      className={['rt-call', bet ? 'has-bet' : '', lastWinCall(call) ? 'won' : '']
                        .filter(Boolean)
                        .join(' ')}
                      disabled={!betting || !seat}
                      onClick={() => placeCall(call)}
                    >
                      <span className="rt-call-head">
                        <strong>{t(`rt.${call}`)}</strong>
                        {bet ? <span className="rt-bet win-fade">{formatCoins(bet.amount)}</span> : null}
                      </span>
                      <span className="rt-call-meta">
                        {callNumbers({ call }).length} № · {t('rt.chipsN', { n: CALL_UNITS[call] })} ·{' '}
                        {formatCoins(callUnitCost(CALL_UNITS[call]))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rt-rack-panel rt-rack-favs">
              <div className="rt-rack-title">
                <span>{t('rt.favorites')}</span>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!betting || myBets.length === 0}
                  onClick={saveFavorite}
                >
                  {t('rt.saveFav')}
                </button>
              </div>
              {favorites.length === 0 ? (
                <p className="hint tiny">{t('rt.noFavs')}</p>
              ) : (
                <div className="rt-fav-list">
                  {favorites.map((fav) => (
                    <span key={fav.id} className="rt-fav">
                      <button
                        type="button"
                        className="rt-fav-play"
                        disabled={!betting}
                        onClick={() => placeBatch(fav.bets)}
                        title={favSummary(fav)}
                      >
                        {favSummary(fav)}
                      </button>
                      <button
                        type="button"
                        className="rt-fav-x"
                        aria-label={t('rt.favRemove')}
                        onClick={() => removeFavorite(fav.id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          <div className="panel controls rt-controls">
            <div className="rt-ctl-row">
              <div className="pills rt-denoms" role="group" aria-label={t('rt.denoms')}>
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
              <div className="btn-row rt-btns">
                <button className="btn" onClick={() => act({ t: 'undo' })} disabled={!betting || myBets.length === 0}>
                  {t('rt.undo')}
                </button>
                <button className="btn" onClick={() => act({ t: 'clear' })} disabled={!betting || myBets.length === 0}>
                  {t('rt.clear')}
                </button>
                <button className="btn" disabled={!canRebet} onClick={() => placeBatch(lastBetsRef.current, 1)}>
                  {t('rt.rebet')}
                </button>
                <button className="btn" disabled={!canRebet} onClick={() => placeBatch(lastBetsRef.current, 2)}>
                  {t('rt.double')}
                </button>
              </div>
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
        </section>
      </div>
    </div>
  );
}
