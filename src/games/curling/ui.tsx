import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { SoloProps } from '../registry';
import { GameBar } from '../../ui/GameBar';
import { sfx } from '../../sound/sound';
import type { Stone } from './logic';
import {
  allStopped,
  botThrow,
  HACK,
  HOUSE,
  launchVelocity,
  predictPath,
  scoreStones,
  SHEET,
  stepStones,
  STONE_R,
  STONES_PER_TEAM,
} from './logic';

const CANVAS_W = 400;
const CANVAS_H = 600;

export function CurlingSolo({ onFinish }: SoloProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stonesRef = useRef<Stone[]>([]);
  const aimRef = useRef<{ x: number; y: number } | null>(null);
  const sweepingRef = useRef(false);
  const phaseRef = useRef<'aim' | 'sliding' | 'done'>('aim');
  const throwRef = useRef(0);
  const idRef = useRef(1);
  const doneRef = useRef(false);

  const [phase, setPhaseState] = useState<'aim' | 'sliding' | 'done'>('aim');
  const [throwIndex, setThrowIndex] = useState(0);
  const [score, setScore] = useState({ you: 0, bot: 0 });
  const [sweeping, setSweeping] = useState(false);

  const setPhase = useCallback((next: 'aim' | 'sliding' | 'done') => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = canvas.width / SHEET.w;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);

    const ice = ctx.createLinearGradient(0, 0, 0, SHEET.h);
    ice.addColorStop(0, '#e3eef9');
    ice.addColorStop(1, '#b5cbe3');
    ctx.fillStyle = ice;
    ctx.fillRect(0, 0, SHEET.w, SHEET.h);

    ctx.strokeStyle = 'rgba(22, 52, 84, 0.22)';
    ctx.lineWidth = 0.4;
    ctx.strokeRect(4, 4, SHEET.w - 8, SHEET.h - 8);

    // house
    const rings: Array<[number, string]> = [
      [HOUSE.r4, '#3a76ad'],
      [HOUSE.r3, '#f4f8ff'],
      [HOUSE.r2, '#c0392b'],
      [HOUSE.r1, '#ffffff'],
    ];
    for (const [radius, color] of rings) {
      ctx.beginPath();
      ctx.arc(HOUSE.x, HOUSE.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    // centre line
    ctx.beginPath();
    ctx.moveTo(50, 0);
    ctx.lineTo(50, SHEET.h);
    ctx.strokeStyle = 'rgba(22, 52, 84, 0.14)';
    ctx.lineWidth = 0.35;
    ctx.stroke();

    // hack
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(HACK.x - 2.4, HACK.y - 1.4, 1.7, 3.4);
    ctx.fillRect(HACK.x + 0.7, HACK.y - 1.4, 1.7, 3.4);

    for (const stone of stonesRef.current) {
      ctx.beginPath();
      ctx.arc(stone.x + 0.5, stone.y + 0.7, STONE_R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 24, 40, 0.18)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(stone.x, stone.y, STONE_R, 0, Math.PI * 2);
      ctx.fillStyle = stone.team === 0 ? '#d64545' : '#3b76c4';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = 0.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(stone.x, stone.y, STONE_R * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = '#f4f6f9';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(stone.x, stone.y, STONE_R * 0.27, 0, Math.PI * 2);
      ctx.fillStyle = stone.team === 0 ? '#a52f2f' : '#2b5a99';
      ctx.fill();
    }

    // aiming guide + trajectory preview
    const aim = aimRef.current;
    if (aim && phaseRef.current === 'aim' && throwRef.current % 2 === 0) {
      const velocity = launchVelocity(aim);
      const power = Math.min(1, Math.hypot(aim.x - HACK.x, aim.y - HACK.y) / 130);

      if (velocity.vx || velocity.vy) {
        const path = predictPath(velocity.vx, velocity.vy);
        for (let i = 0; i < path.length - 1; i++) {
          const point = path[i];
          const alpha = 0.55 * (1 - i / path.length) + 0.12;
          ctx.beginPath();
          ctx.arc(point.x, point.y, 0.72, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(18, 44, 72, ${alpha})`;
          ctx.fill();
        }
        const landing = path[path.length - 1];
        const inHouse = Math.hypot(landing.x - HOUSE.x, landing.y - HOUSE.y) <= HOUSE.r4;
        ctx.beginPath();
        ctx.arc(landing.x, landing.y, STONE_R, 0, Math.PI * 2);
        ctx.setLineDash([1.3, 1.1]);
        ctx.strokeStyle = inHouse ? 'rgba(190, 132, 20, 0.9)' : 'rgba(18, 44, 72, 0.55)';
        ctx.lineWidth = 0.55;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      ctx.moveTo(HACK.x, HACK.y);
      ctx.lineTo(aim.x, aim.y);
      ctx.setLineDash([1.2, 2.2]);
      ctx.strokeStyle = 'rgba(18, 44, 72, 0.35)';
      ctx.lineWidth = 0.4;
      ctx.stroke();
      ctx.setLineDash([]);

      // power ring around the hack stone
      ctx.beginPath();
      ctx.arc(HACK.x, HACK.y, STONE_R + 1.4, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
      ctx.strokeStyle = power > 0.85 ? '#e2584f' : '#37a86b';
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }, []);

  const finishEnd = useCallback(() => {
    const result = scoreStones(stonesRef.current);
    const you = result && result.team === 0 ? result.points : 0;
    const bot = result && result.team === 1 ? result.points : 0;
    setScore({ you, bot });
    setPhase('done');
    draw();
    if (!doneRef.current) {
      doneRef.current = true;
      onFinish({ chips: 0, summary: { key: 'curl.summary', vars: { you, bot } } });
    }
  }, [draw, onFinish, setPhase]);

  const beginThrow = useCallback(
    (vx: number, vy: number, team: 0 | 1) => {
      stonesRef.current = [
        ...stonesRef.current,
        { id: idRef.current++, team, x: HACK.x, y: HACK.y, vx, vy },
      ];
      throwRef.current += 1;
      setThrowIndex(throwRef.current);
      setSweeping(false);
      sweepingRef.current = false;
      sfx('swish');
      setPhase('sliding');
    },
    [setPhase],
  );

  // Physics loop: fixed 120 Hz timestep, rendered once per animation frame.
  useEffect(() => {
    if (phase !== 'sliding') return;
    const STEP_SEC = 1 / 120;
    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;
      let steps = 0;
      while (acc >= STEP_SEC && steps < 24) {
        stonesRef.current = stepStones(stonesRef.current, STEP_SEC, sweepingRef.current);
        acc -= STEP_SEC;
        steps++;
      }
      draw();

      if (allStopped(stonesRef.current)) {
        sfx('pop');
        if (throwRef.current >= STONES_PER_TEAM * 2) finishEnd();
        else {
          setPhase('aim');
          draw();
        }
        return;
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, draw, finishEnd, setPhase]);

  // Bot throws.
  useEffect(() => {
    if (phase !== 'aim' || throwRef.current >= STONES_PER_TEAM * 2) return;
    if (throwRef.current % 2 === 0) return;
    const timer = window.setTimeout(() => {
      const throwVelocity = botThrow(stonesRef.current);
      beginThrow(throwVelocity.vx, throwVelocity.vy, 1);
    }, 950);
    return () => window.clearTimeout(timer);
  }, [phase, throwIndex, beginThrow]);

  // Canvas backing store.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = CANVAS_W * dpr;
    canvas.height = CANVAS_H * dpr;
    draw();
  }, [draw]);

  const toWorld = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * SHEET.w,
      y: ((event.clientY - rect.top) / rect.height) * SHEET.h,
    };
  };

  const canThrow = phase === 'aim' && throwIndex % 2 === 0;

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canThrow) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    aimRef.current = toWorld(event);
    draw();
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!aimRef.current) return;
    aimRef.current = toWorld(event);
    draw();
  };

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const aim = aimRef.current;
    aimRef.current = null;
    if (!aim || !canThrow) {
      draw();
      return;
    }
    const velocity = launchVelocity(toWorld(event));
    if (Math.hypot(velocity.vx, velocity.vy) < 4) {
      draw();
      return;
    }
    beginThrow(velocity.vx, velocity.vy, 0);
  };

  const toggleSweep = (active: boolean) => {
    sweepingRef.current = active;
    setSweeping(active);
  };

  const myTurn = phase === 'aim' && throwIndex % 2 === 0;
  const finished = phase === 'done';

  return (
    <main className="main">
      <div className="game-shell">
        <GameBar
          title={t('game.curling.title')}
          status={`${t('curl.throw')} ${Math.min(throwIndex + (finished ? 0 : 1), STONES_PER_TEAM * 2)}/${STONES_PER_TEAM * 2}`}
          right={
            <>
              <span className="badge">
                {t('common.you')} {score.you} : {score.bot} {t('common.bot')}
              </span>
              <button className="btn sm" onClick={() => onFinish({ chips: 0, summary: { key: 'curl.summary', vars: { you: score.you, bot: score.bot } } })}>
                {t('common.menu')}
              </button>
            </>
          }
        />

        <div className="curl-wrap">
          <canvas
            ref={canvasRef}
            className="curl-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />

          {canThrow ? <div className="curl-hint">{t('curl.drag')}</div> : null}

          {phase === 'sliding' ? (
            <button
              className={`btn curl-sweep ${sweeping ? 'active' : ''}`}
              onPointerDown={() => toggleSweep(true)}
              onPointerUp={() => toggleSweep(false)}
              onPointerLeave={() => toggleSweep(false)}
            >
              {t('curl.sweep')}
            </button>
          ) : null}

          {finished ? (
            <div className="curl-final">
              <strong>
                {t('common.you')} {score.you} : {score.bot} {t('common.bot')}
              </strong>
              <span className="muted small">{t('curl.finished')}</span>
            </div>
          ) : null}
        </div>

        <div className="panel">
          <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
            <span className="row" style={{ gap: 6 }}>
              <span className="stone-dot you" /> {t('common.you')}
            </span>
            <span className="row" style={{ gap: 6 }}>
              <span className="stone-dot bot" /> {t('common.bot')}
            </span>
            <span className="spacer" />
            <span className="muted small">
              {myTurn ? t('common.yourTurn') : phase === 'sliding' ? t('curl.sliding') : ''}
            </span>
          </div>
          <p className="hint">{t('curl.hint')}</p>
        </div>
      </div>
    </main>
  );
}
