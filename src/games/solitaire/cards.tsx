import { useId } from 'react';
import type { Suit } from './logic';
import { isRed, rankLabel } from './logic';

/**
 * Original, self-drawn SVG playing cards (132 × 176 viewBox). No third-party
 * artwork is used: pips are simple vector shapes and the court figures are
 * stylised busts drawn here from scratch.
 */

const BLACK = '#1b2635';
const RED = '#c6283d';
const GOLD = '#d4a53a';
const GOLD_DARK = '#9b7420';

const SUIT_PATHS: Record<Suit, string> = {
  h: 'M12 21.2 C12 21.2 2.8 15.1 2.8 8.4 C2.8 5.2 5.3 2.8 8.3 2.8 C10.1 2.8 11.4 3.8 12 5.1 C12.6 3.8 13.9 2.8 15.7 2.8 C18.7 2.8 21.2 5.2 21.2 8.4 C21.2 15.1 12 21.2 12 21.2 Z',
  d: 'M12 1.6 L20.8 12 L12 22.4 L3.2 12 Z',
  s: 'M12 1.8 C12 1.8 2.8 8.8 2.8 14.4 C2.8 17.2 4.9 19 7.3 19 C9 19 10.4 18.1 11 16.8 C11 19 10 21 7.8 22.4 L16.2 22.4 C14 21 13 19 13 16.8 C13.6 18.1 15 19 16.7 19 C19.1 19 21.2 17.2 21.2 14.4 C21.2 8.8 12 1.8 12 1.8 Z',
  c: 'M12 2 A4.2 4.2 0 0 0 9 9.2 A4.2 4.2 0 0 0 8.7 17.1 A4.1 4.1 0 0 0 11.2 16.1 C11.2 18.7 10.2 20.6 8.2 21.9 L15.8 21.9 C13.8 20.6 12.8 18.7 12.8 16.1 A4.1 4.1 0 0 0 15.3 17.1 A4.2 4.2 0 0 0 15 9.2 A4.2 4.2 0 0 0 12 2 Z',
};

