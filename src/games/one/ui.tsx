import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { Modal } from '../../ui/Modal';
import { sfx } from '../../sound/sound';
import type { OneAction, OneCard, OneColor, OneState } from './logic';
import { canPlay, cardLabel, topDiscard } from './logic';

const COLOR_KEY: Record<OneColor, string> = {
  red: 'one.color.red',
  yellow: 'one.color.yellow',
  green: 'one.color.green',
  blue: 'one.color.blue',
};

function CardView({
  card,
  small,
  playable,
  onClick,
}: {
  card: OneCard;
  small?: boolean;
  playable?: boolean;
  onClick?: () => void;
}) {
  const label = cardLabel(card);
  const className = ['one-card', card.color, small ? 'sm' : '', playable ? 'playable' : '']
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <span className="one-corner tl">{label}</span>
      <span className="one-face">{label}</span>
      <span className="one-corner br">{label}</span>
    </>
  );

  if (onClick) {
    return (
      <button className={className} onClick={onClick} disabled={!playable} aria-label={label}>
        {content}
      </button>
    );
  }
  return <div className={className}>{content}</div>;
}

export function OneView({ state, me, act, myTurn }: GameViewProps<OneState, OneAction>) {
  const { t } = useI18n();
  const [wild, setWild] = useState<OneCard | null>(null);

  const top = topDiscard(state);
  const mine = state.seats[me];
  const pendingMine = state.pendingOne === me;
  const canCatch = state.pendingOne !== null && state.pendingOne !== me;
  const turnName = state.seats[state.turn]?.name ?? '';

  // Effect flash when an action / wild card hits the pile.
  const [effect, setEffect] = useState<{ key: string; label: string; kind: string } | null>(null);
  const effectTimer = useRef<number | null>(null);
  const prevDiscard = useRef(state.discard.length);

  useEffect(() => {
    if (state.discard.length > prevDiscard.current) {
      sfx('flip');
      if (top.kind !== 'num') {
        setEffect({ key: `${state.discard.length}-${top.id}`, label: cardLabel(top), kind: top.kind });
        if (effectTimer.current) window.clearTimeout(effectTimer.current);
        effectTimer.current = window.setTimeout(() => setEffect(null), 720);
      }
    }
    prevDiscard.current = state.discard.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.discard.length]);

  useEffect(
    () => () => {
      if (effectTimer.current) window.clearTimeout(effectTimer.current);
    },
    [],
  );

  // Space draws a card (same as tapping the draw pile) when it is your turn.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' && myTurn) {
        event.preventDefault();
        act({ t: 'draw' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [myTurn, act]);

  const play = (card: OneCard) => {
    if (!myTurn || !canPlay(card, top, state.color)) return;
    if (card.color === 'wild') {
      setWild(card);
      return;
    }
    sfx('flip');
    act({ t: 'play', cardId: card.id });
  };

  const pickColor = (color: OneColor) => {
    if (!wild) return;
    sfx('pop');
    act({ t: 'play', cardId: wild.id, color });
    setWild(null);
  };

  if (!mine) return null;

  // When a skip was just played, the seat that was skipped is crossed out.
  let skipIdx = -1;
  if (state.log?.key === 'one.log.skip') {
    let i = (state.turn + (state.dir === 1 ? -1 : 1) + state.seats.length) % state.seats.length;
    while (state.seats[i] && state.seats[i].gone) i = (i + state.dir + state.seats.length) % state.seats.length;
    skipIdx = i;
  }

  return (
    <div className="game-shell">
      <GameBar
        title={t('game.one.title')}
        status={myTurn ? t('common.yourTurn') : t('one.turnOf', { name: turnName })}
        right={<span className="badge">{t('common.pot')}: {state.pot}</span>}
      />

      <div className="table one-table">
        <div
          className="one-dir-arrow"
          style={{ '--one-dir': `${state.dir * 180}deg` } as CSSProperties}
          aria-hidden
        >
          →
        </div>
        <div className="one-opponents">
          {state.seats.map((seat, index) =>
            index === me ? null : (
              <div
                key={index}
                className={[
                  'one-opp',
                  state.turn === index && state.phase === 'playing' ? 'active' : '',
                  seat.gone ? 'gone' : '',
                  index === skipIdx ? 'crossed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="avatar">{seat.name.slice(0, 1).toUpperCase()}</span>
                <span className="who">{seat.name}</span>
                <span className="one-count">{seat.hand.length}</span>
                {seat.hand.length === 1 ? <span className="badge">One</span> : null}
              </div>
            ),
          )}
        </div>

        <div className="one-center">
          <div className={`one-pile ${state.color}`}>
            <div
              key={top.id}
              className="pop-in"
              style={{ '--pop-r': `${state.discard.length % 2 ? 5 : -5}deg` } as CSSProperties}
            >
              <CardView card={top} />
            </div>
          </div>

          {effect ? (
            <div key={effect.key} className={`one-effect ${effect.kind}`} aria-hidden>
              {effect.label}
            </div>
          ) : null}

          <button
            className="one-deck"
            onClick={() => {
              sfx('deal');
              act({ t: 'draw' });
            }}
            disabled={!myTurn}
            aria-label={t('one.draw')}
          >
            <div className={`one-card back ${state.deck.length ? '' : 'empty'}`} />
            <span>{state.deck.length}</span>
          </button>

          <div className="one-log">{state.log ? t(state.log.key, state.log.vars) : ''}</div>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
          <span className="panel-title" style={{ margin: 0 }}>
            {t('one.hand')} ({mine.hand.length})
          </span>
          <span className="spacer" />
          {(pendingMine || (myTurn && mine.hand.length === 1)) ? (
            <button className="btn gold sm one-sayone-big pulse" onClick={() => act({ t: 'one' })}>
              {t('one.sayOne')}
            </button>
          ) : null}
          {canCatch ? (
            <button className="btn sm" onClick={() => act({ t: 'catch' })}>
              {t('one.catch')}
            </button>
          ) : null}
        </div>

        <div className="one-cards">
          {mine.hand.map((card, index) => {
            const n = mine.hand.length;
            const tilt = Math.max(-7, Math.min(7, (index - (n - 1) / 2) * 2.2));
            return (
              <span key={card.id} className="one-slot" style={{ '--tilt': `${tilt}deg` } as CSSProperties}>
                <span className="pop-in" style={{ '--pop-r': `${tilt}deg` } as CSSProperties}>
                  <CardView
                    card={card}
                    playable={myTurn && canPlay(card, top, state.color)}
                    onClick={() => play(card)}
                  />
                </span>
              </span>
            );
          })}
        </div>

        <p className="hint" style={{ marginTop: 10 }}>
          {myTurn ? t('one.hint') : t('one.waitTurn', { name: turnName })}
        </p>
      </div>

      <Modal
        open={!!wild}
        onClose={() => setWild(null)}
        title={t('one.color')}
        closeLabel={t('common.close')}
      >
        <div className="one-colors">
          {(['red', 'yellow', 'green', 'blue'] as OneColor[]).map((color) => (
            <button
              key={color}
              className={`one-color-btn ${color}`}
              onClick={() => pickColor(color)}
            >
              {t(COLOR_KEY[color])}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
