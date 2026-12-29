import { useEffect, useState } from 'react';
import type { Card } from '../games/core/cards';
import { RANK_LABEL, SUIT_CHAR, suitColor } from '../games/core/cards';

type Size = 'sm' | 'md' | 'lg' | 'xl';

interface Props {
  card?: Card;
  back?: boolean;
  size?: Size;
  dim?: boolean;
  /** Four-colour deck: hearts red, diamonds blue, clubs green, spades black. */
  fourColor?: boolean;
  className?: string;
}

export function PlayingCard({ card, back, size = 'md', dim, fourColor, className = '' }: Props) {
  const cls = ['pcard', size !== 'md' ? size : '', back ? 'back' : '', dim ? 'dim' : '', className]
    .filter(Boolean)
    .join(' ');

  if (back || !card) return <div className={cls} aria-hidden />;

  const color = suitColor(card.s, fourColor);

  return (
    <div className={`${cls} ${color}`} role="img" aria-label={`${RANK_LABEL[card.r]}${SUIT_CHAR[card.s]}`}>
      <span className="corner">
        {RANK_LABEL[card.r]}
        <span>{SUIT_CHAR[card.s]}</span>
      </span>
      <span className="pip">{SUIT_CHAR[card.s]}</span>
      <span className="corner bottom">
        {RANK_LABEL[card.r]}
        <span>{SUIT_CHAR[card.s]}</span>
      </span>
    </div>
  );
}

export function HiddenCard({ size = 'md' }: { size?: Size }) {
  return <div className={`pcard back ${size === 'md' ? '' : size}`} aria-hidden />;
}

interface FlippableProps {
  card: Card;
  /** Show the face (flips from the back when it turns true). */
  revealed?: boolean;
  size?: Size;
  /** Four-colour deck palette. */
  fourColor?: boolean;
  /** Start face-down and flip automatically on mount (for freshly dealt table cards). */
  flipIn?: boolean;
}

/** A card that can flip in 3D between its back and face. */
export function FlippableCard({ card, revealed = true, size = 'md', fourColor, flipIn = false }: FlippableProps) {
  const [mounted, setMounted] = useState(!flipIn);

  useEffect(() => {
    if (!flipIn) return;
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, [flipIn]);

  const shown = flipIn ? mounted : revealed;
  const sizeClass = size === 'md' ? '' : size;

  return (
    <span className={`flip-card ${sizeClass}`} aria-hidden={!shown}>
      <span className={`flip-inner ${shown ? 'revealed' : ''}`}>
        <span className="flip-face">
          <div className={`pcard back ${sizeClass}`} />
        </span>
        <span className="flip-face back">
          <PlayingCard card={card} size={size} fourColor={fourColor} />
        </span>
      </span>
    </span>
  );
}
