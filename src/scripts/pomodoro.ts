import {
  playActionSound,
  playCompleteSound,
  unlockAudio,
  type ActionSound,
  type SoundProfile,
} from './sound';

export type Phase = 'focus' | 'short' | 'long';

export interface PomodoroSettings {
  focus: number;
  short: number;
  long: number;
  sound: boolean;
  sfx: boolean;
  autoContinue: boolean;
  notify: boolean;
}

export interface DailyStats {
  date: string;
  completed: number;
  minutes: number;
}

export interface PomodoroState {
  phase: Phase;
  remainingMs: number;
  totalMs: number;
  running: boolean;
  completed: number;
  todayCompleted: number;
  todayMinutes: number;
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

const DEFAULTS: PomodoroSettings = {
  focus: 25,
  short: 5,
  long: 15,
  sound: true,
  sfx: true,
  autoContinue: false,
  notify: false,
};
const MIN_MINUTES = 1;
const MAX_MINUTES: Record<Phase, number> = { focus: 180, short: 120, long: 120 };

const DAILY_STATS_KEY = 'pomodoro:stats:daily';
const TASK_KEY = 'pomodoro:task:current';

export function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadDailyStats(): DailyStats {
  const date = todayKey();
  try {
    const raw = localStorage.getItem(DAILY_STATS_KEY);
    if (!raw) return { date, completed: 0, minutes: 0 };
    const parsed = JSON.parse(raw) as Partial<DailyStats>;
    if (parsed.date !== date) return { date, completed: 0, minutes: 0 };
    return {
      date,
      completed: Math.max(0, Math.floor(Number(parsed.completed) || 0)),
      minutes: Math.max(0, Math.floor(Number(parsed.minutes) || 0)),
    };
  } catch {
    return { date, completed: 0, minutes: 0 };
  }
}

function recordFocusDone(minutes: number): DailyStats {
  const cur = loadDailyStats();
  const next: DailyStats = {
    date: todayKey(),
    completed: cur.completed + 1,
    minutes: cur.minutes + Math.max(1, Math.round(minutes)),
  };
  try {
    localStorage.setItem(DAILY_STATS_KEY, JSON.stringify(next));
  } catch {
    // 隐私模式等无法写入时忽略
  }
  return next;
}

export function loadTaskText(): string {
  try {
    return localStorage.getItem(TASK_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveTaskText(text: string): void {
  try {
    localStorage.setItem(TASK_KEY, text.slice(0, 32));
  } catch {
    // ignore
  }
}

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
      sfx: data.sfx === undefined ? DEFAULTS.sfx : Boolean(data.sfx),
      autoContinue: data.autoContinue === undefined ? DEFAULTS.autoContinue : Boolean(data.autoContinue),
      notify: data.notify === undefined ? DEFAULTS.notify : Boolean(data.notify),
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

function sendBrowserNotification(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    new Notification(title, { body });
  } catch {
    // 不支持通知的浏览器忽略
  }
}

export class Pomodoro {
  private settings: PomodoroSettings;
  private readonly storageKey: string;
  private readonly soundProfile: SoundProfile;
  private phase: Phase = 'focus';
  private remainingMs = 0;
  private totalMs = 0;
  private running = false;
  private completed = 0;
  private dailyStats: DailyStats;
  private endAt = 0;
  private tickId: number | null = null;
  private readonly listeners = new Set<PomodoroListener>();

  constructor(storageKey: string, soundProfile: SoundProfile = 'riso') {
    this.storageKey = storageKey;
    this.soundProfile = soundProfile;
    this.settings = loadSettings(storageKey);
    this.dailyStats = loadDailyStats();
    this.completed = this.dailyStats.completed;
    this.totalMs = this.durationOf('focus');
    this.remainingMs = this.totalMs;
  }

  snapshot(): PomodoroState {
    // 跨午夜时刷新今日统计
    if (this.dailyStats.date !== todayKey()) {
      this.dailyStats = loadDailyStats();
    }
    return {
      phase: this.phase,
      remainingMs: this.remainingMs,
      totalMs: this.totalMs,
      running: this.running,
      completed: this.completed,
      todayCompleted: this.dailyStats.completed,
      todayMinutes: this.dailyStats.minutes,
    };
  }

  getSettings(): PomodoroSettings {
    return { ...this.settings };
  }

  getSoundProfile(): SoundProfile {
    return this.soundProfile;
  }

  previewSound(): void {
    unlockAudio();
    playCompleteSound(this.soundProfile, this.phase === 'focus' ? 'focusEnd' : 'breakEnd');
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
    unlockAudio();
    if (this.remainingMs <= 0) this.remainingMs = this.totalMs;
    this.running = true;
    this.endAt = Date.now() + this.remainingMs;
    this.stopTicker();
    this.tickId = window.setInterval(() => this.tick(), 200);
    this.feedback('start');
    this.emit('toggle');
  }

  pause(): void {
    if (!this.running) return;
    this.remainingMs = Math.max(0, this.endAt - Date.now());
    this.stopTicker();
    this.running = false;
    this.feedback('pause');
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
    this.feedback('reset');
    this.emit('reset');
  }

  skip(): void {
    this.stopTicker();
    this.running = false;
    this.advancePhase(false, false);
    this.feedback('skip');
    this.emit('skip');
  }

  setPhase(phase: Phase): void {
    this.stopTicker();
    this.running = false;
    this.phase = phase;
    this.totalMs = this.durationOf(phase);
    this.remainingMs = this.totalMs;
    this.feedback('switch');
    this.emit('phase');
  }

  updateSettings(patch: Partial<PomodoroSettings>, silent = false): void {
    const next: PomodoroSettings = { ...this.settings };
    if (patch.focus !== undefined) next.focus = clampMinutes(patch.focus, 'focus');
    if (patch.short !== undefined) next.short = clampMinutes(patch.short, 'short');
    if (patch.long !== undefined) next.long = clampMinutes(patch.long, 'long');
    if (patch.sound !== undefined) next.sound = Boolean(patch.sound);
    if (patch.sfx !== undefined) next.sfx = Boolean(patch.sfx);
    if (patch.autoContinue !== undefined) next.autoContinue = Boolean(patch.autoContinue);
    if (patch.notify !== undefined) next.notify = Boolean(patch.notify);
    this.settings = next;
    saveSettings(this.storageKey, next);
    // 尚未开始计时时，立即套用新时长
    if (!this.running && this.remainingMs === this.totalMs) {
      this.totalMs = this.durationOf(this.phase);
      this.remainingMs = this.totalMs;
    }
    if (!silent) this.feedback('step');
    this.emit('settings');
  }

  private feedback(action: ActionSound): void {
    if (this.settings.sound && this.settings.sfx) {
      playActionSound(this.soundProfile, action);
    }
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
      const finishedPhase = this.phase;
      this.advancePhase(true, true);
      if (this.settings.autoContinue) {
        this.running = true;
        this.endAt = Date.now() + this.remainingMs;
        this.tickId = window.setInterval(() => this.tick(), 200);
      }
      if (this.settings.notify) {
        const task = loadTaskText().trim();
        const heading = finishedPhase === 'focus' ? '专注时间到！' : '休息结束，准备开始下一轮';
        const body = task
          ? `${task} · 已进入${phaseLabel(this.phase)}`
          : `已切换到${phaseLabel(this.phase)}（${this.settings[this.phase]} 分钟）`;
        sendBrowserNotification(heading, body);
      }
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
        this.dailyStats = recordFocusDone(this.settings.focus);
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
      playCompleteSound(this.soundProfile, finished === 'focus' ? 'focusEnd' : 'breakEnd');
    }
  }
}
