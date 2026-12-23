import {
  Pomodoro,
  formatTime,
  loadTaskText,
  phaseLabel,
  saveTaskText,
  type Phase,
  type PomodoroEvent,
  type PomodoroState,
} from './pomodoro';
import type { SoundProfile } from './sound';

export interface MountOptions {
  soundProfile?: SoundProfile;
  onState?: (info: {
    state: PomodoroState;
    event: PomodoroEvent;
    progress: number;
    paused: boolean;
    formatted: string;
    task: string;
  }) => void;
}

function setText(el: Element | null, text: string): void {
  if (el) el.textContent = text;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/**
 * 手机 / 平板屏幕常亮（Wake Lock API），不支持的环境自动忽略
 */
function createWakeLockController() {
  let sentinel: WakeLockSentinelLike | null = null;
  let wantActive = false;

  const acquire = async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || sentinel || document.visibilityState !== 'visible') return;
    try {
      sentinel = await nav.wakeLock.request('screen');
    } catch {
      sentinel = null;
    }
  };

  const release = async () => {
    if (!sentinel) return;
    const old = sentinel;
    sentinel = null;
    try {
      await old.release();
    } catch {
      // ignore
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantActive) {
      void acquire();
    } else if (document.visibilityState !== 'visible') {
      void release();
    }
  });

  return {
    sync(running: boolean) {
      wantActive = running;
      if (running) void acquire();
      else void release();
    },
  };
}

/**
 * 把页面里带 data-pomodoro 的根节点接到计时核心上。
 * 约定：各版本 HTML 使用同一组 data-* 钩子，缺失的可选元素会自动跳过。
 */
