import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { SoloProps } from '../registry';
import { GameBar } from '../../ui/GameBar';
import { Button } from '../../ui/Button';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { usePrefs } from '../../settings/prefs';
import { sfx } from '../../sound/sound';
import { COLORS, COLS, ROWS, ghostY, matrix, pieceCells } from './logic';
import type { TetrisState } from './engine';
import {
  CLEAR_MS,
  STEP_MS,
  canHold,
  createGame,
  hardDrop,
  holdPiece,
  moveHorizontal,
  rotateActive,
  softDrop,
  step,
  togglePause,
  type StepInput,
} from './engine';

const CELL = 30;
const HIGH_KEY = 'cointable.tetris.high';

interface Snapshot {
  score: number;
  lines: number;
  level: number;
  status: TetrisState['status'];
  next: number[];
  hold: number | null;
  canHold: boolean;
  pulse: boolean;
}

function snapshot(state: TetrisState): Snapshot {
  return {
    score: state.score,
    lines: state.lines,
    level: state.level,
    status: state.status,
    next: state.queue.slice(0, 3),
    hold: state.hold,
    canHold: canHold(state),
    pulse: state.levelPulse > 0,
  };
}

function sameSnapshot(a: Snapshot | null, b: Snapshot): boolean {
  if (!a) return false;
  return (
    a.score === b.score &&
    a.lines === b.lines &&
    a.level === b.level &&
    a.status === b.status &&
    a.hold === b.hold &&
    a.canHold === b.canHold &&
    a.pulse === b.pulse &&
    a.next.length === b.next.length &&
    a.next.every((value, index) => value === b.next[index])
  );
}

function trimMatrix(type: number) {
  const m = matrix(type, 0);
  const rows = m.filter((row) => row.some((cell) => cell));
  const firstCol = Math.min(...rows.map((row) => row.findIndex((cell) => cell)));
  const lastCol = Math.max(...rows.map((row) => row.length - 1 - [...row].reverse().findIndex((cell) => cell)));
  return rows.map((row) => row.slice(firstCol, lastCol + 1));
}

function Preview({ type, cell = 12 }: { type: number | null; cell?: number }) {
  if (type === null) return <div className="tet-prev empty" />;
  const rows = trimMatrix(type);
  return (
    <div className="tet-prev" style={{ gridTemplateColumns: `repeat(${rows[0]?.length ?? 1}, ${cell}px)` }}>
      {rows.flatMap((row, y) =>
        row.map((value, x) => (
          <span
            key={`${x}-${y}`}
            className="tet-mini"
            style={{
              width: cell,
              height: cell,
              background: value ? COLORS[type + 1] : 'transparent',
              opacity: value ? 1 : 0,
            }}
          />
        )),
      )}
    </div>
  );
}

