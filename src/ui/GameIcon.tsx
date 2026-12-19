import { Blocks, Club, Disc3, Dices, Fish, Heart, Layers, Rows3, Spade, Swords, Target } from 'lucide-react';
import type { GameId } from '../types';

const ICONS: Record<GameId, typeof Spade> = {
  blackjack: Spade,
  sixtysix: Swords,
  poker: Heart,
  curling: Target,
  solitaire: Rows3,
  one: Layers,
  roulette: Disc3,
  fishing: Fish,
  tetris: Blocks,
  ludo: Dices,
};

/** One icon set for every game card (lucide-react). */
export function GameIcon({ id, size = 24 }: { id: GameId; size?: number }) {
  const Icon = ICONS[id] ?? Club;
  return <Icon size={size} strokeWidth={1.9} aria-hidden />;
}
