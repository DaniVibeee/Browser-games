import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Home as HomeIcon, Lightbulb, Plus, RefreshCw, RotateCcw, Settings, Sparkles, Undo2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { SoloProps } from '../registry';
import { GameBar } from '../../ui/GameBar';
import { Button, IconButton } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Tooltip } from '../../ui/Tooltip';
import { useToast } from '../../ui/Toast';
import { motionScale, usePrefs } from '../../settings/prefs';
import { sfx } from '../../sound/sound';
import { CardBackSvg, CardFaceSvg } from './cards';
import type {
  ClickMode,
  DeckCard,
  DrawCount,
  Hint,
  ScoreMode,
  SolCard,
  SolState,
  Source,
  Target,
} from './logic';
import {
  autoCompleteStep,
  canAutoComplete,
  canDrop,
  dealSolvable,
  draw,
  findAutoMove,
  findHint,
  initialScore,
  isRed,
  isWon,
  makeDeck,
  move,
  newGame,
  pickUp,
  popUndo,
  pushUndo,
  rankLabel,
  scoreForMove,
  shuffle,
  top,
  wasteFan,
} from './logic';
import type { SavedGame, SolPrefs, SolStats } from './storage';
import {
  clearGame,
  defaultStats,
  formatTime,
  loadGame,
  loadPrefs,
  loadStats,
  saveGame,
  savePrefs,
  saveStats,
} from './storage';

/* ------------------------------ geometry ------------------------------ */

const CARD_RATIO = 175 / 132; // H / W
const FAN_SHIFT = 0.21; // × W between waste fan cards
const TABLEAU_GAP = 0.31; // × H between top row and tableau
const DOWN_OFFSET = 0.1; // × H visible part of a face-down card
const UP_OFFSET = 0.31; // × H visible part of a face-up card
const CARD_RADIUS = 0.06; // × W

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Layout {
  w: number;
  h: number;
  gap: number;
  availH: number;
}

function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function rectOfSelector(selector: string): Rect | null {
  const el = document.querySelector(selector);
  return el ? rectOf(el) : null;
}

function findCardInState(state: SolState, id: string): SolCard | undefined {
  const all = [...state.stock, ...state.waste, ...state.foundations.flat(), ...state.tableau.flat()];
  return all.find((card) => card.id === id);
}

function intersectArea(a: Rect, b: Rect): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/* -------------------------------- types -------------------------------- */

interface HistoryEntry {
  state: SolState;
  score: number;
  anim?: { ids: string[]; from?: Rect };
}

interface DragView {
  cards: SolCard[];
  ids: string[];
  width: number;
  height: number;
  rowSpacing: number;
  active: boolean;
  validTargets: Target[];
  snapping: boolean;
  originX: number;
  originY: number;
}

interface GhostItem {
  id: number;
  cards: SolCard[];
  rows: number[];
  from: Rect;
  to: Rect;
  duration: number;
  delay: number;
  back?: boolean;
}

interface DragSession {
  source: Source;
  cards: SolCard[];
  ids: string[];
  pointerId: number;
  el: HTMLElement;
  startX: number;
  startY: number;
  grabX: number;
  grabY: number;
  width: number;
  height: number;
  rowSpacing: number;
  originX: number;
  originY: number;
  validTargets: Target[];
  active: boolean;
  cleanup: () => void;
}

/* ----------------------------- card component ----------------------------- */

