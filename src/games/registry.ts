import type { ComponentType } from 'react';
import type { GameId, GameMeta, GameOutcome, SessionConfig } from '../types';
import type { GameModule, GameViewProps } from './core/types';
import { BlackjackView } from './blackjack/ui';
import { module as blackjack } from './blackjack/logic';
import { RouletteView } from './roulette/ui';
import { module as roulette } from './roulette/logic';
import { TetrisSolo } from './tetris/ui';
import { SolitaireSolo } from './solitaire/ui';
import { OneView } from './one/ui';
import { module as one } from './one/logic';
import { CurlingSolo } from './curling/ui';
import { FishingSolo } from './fishing/ui';
import { SixtySixView } from './sixtysix/ui';
import { module as sixtysix } from './sixtysix/logic';
import { PokerView } from './poker/ui';
import { module as poker } from './poker/logic';
import { LudoView } from './ludo/ui';
import { module as ludo } from './ludo/logic';

export interface SoloProps {
  config: SessionConfig;
  onFinish: (outcome: GameOutcome) => void;
}

export interface GameEntry {
  meta: GameMeta;
  /** Total seats used as the default in the setup screen. */
  defaultSeats: number;
  /** Turn-based reducer, used for solo (with bots) and rooms. */
  module?: GameModule<any, any>;
  /** View for a module game. */
  view?: ComponentType<GameViewProps<any, any>>;
  /** Standalone single-player game (canvas/DOM driven). */
  Solo?: ComponentType<SoloProps>;
}

const meta = (m: GameMeta) => m;

export const GAMES: GameEntry[] = [
  {
    meta: meta({
      id: 'blackjack',
      titleKey: 'game.blackjack.title',
      descKey: 'game.blackjack.desc',
      money: 'bet',
      minPlayers: 1,
      maxPlayers: 4,
      multiplayer: true,
      bots: true,
      accent: '#e7b64a',
    }),
    defaultSeats: 1,
    module: blackjack,
    view: BlackjackView,
  },
  {
    meta: meta({
      id: 'sixtysix',
      titleKey: 'game.sixtysix.title',
      descKey: 'game.sixtysix.desc',
      money: 'pot',
      minPlayers: 2,
      maxPlayers: 2,
      multiplayer: true,
      bots: true,
      accent: '#d68a5c',
    }),
    defaultSeats: 2,
    module: sixtysix,
    view: SixtySixView,
  },
  {
    meta: meta({
      id: 'poker',
      titleKey: 'game.poker.title',
      descKey: 'game.poker.desc',
      money: 'bet',
      minPlayers: 2,
      maxPlayers: 6,
      multiplayer: false,
      bots: true,
      accent: '#e0706a',
    }),
    defaultSeats: 4,
    module: poker,
    view: PokerView,
  },
  {
    meta: meta({
      id: 'curling',
      titleKey: 'game.curling.title',
      descKey: 'game.curling.desc',
      money: 'none',
      minPlayers: 1,
      maxPlayers: 1,
      multiplayer: false,
      bots: true,
      accent: '#7cc4d6',
    }),
    defaultSeats: 1,
    Solo: CurlingSolo,
  },
  {
    meta: meta({
      id: 'solitaire',
      titleKey: 'game.solitaire.title',
      descKey: 'game.solitaire.desc',
      money: 'none',
      minPlayers: 1,
      maxPlayers: 1,
      multiplayer: false,
      bots: false,
      accent: '#6aa9d8',
    }),
    defaultSeats: 1,
    Solo: SolitaireSolo,
  },
  {
    meta: meta({
      id: 'one',
      titleKey: 'game.one.title',
      descKey: 'game.one.desc',
      money: 'pot',
      minPlayers: 2,
      maxPlayers: 6,
      multiplayer: true,
      bots: true,
      accent: '#d9779a',
    }),
    defaultSeats: 4,
    module: one,
    view: OneView,
  },
  {
    meta: meta({
      id: 'roulette',
      titleKey: 'game.roulette.title',
      descKey: 'game.roulette.desc',
      money: 'bet',
      minPlayers: 1,
      maxPlayers: 6,
      multiplayer: true,
      bots: true,
      accent: '#45cf95',
    }),
    defaultSeats: 1,
    module: roulette,
    view: RouletteView,
  },
  {
    meta: meta({
      id: 'fishing',
      titleKey: 'game.fishing.title',
      descKey: 'game.fishing.desc',
      money: 'earn',
      minPlayers: 1,
      maxPlayers: 1,
      multiplayer: false,
      bots: false,
      accent: '#58b8c9',
    }),
    defaultSeats: 1,
    Solo: FishingSolo,
  },
  {
    meta: meta({
      id: 'tetris',
      titleKey: 'game.tetris.title',
      descKey: 'game.tetris.desc',
      money: 'none',
      minPlayers: 1,
      maxPlayers: 1,
      multiplayer: false,
      bots: false,
      accent: '#b7c98f',
    }),
    defaultSeats: 1,
    Solo: TetrisSolo,
  },
  {
    meta: meta({
      id: 'ludo',
      titleKey: 'game.ludo.title',
      descKey: 'game.ludo.desc',
      money: 'pot',
      minPlayers: 2,
      maxPlayers: 4,
      multiplayer: true,
      bots: true,
      accent: '#9aa8b8',
    }),
    defaultSeats: 4,
    module: ludo,
    view: LudoView,
  },
];

export function getGame(id: GameId): GameEntry {
  return GAMES.find((entry) => entry.meta.id === id) ?? GAMES[0];
}

export function isReady(entry: GameEntry): boolean {
  return !!(entry.Solo || (entry.module && entry.view));
}
