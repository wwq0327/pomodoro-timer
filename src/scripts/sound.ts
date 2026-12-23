/**
 * 九款番茄钟专属 Web Audio 合成音效引擎（零外部音频文件，离线可用）
 * - 每个主题都有专属「到点铃声」与轻克制的「按键/切换微音效」
 * - 首次用户点击时自动 unlock AudioContext，兼容 iOS Safari
 */

export type SoundProfile =
  | 'riso'
  | 'flap'
  | 'pocket'
  | 'tape'
  | 'polaroid'
  | 'nixie'
  | 'vending'
  | 'ticket'
  | 'vinyl';

export type ActionSound = 'start' | 'pause' | 'switch' | 'step' | 'reset' | 'skip';

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioCtor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function unlockAudio(): void {
  getCtx();
}

function playTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    freqEnd?: number;
    type?: OscillatorType;
    start?: number;
    dur: number;
    vol?: number;
    attack?: number;
  },
): void {
  const t0 = ctx.currentTime + (opts.start ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, t0);
  if (opts.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + opts.dur);
  }
  const vol = opts.vol ?? 0.14;
  const attack = Math.min(opts.attack ?? 0.012, opts.dur * 0.4);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.02);
}

function playNoise(
  ctx: AudioContext,
  opts: {
    start?: number;
    dur: number;
    vol?: number;
    filterFreq?: number;
    q?: number;
    type?: BiquadFilterType;
  },
): void {
  const t0 = ctx.currentTime + (opts.start ?? 0);
  const length = Math.max(1, Math.floor(ctx.sampleRate * opts.dur));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = opts.type ?? 'bandpass';
  filter.frequency.setValueAtTime(opts.filterFreq ?? 1800, t0);
  filter.Q.setValueAtTime(opts.q ?? 1.8, t0);

  const gain = ctx.createGain();
  const vol = opts.vol ?? 0.1;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(t0);
  src.stop(t0 + opts.dur + 0.02);
}

export function playActionSound(profile: SoundProfile, action: ActionSound): void {
  const ctx = getCtx();
  if (!ctx) return;

  const pitchBump =
    action === 'start' ? 1.18 : action === 'pause' ? 0.84 : action === 'reset' ? 0.72 : action === 'skip' ? 1.32 : 1;

  switch (profile) {
    case 'riso':
      playTone(ctx, { freq: 520 * pitchBump, freqEnd: 680 * pitchBump, type: 'triangle', dur: 0.055, vol: 0.07 });
      break;
    case 'flap':
      playNoise(ctx, { dur: 0.032, vol: 0.08, filterFreq: 1900, q: 2.2 });
      playTone(ctx, { freq: 240 * pitchBump, freqEnd: 110, type: 'triangle', dur: 0.038, vol: 0.055 });
      break;
    case 'pocket':
      playTone(ctx, { freq: 660 * pitchBump, type: 'square', dur: 0.042, vol: 0.035 });
      if (action === 'start') {
        playTone(ctx, { freq: 880, type: 'square', start: 0.045, dur: 0.045, vol: 0.032 });
      }
      break;
    case 'tape':
      playNoise(ctx, { dur: 0.048, vol: 0.09, filterFreq: 1200, q: 2.6 });
      playTone(ctx, { freq: 185 * pitchBump, freqEnd: 85, type: 'sawtooth', dur: 0.04, vol: 0.032 });
      break;
    case 'polaroid':
      playNoise(ctx, { dur: 0.028, vol: 0.08, filterFreq: 3200, q: 1.5, type: 'highpass' });
      playTone(ctx, { freq: 420 * pitchBump, type: 'sine', dur: 0.04, vol: 0.045 });
      break;
    case 'nixie':
      playTone(ctx, { freq: 920 * pitchBump, type: 'sine', dur: 0.036, vol: 0.045 });
      break;
    case 'vending':
      playTone(ctx, { freq: 740 * pitchBump, freqEnd: 990 * pitchBump, type: 'sine', dur: 0.05, vol: 0.065 });
      break;
    case 'ticket':
      playNoise(ctx, { dur: 0.04, vol: 0.06, filterFreq: 3600, q: 1.4, type: 'bandpass' });
      playTone(ctx, { freq: 380 * pitchBump, type: 'triangle', dur: 0.03, vol: 0.03 });
      break;
    case 'vinyl':
      playNoise(ctx, { dur: 0.035, vol: 0.045, filterFreq: 850, q: 1.2, type: 'lowpass' });
      playTone(ctx, { freq: 330 * pitchBump, type: 'sine', dur: 0.06, vol: 0.045 });
      break;
  }
}

