import { useEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import { useI18n } from '../../i18n';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { sfx } from '../../sound/sound';
import type { LudoAction, LudoState } from './logic';
import {
  coordsFor,
  HOME_POS,
  HOME_PATH,
  LUDO_COLORS,
  SAFE_CELLS,
  START_INDEX,
  TRACK,
  YARD_ORIGIN,
  legalMoves,
} from './logic';

const pct = (units: number) => `${(units / 15) * 100}%`;

// View-only board orientation. The tested logic/faction order is
// [red(0), green(1), yellow(2), blue(3)] with yards at TL,TR,BR,BL and home
// lanes left,top,right,bottom. The wooden reference board uses
// TL=Green, TR=Yellow, BR=Red, BL=Blue, i.e. display order [green,yellow,red,blue].
// Remapping DISPLAY colors only leaves all coordinates, rules and unit tests intact.
const VIEW_COLOR = [1, 2, 0, 3] as const;
const viewColor = (logicColor: number): string =>
  LUDO_COLORS[VIEW_COLOR[logicColor] ?? logicColor] ?? LUDO_COLORS[logicColor];

interface Flight {
  path: Array<[number, number]>;
  start: number;
  duration: number;
}

export function LudoView({ state, me, act, myTurn }: GameViewProps<LudoState, LudoAction>) {
  const { t } = useI18n();
  const mySeat = state.seats[me];

  /* ---------------- Ludo rework: prefs, auto-move, reactions, drag-to-throw ---------------- */
  const [autoMove, setAutoMove] = useState(true);
  const [speed, setSpeed] = useState<'normal' | 'fast' | 'instant'>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'instant'
      : 'normal',
  );
  const speedScaleRef = useRef(1);
  speedScaleRef.current = speed === 'instant' ? 0.05 : speed === 'fast' ? 0.55 : 1;

  const [again, setAgain] = useState(false);
  const [reactions, setReactions] = useState<Array<{ id: number; emoji: string }>>([]);
  const reactionId = useRef(0);

  const dragRef = useRef<{ x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [dragTransform, setDragTransform] = useState('');
  const suppressClickRef = useRef(false);

  // Auto-move: when the human has exactly one legal token after a roll, play it.
  useEffect(() => {
    if (!autoMove || !myTurn || state.phase !== 'moving' || state.turn !== me) return;
    const moves = legalMoves(state, me);
    if (moves.length === 1) {
      const id = moves[0].id;
      const timer = window.setTimeout(
        () => act({ t: 'move', piece: id }),
        480 * speedScaleRef.current + 120,
      );
      return () => window.clearTimeout(timer);
    }
  }, [state, autoMove, myTurn, me, act]);

  // "Roll again" (a 6) flash.
  useEffect(() => {
    if (state.log?.key === 'ludo.log.extra') {
      setAgain(true);
      const timer = window.setTimeout(() => setAgain(false), 1600);
      return () => window.clearTimeout(timer);
    }
  }, [state.log]);

  // Space/Enter rolls when the board/body has focus. A focused roll button
  // activates natively (its own click), so skip BUTTON/INPUT targets to avoid a double roll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      if (!myTurn || state.phase !== 'rolling' || state.turn !== me) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      sfx('dice');
      act({ t: 'roll' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [myTurn, state.phase, state.turn, me, act]);

  const popReaction = (emoji: string) => {
    const id = ++reactionId.current;
    setReactions((r) => [...r.slice(-5), { id, emoji }]);
    window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 1400);
  };

  const dieInteractive = myTurn && state.phase === 'rolling';

  const onDiePointerDown = (e: RPE<HTMLButtonElement>) => {
    if (!dieInteractive) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false };
    suppressClickRef.current = false;
  };
  const onDiePointerMove = (e: RPE<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    d.dx = e.clientX - d.x;
    d.dy = e.clientY - d.y;
    if (Math.abs(d.dx) > 6 || Math.abs(d.dy) > 6) d.moved = true;
    setDragTransform(`translate(${d.dx}px, ${d.dy}px) rotate(${d.dx * 0.4}deg)`);
  };
  const finishDrag = (flick: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragTransform('');
    if (!d) return;
    const dist = Math.hypot(d.dx, d.dy);
    if (d.moved && (flick || dist > 28)) {
      suppressClickRef.current = true;
      if (dieInteractive) {
        sfx('dice');
        act({ t: 'roll' });
      }
    }
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };
  const onDiePointerUp = () => finishDrag(true);
  const onDiePointerCancel = () => {
    dragRef.current = null;
    setDragTransform('');
  };
  const onDieClick = () => {
    if (suppressClickRef.current) return;
    if (dieInteractive) {
      sfx('dice');
      act({ t: 'roll' });
    }
  };

  /* ------- piece motion: animate every position change along its path ------- */
  const [animPos, setAnimPos] = useState<Record<string, [number, number]>>({});
  const prevPosRef = useRef<Record<string, number>>({});
  const prevCoordsRef = useRef<Record<string, [number, number]>>({});
  const flightsRef = useRef<Record<string, Flight>>({});
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const now = performance.now();
    const flights: Record<string, Flight> = {};

    for (const seat of state.seats) {
      for (const piece of seat.pieces) {
        const oldPos = prevPosRef.current[piece.id];
        const oldCoord = prevCoordsRef.current[piece.id];
        const newCoord = coordsFor(seat, piece) as [number, number];

        if (oldCoord && oldPos !== undefined && piece.pos !== oldPos) {
          const path: Array<[number, number]> = [oldCoord];
          if (piece.pos === -1) {
            // Captured: arc back to the yard.
            path.push([(oldCoord[0] + newCoord[0]) / 2, Math.min(oldCoord[1], newCoord[1]) - 5], newCoord);
          } else if (oldPos >= 0 && piece.pos > oldPos) {
            // Walk cell by cell so the piece hops along its actual route.
            for (let step = oldPos + 1; step < piece.pos; step++) {
              path.push(coordsFor(seat, { ...piece, pos: step }) as [number, number]);
            }
            path.push(newCoord);
          } else {
            path.push(newCoord);
          }
          const steps = Math.max(1, path.length - 1);
          flights[piece.id] = {
            path,
            start: now,
            duration: Math.min(600, Math.max(170, steps * 75)) * speedScaleRef.current,
          };
        }
        prevPosRef.current[piece.id] = piece.pos;
        prevCoordsRef.current[piece.id] = newCoord;
      }
    }

    if (!Object.keys(flights).length) return;
    flightsRef.current = { ...flightsRef.current, ...flights };
    sfx('hop');

    const animate = () => {
      const time = performance.now();
      const next: Record<string, [number, number]> = {};
      let active = false;
      for (const [id, flight] of Object.entries(flightsRef.current)) {
        const progress = Math.min(1, (time - flight.start) / flight.duration);
        const position = progress * (flight.path.length - 1);
        const index = Math.min(flight.path.length - 2, Math.floor(position));
        const local = position - index;
        const eased = local * local * (3 - 2 * local);
        const a = flight.path[index];
        const b = flight.path[index + 1] ?? a;
        next[id] = [a[0] + (b[0] - a[0]) * eased, a[1] + (b[1] - a[1]) * eased];
        if (progress < 1) active = true;
      }
      if (active) {
        setAnimPos(next);
        rafRef.current = requestAnimationFrame(animate);
      } else {
        flightsRef.current = {};
        setAnimPos({});
      }
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(animate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  // Re-key the dice whenever a fresh roll is logged so it replays the shake.
  const rollLog =
    state.log && ['ludo.log.roll', 'ludo.log.noMoves', 'ludo.log.threeSixes'].includes(state.log.key)
      ? `${state.log.key}|${state.log.vars?.name}|${state.log.vars?.n}|${state.turn}|${state.seats
          .reduce((sum, seat) => sum + seat.pieces.reduce((inner, piece) => inner + piece.pos, 0), 0)
          .toString()}`
      : null;
  const diceSigRef = useRef('');
  const diceKeyRef = useRef(0);
  if (rollLog && rollLog !== diceSigRef.current) {
    diceSigRef.current = rollLog;
    diceKeyRef.current += 1;
  }
  const diceKey = diceKeyRef.current;

  useEffect(() => {
    if (state.dice !== null) sfx('dice');
  }, [diceKey, state.dice]);

  if (!mySeat) return null;

  const myTurnNow = myTurn && state.phase !== 'over';
  const legal = new Set(myTurnNow && state.phase === 'moving' ? legalMoves(state, me).map((piece) => piece.id) : []);
  const activeColor = state.phase !== 'over' ? state.seats[state.turn]?.color ?? -1 : -1;

  const allPieces = state.seats.flatMap((seat) =>
    seat.pieces.map((piece) => ({ seat, piece })),
  );
  const grouped = new Map<string, number>();
  const placements = allPieces.map(({ seat, piece }) => {
    const [x, y] = animPos[piece.id] ?? coordsFor(seat, piece);
    const key = `${x.toFixed(1)}-${y.toFixed(1)}`;
    const index = grouped.get(key) ?? 0;
    grouped.set(key, index + 1);
    return { seat, piece, x, y, stack: index };
  });

  return (
    <div className="game-shell">
      <GameBar
        title={t('game.ludo.title')}
        status={myTurnNow ? t('common.yourTurn') : t('one.turnOf', { name: state.seats[state.turn]?.name ?? '' })}
        right={<span className="badge">{t('common.pot')}: {state.pot}</span>}
      />

      <div className={`ludo-turn-banner ${myTurnNow ? 'you' : ''}`} role="status" aria-live="polite">
        {myTurnNow
          ? t('common.yourTurn')
          : t('one.turnOf', { name: state.seats[state.turn]?.name ?? '' })}
        {again ? <span className="ludo-again"> · {t('ludo.rollAgain')}</span> : null}
      </div>

      <div className="ludo-board-wrap">
        <div className="ludo-board">
          {YARD_ORIGIN.map(([x, y], color) => {
            const yardActive = color === activeColor;
            const yardColor = viewColor(color);
            return (
              <div
                key={`yard-${color}`}
                className={`ludo-yard ${yardActive ? 'active' : ''}`}
                style={{
                  left: pct(x),
                  top: pct(y),
                  width: pct(6),
                  height: pct(6),
                  background: `${yardColor}22`,
                  borderColor: `${yardColor}77`,
                }}
              >
                {([
                  [23, 23],
                  [60, 23],
                  [23, 60],
                  [60, 60],
                ] as Array<[number, number]>).map(([sx, sy], i) => (
                  <span
                    key={`slot-${i}`}
                    className="ludo-slot"
                    style={{ left: `${sx}%`, top: `${sy}%` }}
                  />
                ))}
                {yardActive ? (
                  <span className="ludo-yard-die active" aria-hidden>
                    {state.dice ?? '•'}
                  </span>
                ) : null}
              </div>
            );
          })}

          {TRACK.map(([x, y], index) => {
            const startColor = START_INDEX.indexOf(index);
            const isStart = startColor >= 0;
            return (
              <div
                key={`track-${index}`}
                className={`ludo-cell ${isStart ? 'start' : SAFE_CELLS.has(index) ? 'safe' : ''}`}
                style={{
                  left: pct(x),
                  top: pct(y),
                  width: pct(1),
                  height: pct(1),
                  background: isStart ? `${viewColor(startColor)}aa` : undefined,
                }}
              />
            );
          })}

          {HOME_PATH.map((path, color) => {
            const laneColor = viewColor(color);
            return path.map(([x, y], index) => (
              <div
                key={`home-${color}-${index}`}
                className="ludo-cell home"
                style={{
                  left: pct(x),
                  top: pct(y),
                  width: pct(1),
                  height: pct(1),
                  background: `${laneColor}66`,
                }}
              />
            ));
          })}

          <div className="ludo-center" style={{ left: pct(6), top: pct(6), width: pct(3), height: pct(3) }} />

          {placements.map(({ seat, piece, x, y, stack }) => {
            const movable = legal.has(piece.id);
            // Neat 2x2 mini-cluster fan for co-located tokens; index 0 stays centered.
            const cluster: Array<[number, number]> = [
              [0, 0],
              [-6, -5],
              [6, -5],
              [-5, 5],
            ];
            const [fx, fy] = cluster[stack % 4];
            return (
              <button
                key={piece.id}
                className={`ludo-piece ${movable ? 'movable' : ''} ${piece.pos >= HOME_POS ? 'home' : ''} ${
                  seat.color === activeColor ? 'active-seat' : ''
                }`}
                style={{
                  left: pct(x + 0.5),
                  top: pct(y + 0.5),
                  background: viewColor(seat.color),
                  transform: `translate(calc(-50% + ${fx}px), calc(-50% + ${fy}px))`,
                  zIndex: movable ? 8 : 6 + stack,
                }}
                disabled={!movable}
                onClick={() => act({ t: 'move', piece: piece.id })}
                aria-label={`${seat.name} piece`}
              />
            );
          })}
        </div>
      </div>

      <div className="panel controls">
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {myTurnNow && state.phase === 'rolling' ? (
            <button
              className="btn primary ludo-roll-btn"
              style={{ transform: dragTransform || undefined, touchAction: 'none' }}
              onPointerDown={onDiePointerDown}
              onPointerMove={onDiePointerMove}
              onPointerUp={onDiePointerUp}
              onPointerCancel={onDiePointerCancel}
              onClick={onDieClick}
            >
              <span key={diceKey} className={`ludo-dice ${state.dice !== null ? 'rolling' : ''}`} aria-live="polite">
                {state.dice ?? '—'}
              </span>
              {t('ludo.roll')}
            </button>
          ) : (
            <div key={diceKey} className={`ludo-dice ${state.dice !== null ? 'rolling' : ''}`} aria-live="polite">
              {state.dice ?? '—'}
            </div>
          )}

          <span className="muted small">
            {state.phase === 'over'
              ? t('ludo.log.win', { name: state.seats[state.winner ?? 0]?.name ?? '' })
              : myTurnNow && state.phase === 'moving'
                ? t('ludo.tapPiece')
                : state.log
                  ? t(state.log.key, state.log.vars)
                  : ''}
          </span>
        </div>

        <div className="ludo-seats">
          {state.seats.map((seat, index) => {
            const home = seat.pieces.filter((piece) => piece.pos >= HOME_POS).length;
            const yard = seat.pieces.filter((piece) => piece.pos === -1).length;
            return (
              <span
                key={index}
                className={`ludo-seat ${state.turn === index && state.phase !== 'over' ? 'active' : ''}`}
              >
                <span className="ludo-dot" style={{ background: viewColor(seat.color) }} />
                <span>{index === me ? t('common.you') : seat.name}</span>
                <span className="muted tiny">
                  {t('ludo.homeCount')} {home}/4 · {t('ludo.yard')} {yard}
                </span>
              </span>
            );
          })}
        </div>

        <div className="ludo-prefs row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 12, position: 'relative' }}>
          <label className="ludo-pref">
            <input type="checkbox" checked={autoMove} onChange={(e) => setAutoMove(e.target.checked)} />
            {t('ludo.autoMove')}
          </label>
          <label className="ludo-pref">
            {t('ludo.speed')}
            <select value={speed} onChange={(e) => setSpeed(e.target.value as 'normal' | 'fast' | 'instant')}>
              <option value="normal">{t('ludo.speedNormal')}</option>
              <option value="fast">{t('ludo.speedFast')}</option>
              <option value="instant">{t('ludo.speedInstant')}</option>
            </select>
          </label>
          <span className="spacer" />
          {['👍', '🎉', '😅', '🔥'].map((emoji) => (
            <button key={emoji} type="button" className="btn sm ghost ludo-react" onClick={() => popReaction(emoji)}>
              {emoji}
            </button>
          ))}
          <div className="ludo-reaction-layer" aria-hidden>
            {reactions.map((r) => (
              <span key={r.id} className="ludo-reaction-pop">
                {r.emoji}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