function Pip({
  suit,
  x,
  y,
  size = 1,
  invert = false,
  opacity = 1,
}: {
  suit: Suit;
  x: number;
  y: number;
  size?: number;
  invert?: boolean;
  opacity?: number;
}) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${size}) rotate(${invert ? 180 : 0}) translate(-12 -12)`}
      opacity={opacity}
    >
      <path d={SUIT_PATHS[suit]} />
    </g>
  );
}

type PipSpot = [x: number, y: number, invert?: boolean];

const L = 46;
const R = 86;
const C = 66;

const PIP_LAYOUTS: Record<number, PipSpot[]> = {
  2: [
    [C, 46],
    [C, 130, true],
  ],
  3: [
    [C, 44],
    [C, 88],
    [C, 132, true],
  ],
  4: [
    [L, 44],
    [R, 44],
    [L, 132, true],
    [R, 132, true],
  ],
  5: [
    [L, 44],
    [R, 44],
    [C, 88],
    [L, 132, true],
    [R, 132, true],
  ],
  6: [
    [L, 40],
    [R, 40],
    [L, 88],
    [R, 88],
    [L, 136, true],
    [R, 136, true],
  ],
  7: [
    [L, 40],
    [R, 40],
    [C, 64],
    [L, 88],
    [R, 88],
    [L, 136, true],
    [R, 136, true],
  ],
  8: [
    [L, 40],
    [R, 40],
    [C, 64],
    [L, 88],
    [R, 88],
    [C, 112, true],
    [L, 136, true],
    [R, 136, true],
  ],
  9: [
    [L, 36],
    [R, 36],
    [L, 62],
    [R, 62],
    [C, 88],
    [L, 114, true],
    [R, 114, true],
    [L, 140, true],
    [R, 140, true],
  ],
  10: [
    [L, 34],
    [R, 34],
    [C, 52],
    [L, 70],
    [R, 70],
    [L, 106, true],
    [R, 106, true],
    [C, 124, true],
    [L, 142, true],
    [R, 142, true],
  ],
};

function Pips({ rank, suit }: { rank: number; suit: Suit }) {
  const spots = PIP_LAYOUTS[rank] ?? [];
  const size = rank >= 9 ? 0.98 : 1.12;
  return (
    <>
      {spots.map(([x, y, invert], index) => (
        <Pip key={index} suit={suit} x={x} y={y} size={size} invert={invert} />
      ))}
    </>
  );
}

function CourtFigure({ rank, suit, color }: { rank: number; suit: Suit; color: string }) {
  const isRedSuit = color === RED;
  const robe = isRedSuit ? '#b3263c' : '#2a3550';
  const robeDark = isRedSuit ? '#7d1626' : '#161d2e';
  const skin = '#f1d4b6';
  const skinLine = '#b78c68';

  return (
    <g>
      <rect x="19" y="17" width="94" height="142" rx="6" fill="#fbf7ee" stroke={GOLD} strokeWidth="1.6" />
      <rect x="23" y="21" width="86" height="134" rx="4" fill="none" stroke={color} strokeOpacity="0.3" strokeWidth="1" />

      {/* faint suit watermark */}
      <g fill={color} opacity="0.08">
        <Pip suit={suit} x={66} y={88} size={3.6} />
      </g>

      {/* shoulders and robe */}
      <path
        d="M26 155 C28 128 42 112 54 108 L78 108 C90 112 104 128 106 155 Z"
        fill={robe}
        stroke={robeDark}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M54 108 L66 123 L78 108" fill="none" stroke={GOLD} strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx="66" cy="139" r="9.5" fill="#fbf7ee" stroke={GOLD} strokeWidth="1.4" />
      <g fill={color}>
        <Pip suit={suit} x={66} y={139} size={0.58} />
      </g>

      {/* neck and head */}
      <rect x="59" y="97" width="14" height="14" rx="4" fill={skin} stroke={skinLine} strokeWidth="1.2" />
      <circle cx="66" cy="80" r="19" fill={skin} stroke={skinLine} strokeWidth="1.4" />
      <circle cx="59.5" cy="80" r="1.7" fill="#3a2a20" />
      <circle cx="72.5" cy="80" r="1.7" fill="#3a2a20" />
      <path d="M62 90 Q66 93 70 90" fill="none" stroke="#9c5a44" strokeWidth="1.6" strokeLinecap="round" />

      {rank === 13 ? (
        <>
          {/* King: beard and crown */}
          <path
            d="M52 86 C52 102 58 110 66 110 C74 110 80 102 80 86 C77 92 72 95 66 95 C60 95 55 92 52 86 Z"
            fill="#e8e8ee"
            stroke="#b9bcc8"
            strokeWidth="1.2"
          />
          <path
            d="M47 66 L51 44 L59 55 L66 38 L73 55 L81 44 L85 66 Z"
            fill={GOLD}
            stroke={GOLD_DARK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="51" cy="46" r="2.4" fill="#c6283d" />
          <circle cx="66" cy="40" r="2.6" fill="#2f5aa8" />
          <circle cx="81" cy="46" r="2.4" fill="#c6283d" />
          <rect x="47" y="64" width="38" height="5" rx="2" fill="#bd8f2c" />
          {/* sceptre */}
          <path d="M98 112 L98 150" stroke={GOLD_DARK} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="98" cy="109" r="3.4" fill={GOLD} stroke={GOLD_DARK} strokeWidth="1" />
        </>
      ) : null}

      {rank === 12 ? (
        <>
          {/* Queen: hair and tiara */}
          <path
            d="M46 80 C44 60 54 52 66 52 C78 52 88 60 86 80 C82 66 74 62 66 62 C58 62 50 66 46 80 Z"
            fill="#8a5a2b"
          />
          <path
            d="M48 66 L52 48 L59 57 L66 43 L73 57 L80 48 L84 66 Z"
            fill={GOLD}
            stroke={GOLD_DARK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="66" cy="46" r="2.4" fill="#e9eef8" />
          <circle cx="52" cy="50" r="2" fill="#e9eef8" />
          <circle cx="80" cy="50" r="2" fill="#e9eef8" />
          {/* rose */}
          <path d="M36 118 L36 148" stroke="#3d7a4c" strokeWidth="2" strokeLinecap="round" />
          <circle cx="36" cy="114" r="5" fill="#c6283d" stroke="#7d1626" strokeWidth="1" />
        </>
      ) : null}

      {rank === 11 ? (
        <>
          {/* Jack: cap with feather */}
          <path d="M48 68 C50 54 58 48 66 48 C74 48 82 54 84 68 Z" fill={robe} stroke={robeDark} strokeWidth="1.4" />
          <path d="M47 68 H85" stroke={GOLD} strokeWidth="3" strokeLinecap="round" />
          <path d="M82 62 C92 50 98 40 96 30 C88 38 84 48 80 58 Z" fill={GOLD} stroke={GOLD_DARK} strokeWidth="1.2" />
          <circle cx="66" cy="45" r="2.6" fill={GOLD} />
          {/* halberd */}
          <path d="M96 112 L96 150" stroke={GOLD_DARK} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M90 112 L102 112 L96 103 Z" fill={GOLD} stroke={GOLD_DARK} strokeWidth="1" />
        </>
      ) : null}

      {/* corner pips inside the frame */}
      <g fill={color} opacity="0.85">
        <Pip suit={suit} x={30} y={30} size={0.52} />
        <Pip suit={suit} x={102} y={146} size={0.52} invert />
      </g>
    </g>
  );
}

export function CardFaceSvg({ rank, suit }: { rank: number; suit: Suit }) {
  const color = isRed(suit) ? RED : BLACK;
  const label = rankLabel(rank);
  const rankFont = label.length > 1 ? 21 : 25;

  return (
    <svg viewBox="0 0 132 176" className="sol-svg" aria-hidden focusable="false">
      <rect x="0.75" y="0.75" width="130.5" height="174.5" rx="8" fill="#ffffff" stroke="#d5dae2" strokeWidth="1.5" />

      {rank >= 11 ? (
        <CourtFigure rank={rank} suit={suit} color={color} />
      ) : rank === 1 ? (
        <g fill={color}>
          <Pip suit={suit} x={66} y={88} size={2.7} />
        </g>
      ) : (
        <g fill={color}>
          <Pips rank={rank} suit={suit} />
        </g>
      )}

      {/* corner index, mirrored bottom-right */}
      <g fill={color}>
        <text x="10" y="28" fontSize={rankFont} className="sol-rank-text">
          {label}
        </text>
        <Pip suit={suit} x={16.5} y={42} size={0.78} />
        <g transform="rotate(180 66 88)">
          <text x="10" y="28" fontSize={rankFont} className="sol-rank-text">
            {label}
          </text>
          <Pip suit={suit} x={16.5} y={42} size={0.78} />
        </g>
      </g>
    </svg>
  );
}

export function CardBackSvg() {
  const patternId = `sol-back-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox="0 0 132 176" className="sol-svg" aria-hidden focusable="false">
      <defs>
        <pattern id={patternId} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" fill="#2f5aa8" />
          <path d="M0 0 H14 M0 7 H14" stroke="#4b7acb" strokeWidth="1.3" />
          <path d="M0 3.5 H14 M0 10.5 H14" stroke="#23457d" strokeWidth="0.8" />
        </pattern>
      </defs>
      <rect x="0.75" y="0.75" width="130.5" height="174.5" rx="8" fill="#2f5aa8" />
      <rect
        x="5.5"
        y="5.5"
        width="121"
        height="165"
        rx="6"
        fill={`url(#${patternId})`}
        stroke="#ffffff"
        strokeWidth="2"
        strokeOpacity="0.92"
      />
      <rect x="10.5" y="10.5" width="111" height="155" rx="4" fill="none" stroke="#dbe8ff" strokeWidth="1" strokeOpacity="0.55" />
      <circle cx="66" cy="88" r="22" fill="#23457d" stroke="#dbe8ff" strokeWidth="1.6" />
      <path
        d="M66 74 C66 74 54 82 54 90 C54 94 57 96.5 60.2 96.5 C62.4 96.5 64 95.4 64.8 93.8 C64.8 96.6 63.6 99.2 61 101 L71 101 C68.4 99.2 67.2 96.6 67.2 93.8 C68 95.4 69.6 96.5 71.8 96.5 C75 96.5 78 94 78 90 C78 82 66 74 66 74 Z"
        fill="#dbe8ff"
      />
    </svg>
  );
}