function CardView({
  card,
  interactive,
  onPointerDown,
  className = '',
  style,
}: {
  card: SolCard;
  interactive?: boolean;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`sol-card ${card.faceUp ? 'up' : 'down'} ${interactive ? 'is-interactive' : ''} ${className}`}
      data-cid={card.id}
      data-face-up={card.faceUp ? '1' : '0'}
      draggable={false}
      style={style}
      onPointerDown={onPointerDown}
      onDragStart={(event) => event.preventDefault()}
    >
      <div className="sol-card-inner">
        <div className="sol-card-face">
          <CardFaceSvg rank={card.r} suit={card.s} />
        </div>
        <div className="sol-card-back">
          <CardBackSvg />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- component ------------------------------- */

interface Session {
  state: SolState;
  deck: DeckCard[];
  moves: number;
  elapsedMs: number;
  score: number;
  prefs: SolPrefs;
  stats: SolStats;
  fresh: boolean;
}

const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function SolitaireSolo({ onFinish }: SoloProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { prefs: globalPrefs } = usePrefs();
  const speed = motionScale(globalPrefs);

  /* ------------------------- session initialisation ------------------------ */

  const initRef = useRef<Session | null>(null);
  if (!initRef.current) {
    const localPrefs = loadPrefs();
    let stats = loadStats();
    const saved = loadGame();
    if (saved) {
      initRef.current = {
        state: saved.state,
        deck: saved.deck,
        moves: saved.moves,
        elapsedMs: saved.elapsedMs,
        score: saved.score,
        prefs: { ...localPrefs, drawMode: saved.drawMode, scoring: saved.scoring },
        stats,
        fresh: false,
      };
    } else {
      const deck = localPrefs.solvable ? dealSolvable(localPrefs.drawMode).deck : shuffle(makeDeck());
      const state = newGame(deck);
      stats = { ...stats, played: stats.played + 1 };
      saveStats(stats);
      initRef.current = {
        state,
        deck,
        moves: 0,
        elapsedMs: 0,
        score: initialScore(localPrefs.scoring),
        prefs: localPrefs,
        stats,
        fresh: true,
      };
    }
  }
  const initial = initRef.current;

  /* --------------------------------- state --------------------------------- */

  const [state, setState] = useState<SolState>(initial.state);
  const [moves, setMoves] = useState(initial.moves);
  const [score, setScore] = useState(initial.score);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [prefsLocal, setPrefsLocal] = useState<SolPrefs>(initial.prefs);
  const [stats, setStats] = useState<SolStats>(initial.stats);
  const [elapsed, setElapsed] = useState(initial.elapsedMs);

  const [hint, setHint] = useState<Hint>(null);
  const [shaking, setShaking] = useState<{ id: string; key: number } | null>(null);
  const [glow, setGlow] = useState<{ index: number; key: number } | null>(null);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const [ghosts, setGhosts] = useState<GhostItem[]>([]);
  const [drawAnim, setDrawAnim] = useState<{ ids: string[]; key: number } | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoReady, setAutoReady] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [cascading, setCascading] = useState(false);
  const [dealing, setDealing] = useState(initial.fresh && speed > 0.05);
  const [dealKey, setDealKey] = useState(0);
  const [ready, setReady] = useState(false);

  const [layout, setLayout] = useState<Layout>({ w: 1, h: CARD_RATIO, gap: 1, availH: 500 });

  /* ---------------------------------- refs --------------------------------- */

  const stateRef = useRef(state);
  const historyRef = useRef(history);
  const movesRef = useRef(moves);
  const scoreRef = useRef(score);
  const prefsRef = useRef(prefsLocal);
  const statsRef = useRef(stats);
  const deckRef = useRef(initial.deck);
  const finishedRef = useRef(false);
  const autoRunningRef = useRef(autoRunning);
  const speedRef = useRef(speed);
  const layoutRef = useRef(layout);
  const tRef = useRef(t);
  const dragRef = useRef<DragSession | null>(null);
  const ghostPosRef = useRef({ x: 0, y: 0, grabX: 0, grabY: 0 });
  const dragLayerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const hintTimer = useRef<number | null>(null);
  const shakeTimer = useRef<number | null>(null);
  const glowTimer = useRef<number | null>(null);
  const drawAnimKeyRef = useRef(0);
  const ghostIdRef = useRef(0);
  const lastClickRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const finalTimeRef = useRef(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cascadeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<{ elapsed: number; startedAt: number | null }>({
    elapsed: initial.elapsedMs,
    startedAt: null,
  });
  const geomRef = useRef<{ tops: number[][]; uOff: number; dOff: number }>({ tops: [], uOff: 0, dOff: 0 });

  stateRef.current = state;
  historyRef.current = history;
  movesRef.current = moves;
  scoreRef.current = score;
  prefsRef.current = prefsLocal;
  statsRef.current = stats;
  autoRunningRef.current = autoRunning;
  speedRef.current = speed;
  layoutRef.current = layout;
  tRef.current = t;

  /* --------------------------------- timer --------------------------------- */

  const elapsedNow = useCallback(
    () => timerRef.current.elapsed + (timerRef.current.startedAt !== null ? performance.now() - timerRef.current.startedAt : 0),
    [],
  );
  const startTimer = useCallback(() => {
    if (timerRef.current.startedAt === null && !finishedRef.current) timerRef.current.startedAt = performance.now();
  }, []);
  const pauseTimer = useCallback(() => {
    const timer = timerRef.current;
    if (timer.startedAt !== null) {
      timer.elapsed += performance.now() - timer.startedAt;
      timer.startedAt = null;
    }
  }, []);

  /* ------------------------------ layout measure ---------------------------- */

  const applyMeasure = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padTop = parseFloat(cs.paddingTop);
    const padBottom = parseFloat(cs.paddingBottom);
    const boardW = Math.max(160, el.clientWidth - padX);
    const gapRatio =
      boardW >= 640 ? 0.27 : Math.max(0.12, 0.12 + ((0.27 - 0.12) * Math.max(0, boardW - 340)) / 300);
    const w = boardW / (7 + 6 * gapRatio);
    const h = w * CARD_RATIO;
    const gap = w * gapRatio;
    const rect = el.getBoundingClientRect();
    const tableauTop = padTop + h * (1 + TABLEAU_GAP);
    // Keep a little room for the hint line under the board before shrinking columns.
    const availH = Math.max(h * 2, window.innerHeight - rect.top - tableauTop - padBottom - 36);
    const next: Layout = { w, h, gap, availH };
    setLayout((prev) =>
      Math.abs(prev.w - next.w) < 0.25 && Math.abs(prev.availH - next.availH) < 1 ? prev : next,
    );
  }, []);

  useLayoutEffect(() => {
    applyMeasure();
    // Enable tile transitions one frame later so the first layout is instant.
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setReady(true));
    });
    const el = stageRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(applyMeasure);
      observer.observe(el);
    }
    window.addEventListener('resize', applyMeasure);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', applyMeasure);
    };
  }, [applyMeasure]);

  /* ----------------------------- tableau geometry --------------------------- */

  const tableauTops = useMemo(() => {
    const { h, availH } = layout;
    const down = h * DOWN_OFFSET;
    const up = h * UP_OFFSET;
    let needed = h;
    for (const pile of state.tableau) {
      let t = 0;
      for (let i = 1; i < pile.length; i++) t += pile[i - 1].faceUp ? up : down;
      needed = Math.max(needed, t + h);
    }
    let scale = 1;
    if (needed > availH && needed > h) scale = Math.max(0.22, (availH - h) / (needed - h));
    const dOff = down * scale;
    const uOff = up * scale;
    const tops = state.tableau.map((pile) => {
      const arr: number[] = [];
      let t = 0;
      for (let i = 0; i < pile.length; i++) {
        if (i > 0) t += pile[i - 1].faceUp ? uOff : dOff;
        arr.push(t);
      }
      return arr;
    });
    return { tops, uOff, dOff };
  }, [state.tableau, layout]);

  geomRef.current = tableauTops;

  /* ------------------------------ persistence ------------------------------ */

  const persist = useCallback(() => {
    if (finishedRef.current) return;
    const saved: SavedGame = {
      state: stateRef.current,
      deck: deckRef.current,
      moves: movesRef.current,
      elapsedMs: elapsedNow(),
      score: scoreRef.current,
      drawMode: prefsRef.current.drawMode,
      scoring: prefsRef.current.scoring,
    };
    saveGame(saved);
  }, [elapsedNow]);

  useEffect(() => {
    const id = window.setTimeout(persist, 120);
    return () => window.clearTimeout(id);
  }, [state, moves, score, persist]);

  useEffect(() => {
    startTimer();
    setElapsed(elapsedNow());
    const id = window.setInterval(() => {
      if (timerRef.current.startedAt !== null) setElapsed(elapsedNow());
    }, 250);
    const onVisibility = () => {
      if (document.hidden) {
        pauseTimer();
        persist();
      } else if (!finishedRef.current) {
        startTimer();
      }
    };
    const onHide = () => {
      pauseTimer();
      persist();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      if (!finishedRef.current) {
        pauseTimer();
        persist();
      }
    };
  }, [elapsedNow, pauseTimer, persist, startTimer]);

  // Deal animation lifetime.
  useEffect(() => {
    if (!dealing) return;
    const ms = Math.max(80, (28 * 35 + 700) * Math.max(speedRef.current, 0.05));
    const id = window.setTimeout(() => setDealing(false), ms);
    return () => window.clearTimeout(id);
  }, [dealing, dealKey]);

  useEffect(
    () => () => {
      if (hintTimer.current) window.clearTimeout(hintTimer.current);
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
      if (glowTimer.current) window.clearTimeout(glowTimer.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  /* --------------------------------- helpers -------------------------------- */

  const clearHint = useCallback(() => {
    if (hintTimer.current) {
      window.clearTimeout(hintTimer.current);
      hintTimer.current = null;
    }
    setHint(null);
  }, []);

  const shake = useCallback((id: string) => {
    const key = performance.now();
    setShaking({ id, key });
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(() => {
      setShaking((cur) => (cur && cur.key === key ? null : cur));
    }, 420);
    sfx('click');
  }, []);

  const playGhost = useCallback(
    (
      cards: SolCard[],
      from: Rect,
      to: Rect,
      opts: { rows?: number[]; duration?: number; delay?: number; back?: boolean } = {},
    ) => {
      if (speedRef.current <= 0.05) return;
      const id = ++ghostIdRef.current;
      const item: GhostItem = {
        id,
        cards,
        rows: opts.rows ?? cards.map(() => 0),
        from,
        to,
        duration: opts.duration ?? 230 * Math.max(speedRef.current, 0.05),
        delay: opts.delay ?? 0,
        back: opts.back,
      };
      setGhosts((list) => [...list, item]);
      window.setTimeout(
        () => setGhosts((list) => list.filter((g) => g.id !== id)),
        item.duration + item.delay + 80,
      );
    },
    [],
  );

  /** Screen rect where the moving card(s) will land, computed before committing. */
  const destinationRect = useCallback((current: SolState, target: Target): Rect | null => {
    if (target.pile === 'foundation') return rectOfSelector(`[data-drop="foundation:${target.index}"]`);
    const pileEl = document.querySelector<HTMLElement>(`[data-drop="tableau:${target.index}"]`);
    if (!pileEl) return null;
    const pr = rectOf(pileEl);
    const dest = current.tableau[target.index] ?? [];
    const geom = geomRef.current;
    let offset = 0;
    if (dest.length > 0) {
      const tops = geom.tops[target.index] ?? [];
      offset = (tops[tops.length - 1] ?? 0) + (dest[dest.length - 1].faceUp ? geom.uOff : geom.dOff);
    }
    return {
      left: pr.left,
      top: pr.top + offset,
      width: layoutRef.current.w,
      height: layoutRef.current.h,
    };
  }, []);

  const applyMove = useCallback(
    (source: Source, target: Target, opts: { fromRect?: Rect | null; silent?: boolean } = {}): boolean => {
      const current = stateRef.current;
      const next = move(current, source, target);
      if (!next) return false;
      const cards = pickUp(current, source) ?? [];
      const destRect = destinationRect(current, target);
      const prefs = prefsRef.current;
      const prevScore = scoreRef.current;
      const nextScore = prevScore + scoreForMove(current, next, prefs.scoring, prefs.drawMode);

      historyRef.current = pushUndo(historyRef.current, {
        state: current,
        score: prevScore,
        anim: opts.fromRect ? { ids: cards.map((c) => c.id), from: opts.fromRect } : undefined,
      });
      stateRef.current = next;
      setState(next);
      setHistory(historyRef.current);
      scoreRef.current = nextScore;
      setScore(nextScore);
      movesRef.current += 1;
      setMoves(movesRef.current);
      clearHint();
      setShaking(null);

      if (opts.fromRect && destRect) {
        const step = geomRef.current.uOff || destRect.height * UP_OFFSET;
        playGhost(cards, opts.fromRect, destRect, { rows: cards.map((_, i) => i * step) });
      }

      if (target.pile === 'foundation' && next.foundations[target.index].length === 13) {
        const key = performance.now();
        setGlow({ index: target.index, key });
        if (glowTimer.current) window.clearTimeout(glowTimer.current);
        glowTimer.current = window.setTimeout(() => {
          setGlow((cur) => (cur && cur.key === key ? null : cur));
        }, 850);
        if (!opts.silent) sfx('chip');
      } else if (!opts.silent) {
        sfx('flip');
      }
      return true;
    },
    [clearHint, destinationRect, playGhost],
  );

  const performDraw = useCallback(
    (silent = false) => {
      const current = stateRef.current;
      const prefs = prefsRef.current;
      const next = draw(current, prefs.drawMode);
      if (next === current) {
        if (!silent) sfx('click');
        return;
      }
      const recycled = current.stock.length === 0;
      const drawn = next.waste.filter((c) => !current.waste.some((w) => w.id === c.id));
      const stockRect = rectOfSelector('.sol-slot.stock');
      const wasteRect = rectOfSelector('.sol-waste');
      const prevScore = scoreRef.current;
      const nextScore = prevScore + scoreForMove(current, next, prefs.scoring, prefs.drawMode);

      historyRef.current = pushUndo(historyRef.current, {
        state: current,
        score: prevScore,
        anim: recycled ? { ids: [], from: wasteRect ?? undefined } : { ids: drawn.map((c) => c.id), from: stockRect ?? undefined },
      });
      stateRef.current = next;
      setState(next);
      setHistory(historyRef.current);
      scoreRef.current = nextScore;
      setScore(nextScore);
      movesRef.current += 1;
      setMoves(movesRef.current);
      clearHint();
      setShaking(null);
      if (!silent) sfx('deal');

      if (recycled) {
        if (stockRect && wasteRect) {
          const spd = Math.max(speedRef.current, 0.05);
          const count = Math.min(3, current.waste.length);
          for (let i = 0; i < count; i++) {
            playGhost([], wasteRect, stockRect, { back: true, duration: 260 * spd, delay: i * 45 * spd });
          }
        }
      } else {
        const key = ++drawAnimKeyRef.current;
        setDrawAnim({ ids: drawn.map((c) => c.id), key });
        window.setTimeout(
          () => setDrawAnim((cur) => (cur && cur.key === key ? null : cur)),
          Math.max(80, 720 * Math.max(speedRef.current, 0.05)),
        );
      }
    },
    [clearHint, playGhost],
  );

  const autoMoveFrom = useCallback(
    (source: Source) => {
      if (finishedRef.current || autoRunningRef.current) return;
      const current = stateRef.current;
      const cards = pickUp(current, source);
      if (!cards || !cards.length) return;
      const target = findAutoMove(current, source);
      if (!target) {
        shake(cards[0].id);
        return;
      }
      const el = document.querySelector<HTMLElement>(`[data-cid="${cards[0].id}"]`);
      const fromRect = el ? rectOf(el) : null;
      applyMove(source, target, { fromRect });
    },
    [applyMove, shake],
  );

  const doUndo = useCallback(() => {
    if (autoRunningRef.current) {
      autoRunningRef.current = false;
      setAutoRunning(false);
    }
    if (finishedRef.current) return;
    const popped = popUndo(historyRef.current);
    if (!popped) return;
    const { entry, history: rest } = popped;
    const anim = entry.anim;

    let fromRect: Rect | null = null;
    let rows: number[] = [];
    if (anim && anim.ids.length) {
      const rects = anim.ids
        .map((id) => rectOfSelector(`[data-cid="${id}"]`))
        .filter((r): r is Rect => !!r);
      if (rects.length) {
        fromRect = rects[0];
        rows = rects.map((r) => r.top - rects[0].top);
      } else {
        fromRect = rectOfSelector('.sol-slot.stock');
      }
    } else if (anim?.from) {
      const stockRect = rectOfSelector('.sol-slot.stock');
      if (stockRect && speedRef.current > 0.05) {
        playGhost([], stockRect, anim.from, { back: true, duration: 240 * Math.max(speedRef.current, 0.05) });
      }
    }

    historyRef.current = rest;
    setHistory(rest);
    stateRef.current = entry.state;
    setState(entry.state);
    scoreRef.current = entry.score;
    setScore(entry.score);
    movesRef.current = Math.max(0, movesRef.current - 1);
    setMoves(movesRef.current);
    clearHint();
    setShaking(null);
    sfx('click');

    if (anim && anim.from && anim.ids.length && fromRect) {
      const cards = anim.ids
        .map((id) => findCardInState(entry.state, id))
        .filter((c): c is SolCard => !!c);
      if (cards.length) {
        playGhost(cards, fromRect, anim.from, {
          rows: rows.length === cards.length ? rows : cards.map(() => 0),
          duration: 220 * Math.max(speedRef.current, 0.05),
        });
      }
    }
  }, [clearHint, playGhost]);

  const showHint = useCallback(() => {
    if (finishedRef.current || autoRunningRef.current) return;
    const next = findHint(stateRef.current);
    if (hintTimer.current) {
      window.clearTimeout(hintTimer.current);
      hintTimer.current = null;
    }
    if (!next) {
      toast(tRef.current('sol.noHint'), 'info');
      setHint(null);
      return;
    }
    sfx('pop');
    setHint(next);
    hintTimer.current = window.setTimeout(
      () => {
        hintTimer.current = null;
        setHint(null);
      },
      Math.max(400, 1500 * Math.max(speedRef.current, 0.35)),
    );
  }, [toast]);

  /* ------------------------------- drag & drop ------------------------------ */

  const stopRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const startRaf = () => {
    if (rafRef.current !== null) return;
    const tick = () => {
      if (!dragRef.current) {
        rafRef.current = null;
        return;
      }
      const pos = ghostPosRef.current;
      const layer = dragLayerRef.current;
      if (layer) {
        layer.style.transform = `translate3d(${pos.x - pos.grabX}px, ${pos.y - pos.grabY}px, 0)`;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const snapBack = (originX: number, originY: number) => {
    dragRef.current = null;
    stopRaf();
    setDragView((prev) => (prev ? { ...prev, snapping: true, originX, originY } : null));
    window.setTimeout(
      () => setDragView((cur) => (cur && cur.snapping ? null : cur)),
      Math.max(40, 190 * Math.max(speedRef.current, 0.05) + 30),
    );
  };

  const pickDropTarget = useCallback((validTargets: Target[], cardRect: Rect): Target | null => {
    let best: { target: Target; area: number } | null = null;
    const rects: { target: Target; rect: Rect }[] = [];
    for (const target of validTargets) {
      const el = document.querySelector<HTMLElement>(`[data-drop="${target.pile}:${target.index}"]`);
      if (!el) continue;
      const rect = rectOf(el);
      rects.push({ target, rect });
      const area = intersectArea(cardRect, rect);
      if (area > 0 && (!best || area > best.area)) best = { target, area };
    }
    if (best) return best.target;

    // No overlap: allow a drop whose card centre is close to a valid pile.
    const cx = cardRect.left + cardRect.width / 2;
    const cy = cardRect.top + cardRect.height / 2;
    let nearest: { target: Target; d: number } | null = null;
    for (const { target, rect } of rects) {
      const dx = Math.max(rect.left - cx, 0, cx - (rect.left + rect.width));
      const dy = Math.max(rect.top - cy, 0, cy - (rect.top + rect.height));
      const d = Math.hypot(dx, dy);
      if (d <= Math.min(rect.width, rect.height) * 0.75 && (!nearest || d < nearest.d)) {
        nearest = { target, d };
      }
    }
    return nearest?.target ?? null;
  }, []);

  const handleClickGesture = useCallback(
    (source: Source, x: number, y: number) => {
      const mode: ClickMode = prefsRef.current.clickMode;
      if (mode === 'off') return;
      if (mode === 'single') {
        autoMoveFrom(source);
        return;
      }
      const now = performance.now();
      const last = lastClickRef.current;
      if (last && now - last.t < 380 && Math.hypot(last.x - x, last.y - y) < 8) {
        lastClickRef.current = null;
        autoMoveFrom(source);
      } else {
        lastClickRef.current = { t: now, x, y };
      }
    },
    [autoMoveFrom],
  );

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, source: Source) => {
    if (typeof event.button === 'number' && event.button !== 0) return;
    if (finishedRef.current || autoRunningRef.current) return;
    const current = stateRef.current;
    const cards = pickUp(current, source);
    if (!cards || !cards.length || !cards[0].faceUp) return;

    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;

    event.preventDefault();
    if (dragRef.current) dragRef.current.cleanup();

    const validTargets: Target[] = [];
    for (let i = 0; i < state.foundations.length; i++) {
      if (canDrop(current, source, { pile: 'foundation', index: i })) validTargets.push({ pile: 'foundation', index: i });
    }
    for (let col = 0; col < state.tableau.length; col++) {
      if (canDrop(current, source, { pile: 'tableau', index: col })) validTargets.push({ pile: 'tableau', index: col });
    }

    // Measure the real gap between the grabbed card and the one below it.
    let rowSpacing = rect.height * UP_OFFSET;
    if (cards.length > 1) {
      const firstEl = document.querySelector<HTMLElement>(`[data-cid="${cards[0].id}"]`);
      const secondEl = document.querySelector<HTMLElement>(`[data-cid="${cards[1].id}"]`);
      if (firstEl && secondEl) {
        const a = firstEl.getBoundingClientRect();
        const b = secondEl.getBoundingClientRect();
        if (b.top > a.top) rowSpacing = b.top - a.top;
      }
    }

    const session = {
      source,
      cards,
      ids: cards.map((c) => c.id),
      pointerId: event.pointerId,
      el,
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      rowSpacing,
      originX: rect.left,
      originY: rect.top,
      validTargets,
      active: false,
      cleanup: () => undefined,
    } as DragSession;

    ghostPosRef.current = { x: event.clientX, y: event.clientY, grabX: session.grabX, grabY: session.grabY };

    const finish = (ev: PointerEvent, cancelled: boolean) => {
      if (ev.pointerId !== session.pointerId) return;
      session.cleanup();
      if (!session.active) {
        dragRef.current = null;
        stopRaf();
        if (!cancelled) handleClickGesture(session.source, ev.clientX, ev.clientY);
        return;
      }
      if (cancelled) {
        snapBack(session.originX, session.originY);
        return;
      }
      const cardRect: Rect = {
        left: ev.clientX - session.grabX,
        top: ev.clientY - session.grabY,
        width: session.width,
        height: session.height,
      };
      const target = pickDropTarget(session.validTargets, cardRect);
      if (target) {
        dragRef.current = null;
        stopRaf();
        setDragView(null);
        applyMove(session.source, target, {
          fromRect: { left: session.originX, top: session.originY, width: session.width, height: session.height },
        });
      } else {
        snapBack(session.originX, session.originY);
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== session.pointerId) return;
      ghostPosRef.current = { x: ev.clientX, y: ev.clientY, grabX: session.grabX, grabY: session.grabY };
      if (!session.active) {
        if (Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY) > 5) {
          session.active = true;
          setDragView({
            cards: session.cards,
            ids: session.ids,
            width: session.width,
            height: session.height,
            rowSpacing: session.rowSpacing,
            active: true,
            validTargets: session.validTargets,
            snapping: false,
            originX: session.originX,
            originY: session.originY,
          });
          startRaf();
        }
      }
    };
    const onUp = (ev: PointerEvent) => finish(ev, false);
    const onCancel = (ev: PointerEvent) => finish(ev, true);

    session.cleanup = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
      try {
        el.releasePointerCapture(session.pointerId);
      } catch {
        /* capture may already be released */
      }
    };

    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      /* capture is an enhancement; window-level delivery still works via listeners below */
    }
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onCancel);

    dragRef.current = session;
  };

  /* -------------------------------- new deals ------------------------------- */

  const startDeal = useCallback((deck: DeckCard[], countPlayed: boolean) => {
    const fresh = newGame(deck);
    deckRef.current = deck;
    stateRef.current = fresh;
    setState(fresh);
    historyRef.current = [];
    setHistory([]);
    movesRef.current = 0;
    setMoves(0);
    const startScore = initialScore(prefsRef.current.scoring);
    scoreRef.current = startScore;
    setScore(startScore);
    finishedRef.current = false;
    autoRunningRef.current = false;
    setAutoRunning(false);
    setResultOpen(false);
    setCascading(false);
    setHint(null);
    setShaking(null);
    setGlow(null);
    setDragView(null);
    setGhosts([]);
    setDrawAnim(null);
    if (hintTimer.current) {
      window.clearTimeout(hintTimer.current);
      hintTimer.current = null;
    }
    timerRef.current = { elapsed: 0, startedAt: performance.now() };
    setElapsed(0);
    setDealing(speedRef.current > 0.05);
    setDealKey((k) => k + 1);
    if (countPlayed) {
      const nextStats = { ...statsRef.current, played: statsRef.current.played + 1 };
      statsRef.current = nextStats;
      setStats(nextStats);
      saveStats(nextStats);
    }
    saveGame({
      state: fresh,
      deck,
      moves: 0,
      elapsedMs: 0,
      score: startScore,
      drawMode: prefsRef.current.drawMode,
      scoring: prefsRef.current.scoring,
    });
  }, []);

  const newDeal = useCallback(() => {
    const prefs = prefsRef.current;
    const deck = prefs.solvable ? dealSolvable(prefs.drawMode).deck : shuffle(makeDeck());
    sfx('deal');
    startDeal(deck, true);
  }, [startDeal]);

  const restartDeal = useCallback(() => {
    sfx('deal');
    startDeal(deckRef.current.slice(), false);
  }, [startDeal]);

  const leave = () => {
    persist();
    onFinish({ chips: 0, summary: { key: 'sol.movesSummary', vars: { n: movesRef.current } } });
  };

  /* ------------------------------ auto-complete ----------------------------- */

  useEffect(() => {
    if (isWon(state)) {
      setAutoReady(false);
      return;
    }
    const allOpen = state.tableau.every((pile) => pile.every((card) => card.faceUp));
    setAutoReady(allOpen ? canAutoComplete(state, prefsRef.current.drawMode) : false);
  }, [state]);

  const startAuto = useCallback(() => {
    if (!autoRunningRef.current && !finishedRef.current) {
      const current = stateRef.current;
      if (!canAutoComplete(current, prefsRef.current.drawMode)) return;
      clearHint();
      autoRunningRef.current = true;
      setAutoRunning(true);
    }
  }, [clearHint]);

  useEffect(() => {
    if (!autoRunning) return;
    const delay = Math.max(16, Math.round(105 * Math.max(speed, 0.05)));
    const id = window.setInterval(() => {
      if (finishedRef.current) {
        autoRunningRef.current = false;
        setAutoRunning(false);
        return;
      }
      const current = stateRef.current;
      const next = autoCompleteStep(current, prefsRef.current.drawMode);
      if (!next) {
        autoRunningRef.current = false;
        setAutoRunning(false);
        return;
      }
      const movedCard = next.foundations
        .flat()
        .find((card) => !current.foundations.some((pile) => pile.some((c) => c.id === card.id)));
      if (!movedCard) {
        performDraw(true);
        return;
      }
      let source: Source | null = null;
      if (top(current.waste)?.id === movedCard.id) {
        source = { pile: 'waste', index: 0, cardIndex: current.waste.length - 1 };
      } else {
        for (let col = 0; col < current.tableau.length; col++) {
          const pile = current.tableau[col];
          if (top(pile)?.id === movedCard.id) {
            source = { pile: 'tableau', index: col, cardIndex: pile.length - 1 };
            break;
          }
        }
      }
      const targetIndex = next.foundations.findIndex((pile) => pile.some((c) => c.id === movedCard.id));
      if (!source || targetIndex < 0) {
        performDraw(true);
        return;
      }
      const el = document.querySelector<HTMLElement>(`[data-cid="${movedCard.id}"]`);
      applyMove(source, { pile: 'foundation', index: targetIndex }, { fromRect: el ? rectOf(el) : null, silent: true });
    }, delay);
    return () => window.clearInterval(id);
  }, [autoRunning, applyMove, performDraw, speed]);

  /* ---------------------------------- win ---------------------------------- */

  useEffect(() => {
    if (finishedRef.current || !isWon(state)) return;
    finishedRef.current = true;
    autoRunningRef.current = false;
    setAutoRunning(false);
    pauseTimer();
    const finalTime = elapsedNow();
    finalTimeRef.current = finalTime;
    setElapsed(finalTime);
    setHint(null);
    setShaking(null);
    setDragView(null);

    const nextStats: SolStats = {
      played: statsRef.current.played,
      won: statsRef.current.won + 1,
      bestTimeMs:
        statsRef.current.bestTimeMs === null ? finalTime : Math.min(statsRef.current.bestTimeMs, finalTime),
      bestMoves:
        statsRef.current.bestMoves === null
          ? movesRef.current
          : Math.min(statsRef.current.bestMoves, movesRef.current),
    };
    statsRef.current = nextStats;
    setStats(nextStats);
    saveStats(nextStats);
    clearGame();
    sfx('win');

    if (speedRef.current > 0.05) setCascading(true);
    else setResultOpen(true);
  }, [state, elapsedNow, pauseTimer]);

  // Canvas cascade: cards launch off the foundations, bounce along the bottom, leave trails.
  useEffect(() => {
    if (!cascading) return;
    const canvas = cascadeCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      setCascading(false);
      setResultOpen(true);
      return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = Math.max(38, layoutRef.current.w);
    const h = Math.max(50, layoutRef.current.h);

    const makeSprite = (card: SolCard) => {
      const sprite = document.createElement('canvas');
      sprite.width = Math.round(w * dpr);
      sprite.height = Math.round(h * dpr);
      const g = sprite.getContext('2d');
      if (!g) return sprite;
      g.scale(dpr, dpr);
      roundRectPath(g, 0.75, 0.75, w - 1.5, h - 1.5, w * 0.08);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = 1.4;
      g.strokeStyle = '#cfd5de';
      g.stroke();
      g.fillStyle = isRed(card.s) ? '#c6283d' : '#1b2635';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${Math.round(w * 0.27)}px Inter, Arial, sans-serif`;
      g.fillText(rankLabel(card.r), w * 0.5, h * 0.22);
      g.font = `${Math.round(w * 0.5)}px "Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", sans-serif`;
      g.fillText(SUIT_GLYPH[card.s] ?? '', w * 0.5, h * 0.66);
      return sprite;
    };

    const foundationCards = stateRef.current.foundations.flat();
    const slotCentres = stateRef.current.foundations.map((_, index) => {
      const el = document.querySelector<HTMLElement>(`[data-drop="foundation:${index}"]`);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: vw / 2, y: 90 };
    });

    const particles = foundationCards.map((card, index) => {
      const slot = slotCentres[index % 4];
      return {
        sprite: makeSprite(card),
        x: slot.x + (Math.random() - 0.5) * 10,
        y: slot.y,
        vx: (Math.random() - 0.5) * 560,
        vy: -(240 + Math.random() * 430),
        rot: (Math.random() - 0.5) * 0.6,
        vr: (Math.random() - 0.5) * 11,
        delay: index * 34,
        trail: [] as { x: number; y: number; rot: number }[],
      };
    });

    const timeScale = 1 / Math.max(speedRef.current, 0.05);
    const spawnTotal = 52 * 34;
    const totalScaled = spawnTotal + 1700;
    const gravity = 1500;
    const floor = vh - 10;
    let scaledTime = 0;
    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const delta = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const dt = delta * timeScale;
      scaledTime += dt * 1000;

      ctx.clearRect(0, 0, vw, vh);

      for (const p of particles) {
        if (scaledTime < p.delay) continue;
        p.vy += gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;

        if (p.x - w / 2 < 0 && p.vx < 0) {
          p.x = w / 2;
          p.vx = -p.vx * 0.7;
        }
        if (p.x + w / 2 > vw && p.vx > 0) {
          p.x = vw - w / 2;
          p.vx = -p.vx * 0.7;
        }
        if (p.y + h / 2 > floor && p.vy > 0) {
          p.y = floor - h / 2;
          if (Math.abs(p.vy) > 110) {
            p.vy = -p.vy * 0.6;
            p.vx *= 0.88;
            p.vr *= 0.9;
          } else {
            p.vy = 0;
            p.vx *= 0.9;
            p.vr = 0;
          }
        }

        p.trail.push({ x: p.x, y: p.y, rot: p.rot });
        if (p.trail.length > 14) p.trail.shift();
      }

      // Trails first, then the cards on top.
      for (const p of particles) {
        if (scaledTime < p.delay) continue;
        const trail = p.trail;
        for (let k = 0; k < trail.length - 1; k += 2) {
          const q = trail[k];
          ctx.save();
          ctx.globalAlpha = 0.04 + 0.16 * (k / trail.length);
          ctx.translate(q.x, q.y);
          ctx.rotate(q.rot);
          ctx.fillStyle = '#ffffff';
          roundRectPath(ctx, -w * 0.44, -h * 0.44, w * 0.88, h * 0.88, w * 0.07);
          ctx.fill();
          ctx.restore();
        }
      }
      for (const p of particles) {
        if (scaledTime < p.delay) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.drawImage(p.sprite, -w / 2, -h / 2, w, h);
        ctx.restore();
      }

      if (scaledTime > totalScaled) {
        setCascading(false);
        setResultOpen(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cascading]);

  /* --------------------------------- keyboard -------------------------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        event.preventDefault();
        doUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doUndo]);

  /* --------------------------------- options -------------------------------- */

  const updatePrefs = (patch: Partial<SolPrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefsLocal(next);
    savePrefs(next);
  };

  const changeDrawMode = (mode: DrawCount) => {
    if (prefsRef.current.drawMode === mode) return;
    updatePrefs({ drawMode: mode });
    if (!finishedRef.current) startDeal(deckRef.current.slice(), false);
  };

  const changeScoring = (mode: ScoreMode) => {
    if (prefsRef.current.scoring === mode) return;
    updatePrefs({ scoring: mode });
    if (!finishedRef.current) startDeal(deckRef.current.slice(), false);
  };

  const resetStats = () => {
    const empty = defaultStats();
    statsRef.current = empty;
    setStats(empty);
    saveStats(empty);
  };

  /* --------------------------------- render --------------------------------- */

  const w = layout.w;
  const h = layout.h;
  const fanShift = w * FAN_SHIFT;
  const stageStyle = {
    '--sol-w': `${w}px`,
    '--sol-h': `${h}px`,
    '--sol-gap': `${layout.gap}px`,
    '--sol-r': `${w * CARD_RADIUS}px`,
  } as CSSProperties;

  const stockTop = state.stock.length > 0;
  const fan = wasteFan(state);
  const hintSource = hint?.kind === 'move' ? hint.source : null;
  const hintTarget = hint?.kind === 'move' ? hint.target : null;
  const hintDraw = hint?.kind === 'draw';

  let hintIds: Set<string> = new Set();
  if (hintSource) {
    if (hintSource.pile === 'tableau') {
      hintIds = new Set((state.tableau[hintSource.index] ?? []).slice(hintSource.cardIndex).map((c) => c.id));
    } else if (hintSource.pile === 'waste') {
      const card = top(state.waste);
      if (card) hintIds = new Set([card.id]);
    } else {
      const pile = state.foundations[hintSource.index] ?? [];
      const card = top(pile);
      if (card) hintIds = new Set([card.id]);
    }
  }

  const dragIds = dragView ? new Set(dragView.ids) : null;
  const dragActive = !!dragView?.active;
  const dropOk = (target: Target) =>
    dragActive && !!dragView?.validTargets.some((t) => t.pile === target.pile && t.index === target.index);

  const dealOrder = (col: number, row: number) => (col * (col + 1)) / 2 + row;

  const tableauTop = h * (1 + TABLEAU_GAP);

  const status = (
    <span className="sol-status">
      <span>
        {t('sol.moves')} <strong>{moves}</strong>
      </span>
      {prefsLocal.showTimer ? (
        <>
          <span className="sol-dot">·</span>
          <span>
            <strong>{formatTime(elapsed)}</strong>
          </span>
        </>
      ) : null}
      {prefsLocal.scoring !== 'none' ? (
        <>
          <span className="sol-dot sol-score-dot">·</span>
          <span className="sol-score">
            {t('sol.score')} <strong>{score}</strong>
          </span>
        </>
      ) : null}
      <span className="sol-dot sol-mode-dot">·</span>
      <span className="sol-mode">{prefsLocal.drawMode === 3 ? t('sol.draw3') : t('sol.draw1')}</span>
    </span>
  );

  return (
    <main className="main">
      <div className="game-shell">
        <GameBar
          title={t('game.solitaire.title')}
          status={status}
          right={
            <>
              <Tooltip label={t('sol.options')}>
                <IconButton
                  label={t('sol.options')}
                  onClick={() => {
                    sfx('click');
                    setOptionsOpen(true);
                  }}
                >
                  <Settings size={17} />
                </IconButton>
              </Tooltip>
              <Tooltip label={t('common.menu')}>
                <IconButton label={t('common.menu')} onClick={leave}>
                  <HomeIcon size={17} />
                </IconButton>
              </Tooltip>
            </>
          }
        />

        <div className="sol-toolbar" role="toolbar" aria-label={t('game.solitaire.title')}>
          <Button
            size="sm"
            icon={<Undo2 size={15} />}
            onClick={doUndo}
            disabled={!history.length || !!resultOpen || cascading}
            aria-label={t('sol.undo')}
          >
            <span className="btn-label">{t('sol.undo')}</span>
          </Button>
          <Button
            size="sm"
            icon={<Lightbulb size={15} />}
            onClick={showHint}
            disabled={!!resultOpen || cascading}
            aria-label={t('sol.hintBtn')}
          >
            <span className="btn-label">{t('sol.hintBtn')}</span>
          </Button>
          <Button
            size="sm"
            variant={autoReady ? 'gold' : 'default'}
            icon={<Sparkles size={15} />}
            onClick={startAuto}
            disabled={!autoReady || autoRunning || !!resultOpen || cascading}
            aria-label={t('sol.auto')}
          >
            <span className="btn-label">{t('sol.auto')}</span>
          </Button>
          <Button size="sm" icon={<Plus size={15} />} onClick={newDeal} aria-label={t('sol.new')}>
            <span className="btn-label">{t('sol.new')}</span>
          </Button>
          <Button
            size="sm"
            icon={<RotateCcw size={15} />}
            onClick={restartDeal}
            disabled={!!resultOpen || cascading}
            aria-label={t('sol.restartDeal')}
          >
            <span className="btn-label">{t('sol.restartDeal')}</span>
          </Button>
        </div>

        <div
          className={`sol-stage ${ready ? 'is-ready' : ''} ${dealing ? 'is-dealing' : ''} ${cascading ? 'is-cascading' : ''}`}
          ref={stageRef}
          style={stageStyle}
        >
          <div className="sol-board" key={dealKey}>
            <div className="sol-top">
              <button
                type="button"
                className={`sol-slot stock ${hintDraw ? 'is-hint-target' : ''}`}
                onClick={() => {
                  if (finishedRef.current || autoRunningRef.current) return;
                  performDraw();
                }}
                aria-label={t('sol.draw')}
              >
                {stockTop ? (
                  <div className="sol-card down is-static" aria-hidden>
                    <CardBackSvg />
                  </div>
                ) : (
                  <div className="sol-ph sol-ph-stock" aria-hidden>
                    <RefreshCw size={Math.max(12, w * 0.24)} className="sol-ph-recycle" />
                  </div>
                )}
                {state.passes > 0 ? (
                  <span className="sol-pass-badge" aria-hidden>
                    {state.passes}
                  </span>
                ) : null}
              </button>

              <div className={`sol-slot sol-waste ${hintDraw ? 'is-hint-soft' : ''}`}>
                {fan.map((card, index) => {
                  const isTopCard = index === fan.length - 1;
                  const source: Source = { pile: 'waste', index: 0, cardIndex: state.waste.length - 1 };
                  const drawn = drawAnim?.ids.includes(card.id);
                  const drawnIndex = drawn ? drawAnim!.ids.indexOf(card.id) : 0;
                  const style: CSSProperties = {
                    transform: `translate3d(${index * fanShift}px, 0, 0)`,
                    zIndex: 10 + index,
                    '--d-x': `${-((w + layout.gap) + index * fanShift)}px`,
                    '--d-delay': `${drawnIndex * 70}ms`,
                  } as CSSProperties;
                  return (
                    <div
                      key={card.id}
                      className={`sol-tile waste-tile ${isTopCard ? 'is-top' : ''} ${
                        dragIds?.has(card.id) ? 'is-dragging' : ''
                      }`}
                      style={style}
                    >
                      <CardView
                        card={card}
                        interactive={isTopCard}
                        className={[
                          drawn ? 'is-drawn' : '',
                          hintIds.has(card.id) ? 'is-hint' : '',
                          shaking?.id === card.id ? 'is-shaking' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onPointerDown={isTopCard ? (event) => beginDrag(event, source) : undefined}
                      />
                    </div>
                  );
                })}
                {fan.length === 0 && hintDraw ? <div className="sol-ph sol-ph-dim" aria-hidden /> : null}
              </div>

              <div className="sol-slot sol-spacer" aria-hidden />

              {state.foundations.map((pile, index) => {
                const card = top(pile);
                const source: Source = { pile: 'foundation', index, cardIndex: pile.length - 1 };
                return (
                  <div
                    key={index}
                    className={[
                      'sol-slot',
                      'sol-foundation',
                      dropOk({ pile: 'foundation', index }) ? 'can-drop' : '',
                      hintTarget?.pile === 'foundation' && hintTarget.index === index ? 'is-hint-target' : '',
                      glow?.index === index ? 'is-complete' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-drop={`foundation:${index}`}
                  >
                    {card ? (
                      <div className={`sol-tile ${dragIds?.has(card.id) ? 'is-dragging' : ''}`}>
                        <CardView
                          card={card}
                          interactive
                          className={[hintIds.has(card.id) ? 'is-hint' : '', shaking?.id === card.id ? 'is-shaking' : '']
                            .filter(Boolean)
                            .join(' ')}
                          onPointerDown={(event) => beginDrag(event, source)}
                        />
                      </div>
                    ) : (
                      <div className="sol-ph sol-ph-ace" aria-hidden>
                        A
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="sol-tableau">
              {state.tableau.map((pile, col) => {
                const pileHeight = pile.length ? (tableauTops.tops[col][pile.length - 1] ?? 0) + h : h;
                return (
                  <div
                    key={col}
                    className={[
                      'sol-pile',
                      dropOk({ pile: 'tableau', index: col }) ? 'can-drop' : '',
                      hintTarget?.pile === 'tableau' && hintTarget.index === col ? 'is-hint-target' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-drop={`tableau:${col}`}
                    data-column={col}
                    style={{ height: Math.max(h * 1.15, pileHeight) }}
                  >
                    {pile.length === 0 ? <div className="sol-ph sol-ph-col" aria-hidden /> : null}
                    {pile.map((card, row) => {
                      const source: Source = { pile: 'tableau', index: col, cardIndex: row };
                      const dealIndex = dealOrder(col, row);
                      const cardStyle = dealing
                        ? ({
                            '--deal-i': dealIndex,
                            '--deal-dx': `${-(col * (w + layout.gap))}px`,
                            '--deal-dy': `${-(tableauTop + (tableauTops.tops[col]?.[row] ?? 0))}px`,
                          } as CSSProperties)
                        : undefined;
                      return (
                        <div
                          key={card.id}
                          className={`sol-tile ${dragIds?.has(card.id) ? 'is-dragging' : ''}`}
                          style={{
                            transform: `translate3d(0, ${tableauTops.tops[col]?.[row] ?? 0}px, 0)`,
                            zIndex: row + 1,
                          }}
                        >
                          <CardView
                            card={card}
                            interactive={card.faceUp}
                            style={cardStyle}
                            className={[
                              hintIds.has(card.id) ? 'is-hint' : '',
                              shaking?.id === card.id ? 'is-shaking' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onPointerDown={card.faceUp ? (event) => beginDrag(event, source) : undefined}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <p className="hint center sol-tip">{t('sol.hint')}</p>

        {/* Drag layer: fixed overlay above everything, moved in rAF from the latest pointer. */}
        {dragView?.active
          ? createPortal(
              <div
                ref={dragLayerRef}
                className={`sol-drag-layer ${dragView.snapping ? 'snapping' : ''}`}
                aria-hidden
                style={
                  {
                    width: dragView.width,
                    height: dragView.height,
                    '--sol-w': `${dragView.width}px`,
                    '--sol-h': `${dragView.height}px`,
                    '--sol-r': `${dragView.width * CARD_RADIUS}px`,
                    transform: dragView.snapping
                      ? `translate3d(${dragView.originX}px, ${dragView.originY}px, 0)`
                      : `translate3d(${ghostPosRef.current.x - ghostPosRef.current.grabX}px, ${
                          ghostPosRef.current.y - ghostPosRef.current.grabY
                        }px, 0)`,
                  } as CSSProperties
                }
              >
                {dragView.cards.map((card, index) => (
                  <div
                    key={card.id}
                    className="sol-drag-card"
                    style={{ top: index * dragView.rowSpacing, zIndex: index }}
                  >
                    <CardView card={card} />
                  </div>
                ))}
              </div>,
              document.body,
            )
          : null}

        {/* Flying cards: auto-move, undo, recycled stock. */}
        {ghosts.length
          ? createPortal(
              <div className="sol-ghost-layer" aria-hidden>
                {ghosts.map((ghost) => (
                  <div
                    key={ghost.id}
                    className="sol-ghost"
                    style={
                      {
                        left: ghost.from.left,
                        top: ghost.from.top,
                        width: ghost.from.width,
                        height: ghost.from.height,
                        '--sol-w': `${ghost.from.width}px`,
                        '--sol-h': `${ghost.from.height}px`,
                        '--sol-r': `${ghost.from.width * CARD_RADIUS}px`,
                        '--g-x': `${ghost.to.left - ghost.from.left}px`,
                        '--g-y': `${ghost.to.top - ghost.from.top}px`,
                        '--g-dur': `${ghost.duration}ms`,
                        '--g-delay': `${ghost.delay}ms`,
                      } as CSSProperties
                    }
                  >
                    {ghost.back ? (
                      <div className="sol-card down is-static">
                        <CardBackSvg />
                      </div>
                    ) : (
                      ghost.cards.map((card, index) => (
                        <div key={card.id} className="sol-ghost-card" style={{ top: ghost.rows[index] ?? 0 }}>
                          <CardView card={card} />
                        </div>
                      ))
                    )}
                  </div>
                ))}
              </div>,
              document.body,
            )
          : null}

        {/* Win cascade */}
        {cascading
          ? createPortal(<canvas ref={cascadeCanvasRef} className="sol-cascade" aria-hidden />, document.body)
          : null}

        {/* Win results card */}
        <Modal open={resultOpen} dismissible={false} title={t('sol.wonTitle')} className="results sol-results">
          <div className="sol-result-stats">
            <div className="kv">
              <span>{t('sol.resultTime')}</span>
              <span className="v">{formatTime(finalTimeRef.current)}</span>
            </div>
            <div className="kv">
              <span>{t('sol.moves')}</span>
              <span className="v">{moves}</span>
            </div>
            {prefsLocal.scoring !== 'none' ? (
              <div className="kv">
                <span>{t('sol.score')}</span>
                <span className="v">{score}</span>
              </div>
            ) : null}
          </div>
          <div className="modal-actions sol-result-actions">
            <Button variant="primary" icon={<Plus size={16} />} onClick={newDeal}>
              {t('sol.newGame')}
            </Button>
            <Button icon={<RotateCcw size={16} />} onClick={restartDeal}>
              {t('sol.playAgain')}
            </Button>
            <Button variant="ghost" onClick={leave}>
              {t('common.menu')}
            </Button>
          </div>
        </Modal>

        {/* Options & statistics */}
        <Modal
          open={optionsOpen}
          onClose={() => setOptionsOpen(false)}
          title={t('sol.options')}
          className="settings sol-options"
          closeLabel={t('common.close')}
        >
          <div className="settings-section">
            <div className="settings-row">
              <span>
                <span className="label">{t('sol.drawMode')}</span>
                <div className="desc">{t('sol.drawModeChanged')}</div>
              </span>
              <div className="seg" role="group" aria-label={t('sol.drawMode')}>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.drawMode === 1 ? 'active' : ''}`}
                  onClick={() => changeDrawMode(1)}
                >
                  {t('sol.draw1')}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.drawMode === 3 ? 'active' : ''}`}
                  onClick={() => changeDrawMode(3)}
                >
                  {t('sol.draw3')}
                </button>
              </div>
            </div>

            <div className="settings-row">
              <span>
                <span className="label">{t('sol.clickMode')}</span>
                <div className="desc">{t('sol.clickModeDesc')}</div>
              </span>
              <div className="seg" role="group" aria-label={t('sol.clickMode')}>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.clickMode === 'single' ? 'active' : ''}`}
                  onClick={() => updatePrefs({ clickMode: 'single' })}
                >
                  {t('sol.clickSingle')}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.clickMode === 'double' ? 'active' : ''}`}
                  onClick={() => updatePrefs({ clickMode: 'double' })}
                >
                  {t('sol.clickDouble')}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.clickMode === 'off' ? 'active' : ''}`}
                  onClick={() => updatePrefs({ clickMode: 'off' })}
                >
                  {t('sol.clickOff')}
                </button>
              </div>
            </div>

            <div className="settings-row">
              <span>
                <span className="label">{t('sol.scoring')}</span>
                <div className="desc">{t('sol.drawModeChanged')}</div>
              </span>
              <div className="seg" role="group" aria-label={t('sol.scoring')}>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.scoring === 'none' ? 'active' : ''}`}
                  onClick={() => changeScoring('none')}
                >
                  {t('sol.scoreNone')}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.scoring === 'standard' ? 'active' : ''}`}
                  onClick={() => changeScoring('standard')}
                >
                  {t('sol.scoreStandard')}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${prefsLocal.scoring === 'vegas' ? 'active' : ''}`}
                  onClick={() => changeScoring('vegas')}
                >
                  {t('sol.scoreVegas')}
                </button>
              </div>
            </div>

            <div className="settings-row">
              <span>
                <span className="label">{t('sol.alwaysSolvable')}</span>
                <div className="desc">{t('sol.alwaysSolvableDesc')}</div>
              </span>
              <button
                type="button"
                className={`pill ${prefsLocal.solvable ? 'active' : ''}`}
                aria-pressed={prefsLocal.solvable}
                onClick={() => updatePrefs({ solvable: !prefsLocal.solvable })}
              >
                {prefsLocal.solvable ? t('sol.on') : t('sol.off')}
              </button>
            </div>

            <div className="settings-row">
              <span className="label">{t('sol.timer')}</span>
              <button
                type="button"
                className={`pill ${prefsLocal.showTimer ? 'active' : ''}`}
                aria-pressed={prefsLocal.showTimer}
                onClick={() => updatePrefs({ showTimer: !prefsLocal.showTimer })}
              >
                {prefsLocal.showTimer ? t('sol.on') : t('sol.off')}
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="panel-title">{t('sol.stats')}</div>
            <div className="kv">
              <span>{t('sol.statsPlayed')}</span>
              <span className="v">{stats.played}</span>
            </div>
            <div className="kv">
              <span>{t('sol.statsWon')}</span>
              <span className="v">{stats.won}</span>
            </div>
            <div className="kv">
              <span>{t('sol.statsRate')}</span>
              <span className="v">{stats.played ? Math.round((stats.won / stats.played) * 100) : 0}%</span>
            </div>
            <div className="kv">
              <span>{t('sol.statsBestTime')}</span>
              <span className="v">{stats.bestTimeMs !== null ? formatTime(stats.bestTimeMs) : '—'}</span>
            </div>
            <div className="kv">
              <span>{t('sol.statsBestMoves')}</span>
              <span className="v">{stats.bestMoves ?? '—'}</span>
            </div>
            <button type="button" className="btn sm ghost" onClick={resetStats}>
              {t('sol.statsReset')}
            </button>
          </div>

          <div className="modal-actions">
            <Button variant="primary" block onClick={() => setOptionsOpen(false)}>
              {t('common.ok')}
            </Button>
          </div>
        </Modal>
      </div>
    </main>
  );
}
