export type Phase = 'focus' | 'short' | 'long';

export interface PomodoroSettings {
  focus: number;
  short: number;
  long: number;
  sound: boolean;
}

export interface PomodoroState {
  phase: Phase;
  remainingMs: number;
  totalMs: number;
  running: boolean;
  completed: number;
}

export type PomodoroEvent =
  | 'init'
  | 'tick'
  | 'toggle'
  | 'reset'
  | 'skip'
  | 'phase'
  | 'settings'
  | 'complete';

export type PomodoroListener = (state: PomodoroState, event: PomodoroEvent) => void;

const PHASE_LABEL: Record<Phase, string> = {
  focus: '专注',
  short: '短休息',
  long: '长休息',
};

const DEFAULTS: PomodoroSettings = { focus: 25, short: 5, long: 15, sound: true };
const MIN_MINUTES = 1;
const MAX_MINUTES: Record<Phase, number> = { focus: 180, short: 120, long: 120 };

export function phaseLabel(phase: Phase): string {
  return PHASE_LABEL[phase];
}

export function clampMinutes(value: number, phase: Phase): number {
  if (!Number.isFinite(value)) return DEFAULTS[phase];
  return Math.min(MAX_MINUTES[phase], Math.max(MIN_MINUTES, Math.round(value)));
}

export function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function loadSettings(storageKey: string): PomodoroSettings {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULTS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULTS };
    const data = parsed as Record<string, unknown>;
    return {
      focus: clampMinutes(Number(data.focus ?? DEFAULTS.focus), 'focus'),
      short: clampMinutes(Number(data.short ?? DEFAULTS.short), 'short'),
      long: clampMinutes(Number(data.long ?? DEFAULTS.long), 'long'),
      sound: data.sound === undefined ? DEFAULTS.sound : Boolean(data.sound),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(storageKey: string, settings: PomodoroSettings): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // 隐私模式等无法写入时忽略
  }
}

function playChime(kind: 'focusEnd' | 'breakEnd'): void {
  try {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const now = ctx.currentTime;
    const notes = kind === 'focusEnd' ? [659.25, 783.99, 1046.5] : [783.99, 659.25];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + index * 0.22;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.75);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 2200);
  } catch {
    // 环境不支持音频时静默失败
  }
}

export class Pomodoro {
  private settings: PomodoroSettings;
  private readonly storageKey: string;
  private phase: Phase = 'focus';
  private remainingMs = 0;
  private totalMs = 0;
  private running = false;
  private completed = 0;
  private endAt = 0;
  private tickId: number | null = null;
  private readonly listeners = new Set<PomodoroListener>();

  constructor(storageKey: string) {
    this.storageKey = storageKey;
    this.settings = loadSettings(storageKey);
    this.totalMs = this.durationOf('focus');
    this.remainingMs = this.totalMs;
  }

  snapshot(): PomodoroState {
    return {
      phase: this.phase,
      remainingMs: this.remainingMs,
      totalMs: this.totalMs,
      running: this.running,
      completed: this.completed,
    };
  }

  getSettings(): PomodoroSettings {
    return { ...this.settings };
  }

  subscribe(listener: PomodoroListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot(), 'init');
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.running) return;
    if (this.remainingMs <= 0) this.remainingMs = this.totalMs;
    this.running = true;
    this.endAt = Date.now() + this.remainingMs;
    this.stopTicker();
    this.tickId = window.setInterval(() => this.tick(), 200);
    this.emit('toggle');
  }

  pause(): void {
    if (!this.running) return;
    this.remainingMs = Math.max(0, this.endAt - Date.now());
    this.stopTicker();
    this.running = false;
    this.emit('toggle');
  }

  toggle(): void {
    if (this.running) this.pause();
    else this.start();
  }

  reset(): void {
    this.stopTicker();
    this.running = false;
    this.totalMs = this.durationOf(this.phase);
    this.remainingMs = this.totalMs;
    this.emit('reset');
  }

  skip(): void {
    this.stopTicker();
    this.running = false;
    this.advancePhase(false, false);
    this.emit('skip');
  }

  setPhase(phase: Phase): void {
    this.stopTicker();
    this.running = false;
    this.phase = phase;
    this.totalMs = this.durationOf(phase);
    this.remainingMs = this.totalMs;
    this.emit('phase');
  }

  updateSettings(patch: Partial<PomodoroSettings>): void {
    const next: PomodoroSettings = { ...this.settings };
    if (patch.focus !== undefined) next.focus = clampMinutes(patch.focus, 'focus');
    if (patch.short !== undefined) next.short = clampMinutes(patch.short, 'short');
    if (patch.long !== undefined) next.long = clampMinutes(patch.long, 'long');
    if (patch.sound !== undefined) next.sound = Boolean(patch.sound);
    this.settings = next;
    saveSettings(this.storageKey, next);
    // 尚未开始计时时，立即套用新时长
    if (!this.running && this.remainingMs === this.totalMs) {
      this.totalMs = this.durationOf(this.phase);
      this.remainingMs = this.totalMs;
    }
    this.emit('settings');
  }

  private durationOf(phase: Phase): number {
    return this.settings[phase] * 60 * 1000;
  }

  private stopTicker(): void {
    if (this.tickId !== null) {
      window.clearInterval(this.tickId);
      this.tickId = null;
    }
  }

  private emit(event: PomodoroEvent): void {
    const state = this.snapshot();
    this.listeners.forEach((listener) => listener(state, event));
  }

  private tick(): void {
    const left = this.endAt - Date.now();
    if (left <= 0) {
      this.remainingMs = 0;
      this.stopTicker();
      this.running = false;
      this.advancePhase(true, true);
      this.emit('complete');
      return;
    }
    this.remainingMs = left;
    this.emit('tick');
  }

  private advancePhase(countFocus: boolean, notify: boolean): void {
    const finished = this.phase;
    if (finished === 'focus') {
      if (countFocus) {
        this.completed += 1;
        this.phase = this.completed % 4 === 0 ? 'long' : 'short';
      } else {
        this.phase = 'short';
      }
    } else {
      this.phase = 'focus';
    }
    this.totalMs = this.durationOf(this.phase);
    this.remainingMs = this.totalMs;
    if (notify && this.settings.sound) {
      playChime(finished === 'focus' ? 'focusEnd' : 'breakEnd');
    }
  }
}