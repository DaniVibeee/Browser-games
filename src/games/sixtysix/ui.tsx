import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { PlayingCard } from '../../ui/PlayingCard';
import { RANK_LABEL, SUIT_CHAR, type Card, type Suit } from '../core/cards';
import { sfx } from '../../sound/sound';
import type { S66Action, S66State } from './logic';
import { cardId, cardPoints, legalCards } from './logic';

const SUIT_ORDER: Record<Suit, number> = { s: 0, h: 1, d: 2, c: 3 };
const sortHand = (hand: Card[]) =>
  hand.slice().sort((a, b) => SUIT_ORDER[a.s] - SUIT_ORDER[b.s] || b.r - a.r);

export function SixtySixView({ state, me, act }: GameViewProps<S66State, S66Action>) {
  const { t } = useI18n();
  const [showOppPoints, setShowOppPoints] = useState(true);
  const mine = state.seats[me];
  const otherSeat = state.seats[me === 0 ? 1 : 0];

  const myTurn = state.phase === 'playing' && state.turn === me;
  const legal = new Set(mine ? legalCards(state, me).map(cardId) : []);
  const canDeclare = myTurn && !!mine && mine.points >= 66;

  // Lead-time stock actions (only while it is your lead and the stock is open).
  const leading = myTurn && state.trick.length === 0;
  const stockOpen = state.stock.length > 0 || state.trumpCard !== null;
  const trumpNineId = mine ? `9${state.trumpSuit}` : '';
  const hasTrumpNine = !!mine && mine.hand.some((c) => cardId(c) === trumpNineId);
  const canSwap9 = leading && stockOpen && !state.closed && hasTrumpNine && !!state.trumpCard;
  const canClose = leading && stockOpen && !state.closed;
  const trickNo = state.seats.reduce((sum, seat) => sum + seat.tricks, 0);

  // Sound cues: a new card in hand, a card hitting the trick.
  const handCards = state.seats.reduce((sum, seat) => sum + seat.hand.length, 0);
  const seenHand = useRef(handCards);
  useEffect(() => {
    if (handCards > seenHand.current) sfx('deal');
    seenHand.current = handCards;
  }, [handCards]);
  const seenTrick = useRef(0);
  useEffect(() => {
    if (state.trick.length > seenTrick.current) sfx('flip');
    seenTrick.current = state.trick.length;
  }, [state.trick.length]);

  if (!mine || !otherSeat) return null;

  return (
    <div className="game-shell s66-shell">
      <GameBar
        title={t('game.sixtysix.title')}
        status={
          state.phase === 'handOver'
            ? t('s66.handNo', { n: state.handNo })
            : myTurn
              ? t('common.yourTurn')
              : t('one.turnOf', { name: otherSeat.name })
        }
        right={
          <span className="badge">
            {t('common.pot')}: {state.pot}
          </span>
        }
      />

      <div className={`s66-match ${state.matchTo11 ? 'match' : ''}`} aria-live="polite">
        <span className="s66-match-title">{state.matchTo11 ? t('s66.matchScore') : t('s66.handNo', { n: state.handNo })}</span>
        <span className={`s66-match-side ${me === 0 ? '' : 'other'}`}>
          <span className="s66-match-name">{t('common.you')}</span>
          <strong className="s66-match-score">{state.matchScore[me]}</strong>
        </span>
        <span className="s66-match-sep">–</span>
        <span className={`s66-match-side ${me === 0 ? 'other' : ''}`}>
          <strong className="s66-match-score">{state.matchScore[me === 0 ? 1 : 0]}</strong>
          <span className="s66-match-name">{otherSeat.name}</span>
        </span>
        {state.matchTo11 ? (
          <span className="s66-match-goal">{t('s66.firstToEleven')}</span>
        ) : null}
      </div>

      {/* Real-table layout: opponent + their hand at the top, stock/trick in the
          centre, and your hand big at the bottom-centre of the table. */}
      <div className="table s66">
        <div className="s66-opp">
          <div className="s66-opp-head">
            <span className="row" style={{ gap: 8 }}>
              <span className="avatar">{otherSeat.name.slice(0, 1).toUpperCase()}</span>
              <span className="who">{otherSeat.name}</span>
              {otherSeat.gone ? <span className="badge">{t('common.gone')}</span> : null}
            </span>
            <span className="row" style={{ gap: 10 }}>
              <span className="s66-stat">
                {t('s66.tricks')}: <strong>{otherSeat.tricks}</strong>
              </span>
              <span className="s66-stat">
                {t('s66.points')}: <strong>{showOppPoints ? otherSeat.points : '—'}</strong>
              </span>
            </span>
          </div>
          <div className="s66-bottom">
            {Array.from({ length: otherSeat.hand.length }, (_, index) => (
              <PlayingCard key={index} back size="sm" />
            ))}
            {otherSeat.hand.length === 0 ? <span className="muted tiny">—</span> : null}
          </div>
        </div>

        <div className="s66-center">
          <div className="s66-stock">
            <span>{t('s66.stock')}</span>
            <strong>{state.stock.length + (state.trumpCard ? 1 : 0)}</strong>
          </div>

          <div className="s66-trump">
            <span>{t('s66.trump')}</span>
            {state.trumpCard ? (
              <PlayingCard card={state.trumpCard} size="sm" />
            ) : (
              <span className="s66-trump-suit">{SUIT_CHAR[state.trumpSuit]}</span>
            )}
          </div>

          <div className="s66-trick">
            {state.trick.length === 0 ? (
              <div className="card-slot" />
            ) : (
              state.trick.map((entry, index) => (
                <div
                  key={`${trickNo}-${index}`}
                  className="s66-trick-card card-play"
                  style={
                    {
                      '--play-x': index === 0 ? '-56px' : '56px',
                      '--play-y': '-18px',
                      '--play-r': index === 0 ? '-7deg' : '7deg',
                    } as CSSProperties
                  }
                >
                  <PlayingCard card={entry.card} size="sm" />
                  <span className="who">
                    {entry.seat === me ? t('common.you') : state.seats[entry.seat].name}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="s66-log">
          {state.log ? t(state.log.key, state.log.vars) : t('s66.hint')}
        </div>

        <div className="s66-me">
          <div className="hand s66-hand">
            {sortHand(mine.hand).map((card, index) => {
              const id = cardId(card);
              const playable = myTurn && legal.has(id);
              return (
                <span
                  key={id}
                  className="card-deal"
                  style={{ '--i': index, '--deal-y': '-26px', '--deal-r': '0deg', '--deal-dur': '280ms' } as CSSProperties}
                >
                  <button
                    className={`s66-card-btn ${playable ? 'playable' : ''}`}
                    disabled={!playable}
                    onClick={() => {
                      sfx('flip');
                      act({ t: 'play', cardId: id });
                    }}
                    aria-label={`${RANK_LABEL[card.r]}${SUIT_CHAR[card.s]} (${cardPoints(card)})`}
                  >
                    <PlayingCard card={card} size="xl" dim={!playable} />
                    <span className="s66-card-points">{cardPoints(card)}</span>
                  </button>
                </span>
              );
            })}
            {mine.hand.length === 0 ? <span className="muted">{t('s66.noCards')}</span> : null}
          </div>
          <div className="s66-me-stats">
            <span className="s66-stat">
              {t('s66.points')}: <strong>{mine.points}</strong>
            </span>
            <span className="s66-stat">
              {t('s66.tricks')}: <strong>{mine.tricks}</strong>
            </span>
            {state.closed ? <span className="badge">{t('s66.closed')}</span> : null}
          </div>
        </div>
      </div>

      {state.phase === 'handOver' ? (
        <div className="panel s66-handover" role="status">
          <div className="s66-handover-text">
            <strong>
              {t('s66.handOver', {
                name: state.handWinner === me ? t('common.you') : state.seats[state.handWinner ?? 1]?.name ?? '',
                a: state.matchScore[0],
                b: state.matchScore[1],
              })}
            </strong>
            {state.lastGamePoints ? (
              <span className="s66-handover-gp">
                {t('s66.gamePointsEarned', { n: state.lastGamePoints })}
              </span>
            ) : null}
          </div>
          {me === 0 ? (
            <button
              className="btn primary"
              onClick={() => {
                sfx('deal');
                act({ t: 'nextHand' });
              }}
            >
              {t('s66.nextHand')}
            </button>
          ) : (
            <span className="muted small">{t('s66.waitingNextHand')}</span>
          )}
        </div>
      ) : null}

      <div className="panel s66-controls">
        <div className="row s66-toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
          {canDeclare ? (
            <button className="btn gold" onClick={() => act({ t: 'declare' })}>
              {t('s66.declare')}
            </button>
          ) : null}
          {canSwap9 ? (
            <button
              className="btn"
              onClick={() => {
                sfx('chip');
                act({ t: 'swap9' });
              }}
            >
              {t('s66.swap9')}
            </button>
          ) : null}
          {canClose ? (
            <button className="btn" onClick={() => act({ t: 'close' })}>
              {t('s66.close')}
            </button>
          ) : null}
          <span className="spacer" />
          <button className="btn sm" onClick={() => setShowOppPoints((v) => !v)} aria-pressed={showOppPoints}>
            {showOppPoints ? t('s66.hideOppPoints') : t('s66.showOppPoints')}
          </button>
          {me === 0 ? (
            <button
              className="btn ghost sm"
              title={t('s66.declareModeHint')}
              onClick={() => act({ t: 'setDeclareQueenOnly', value: !state.declareQueenOnly })}
            >
              {state.declareQueenOnly ? t('s66.allowKing') : t('s66.queenOnly')}
            </button>
          ) : null}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>
          {t('s66.hint')}
        </p>
      </div>
    </div>
  );
}
