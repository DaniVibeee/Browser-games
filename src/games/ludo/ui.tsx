import { useEffect, useRef, useState } from 'react';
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

interface Flight {
  path: Array<[number, number]>;
  start: number;
  duration: number;
}

export function LudoView({ state, me, act, myTurn }: GameViewProps<LudoState, LudoAction>) {
  const { t } = useI18n();
  const mySeat = state.seats[me];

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
          flights[piece.id] = { path, start: now, duration: Math.min(600, Math.max(170, steps * 75)) };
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

      <div className="ludo-board-wrap">
        <div className="ludo-board">
          {YARD_ORIGIN.map(([x, y], color) => (
            <div
              key={`yard-${color}`}
              className="ludo-yard"
              style={{
                left: pct(x),
                top: pct(y),
                width: pct(6),
                height: pct(6),
                background: `${LUDO_COLORS[color]}22`,
                borderColor: `${LUDO_COLORS[color]}77`,
              }}
            />
          ))}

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
                  background: isStart ? `${LUDO_COLORS[startColor]}aa` : undefined,
                }}
              />
            );
          })}

          {HOME_PATH.map((path, color) =>
            path.map(([x, y], index) => (
              <div
                key={`home-${color}-${index}`}
                className="ludo-cell home"
                style={{
                  left: pct(x),
                  top: pct(y),
                  width: pct(1),
                  height: pct(1),
                  background: `${LUDO_COLORS[color]}66`,
                }}
              />
            )),
          )}

          <div className="ludo-center" style={{ left: pct(6), top: pct(6), width: pct(3), height: pct(3) }} />

          {placements.map(({ seat, piece, x, y, stack }) => {
            const movable = legal.has(piece.id);
            const nudge = stack * 2;
            return (
              <button
                key={piece.id}
                className={`ludo-piece ${movable ? 'movable' : ''} ${piece.pos >= HOME_POS ? 'home' : ''}`}
                style={{
                  left: pct(x + 0.5),
                  top: pct(y + 0.5),
                  background: LUDO_COLORS[seat.color],
                  transform: `translate(calc(-50% + ${nudge}px), calc(-50% + ${nudge}px))`,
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
          <div key={diceKey} className={`ludo-dice ${state.dice !== null ? 'rolling' : ''}`} aria-live="polite">
            {state.dice ?? '—'}
          </div>

          {myTurnNow && state.phase === 'rolling' ? (
            <button
              className="btn primary"
              onClick={() => {
                sfx('dice');
                act({ t: 'roll' });
              }}
            >
              {t('ludo.roll')}
            </button>
          ) : null}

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
                <span className="ludo-dot" style={{ background: LUDO_COLORS[seat.color] }} />
                <span>{index === me ? t('common.you') : seat.name}</span>
                <span className="muted tiny">
                  {t('ludo.homeCount')} {home}/4 · {t('ludo.yard')} {yard}
                </span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
