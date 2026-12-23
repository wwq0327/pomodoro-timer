import {
  Pomodoro,
  formatTime,
  phaseLabel,
  type Phase,
  type PomodoroState,
} from './pomodoro';

function setText(el: Element | null, text: string): void {
  if (el) el.textContent = text;
}

/**
 * 把页面里带 data-pomodoro 的根节点接到计时核心上。
 * 约定：各版本 HTML 使用同一组 data-* 钩子，缺失的可选元素会自动跳过。
 */
export function mountPomodoro(root: HTMLElement, storageKey: string): void {
  const timeEl = root.querySelector<HTMLElement>('[data-time]');
  const phaseEl = root.querySelector<HTMLElement>('[data-phase-label]');
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-toggle]');
  const toggleLabel = root.querySelector<HTMLElement>('[data-toggle-label]');
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]');
  const skipBtn = root.querySelector<HTMLButtonElement>('[data-skip]');
  const completedEl = root.querySelector<HTMLElement>('[data-completed]');
  const tomatoesEl = root.querySelector<HTMLElement>('[data-tomatoes]');
  const ring = root.querySelector<SVGCircleElement>('[data-ring]');
  const soundToggle = root.querySelector<HTMLInputElement>('[data-sound]');
  const phaseButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-phase]'));
  const focusInput = root.querySelector<HTMLInputElement>('[data-input-focus]');
  const shortInput = root.querySelector<HTMLInputElement>('[data-input-short]');
  const longInput = root.querySelector<HTMLInputElement>('[data-input-long]');
  const stateTextEl = root.querySelector<HTMLElement>('[data-state-text]');
  const stateCodeEl = root.querySelector<HTMLElement>('[data-state-code]');
  const totalLabelEl = root.querySelector<HTMLElement>('[data-total-label]');
  const percentEl = root.querySelector<HTMLElement>('[data-percent]');

  const pomodoro = new Pomodoro(storageKey);
  const initial = pomodoro.getSettings();

  if (focusInput) focusInput.value = String(initial.focus);
  if (shortInput) shortInput.value = String(initial.short);
  if (longInput) longInput.value = String(initial.long);
  if (soundToggle) soundToggle.checked = initial.sound;

  // 进度环初始为满环，随倒计时逐渐缩短
  let circumference = 0;
  if (ring) {
    circumference = ring.getTotalLength();
    ring.style.strokeDasharray = String(circumference);
    ring.style.strokeDashoffset = '0';
  }

  let lastCompleted = -1;
  let lastTitle = '';
  const baseTitle = document.title;

  const render = (state: PomodoroState): void => {
    setText(timeEl, formatTime(state.remainingMs));
    setText(phaseEl, phaseLabel(state.phase));
    setText(toggleLabel, state.running ? '暂停' : '开始');
    setText(completedEl, String(state.completed));
    setText(totalLabelEl, formatTime(state.totalMs));

    const progress =
      state.totalMs > 0
        ? Math.min(1, Math.max(0, 1 - state.remainingMs / state.totalMs))
        : 0;

    if (ring) {
      ring.style.strokeDashoffset = String(circumference * progress);
    }
    root.style.setProperty('--progress', progress.toFixed(4));
    root.style.setProperty('--remaining', (1 - progress).toFixed(4));
    root.dataset.running = state.running ? 'true' : 'false';
    root.dataset.phase = state.phase;

    const paused = !state.running && state.remainingMs < state.totalMs;
    if (stateTextEl) {
      stateTextEl.textContent = state.running ? '进行中' : paused ? '已暂停' : '准备就绪';
    }
    if (stateCodeEl) {
      stateCodeEl.textContent = state.running ? 'RUN' : paused ? 'HOLD' : 'READY';
    }
    if (percentEl) {
      percentEl.textContent = `${Math.round(progress * 100)}%`;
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

    const nextTitle = state.running
      ? `${formatTime(state.remainingMs)} · ${phaseLabel(state.phase)} · 番茄时钟`
      : baseTitle;
    if (nextTitle !== lastTitle) {
      document.title = nextTitle;
      lastTitle = nextTitle;
    }
  };

  pomodoro.subscribe((state) => render(state));

  toggleBtn?.addEventListener('click', () => pomodoro.toggle());
  resetBtn?.addEventListener('click', () => pomodoro.reset());
  skipBtn?.addEventListener('click', () => pomodoro.skip());

  phaseButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const phase = btn.dataset.phase;
      if (phase === 'focus' || phase === 'short' || phase === 'long') {
        pomodoro.setPhase(phase as Phase);
      }
    });
  });

  const bindMinutes = (
    input: HTMLInputElement | null,
    phase: 'focus' | 'short' | 'long',
  ): void => {
    if (!input) return;
    input.addEventListener('change', () => {
      const value = Number(input.value);
      if (Number.isFinite(value) && value >= 1) {
        if (phase === 'focus') pomodoro.updateSettings({ focus: value });
        else if (phase === 'short') pomodoro.updateSettings({ short: value });
        else pomodoro.updateSettings({ long: value });
      }
      input.value = String(pomodoro.getSettings()[phase]);
    });
  };

  bindMinutes(focusInput, 'focus');
  bindMinutes(shortInput, 'short');
  bindMinutes(longInput, 'long');

  soundToggle?.addEventListener('change', () => {
    pomodoro.updateSettings({ sound: soundToggle.checked });
  });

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
}