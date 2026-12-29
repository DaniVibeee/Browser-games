import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { WifiOff } from 'lucide-react';
import { useI18n } from '../i18n';
import type { GameOutcome, GameSettings, SessionConfig } from '../types';
import type { GameEntry } from '../games/registry';
import type { GameViewProps, SeatSeed } from '../games/core/types';
import { computeResults } from '../games/core/results';
import { describeSettings } from '../games/settings';
import { HostRoom, ClientRoom, type LobbyPlayer } from '../net/room';
import { formatCoins } from '../chips/stats';
import { useToast } from '../ui/Toast';

interface RoomPlayProps {
  entry: GameEntry;
  config: SessionConfig;
  startingChips: number;
  stake: number;
  settings: GameSettings;
  timerSeconds: number;
  onFinish: (outcome: GameOutcome) => void;
  onExit: () => void;
}

type Phase = 'connecting' | 'lobby' | 'playing';

/**
 * Host/client room lifecycle for a turn-based game.
 * The host owns the state, the host settings and every transition; clients only
 * dispatch actions and render state. A dropped connection stays alive for a
 * grace period (shown as "connection lost") before the seat folds/forfeits.
 */
export function RoomPlay({
  entry,
  config,
  startingChips,
  stake,
  settings,
  timerSeconds,
  onFinish,
  onExit,
}: RoomPlayProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const isHost = config.mode === 'host';
  const View = entry.view as ComponentType<GameViewProps<any, any>> | undefined;

  const [phase, setPhase] = useState<Phase>('connecting');
  const [code, setCode] = useState('');
  const [players, setPlayers] = useState<LobbyPlayer[]>([]);
  const [seats, setSeats] = useState(config.seats);
  const [lostSeats, setLostSeats] = useState<number[]>([]);
  const [connStatus, setConnStatus] = useState<'connected' | 'reconnecting'>('connected');
  /** For guests: the host's settings arrive with the lobby. */
  const [roomInfo, setRoomInfo] = useState<{
    startingChips: number;
    stake: number;
    settings?: GameSettings;
  }>({ startingChips, stake, settings });
  const [gameState, setGameState] = useState<any>(null);
  const [mySeat, setMySeat] = useState(0);
  const [readySent, setReadySent] = useState(false);
  const [error, setError] = useState('');

  const hostRef = useRef<HostRoom | null>(null);
  const clientRef = useRef<ClientRoom | null>(null);
  const stateRef = useRef<any>(null);
  const seatRef = useRef(0);
  const startingRef = useRef(startingChips);
  const doneRef = useRef(false);
  const startedRef = useRef(false);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  const settle = useCallback(
    (state: any, seat: number) => {
      if (doneRef.current || !entry.module) return;
      doneRef.current = true;
      finishRef.current({
        chips: entry.module.cash(state, seat),
        summary: entry.module.summary?.(state, seat) ?? null,
        results: computeResults(entry.module, state, startingRef.current),
        localSeat: seat,
      });
    },
    [entry.module],
  );

  const finishIfOver = useCallback(
    (state: any, seat: number) => {
      if (doneRef.current || !entry.module) return;
      if (entry.module.isOver(state)) {
        window.setTimeout(() => hostRef.current?.close('host-left'), 1500);
        settle(state, seat);
      }
    },
    [entry.module, settle],
  );

  /* ------------------------------- host ------------------------------- */

  useEffect(() => {
    if (!isHost || !entry.module) return;
    const mod = entry.module;
    let cancelled = false;

    const host = new HostRoom({
      gameId: config.gameId,
      seats: config.seats,
      startingChips,
      stake,
      settings,
      name: config.name,
      onLobby: (list, lost) => {
        if (cancelled) return;
        setPlayers(list.slice());
        setLostSeats(lost);
      },
      onPresence: (lost) => {
        if (!cancelled) setLostSeats(lost);
      },
      onReady: () => {},
      onAction: (seat, action) => {
        const current = stateRef.current;
        if (!current) return;
        const next = mod.apply(current, seat, action as any);
        if (next === current) return;
        stateRef.current = next;
        setGameState(next);
        host.broadcastState(next);
        finishIfOver(next, 0);
      },
      onLeave: (seat) => {
        const current = stateRef.current;
        if (!current || !mod.removeSeat) return;
        const next = mod.removeSeat(current, seat);
        if (next === current) return;
        stateRef.current = next;
        setGameState(next);
        host.broadcastState(next);
        finishIfOver(next, 0);
      },
      onError: (message) => {
        if (!cancelled) setError(message);
      },
    });
    hostRef.current = host;

    host
      .open()
      .then((roomCode) => {
        if (cancelled) return;
        setCode(roomCode);
        setPhase('lobby');
        host.pushLobby();
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || t('common.connectionFailed'));
      });

    return () => {
      cancelled = true;
      host.close('host-left');
      hostRef.current = null;
    };
    // Room lifecycle is intentionally created once per session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Host-side action timer: when configured, the host auto-checks/folds or spins.
  useEffect(() => {
    if (!isHost || phase !== 'playing' || !gameState || !timerSeconds) return;
    const mod = entry.module;
    if (!mod?.timeoutAction || mod.isOver(gameState)) return;
    const pending = mod.timeoutAction(gameState);
    if (!pending) return;
    const host = hostRef.current;
    if (!host) return;
    const id = window.setTimeout(() => {
      const current = stateRef.current;
      if (!current || doneRef.current || mod.isOver(current)) return;
      const again = mod.timeoutAction?.(current);
      if (!again) return;
      const next = mod.apply(current, again.seat, again.action);
      if (next === current) return;
      stateRef.current = next;
      setGameState(next);
      host.broadcastState(next);
      finishIfOver(next, 0);
    }, timerSeconds * 1000);
    return () => window.clearTimeout(id);
  }, [isHost, phase, gameState, timerSeconds, entry.module, finishIfOver]);

  /* ------------------------------ client ------------------------------ */

  useEffect(() => {
    if (isHost || !entry.module || !config.code) return;
    let cancelled = false;

    ClientRoom.connect(config.code, config.name)
      .then((room) => {
        if (cancelled) {
          room.close();
          return;
        }
        clientRef.current = room;
        setPhase('lobby');

        room.onStatus((status) => {
          if (!cancelled) setConnStatus(status);
        });

        room.onMessage((msg) => {
          if (msg.t === 'lobby') {
            setCode(msg.code);
            setSeats(msg.seats);
            setPlayers(msg.players.slice());
            setLostSeats(msg.lost ?? []);
            startingRef.current = Math.max(0, Math.floor(Number(msg.startingChips) || 0));
            setRoomInfo({
              startingChips: msg.startingChips,
              stake: msg.stake,
              settings: msg.settings,
            });
          } else if (msg.t === 'presence') {
            setLostSeats(msg.lost ?? []);
          } else if (msg.t === 'start') {
            startedRef.current = true;
            seatRef.current = msg.seat;
            setMySeat(msg.seat);
            setPhase('playing');
          } else if (msg.t === 'state') {
            stateRef.current = msg.state;
            setGameState(msg.state);
          }
        });

        room.onClose((reason) => {
          if (cancelled) return;
          if (!startedRef.current) {
            // Nothing was at stake yet: just go back to the menu.
            doneRef.current = true;
            if (reason === 'full') toast(t('lobby.full'), 'error');
            exitRef.current();
            return;
          }
          const state = stateRef.current;
          if (state) settle(state, seatRef.current);
          else {
            doneRef.current = true;
            finishRef.current({ summary: null, results: [], localSeat: seatRef.current });
          }
        });
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || t('common.connectionFailed'));
      });

    return () => {
      cancelled = true;
      clientRef.current?.close();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clients keep a ref of the latest state so a host disconnect can settle fairly.
  useEffect(() => {
    if (gameState) stateRef.current = gameState;
  }, [gameState]);

  // Clients end their own session when the shared state says so.
  useEffect(() => {
    if (isHost || !gameState || !entry.module) return;
    if (startedRef.current && entry.module.isOver(gameState)) {
      settle(gameState, seatRef.current);
    }
  }, [gameState, isHost, entry.module, settle]);

  /* ------------------------------ actions ----------------------------- */

  const hostStart = () => {
    if (!entry.module) return;
    if (players.length < 2) {
      setError(t('common.waitingForPlayers'));
      return;
    }
    const stack = entry.meta.money === 'pot' ? Math.max(0, startingChips - stake) : startingChips;

    const seeds: SeatSeed[] = Array.from({ length: config.seats }, (_, i) => {
      const player = players.find((p) => p.seat === i);
      return player
        ? { name: player.name, chips: stack, bot: false }
        : { name: '', chips: 0, bot: false, gone: true };
    });

    const pot = entry.meta.money === 'pot' ? stake * players.length : 0;
    const state = entry.module.create(seeds, { pot, settings });
    stateRef.current = state;
    setGameState(state);
    const host = hostRef.current;
    if (host) {
      host.start(players.map((p) => ({ name: p.name, chips: stack })));
      host.broadcastState(state);
    }
    setPhase('playing');
  };

  const clientReady = () => {
    const room = clientRef.current;
    if (!room || readySent) return;
    setReadySent(true);
    room.send({ t: 'ready' });
  };

  const act = (action: any) => {
    if (!entry.module) return;
    if (isHost) {
      const current = stateRef.current;
      const host = hostRef.current;
      if (!current || !host) return;
      const next = entry.module.apply(current, 0, action);
      if (next === current) return;
      stateRef.current = next;
      setGameState(next);
      host.broadcastState(next);
      finishIfOver(next, 0);
    } else {
      const mod = entry.module;
      const current = stateRef.current;
      const random = !!action && typeof action === 'object' && (action as { t?: string }).t === 'roll';
      // Deterministic actions render instantly; the host's state then confirms them.
      if (mod.optimistic && current && !random) {
        const predicted = mod.apply(current, seatRef.current, action);
        if (predicted !== current && !mod.isOver(predicted)) {
          stateRef.current = predicted;
          setGameState(predicted);
        }
      }
      clientRef.current?.send({ t: 'action', action });
    }
  };

  const leave = () => {
    hostRef.current?.close('host-left');
    clientRef.current?.close();
    onExit();
  };

  /* -------------------------------- UI -------------------------------- */

  if (!entry.module || !View) {
    return (
      <main className="main narrow">
        <div className="alert">{t('common.error')}</div>
      </main>
    );
  }

  const seatName = (seat: number): string =>
    players.find((p) => p.seat === seat)?.name ??
    stateRef.current?.seats?.[seat]?.name ??
    gameState?.seats?.[seat]?.name ??
    `${t('common.player')} ${seat + 1}`;

  const lostNames = lostSeats.map(seatName);

  if (phase === 'playing' && gameState) {
    const names: string[] = Array.isArray(gameState.seats)
      ? gameState.seats.map((seat: any) => seat.name)
      : players.map((p) => p.name);
    const canEnd = isHost && !!entry.module.canCashOut;
    return (
      <main className="main game-main">
        {isHost && lostNames.length > 0 ? (
          <div className="conn-banner" role="status">
            <WifiOff size={15} aria-hidden />
            <span>{t('room.connectionLost', { names: lostNames.join(', ') })}</span>
          </div>
        ) : null}
        {!isHost && connStatus === 'reconnecting' ? (
          <div className="conn-banner" role="status">
            <WifiOff size={15} aria-hidden />
            <span>{t('room.reconnecting')}</span>
          </div>
        ) : null}
        <View
          state={gameState}
          me={mySeat}
          act={act}
          names={names}
          myTurn={entry.module.actor ? entry.module.actor(gameState) === mySeat : true}
          cashOut={
            canEnd
              ? () => {
                  if (stateRef.current) act({ t: 'end' });
                }
              : undefined
          }
        />
      </main>
    );
  }

  const displayChips = roomInfo.startingChips || startingChips;
  const displayStake = entry.meta.money === 'pot' ? roomInfo.stake || stake : 0;
  const displaySettings = roomInfo.settings ?? settings;
  const money = entry.meta.money !== 'none';
  const settingLines = money ? describeSettings(entry.meta.id, displaySettings, t) : [];

  return (
    <main className="main narrow">
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn ghost sm" onClick={leave}>
          ← {t('common.back')}
        </button>
        <span className="spacer" />
        <span className="badge">
          <span className="dot" /> {t('common.multiplayer')}
        </span>
      </div>

      <div className="home-head">
        <h1>{t(entry.meta.titleKey)}</h1>
        <p>{t(entry.meta.descKey)}</p>
      </div>

      {error ? <div className="alert">{error}</div> : null}

      {!isHost && connStatus === 'reconnecting' ? (
        <div className="conn-banner" role="status">
          <WifiOff size={15} aria-hidden />
          <span>{t('room.reconnecting')}</span>
        </div>
      ) : null}

      {phase === 'connecting' ? (
        <div className="panel">
          <div className="row" role="status">
            <span className="spinner" aria-hidden />
            <span className="muted">{isHost ? t('common.connecting') : t('lobby.joining')}</span>
          </div>
        </div>
      ) : null}

      {phase === 'lobby' ? (
        <>
          <div className="panel">
            {code ? (
              <>
                <div className="lobby-code">{code}</div>
                <div className="row" style={{ justifyContent: 'center', marginTop: 10, gap: 8 }}>
                  <button
                    className="btn sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(code).catch(() => undefined);
                      toast(t('common.copied'), 'success');
                    }}
                  >
                    {t('common.copy')}
                  </button>
                  <span className="muted small">{t('common.shareCode')}</span>
                </div>
              </>
            ) : (
              <p className="muted">{t('common.waiting')}</p>
            )}
          </div>

          <div className="panel">
            <div className="panel-title">
              {t('common.players')} ({players.length}/{seats || '—'})
            </div>
            <div className="player-list">
              {players.map((player) => {
                const lost = lostSeats.includes(player.seat);
                return (
                  <div className={`player-row ${lost ? 'lost' : ''}`} key={player.seat}>
                    <span className="avatar">{player.name.slice(0, 1).toUpperCase() || '?'}</span>
                    <span className="name">
                      {player.name} {player.seat === 0 ? <span className="muted tiny"> · {t('common.host')}</span> : null}
                    </span>
                    {lost ? (
                      <span className="badge bad">
                        <WifiOff size={12} aria-hidden /> {t('room.lostBadge')}
                      </span>
                    ) : (
                      <span className="badge">
                        {player.seat === 0 ? t('common.ready') : player.ready ? t('common.ready') : t('common.notReady')}
                      </span>
                    )}
                  </div>
                );
              })}
              {players.length === 1 && isHost ? (
                <p className="hint">{t('common.waitingForPlayers')}</p>
              ) : null}
            </div>
          </div>

          {money ? (
            <div className="panel">
              <div className="panel-title">{t('setup.tableRules')}</div>
              <div className="kv">
                <span>{t('setup.startingChips')}</span>
                <span className="v">{formatCoins(displayChips)}</span>
              </div>
              {entry.meta.money === 'pot' ? (
                <>
                  <div className="kv">
                    <span>{t('setup.stake')}</span>
                    <span className="v">{formatCoins(displayStake)}</span>
                  </div>
                  <div className="kv">
                    <span>{t('common.pot')}</span>
                    <span className="v">
                      {formatCoins(displayStake * Math.max(2, players.length))}
                    </span>
                  </div>
                </>
              ) : null}
              {settingLines.length ? (
                <p className="hint">{settingLines.join(' · ')}</p>
              ) : null}
              {entry.meta.money === 'pot' ? (
                <p className="hint">
                  {t('setup.potNote', {
                    pot: formatCoins(displayStake * Math.max(2, players.length)),
                    stack: formatCoins(Math.max(0, displayChips - displayStake)),
                  })}
                </p>
              ) : (
                <p className="hint">{t('room.startStack', { n: formatCoins(displayChips) })}</p>
              )}
            </div>
          ) : null}

          {isHost ? (
            <button
              className="btn primary lg block"
              style={{ marginTop: 12 }}
              disabled={players.length < 2 || !players.every((p) => p.seat === 0 || p.ready)}
              onClick={hostStart}
            >
              {players.length < 2 ? t('common.waitingForPlayers') : t('common.startGame')}
            </button>
          ) : readySent ? (
            <div className="alert ok" style={{ marginTop: 12 }}>
              {t('common.waitingForHost')}
            </div>
          ) : (
            <button className="btn primary lg block" style={{ marginTop: 12 }} onClick={clientReady}>
              {t('lobby.ready')}
            </button>
          )}
        </>
      ) : null}
    </main>
  );
}
