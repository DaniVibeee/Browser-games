/**
 * Tiny WebAudio synth for game feedback. No audio files — every sound is a
 * short envelope on an OscillatorNode or filtered noise, so nothing to preload.
 * The AudioContext is only created after a real user gesture.
 */

export type Sfx =
  | 'click'
  | 'deal'
  | 'flip'
  | 'chip'
  | 'dice'
  | 'line'
  | 'lock'
  | 'rotate'
  | 'drop'
  | 'win'
  | 'lose'
  | 'pop'
  | 'splash'
  | 'reel'
  | 'tick'
  | 'hop'
  | 'swish'
  | 'ball';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.6;
let unlocked = false;

export function configureSound(next: { enabled: boolean; volume: number }) {
  enabled = next.enabled;
  volume = next.volume;
  if (master && ctx) master.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
}

/** Call from the first pointer/key event so browsers allow playback. */
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = enabled ? volume : 0;
    master.connect(ctx.destination);
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

function ready(): AudioContext | null {
  if (!enabled || volume <= 0) return null;
  if (!ctx) unlockAudio();
  if (!ctx || !master) return null;
  if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
  return ctx;
}

function tone(
  audio: AudioContext,
  freq: number,
  duration: number,
  opts: { type?: OscillatorType; gain?: number; delay?: number; slideTo?: number } = {},
) {
  const start = audio.currentTime + (opts.delay ?? 0);
  const osc = audio.createOscillator();
  const env = audio.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, start);
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.slideTo), start + duration);
  const peak = opts.gain ?? 0.08;
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(peak, start + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(env);
  env.connect(master as GainNode);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noise(
  audio: AudioContext,
  duration: number,
  opts: { gain?: number; delay?: number; freq?: number; q?: number; type?: BiquadFilterType } = {},
) {
  const start = audio.currentTime + (opts.delay ?? 0);
  const length = Math.max(1, Math.floor(audio.sampleRate * duration));
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = opts.type ?? 'bandpass';
  filter.frequency.value = opts.freq ?? 1800;
  filter.Q.value = opts.q ?? 0.8;
  const env = audio.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(opts.gain ?? 0.06, start + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter);
  filter.connect(env);
  env.connect(master as GainNode);
  source.start(start);
  source.stop(start + duration + 0.02);
}

const PLAYERS: Record<Sfx, () => void> = {
  click: () => {
    const a = ready();
    if (!a) return;
    tone(a, 620, 0.04, { type: 'triangle', gain: 0.05 });
  },
  deal: () => {
    const a = ready();
    if (!a) return;
    noise(a, 0.07, { gain: 0.07, freq: 2400, q: 0.6 });
    tone(a, 180, 0.05, { gain: 0.035, type: 'sine' });
  },
  flip: () => {
    const a = ready();
    if (!a) return;
    noise(a, 0.05, { gain: 0.05, freq: 3200, q: 1 });
    tone(a, 880, 0.05, { type: 'triangle', gain: 0.035, delay: 0.02 });
  },
  chip: () => {
    const a = ready();
    if (!a) return;
    tone(a, 1250, 0.05, { type: 'square', gain: 0.028 });
    tone(a, 1620, 0.06, { type: 'square', gain: 0.022, delay: 0.035 });
  },
  dice: () => {
    const a = ready();
    if (!a) return;
    [0, 0.07, 0.13, 0.2].forEach((d, i) => noise(a, 0.04, { gain: 0.06, freq: 1500 + i * 500, delay: d }));
  },
  line: () => {
    const a = ready();
    if (!a) return;
    [520, 660, 820, 1040].forEach((f, i) => tone(a, f, 0.12, { type: 'triangle', gain: 0.07, delay: i * 0.055 }));
  },
  lock: () => {
    const a = ready();
    if (!a) return;
    tone(a, 130, 0.08, { slideTo: 70, gain: 0.07, type: 'sine' });
  },
  rotate: () => {
    const a = ready();
    if (!a) return;
    tone(a, 380, 0.045, { type: 'triangle', gain: 0.04, slideTo: 460 });
  },
  drop: () => {
    const a = ready();
    if (!a) return;
    tone(a, 260, 0.09, { slideTo: 80, gain: 0.07, type: 'sine' });
  },
  win: () => {
    const a = ready();
    if (!a) return;
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(a, f, 0.28, { type: 'triangle', gain: 0.075, delay: i * 0.09 }),
    );
    tone(a, 1568, 0.4, { gain: 0.04, delay: 0.36 });
  },
  lose: () => {
    const a = ready();
    if (!a) return;
    tone(a, 392, 0.18, { type: 'triangle', gain: 0.055 });
    tone(a, 294, 0.26, { type: 'triangle', gain: 0.055, delay: 0.12 });
  },
  pop: () => {
    const a = ready();
    if (!a) return;
    tone(a, 520, 0.07, { gain: 0.06, slideTo: 780, type: 'sine' });
  },
  splash: () => {
    const a = ready();
    if (!a) return;
    noise(a, 0.16, { gain: 0.07, freq: 900, q: 0.4, type: 'lowpass' });
    tone(a, 220, 0.12, { gain: 0.03, slideTo: 140 });
  },
  reel: () => {
    const a = ready();
    if (!a) return;
    tone(a, 900, 0.03, { type: 'square', gain: 0.03 });
  },
  tick: () => {
    const a = ready();
    if (!a) return;
    tone(a, 1400, 0.02, { type: 'square', gain: 0.022 });
  },
  hop: () => {
    const a = ready();
    if (!a) return;
    tone(a, 420, 0.05, { gain: 0.04, slideTo: 560, type: 'triangle' });
  },
  swish: () => {
    const a = ready();
    if (!a) return;
    noise(a, 0.12, { gain: 0.05, freq: 1200, q: 0.5 });
  },
  ball: () => {
    const a = ready();
    if (!a) return;
    for (let i = 0; i < 5; i++) {
      noise(a, 0.03, { gain: 0.05 - i * 0.007, freq: 2100 + i * 180, delay: i * 0.16 });
    }
  },
};

export function sfx(name: Sfx) {
  try {
    PLAYERS[name]();
  } catch {
    /* audio must never break gameplay */
  }
}
