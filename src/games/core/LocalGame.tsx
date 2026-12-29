import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import type { GameOutcome, GameSettings } from '../../types';
import type { GameModule, GameViewProps, SeatSeed } from './types';
import { computeResults } from './results';
import { useI18n } from '../../i18n';

interface LocalGameProps<S, A> {
  module: GameModule<S, A>;
  seeds: SeatSeed[];
  pot: number;
  settings?: GameSettings;
  /** Starting chips of each seat (used for the results table). */
  startingChips: number;
  /** Seconds before a human seat is auto-acted for (0 = off). */
  timerSeconds?: number;
  view: ComponentType<GameViewProps<S, A>>;
  onFinish: (outcome: GameOutcome) => void;
  /** Delay between bot moves so play stays readable. */
  botDelay?: number;
}

/**
 * Runs a turn-based game locally: the human is always seat 0, bot seats are
 * driven by the module's `next()` function. Same reducer as the network game.
 */
export function LocalGame<S, A>({
  module,
  seeds,
  pot,
  settings,
  startingChips,
  timerSeconds = 0,
  view: View,
  onFinish,
  botDelay = 600,
}: LocalGameProps<S, A>) {
  const { t } = useI18n();
  const [state, setState] = useState<S>(() => module.create(seeds, { pot, settings }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const doneRef = useRef(false);

  const finish = useCallback(
    (finalState: S) => {
      if (doneRef.current) return;
      doneRef.current = true;
      onFinish({
        summary: module.summary?.(finalState, 0) ?? null,
        results: computeResults(module, finalState, startingChips),
        localSeat: 0,
      });
    },
    [module, onFinish, startingChips],
  );

  // Bot driver: one automated action at a time, on a timer.
  useEffect(() => {
    if (!state || module.isOver(state)) return;
    const pending = module.next?.(state);
    if (!pending) return;
    const delay = module.nextDelay?.(state, pending) ?? botDelay;
    const timer = window.setTimeout(() => {
      setState((current) => module.apply(current, pending.seat, pending.action));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state, module, botDelay]);

  // Action timer: auto check/fold (poker), stand (blackjack) or spin (roulette)
  // for human seats when the host enabled a timer.
  useEffect(() => {
    if (!state || !timerSeconds || !module.timeoutAction || doneRef.current) return;
    if (module.isOver(state)) return;
    const pending = module.timeoutAction(state);
    if (!pending) return;
    if (seeds[pending.seat]?.bot) return;
    const timer = window.setTimeout(() => {
      if (doneRef.current || module.isOver(stateRef.current)) return;
      const again = module.timeoutAction?.(stateRef.current);
      if (!again) return;
      setState((current) => module.apply(current, again.seat, again.action));
    }, timerSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [state, module, timerSeconds, seeds]);

  // Natural end of the game.
  useEffect(() => {
    if (!state) return;
    if (module.isOver(state)) finish(state);
  }, [state, module, finish]);

  const act = useCallback(
    (action: A) => {
      if (doneRef.current) return;
      setState((current) => module.apply(current, 0, action));
    },
    [module],
  );

  // Safety net: if a reducer/init ever yields no state, show a loading panel
  // instead of calling actor()/rendering the view with undefined state.
  if (state == null) {
    return (
      <main className="main narrow">
        <div className="panel">
          <div className="row" role="status">
            <span className="spinner" aria-hidden />
            <span className="muted">{t('common.loading')}</span>
          </div>
        </div>
      </main>
    );
  }

  const myTurn = module.actor ? module.actor(state) === 0 : true;

  return (
    <main className="main game-main">
      <View
        state={state}
        me={0}
        act={act}
        names={seeds.map((s) => s.name)}
        myTurn={myTurn}
        solo
        cashOut={module.canCashOut ? () => finish(stateRef.current) : undefined}
      />
    </main>
  );
}
