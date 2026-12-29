import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE } from 'react';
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
// Picture orientation: TL blue, TR red, BR yellow, BL green; lanes left blue,
// top red, right yellow, bottom green. (Logic colours stay red,green,yellow,blue.)
const VIEW_COLOR = [3, 0, 2, 1] as const;
const viewColor = (logicColor: number): string =>
  LUDO_COLORS[VIEW_COLOR[logicColor] ?? logicColor] ?? LUDO_COLORS[logicColor];

interface Flight {
  path: Array<[number, number]>;
  start: number;
  duration: number;
}

/** Pip positions on a 3×3 die grid for values 1–6. */
const DIE_PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function DieFace({ value, className = '' }: { value: number | null; className?: string }) {
  const pips = value !== null ? DIE_PIPS[value] ?? [] : [];
  return (
    <span
      className={`ludo-die-face ${value !== null ? `v${value}` : 'blank'} ${className}`}
      role={value !== null ? 'img' : undefined}
      aria-label={value !== null ? String(value) : undefined}
      aria-hidden={value === null ? true : undefined}
    >
      {Array.from({ length: 9 }, (_, index) => (
        <span key={index} className={`ludo-pip ${pips.includes(index) ? 'on' : ''}`} />
      ))}
    </span>
  );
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

  /* ---------------- piece drag & drop (grab a token, drop on a legal cell) ---------------- */
  const boardRef = useRef<HTMLDivElement | null>(null);
  const pieceDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    moved: boolean;
    over: number | null;
  } | null>(null);
  const [pieceDrag, setPieceDrag] = useState<{ id: string; dx: number; dy: number; over: number | null } | null>(null);
  const suppressPieceClickRef = useRef(false);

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
  const legalPieces = myTurnNow && state.phase === 'moving' ? legalMoves(state, me) : [];
  const legal = new Set(legalPieces.map((piece) => piece.id));
  const activeColor = state.phase !== 'over' ? state.seats[state.turn]?.color ?? -1 : -1;
  const diceNow = state.dice ?? 0;
  const destinations =
    myTurnNow && state.phase === 'moving'
      ? legalPieces.map((piece) => ({
          id: piece.id,
          coord: coordsFor(mySeat, { ...piece, pos: piece.pos === -1 ? 0 : piece.pos + diceNow }),
        }))
      : [];

  /** Index of the legal destination cell closest to the pointer (board units), or null. */
  const destinationAt = (clientX: number, clientY: number): number | null => {
    const board = boardRef.current;
    if (!board || !destinations.length) return null;
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ux = ((clientX - rect.left) / rect.width) * 15;
    const uy = ((clientY - rect.top) / rect.height) * 15;
    let best = 1.2;
    let found: number | null = null;
    destinations.forEach((dest, index) => {
      const dist = Math.hypot(ux - (dest.coord[0] + 0.5), uy - (dest.coord[1] + 0.5));
      if (dist < best) {
        best = dist;
        found = index;
      }
    });
    return found;
  };

  const onPiecePointerDown = (e: RPE<HTMLButtonElement>, pieceId: string) => {
    if (!legal.has(pieceId)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pieceDragRef.current = { id: pieceId, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, moved: false, over: null };
    suppressPieceClickRef.current = false;
  };
  const onPiecePointerMove = (e: RPE<HTMLButtonElement>, pieceId: string) => {
    const d = pieceDragRef.current;
    if (!d || d.id !== pieceId) return;
    d.dx = e.clientX - d.startX;
    d.dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(d.dx, d.dy) > 5) d.moved = true;
    if (!d.moved) return;
    d.over = destinationAt(e.clientX, e.clientY);
    setPieceDrag({ id: pieceId, dx: d.dx, dy: d.dy, over: d.over });
  };
  const finishPieceDrag = (pieceId: string, cancelled = false) => {
    const d = pieceDragRef.current;
    pieceDragRef.current = null;
    setPieceDrag(null);
    if (!d || d.id !== pieceId) return;
    if (!d.moved) return;
    // A drag must not also fire the click-to-move handler.
    suppressPieceClickRef.current = true;
    window.setTimeout(() => {
      suppressPieceClickRef.current = false;
    }, 0);
    if (!cancelled && d.over !== null) {
      const dest = destinations[d.over];
      if (dest) {
        sfx('hop');
        act({ t: 'move', piece: dest.id });
      }
    }
  };
  const onPieceClick = (pieceId: string) => {
    if (suppressPieceClickRef.current) return;
    if (legal.has(pieceId)) act({ t: 'move', piece: pieceId });
  };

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
        <div className="ludo-board" ref={boardRef}>
          {YARD_ORIGIN.map(([x, y], color) => {
            const yardActive = color === activeColor;
            const yardColor = viewColor(color);
            return (
              <div
                key={`yard-${color}`}
                className={`ludo-yard ${yardActive ? 'active' : ''}`}
                style={
                  {
                    left: pct(x),
                    top: pct(y),
                    width: pct(6),
                    height: pct(6),
                    '--yard-color': yardColor,
                  } as CSSProperties
                }
              >
                <span className="ludo-yard-shape" aria-hidden />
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
                <span className={`ludo-yard-die ${yardActive ? 'active' : 'idle'}`} aria-hidden>
                  <DieFace value={yardActive ? state.dice : null} />
                </span>
              </div>
            );
          })}

          {TRACK.map(([x, y], index) => {
            const startColor = START_INDEX.indexOf(index);
            const isStart = startColor >= 0;
            let entryAngle = 0;
            if (isStart) {
              const [nx, ny] = TRACK[(index + 1) % TRACK.length];
              entryAngle = (Math.atan2(ny - y, nx - x) * 180) / Math.PI;
            }
            return (
              <div
                key={`track-${index}`}
                className={`ludo-cell ${isStart ? 'start' : SAFE_CELLS.has(index) ? 'safe' : ''}`}
                style={{
                  left: pct(x),
                  top: pct(y),
                  width: pct(1),
                  height: pct(1),
                  background: isStart ? viewColor(startColor) : undefined,
                }}
              >
                {isStart ? (
                  <svg
                    className="ludo-entry-arrow"
                    viewBox="0 0 24 24"
                    style={{ transform: `rotate(${entryAngle}deg)` }}
                    aria-hidden
                  >
                    <path
                      d="M4 12h13M13 6l7 6-7 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : null}
              </div>
            );
          })}

          {HOME_PATH.map((path, color) => {
            const laneColor = viewColor(color);
            return path.map(([x, y], index) => (
              <div
                key={`home-${color}-${index}`}
                className="ludo-cell home"
                style={
                  {
                    left: pct(x),
                    top: pct(y),
                    width: pct(1),
                    height: pct(1),
                    '--lane-color': laneColor,
                  } as CSSProperties
                }
              />
            ));
          })}

          <div className="ludo-center" style={{ left: pct(6), top: pct(6), width: pct(3), height: pct(3) }} />

          {destinations.map((dest, index) => (
            <span
              key={`dest-${dest.id}`}
              className={`ludo-dest ${pieceDrag?.over === index ? 'over' : ''}`}
              style={{ left: pct(dest.coord[0] + 0.5), top: pct(dest.coord[1] + 0.5) }}
              aria-hidden
            />
          ))}

          {placements.map(({ seat, piece, x, y, stack }) => {
            const movable = legal.has(piece.id);
            const dragging = pieceDrag?.id === piece.id;
            // Neat 2x2 mini-cluster fan for co-located tokens; index 0 stays centered.
            const cluster: Array<[number, number]> = [
              [0, 0],
              [-6, -5],
              [6, -5],
              [-5, 5],
            ];
            const [fx, fy] = cluster[stack % 4];
            const tx = fx + (dragging ? pieceDrag?.dx ?? 0 : 0);
            const ty = fy + (dragging ? pieceDrag?.dy ?? 0 : 0);
            return (
              <button
                key={piece.id}
                className={`ludo-piece ${movable ? 'movable' : ''} ${dragging ? 'dragging' : ''} ${
                  piece.pos >= HOME_POS ? 'home' : ''
                } ${seat.color === activeColor ? 'active-seat' : ''}`}
                style={{
                  left: pct(x + 0.5),
                  top: pct(y + 0.5),
                  background: viewColor(seat.color),
                  transform: dragging
                    ? `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(1.3)`
                    : `translate(calc(-50% + ${fx}px), calc(-50% + ${fy}px))`,
                  zIndex: dragging ? 40 : movable ? 8 : 6 + stack,
                }}
                disabled={!movable}
                onPointerDown={(e) => onPiecePointerDown(e, piece.id)}
                onPointerMove={(e) => onPiecePointerMove(e, piece.id)}
                onPointerUp={() => finishPieceDrag(piece.id)}
                onPointerCancel={() => finishPieceDrag(piece.id, true)}
                onClick={() => onPieceClick(piece.id)}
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
                <DieFace value={state.dice} />
              </span>
              {t('ludo.roll')}
            </button>
          ) : (
            <div key={diceKey} className={`ludo-dice static ${state.dice !== null ? 'rolling' : ''}`} aria-live="polite">
              <DieFace value={state.dice} />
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
                title={`${t('ludo.homeCount')} ${home}/4 · ${yard} ${t('ludo.yard')}`}
              >
                <span className="ludo-dot" style={{ background: viewColor(seat.color) }} />
                <span className="ludo-seat-name">{index === me ? t('common.you') : seat.name}</span>
                <span className="ludo-progress" aria-label={`${t('ludo.homeCount')} ${home}/4`}>
                  {Array.from({ length: 4 }, (_, pip) => (
                    <span
                      key={pip}
                      className={`ludo-progress-pip ${pip < home ? 'filled' : ''}`}
                      style={pip < home ? { background: viewColor(seat.color) } : undefined}
                    />
                  ))}
                </span>
                {yard > 0 ? (
                  <span className="ludo-yard-count" title={`${yard} ${t('ludo.yard')}`}>
                    {yard}
                  </span>
                ) : null}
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