export function mountPomodoro(
  root: HTMLElement,
  storageKey: string,
  options: MountOptions = {},
): Pomodoro {
  const timeEl = root.querySelector<HTMLElement>('[data-time]');
  const phaseEl = root.querySelector<HTMLElement>('[data-phase-label]');
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-toggle]');
  const toggleLabel = root.querySelector<HTMLElement>('[data-toggle-label]');
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]');
  const skipBtn = root.querySelector<HTMLButtonElement>('[data-skip]');
  const completedEl = root.querySelector<HTMLElement>('[data-completed]');
  const todayCountEls = Array.from(root.querySelectorAll<HTMLElement>('[data-today-count]'));
  const todayMinEls = Array.from(root.querySelectorAll<HTMLElement>('[data-today-minutes]'));
  const tomatoesEl = root.querySelector<HTMLElement>('[data-tomatoes]');
  const ring = root.querySelector<SVGCircleElement>('[data-ring]');
  const soundToggle = root.querySelector<HTMLInputElement>('[data-sound]');
  const sfxToggle = root.querySelector<HTMLInputElement>('[data-sfx]');
  const autoToggle = root.querySelector<HTMLInputElement>('[data-auto-continue]');
  const notifyToggle = root.querySelector<HTMLInputElement>('[data-notify]');
  const soundTestBtn = root.querySelector<HTMLButtonElement>('[data-sound-test]');
  const taskInput = root.querySelector<HTMLInputElement>('[data-task-input]');
  const taskDisplays = Array.from(root.querySelectorAll<HTMLElement>('[data-task-display]'));
  const phaseButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-phase]'));
  const stepButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-step-phase]'));
  const cycleDots = Array.from(root.querySelectorAll<HTMLElement>('[data-cycle-dot]'));
  const progressBlocks = Array.from(root.querySelectorAll<HTMLElement>('[data-block]'));
  const focusInput = root.querySelector<HTMLInputElement>('[data-input-focus]');
  const shortInput = root.querySelector<HTMLInputElement>('[data-input-short]');
  const longInput = root.querySelector<HTMLInputElement>('[data-input-long]');
  const stateTextEl = root.querySelector<HTMLElement>('[data-state-text]');
  const stateCodeEl = root.querySelector<HTMLElement>('[data-state-code]');
  const totalLabelEl = root.querySelector<HTMLElement>('[data-total-label]');
  const percentEl = root.querySelector<HTMLElement>('[data-percent]');
  const cycleCountEl = root.querySelector<HTMLElement>('[data-cycle-count]');
  const soundLabelEl = root.querySelector<HTMLElement>('[data-sound-label]');

  const pomodoro = new Pomodoro(storageKey, options.soundProfile ?? 'riso');
  const wakeLock = createWakeLockController();

  let currentTask = loadTaskText();
  if (taskInput) taskInput.value = currentTask;

  const syncTaskDisplays = (): void => {
    const label = currentTask.trim();
    taskDisplays.forEach((el) => {
      el.textContent = label || el.dataset.taskEmpty || '专注当下';
    });
  };
  syncTaskDisplays();

  const syncInputs = (): void => {
    const s = pomodoro.getSettings();
    if (focusInput) focusInput.value = String(s.focus);
    if (shortInput) shortInput.value = String(s.short);
    if (longInput) longInput.value = String(s.long);
    if (soundToggle) soundToggle.checked = s.sound;
    if (sfxToggle) sfxToggle.checked = s.sfx;
    if (autoToggle) autoToggle.checked = s.autoContinue;
    if (notifyToggle) notifyToggle.checked = s.notify;
    if (soundLabelEl) soundLabelEl.textContent = s.sound ? 'ON' : 'OFF';
  };
  syncInputs();

  let circumference = 0;
  if (ring) {
    circumference = ring.getTotalLength();
    ring.style.strokeDasharray = String(circumference);
    ring.style.strokeDashoffset = '0';
  }

  let lastCompleted = -1;
  let lastTitle = '';
  let flashTimer: number | null = null;
  let flashCount = 0;
  const baseTitle = document.title;

  const stopFlash = (): void => {
    if (flashTimer !== null) {
      window.clearInterval(flashTimer);
      flashTimer = null;
    }
    flashCount = 0;
  };

  const startFlash = (nextPhase: Phase): void => {
    stopFlash();
    flashTimer = window.setInterval(() => {
      flashCount += 1;
      if (flashCount > 12) {
        stopFlash();
        document.title = baseTitle;
        return;
      }
      document.title = flashCount % 2 === 1
        ? `⏰ 时间到 · 进入${phaseLabel(nextPhase)}`
        : baseTitle;
    }, 850);
  };

  const render = (state: PomodoroState, event: PomodoroEvent): void => {
    const formatted = formatTime(state.remainingMs);
    setText(timeEl, formatted);
    setText(phaseEl, phaseLabel(state.phase));
    setText(toggleLabel, state.running ? '暂停' : '开始');
    setText(completedEl, String(state.completed));
    setText(totalLabelEl, formatTime(state.totalMs));
    todayCountEls.forEach((el) => { el.textContent = String(state.todayCompleted); });
    todayMinEls.forEach((el) => { el.textContent = String(state.todayMinutes); });

    const progress =
      state.totalMs > 0
        ? Math.min(1, Math.max(0, 1 - state.remainingMs / state.totalMs))
        : 0;
    const paused = !state.running && state.remainingMs < state.totalMs;

    if (ring) {
      ring.style.strokeDashoffset = String(circumference * progress);
    }
    root.style.setProperty('--progress', progress.toFixed(4));
    root.style.setProperty('--remaining', (1 - progress).toFixed(4));
    root.dataset.running = state.running ? 'true' : 'false';
    root.dataset.paused = paused ? 'true' : 'false';
    root.dataset.phase = state.phase;
    root.dataset.completed = String(state.completed);

    wakeLock.sync(state.running);

    if (stateTextEl) {
      stateTextEl.textContent = state.running ? '进行中' : paused ? '已暂停' : '准备就绪';
    }
    if (stateCodeEl) {
      stateCodeEl.textContent = state.running ? 'RUN' : paused ? 'HOLD' : 'READY';
    }
    if (percentEl) {
      percentEl.textContent = `${Math.round(progress * 100)}%`;
    }

    const cycleDone =
      state.phase === 'long' && state.completed > 0 && state.completed % 4 === 0
        ? 4
        : state.completed % 4;
    if (cycleCountEl) {
      cycleCountEl.textContent = `${cycleDone}/4`;
    }
    cycleDots.forEach((dot, idx) => {
      dot.classList.toggle('is-lit', idx < cycleDone);
      dot.classList.toggle('is-current', idx === cycleDone && state.phase === 'focus' && state.running);
    });

    if (progressBlocks.length > 0) {
      const litCount = Math.round((1 - progress) * progressBlocks.length);
      progressBlocks.forEach((block, idx) => {
        block.classList.toggle('is-filled', idx < litCount);
      });
    }

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', state.running ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', state.running ? '暂停计时' : '开始计时');
    }

    phaseButtons.forEach((btn) => {
      const active = btn.dataset.phase === state.phase;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (tomatoesEl && state.completed !== lastCompleted) {
      lastCompleted = state.completed;
      tomatoesEl.replaceChildren();
      const count = Math.min(state.completed, 12);
      for (let i = 0; i < count; i += 1) {
        const item = document.createElement('span');
        item.className = 'tomato';
        item.textContent = '🍅';
        item.setAttribute('aria-hidden', 'true');
        tomatoesEl.appendChild(item);
      }
      tomatoesEl.dataset.empty = state.completed === 0 ? 'true' : 'false';
    }

    if (event === 'complete') {
      startFlash(state.phase);
    } else if (state.running) {
      stopFlash();
      const nextTitle = `${formatted} · ${phaseLabel(state.phase)} · 番茄时钟`;
      if (nextTitle !== lastTitle) {
        document.title = nextTitle;
        lastTitle = nextTitle;
      }
    } else if (event !== 'init' && flashTimer === null) {
      if (baseTitle !== lastTitle) {
        document.title = baseTitle;
        lastTitle = baseTitle;
      }
    }

    if (options.onState) {
      options.onState({ state, event, progress, paused, formatted, task: currentTask });
    }
  };

  pomodoro.subscribe((state, event) => render(state, event));

  toggleBtn?.addEventListener('click', () => pomodoro.toggle());
  resetBtn?.addEventListener('click', () => pomodoro.reset());
  skipBtn?.addEventListener('click', () => pomodoro.skip());
  soundTestBtn?.addEventListener('click', () => pomodoro.previewSound());

  phaseButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const phase = btn.dataset.phase;
      if (phase === 'focus' || phase === 'short' || phase === 'long') {
        pomodoro.setPhase(phase as Phase);
      }
    });
  });

  const applyMinutes = (phase: Phase, value: number): void => {
    if (Number.isFinite(value) && value >= 1) {
      if (phase === 'focus') pomodoro.updateSettings({ focus: value });
      else if (phase === 'short') pomodoro.updateSettings({ short: value });
      else pomodoro.updateSettings({ long: value });
    }
    syncInputs();
  };

  const bindMinutes = (
    input: HTMLInputElement | null,
    phase: Phase,
  ): void => {
    if (!input) return;
    input.addEventListener('change', () => {
      applyMinutes(phase, Number(input.value));
    });
  };

  bindMinutes(focusInput, 'focus');
  bindMinutes(shortInput, 'short');
  bindMinutes(longInput, 'long');

  stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const phase = btn.dataset.stepPhase;
      const delta = Number(btn.dataset.stepDelta ?? '0');
      if (
        (phase === 'focus' || phase === 'short' || phase === 'long') &&
        Number.isFinite(delta) &&
        delta !== 0
      ) {
        const current = pomodoro.getSettings()[phase];
        applyMinutes(phase, current + delta);
      }
    });
  });

  soundToggle?.addEventListener('change', () => {
    pomodoro.updateSettings({ sound: soundToggle.checked });
    if (soundLabelEl) soundLabelEl.textContent = soundToggle.checked ? 'ON' : 'OFF';
  });

  sfxToggle?.addEventListener('change', () => {
    pomodoro.updateSettings({ sfx: sfxToggle.checked });
  });

  autoToggle?.addEventListener('change', () => {
    pomodoro.updateSettings({ autoContinue: autoToggle.checked });
  });

  notifyToggle?.addEventListener('change', () => {
    const want = notifyToggle.checked;
    if (want && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission().then((perm) => {
        const ok = perm === 'granted';
        notifyToggle.checked = ok;
        pomodoro.updateSettings({ notify: ok }, true);
      });
      return;
    }
    const ok = want && typeof Notification !== 'undefined' && Notification.permission === 'granted';
    notifyToggle.checked = ok;
    pomodoro.updateSettings({ notify: ok });
  });

  taskInput?.addEventListener('input', () => {
    currentTask = taskInput.value;
    saveTaskText(currentTask);
    syncTaskDisplays();
  });

  window.addEventListener('focus', () => stopFlash());

  document.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || event.repeat) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'A'].includes(target.tagName)
    ) {
      return;
    }
    event.preventDefault();
    pomodoro.toggle();
  });

  return pomodoro;
}