function traceCell(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function TetrisSolo({ onFinish }: SoloProps) {
  const { t } = useI18n();
  const { prefs } = usePrefs();
  const { das, arr } = prefs;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<TetrisState>(createGame());
  const inputRef = useRef<StepInput>({ left: false, right: false, down: false, das, arr });
  const snapRef = useRef<Snapshot | null>(null);
  const finishedRef = useRef(false);
  const [view, setView] = useState<Snapshot>(() => snapshot(stateRef.current));
  const [high, setHigh] = useState(() => {
    const stored = Number(localStorage.getItem(HIGH_KEY));
    return Number.isFinite(stored) ? stored : 0;
  });

  // Keep the live input config in sync with the settings panel.
  useEffect(() => {
    inputRef.current.das = das;
    inputRef.current.arr = arr;
  }, [das, arr]);

  const sync = useCallback(() => {
    const next = snapshot(stateRef.current);
    if (sameSnapshot(snapRef.current, next)) return;
    snapRef.current = next;
    setView(next);
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const state = stateRef.current;
    const scale = canvas.width / (COLS * CELL);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050a08';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let x = 1; x < COLS; x++) {
      ctx.beginPath();
      ctx.moveTo(x * CELL, 0);
      ctx.lineTo(x * CELL, ROWS * CELL);
      ctx.stroke();
    }
    for (let y = 1; y < ROWS; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * CELL);
      ctx.lineTo(COLS * CELL, y * CELL);
      ctx.stroke();
    }

    const paint = (x: number, y: number, color: string, alpha = 1, inset = 1) => {
      if (y < 0) return;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      traceCell(ctx, x * CELL + inset, y * CELL + inset, CELL - inset * 2, CELL - inset * 2, 5);
      ctx.fill();
      // glossy top edge
      ctx.globalAlpha = alpha * 0.2;
      ctx.fillStyle = '#ffffff';
      traceCell(ctx, x * CELL + inset + 2, y * CELL + inset + 2, CELL - inset * 2 - 4, 5, 2.5);
      ctx.fill();
      ctx.globalAlpha = 1;
    };

    // locked board
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = state.board[y][x];
        if (cell) paint(x, y, COLORS[cell]);
      }
    }

    // lock flash on the cells just committed
    if (state.flashMs > 0 && state.flashCells.length) {
      const alpha = Math.min(1, state.flashMs / 150) * 0.55;
      ctx.fillStyle = `rgba(255, 245, 220, ${alpha})`;
      for (const [x, y] of state.flashCells) {
        traceCell(ctx, x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2, 5);
        ctx.fill();
      }
    }

    // clearing rows flash
    if (state.status === 'clearing' && state.clearingRows.length) {
      const progress = 1 - state.clearTimer / CLEAR_MS; // 0 → 1
      const alpha = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI) * 0.92;
      ctx.fillStyle = `rgba(255, 250, 235, ${alpha})`;
      for (const row of state.clearingRows) {
        traceCell(ctx, 1, row * CELL + 1, COLS * CELL - 2, CELL - 2, 4);
        ctx.fill();
      }
    }

    if (state.active) {
      const color = COLORS[state.active.type + 1];

      // ghost piece
      const gy = ghostY(state.board, state.active);
      const ghostCells = pieceCells({ ...state.active, y: gy });
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = color;
      for (const [x, y] of ghostCells) {
        traceCell(ctx, x * CELL + 1.5, y * CELL + 1.5, CELL - 3, CELL - 3, 5);
        ctx.fill();
      }
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      for (const [x, y] of ghostCells) {
        traceCell(ctx, x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4, 4);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // active piece
      for (const [x, y] of pieceCells(state.active)) paint(x, y, color);

      // resting-on-floor hint: subtle warm outline
      if (state.lockTimer > 0) {
        const glow = Math.min(1, state.lockTimer / 500) * 0.35;
        ctx.strokeStyle = `rgba(231, 182, 74, ${glow})`;
        ctx.lineWidth = 1.5;
        traceCell(ctx, 1.5, 1.5, COLS * CELL - 3, ROWS * CELL - 3, 8);
        ctx.stroke();
      }
    }

    // level-up pulse ring
    if (state.levelPulse > 0) {
      const alpha = Math.min(1, state.levelPulse / 420) * 0.5;
      ctx.strokeStyle = `rgba(231, 182, 74, ${alpha})`;
      ctx.lineWidth = 3;
      traceCell(ctx, 2, 2, COLS * CELL - 4, ROWS * CELL - 4, 10);
      ctx.stroke();
    }
  }, []);

  const afterAction = useCallback(() => {
    draw();
    sync();
  }, [draw, sync]);

  // Canvas backing size (DPR aware).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = COLS * CELL * dpr;
    canvas.height = ROWS * CELL * dpr;
    draw();
  }, [draw]);

  // Fixed-timestep simulation + one render per animation frame.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const loop = (now: number) => {
      const delta = Math.min(120, now - last);
      last = now;
      const state = stateRef.current;

      if (state.status === 'playing' || state.status === 'clearing') {
        acc += delta;
        const beforeLines = state.lines;
        const beforeFlash = state.flashMs;
        let steps = 0;
        while (acc >= STEP_MS && steps < 16) {
          step(state, STEP_MS, inputRef.current);
          acc -= STEP_MS;
          steps++;
        }
        if (steps > 0) {
          if (state.flashMs > beforeFlash) sfx('lock');
          if (state.lines > beforeLines) sfx('line');
          draw();
          sync();
        }
      } else {
        acc = 0;
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [draw, sync]);

  // Keyboard: handle keydown/keyup ourselves, ignore the browser's auto-repeat.
  useEffect(() => {
    const isTyping = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      return !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event)) return;
      const state = stateRef.current;
      const input = inputRef.current;

      const handled = [
        'ArrowLeft',
        'ArrowRight',
        'ArrowDown',
        'ArrowUp',
        ' ',
        'w',
        'W',
        'a',
        'A',
        's',
        'S',
        'd',
        'D',
        'x',
        'X',
        'z',
        'Z',
        'c',
        'C',
        'p',
        'P',
        'Escape',
      ].includes(event.key);
      if (handled) event.preventDefault();
      if (event.repeat) return; // DAS/ARR drives repeats instead

      switch (event.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          input.left = true;
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          input.right = true;
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          input.down = true;
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
        case 'x':
        case 'X':
          if (rotateActive(state, 1)) {
            sfx('rotate');
            afterAction();
          }
          break;
        case 'z':
        case 'Z':
        case 'Control':
          if (rotateActive(state, -1)) {
            sfx('rotate');
            afterAction();
          }
          break;
        case ' ':
          if (hardDrop(state)) {
            sfx('drop');
            afterAction();
          }
          break;
        case 'c':
        case 'C':
        case 'Shift':
          if (holdPiece(state)) {
            sfx('flip');
            afterAction();
          }
          break;
        case 'p':
        case 'P':
        case 'Escape': {
          if (togglePause(state)) {
            input.left = false;
            input.right = false;
            input.down = false;
            afterAction();
          }
          break;
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const input = inputRef.current;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') input.left = false;
      if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') input.right = false;
      if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') input.down = false;
    };

    const onBlur = () => {
      inputRef.current.left = false;
      inputRef.current.right = false;
      inputRef.current.down = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [afterAction]);

  // Report the score once the stack tops out.
  useEffect(() => {
    if (view.status !== 'over' || finishedRef.current) return;
    finishedRef.current = true;
    const state = stateRef.current;
    const score = state.score;
    if (score > high) {
      setHigh(score);
      try {
        localStorage.setItem(HIGH_KEY, String(score));
      } catch {
        /* ignore */
      }
    }
    onFinish({
      chips: 0,
      summary: { key: 'tet.summary', vars: { n: score, lines: state.lines } },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.status]);

  const act = (run: (state: TetrisState) => boolean, sound?: Parameters<typeof sfx>[0]) => {
    if (finishedRef.current) return;
    const state = stateRef.current;
    const beforeLines = state.lines;
    if (run(state) && sound) sfx(sound);
    if (state.lines > beforeLines) sfx('line');
    afterAction();
  };

  const restart = () => {
    stateRef.current = createGame();
    snapRef.current = null;
    finishedRef.current = false;
    inputRef.current.left = false;
    inputRef.current.right = false;
    inputRef.current.down = false;
    sync();
    draw();
  };

  /* -------------------------- touch gestures -------------------------- */

  const gestureRef = useRef<{
    x: number;
    y: number;
    anchorX: number;
    anchorY: number;
    time: number;
    moved: boolean;
  } | null>(null);

  const onCanvasPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const state = stateRef.current;
    if (state.status !== 'playing' && state.status !== 'clearing') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = {
      x: event.clientX,
      y: event.clientY,
      anchorX: event.clientX,
      anchorY: event.clientY,
      time: performance.now(),
      moved: false,
    };
  };

  const onCanvasPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    const state = stateRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    const stepPx = (rect.width / COLS) * 0.8;

    let dx = event.clientX - gesture.anchorX;
    while (Math.abs(dx) >= stepPx) {
      const dir = dx > 0 ? 1 : -1;
      if (moveHorizontal(state, dir)) gesture.moved = true;
      gesture.anchorX += dir * stepPx;
      dx = event.clientX - gesture.anchorX;
    }

    let dy = event.clientY - gesture.anchorY;
    while (dy >= stepPx) {
      if (state.status === 'playing' && softDrop(state)) gesture.moved = true;
      gesture.anchorY += stepPx;
      dy = event.clientY - gesture.anchorY;
    }
    if (gesture.moved) {
      draw();
      sync();
    }
  };

  const onCanvasPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) return;
    const state = stateRef.current;
    const duration = performance.now() - gesture.time;
    const rect = event.currentTarget.getBoundingClientRect();
    const stepPx = rect.width / COLS;

    if (!gesture.moved && duration < 320) {
      // Tap = rotate clockwise.
      if (rotateActive(state, 1)) {
        sfx('rotate');
        afterAction();
      }
      return;
    }
    // Fast downward flick = hard drop.
    if (event.clientY - gesture.y > stepPx * 2.5 && duration < 260) {
      if (hardDrop(state)) {
        sfx('drop');
        afterAction();
      }
    }
  };

  const holdControl = (key: 'left' | 'right' | 'down', down: boolean) => {
    inputRef.current[key] = down;
  };

  const paused = view.status === 'paused';
  const over = view.status === 'over';

  return (
    <main className="main">
      <div className="game-shell">
        <GameBar
          title={t('game.tetris.title')}
          status={`${t('tet.score')} ${view.score}`}
          right={
            <>
              <Button
                size="sm"
                icon={paused ? <Play size={15} /> : <Pause size={15} />}
                onClick={() => act(togglePause)}
              >
                {paused ? t('tet.resume') : t('tet.pause')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  finishedRef.current = true;
                  onFinish({ chips: 0, summary: { key: 'tet.summary', vars: { n: view.score } } });
                }}
              >
                {t('common.menu')}
              </Button>
            </>
          }
        />

        <div className="tet-wrap">
          <div className="tet-board">
            <canvas
              ref={canvasRef}
              className="tet-canvas"
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onPointerCancel={onCanvasPointerUp}
              aria-label={t('game.tetris.title')}
            />
            {paused ? (
              <div className="tet-overlay">
                <span>{t('tet.pause')}</span>
                <Button size="sm" variant="primary" icon={<Play size={15} />} onClick={() => act(togglePause)}>
                  {t('tet.resume')}
                </Button>
              </div>
            ) : null}
            {over ? (
              <div className="tet-overlay over">
                <span>{t('tet.over')}</span>
                <span className="tet-over-score">
                  {t('tet.score')}: {view.score}
                </span>
                <Button size="sm" variant="primary" icon={<RotateCcw size={15} />} onClick={restart}>
                  {t('tet.newGame')}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="tet-side">
            <div className="tet-box">
              <span className="panel-title">{t('tet.next')}</span>
              {view.next.map((type, index) => (
                <Preview key={index} type={type} cell={index === 0 ? 13 : 10} />
              ))}
            </div>

            <div className="tet-box">
              <span className="panel-title">{t('tet.hold')}</span>
              <Preview type={view.hold} cell={12} />
              <Button
                size="sm"
                disabled={!view.canHold}
                onClick={() => act(holdPiece, 'flip')}
              >
                {t('tet.hold')}
              </Button>
            </div>

            <div className="tet-box stats">
              <div>
                <span className="muted small">{t('tet.lines')}</span>
                <strong>{view.lines}</strong>
              </div>
              <div className={view.pulse ? 'pulse' : ''}>
                <span className="muted small">{t('tet.level')}</span>
                <strong>{view.level}</strong>
              </div>
              <div>
                <span className="muted small">{t('tet.best')}</span>
                <strong>{Math.max(high, view.score)}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="tet-controls">
          <button
            className="btn tet-hold-btn"
            aria-label="left"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              holdControl('left', true);
            }}
            onPointerUp={() => holdControl('left', false)}
            onPointerCancel={() => holdControl('left', false)}
            onPointerLeave={() => holdControl('left', false)}
          >
            ←
          </button>
          <button
            className="btn tet-hold-btn"
            aria-label="down"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              holdControl('down', true);
            }}
            onPointerUp={() => holdControl('down', false)}
            onPointerCancel={() => holdControl('down', false)}
            onPointerLeave={() => holdControl('down', false)}
          >
            ↓
          </button>
          <button
            className="btn tet-hold-btn"
            aria-label="right"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              holdControl('right', true);
            }}
            onPointerUp={() => holdControl('right', false)}
            onPointerCancel={() => holdControl('right', false)}
            onPointerLeave={() => holdControl('right', false)}
          >
            →
          </button>
          <button className="btn" aria-label="rotate" onClick={() => act((s) => rotateActive(s, 1), 'rotate')}>
            ⟳
          </button>
          <button
            className="btn primary"
            onClick={() => act(hardDrop, 'drop')}
          >
            {t('tet.drop')}
          </button>
        </div>

        <p className="hint center">
          {t('tet.controls')} · {t('tet.touchHint')}
        </p>
      </div>
    </main>
  );
}