export function playCompleteSound(
  profile: SoundProfile,
  kind: 'focusEnd' | 'breakEnd',
): void {
  const ctx = getCtx();
  if (!ctx) return;

  const isFocus = kind === 'focusEnd';

  switch (profile) {
    case 'riso': {
      // 清脆厨房定时器双「叮——」
      const base = isFocus ? 1318.5 : 987.77;
      playTone(ctx, { freq: base, type: 'sine', dur: 0.85, vol: 0.16, attack: 0.006 });
      playTone(ctx, { freq: base * 2.02, type: 'sine', dur: 0.45, vol: 0.06, attack: 0.005 });
      playTone(ctx, { freq: base * 1.25, type: 'sine', start: 0.24, dur: 0.9, vol: 0.14, attack: 0.006 });
      break;
    }
    case 'flap': {
      // 机械翻页钟连响 + 柔和金属余韵
      playNoise(ctx, { start: 0, dur: 0.04, vol: 0.12, filterFreq: 1800 });
      playNoise(ctx, { start: 0.1, dur: 0.04, vol: 0.1, filterFreq: 1950 });
      const notes = isFocus ? [523.25, 659.25, 783.99] : [659.25, 523.25];
      notes.forEach((f, i) => {
        playTone(ctx, { freq: f, type: 'triangle', start: 0.18 + i * 0.22, dur: 0.65, vol: 0.14 });
      });
      break;
    }
    case 'pocket': {
      // 8-bit 过关上行旋律
      const notes = isFocus
        ? [523.25, 659.25, 783.99, 1046.5]
        : [783.99, 659.25, 523.25];
      notes.forEach((f, i) => {
        playTone(ctx, {
          freq: f,
          type: 'square',
          start: i * 0.11,
          dur: i === notes.length - 1 ? 0.34 : 0.1,
          vol: 0.065,
          attack: 0.004,
        });
      });
      break;
    }
    case 'tape': {
      // 卡带弹起「咔哒」+ 温暖磁带双和弦
      playNoise(ctx, { start: 0, dur: 0.055, vol: 0.14, filterFreq: 1100, q: 2.4 });
      playTone(ctx, { freq: 140, freqEnd: 62, type: 'triangle', start: 0, dur: 0.07, vol: 0.12 });
      const chord = isFocus ? [392, 493.88, 587.33] : [329.63, 440];
      chord.forEach((f, i) => {
        playTone(ctx, { freq: f, type: 'triangle', start: 0.18 + i * 0.09, dur: 0.9, vol: 0.1 });
      });
      break;
    }
    case 'polaroid': {
      // 快门「咔嚓」+ 吐纸轻刷声 + 清亮提示
      playNoise(ctx, { start: 0, dur: 0.04, vol: 0.16, filterFreq: 3400, q: 1.4, type: 'highpass' });
      playNoise(ctx, { start: 0.12, dur: 0.32, vol: 0.07, filterFreq: 2100, q: 1.2 });
      playTone(ctx, { freq: isFocus ? 880 : 659.25, type: 'sine', start: 0.45, dur: 0.65, vol: 0.12 });
      break;
    }
    case 'nixie': {
      // 航天指令确认双短哔（Quindar 风格）
      const f1 = isFocus ? 1480 : 1180;
      playTone(ctx, { freq: f1, type: 'sine', start: 0, dur: 0.14, vol: 0.11, attack: 0.005 });
      playTone(ctx, { freq: f1, type: 'sine', start: 0.22, dur: 0.14, vol: 0.11, attack: 0.005 });
      playTone(ctx, { freq: isFocus ? 2093 : 880, type: 'sine', start: 0.46, dur: 0.32, vol: 0.09, attack: 0.005 });
      break;
    }
    case 'vending': {
      // 投币清响 + 易拉罐滚落「咚哐」
      playTone(ctx, { freq: 1174.66, type: 'sine', start: 0, dur: 0.16, vol: 0.11 });
      playTone(ctx, { freq: 1567.98, type: 'sine', start: 0.11, dur: 0.22, vol: 0.1 });
      playTone(ctx, { freq: 155, freqEnd: 78, type: 'triangle', start: 0.32, dur: 0.12, vol: 0.16 });
      playNoise(ctx, { start: 0.32, dur: 0.09, vol: 0.09, filterFreq: 900 });
      playTone(ctx, { freq: 130, freqEnd: 72, type: 'triangle', start: 0.48, dur: 0.09, vol: 0.1 });
      break;
    }
    case 'ticket': {
      // 热敏走纸「滋滋」+ 盖章「咚」
      playNoise(ctx, { start: 0, dur: 0.28, vol: 0.075, filterFreq: 3800, q: 1.5 });
      playTone(ctx, { freq: 210, freqEnd: 92, type: 'triangle', start: 0.36, dur: 0.09, vol: 0.16 });
      playTone(ctx, { freq: isFocus ? 784 : 587.33, type: 'sine', start: 0.5, dur: 0.55, vol: 0.12 });
      break;
    }
    case 'vinyl': {
      // 唱针轻抬 + 温暖大七和弦余音
      playNoise(ctx, { start: 0, dur: 0.05, vol: 0.055, filterFreq: 950, type: 'lowpass' });
      const chord = isFocus
        ? [261.63, 329.63, 392.0, 493.88]
        : [220.0, 277.18, 329.63];
      chord.forEach((f, i) => {
        playTone(ctx, { freq: f, type: 'sine', start: 0.08 + i * 0.06, dur: 1.35, vol: 0.085, attack: 0.04 });
      });
      break;
    }
  }
}
