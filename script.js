(function () {
  'use strict';

  /* Storage keys */
  const STORAGE_KEYS = {
    tasks: 'cadence_tasks_v1',
    initialized: 'cadence_initialized_v1',
    theme: 'cadence_theme',
    pastel: 'cadence_pastel_theme',
    sessions: 'cadence_sessions_v1',
    sound: 'cadence_sound_v1',
    activeTask: 'cadence_active_task_v1',
    focusMinutes: 'cadence_focus_minutes_v1',
  };

  const PASTEL_THEMES = ['pink', 'yellow', 'purple', 'blue', 'green'];
  const DEFAULT_PASTEL_THEME = 'pink';

  /* Focus duration bounds (minutes) */
  const DEFAULT_FOCUS_MINUTES = 60;
  const MIN_FOCUS_MINUTES = 30;
  const MAX_FOCUS_MINUTES = 180;

  /* Timer duration modes in seconds */
  const TIMER_MODES = {
    focus: { label: 'Focus', seconds: DEFAULT_FOCUS_MINUTES * 60, readyText: 'Ready to focus' },
    short: { label: 'Short break', seconds: 5 * 60, readyText: 'Ready for a short break' },
    long: { label: 'Long break', seconds: 15 * 60, readyText: 'Ready for a long break' },
  };

  const RING_RADIUS = 112;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const BASE_TITLE = 'Cadence — Smart Study & Focus Dashboard';

  const STARTER_TASKS = [
    {
      id: 'starter-1',
      title: 'Review chapter notes and highlight key formulas',
      priority: 'high',
      completed: false,
      createdAt: Date.now() - 3600 * 1000 * 3,
    },
    {
      id: 'starter-2',
      title: 'Complete practice problem set for upcoming quiz',
      priority: 'normal',
      completed: false,
      createdAt: Date.now() - 3600 * 1000 * 2,
    },
    {
      id: 'starter-3',
      title: 'Organize lecture slides and summary outline',
      priority: 'low',
      completed: true,
      createdAt: Date.now() - 3600 * 1000,
    },
  ];

  /* Helpers */
  function getTodayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function safeReadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeWrite(key, value) {
    try {
      localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      /* Ignore storage quota errors */
    }
  }

  function formatTime(totalSeconds) {
    const clamped = Math.max(0, Math.ceil(totalSeconds));
    const minutes = Math.floor(clamped / 60);
    const seconds = clamped % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function generateId() {
    return `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function formatTodayHeading() {
    return new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }

  function formatFocusDuration(minutes) {
    if (minutes < 60) {
      return `${minutes} min`;
    }
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }

  /* Validation helper for custom focus duration */
  function validateFocusMinutes(rawValue) {
    const trimmed = String(rawValue ?? '').trim();
    if (!trimmed) {
      return {
        valid: false,
        message: 'Enter a duration between 30 and 180 minutes.',
      };
    }

    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return {
        valid: false,
        message: 'Please enter a valid number between 30 and 180 minutes.',
      };
    }

    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
      return {
        valid: false,
        message: 'Please enter a valid number between 30 and 180 minutes.',
      };
    }

    if (numeric < MIN_FOCUS_MINUTES) {
      return {
        valid: false,
        message: 'Focus duration cannot be less than 30 minutes.',
      };
    }

    if (numeric > MAX_FOCUS_MINUTES) {
      return {
        valid: false,
        message: 'Focus duration cannot exceed 180 minutes (3 hours).',
      };
    }

    if (!Number.isInteger(numeric)) {
      return {
        valid: false,
        message: 'Please enter a whole number of minutes (30–180).',
      };
    }

    return { valid: true, minutes: numeric, message: '' };
  }

  function loadCustomFocusMinutes() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.focusMinutes);
      if (saved !== null) {
        const result = validateFocusMinutes(saved);
        if (result.valid) {
          TIMER_MODES.focus.seconds = result.minutes * 60;
          return result.minutes;
        }
      }
    } catch {
      /* Ignore storage errors */
    }
    TIMER_MODES.focus.seconds = DEFAULT_FOCUS_MINUTES * 60;
    return DEFAULT_FOCUS_MINUTES;
  }

  const initialFocusMinutes = loadCustomFocusMinutes();

  /* Application state */
  const state = {
    mode: 'focus',
    customFocusMinutes: initialFocusMinutes,
    focusInputValid: true,
    focusInputError: '',
    remainingMs: TIMER_MODES.focus.seconds * 1000,
    totalMs: TIMER_MODES.focus.seconds * 1000,
    isRunning: false,
    isPaused: false,
    endTime: null,
    intervalId: null,
    soundEnabled: loadSoundPreference(),
    tasks: loadTasks(),
    filter: 'all',
    activeTaskId: loadActiveTaskId(),
    sessions: loadSessions(),
    lastDeleted: null,
    toastTimerId: null,
  };

  function loadSoundPreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.sound);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  }

  function loadTasks() {
    let initialized = false;
    try {
      initialized = localStorage.getItem(STORAGE_KEYS.initialized) === 'true';
    } catch {
      initialized = false;
    }

    if (!initialized) {
      safeWrite(STORAGE_KEYS.initialized, 'true');
      safeWrite(STORAGE_KEYS.tasks, STARTER_TASKS);
      return STARTER_TASKS.map((t) => ({ ...t }));
    }

    const stored = safeReadJSON(STORAGE_KEYS.tasks, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string');
  }

  function loadActiveTaskId() {
    try {
      return localStorage.getItem(STORAGE_KEYS.activeTask) || '';
    } catch {
      return '';
    }
  }

  function loadSessions() {
    const today = getTodayKey();
    const stored = safeReadJSON(STORAGE_KEYS.sessions, null);
    if (stored && stored.date === today && typeof stored.count === 'number') {
      return {
        date: today,
        count: stored.count,
        focusMinutes: typeof stored.focusMinutes === 'number' ? stored.focusMinutes : 0,
      };
    }
    return { date: today, count: 0, focusMinutes: 0 };
  }

  function saveTasks() {
    safeWrite(STORAGE_KEYS.tasks, state.tasks);
  }

  function saveSessions() {
    state.sessions.date = getTodayKey();
    safeWrite(STORAGE_KEYS.sessions, state.sessions);
  }

  function saveActiveTaskId() {
    safeWrite(STORAGE_KEYS.activeTask, state.activeTaskId);
  }

  /* DOM references */
  const el = {
    todayDate: document.getElementById('today-date'),
    themeToggle: document.getElementById('theme-toggle'),
    themeToggleLabel: document.getElementById('theme-toggle-label'),
    pastelButtons: document.querySelectorAll('[data-pastel-choice]'),

    timerSection: document.getElementById('timer-section'),
    timerTicks: document.getElementById('timer-ticks'),
    timerProgressRing: document.getElementById('timer-progress-ring'),
    timerDisplay: document.getElementById('timer-display'),
    timerStatus: document.getElementById('timer-status'),
    focusModeTab: document.getElementById('focus-mode-tab'),
    focusDurationInput: document.getElementById('focus-duration-input'),
    focusDurationError: document.getElementById('focus-duration-error'),
    modeButtons: document.querySelectorAll('[data-mode]'),
    startBtn: document.getElementById('start-btn'),
    pauseBtn: document.getElementById('pause-btn'),
    resetBtn: document.getElementById('reset-btn'),
    soundToggle: document.getElementById('sound-toggle'),
    soundToggleLabel: document.getElementById('sound-toggle-label'),
    cycleBars: document.querySelectorAll('#cycle-bars .cycle-bar'),
    cycleCountText: document.getElementById('cycle-count-text'),

    activeTaskBar: document.getElementById('active-task-bar'),
    activeTaskTitle: document.getElementById('active-task-title'),
    clearActiveTask: document.getElementById('clear-active-task'),

    taskForm: document.getElementById('task-form'),
    taskInput: document.getElementById('task-input'),
    taskPriority: document.getElementById('task-priority'),
    taskSummary: document.getElementById('task-summary'),
    filterButtons: document.querySelectorAll('[data-filter]'),
    clearCompletedBtn: document.getElementById('clear-completed-btn'),
    taskList: document.getElementById('task-list'),
    emptyState: document.getElementById('empty-state'),
    emptyStateTitle: document.getElementById('empty-state-title'),
    emptyStateDesc: document.getElementById('empty-state-desc'),
    emptyStateBtn: document.getElementById('empty-state-btn'),
    completionFill: document.getElementById('completion-fill'),
    completionCaption: document.getElementById('completion-caption'),

    statFocusTime: document.getElementById('stat-focus-time'),
    statSessions: document.getElementById('stat-sessions'),
    statTasksDone: document.getElementById('stat-tasks-done'),
    statCompletionRate: document.getElementById('stat-completion-rate'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message'),
    toastAction: document.getElementById('toast-action'),
  };

  /* Audio notification using Web Audio API */
  function playCompletionChime() {
    if (!state.soundEnabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99];
      const now = ctx.currentTime;

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.55);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.58);
      });

      setTimeout(() => {
        if (ctx.state !== 'closed') ctx.close();
      }, 1500);
    } catch {
      /* Audio playback blocked or unavailable */
    }
  }

  /* Toast notification */
  function showToast(message, actionLabel, onAction) {
    if (state.toastTimerId) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }

    el.toastMessage.textContent = message;
    if (actionLabel && typeof onAction === 'function') {
      el.toastAction.textContent = actionLabel;
      el.toastAction.hidden = false;
      el.toastAction.onclick = () => {
        hideToast();
        onAction();
      };
    } else {
      el.toastAction.hidden = true;
      el.toastAction.onclick = null;
    }

    el.toast.hidden = false;
    state.toastTimerId = setTimeout(hideToast, actionLabel ? 5000 : 3200);
  }

  function hideToast() {
    el.toast.hidden = true;
    if (state.toastTimerId) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }
  }

  /* Theme controller */
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', isDark);
    el.themeToggle.setAttribute('aria-pressed', String(isDark));
    el.themeToggleLabel.textContent = isDark ? 'Light mode' : 'Dark mode';
    el.themeToggle.setAttribute(
      'aria-label',
      isDark ? 'Switch to light mode' : 'Switch to dark mode'
    );
    safeWrite(STORAGE_KEYS.theme, theme);
  }

  function applyPastelTheme(pastel, forceLight) {
    const chosen = PASTEL_THEMES.includes(pastel) ? pastel : DEFAULT_PASTEL_THEME;
    document.documentElement.setAttribute('data-pastel', chosen);
    safeWrite(STORAGE_KEYS.pastel, chosen);

    if (forceLight) {
      applyTheme('light');
    }

    el.pastelButtons.forEach((btn) => {
      const isSelected = btn.dataset.pastelChoice === chosen;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function initTheme() {
    const currentMode = document.documentElement.getAttribute('data-theme') || 'light';
    const currentPastel = document.documentElement.getAttribute('data-pastel') || DEFAULT_PASTEL_THEME;
    applyTheme(currentMode);
    applyPastelTheme(currentPastel, false);
  }

  /* Timer dial tick marks */
  function buildDialTicks() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const frag = document.createDocumentFragment();
    const totalTicks = 24;

    for (let i = 0; i < totalTicks; i++) {
      const angle = (i / totalTicks) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const outer = 100;
      const inner = isMajor ? 92 : 95;
      const x1 = 130 + Math.cos(angle) * inner;
      const y1 = 130 + Math.sin(angle) * inner;
      const x2 = 130 + Math.cos(angle) * outer;
      const y2 = 130 + Math.sin(angle) * outer;

      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', x1.toFixed(2));
      line.setAttribute('y1', y1.toFixed(2));
      line.setAttribute('x2', x2.toFixed(2));
      line.setAttribute('y2', y2.toFixed(2));
      if (isMajor) line.classList.add('is-major');
      frag.appendChild(line);
    }

    el.timerTicks.appendChild(frag);
    el.timerProgressRing.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
    el.timerProgressRing.style.strokeDashoffset = '0';
  }

  /* Timer controller */
  function renderFocusDurationValidation() {
    const isInvalid = !state.focusInputValid;
    el.focusDurationInput.classList.toggle('is-invalid', isInvalid);
    el.focusDurationInput.setAttribute('aria-invalid', String(isInvalid));
    el.focusDurationError.textContent = isInvalid ? state.focusInputError : '';
    el.focusDurationError.hidden = !isInvalid;

    if (el.focusModeTab) {
      el.focusModeTab.textContent = `Focus ${state.customFocusMinutes}m`;
    }
  }

  function renderTimer() {
    const remainingSec = state.remainingMs / 1000;
    const formatted = formatTime(remainingSec);
    el.timerDisplay.textContent = formatted;
    el.timerDisplay.classList.toggle('is-wide', formatted.length >= 6);

    const progress = state.totalMs > 0 ? Math.min(1, Math.max(0, 1 - state.remainingMs / state.totalMs)) : 0;
    const offset = RING_CIRCUMFERENCE * progress;
    el.timerProgressRing.style.strokeDashoffset = `${offset}`;

    el.timerSection.classList.toggle('is-break', state.mode !== 'focus');

    const focusBlocked = state.mode === 'focus' && !state.focusInputValid;

    if (state.isRunning) {
      el.timerStatus.textContent = state.mode === 'focus' ? 'Focusing now' : 'Break in progress';
      document.title = `${formatted} — ${TIMER_MODES[state.mode].label} · Cadence`;
    } else if (focusBlocked) {
      el.timerStatus.textContent = 'Enter 30–180 min to start';
      document.title = BASE_TITLE;
    } else if (state.remainingMs === 0) {
      el.timerStatus.textContent = state.mode === 'focus' ? 'Session complete' : 'Break finished';
      document.title = `Time's up · Cadence`;
    } else if (state.isPaused) {
      el.timerStatus.textContent = 'Paused';
      document.title = BASE_TITLE;
    } else {
      el.timerStatus.textContent = TIMER_MODES[state.mode].readyText;
      document.title = BASE_TITLE;
    }

    el.focusDurationInput.disabled = state.isRunning && state.mode === 'focus';
    el.startBtn.disabled = state.isRunning || focusBlocked;
    el.startBtn.querySelector('span').textContent = state.isPaused ? 'Resume' : 'Start';
    el.pauseBtn.disabled = !state.isRunning;

    const isAtFull = !state.isRunning && !state.isPaused && state.remainingMs === state.totalMs;
    el.resetBtn.disabled = isAtFull;

    el.modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    renderFocusDurationValidation();

    const cycleDone = state.sessions.count % 4;
    const displayCycle = state.sessions.count > 0 && cycleDone === 0 && state.mode !== 'focus' ? 4 : cycleDone;
    el.cycleBars.forEach((bar, index) => {
      bar.classList.toggle('is-done', index < displayCycle);
    });
    el.cycleCountText.textContent = `${displayCycle} of 4`;
  }

  function renderSoundToggle() {
    el.soundToggle.classList.toggle('is-muted', !state.soundEnabled);
    el.soundToggle.setAttribute('aria-pressed', String(state.soundEnabled));
    el.soundToggleLabel.textContent = state.soundEnabled ? 'Sound on' : 'Sound off';
  }

  function stopInterval() {
    if (state.intervalId !== null) {
      clearInterval(state.intervalId);
      state.intervalId = null;
    }
  }

  function tickTimer() {
    if (!state.isRunning || state.endTime === null) return;
    const left = Math.max(0, state.endTime - Date.now());
    state.remainingMs = left;

    if (left <= 0) {
      stopInterval();
      state.isRunning = false;
      state.isPaused = false;
      state.endTime = null;
      handleTimerComplete();
    }

    renderTimer();
  }

  function handleFocusDurationInput() {
    const result = validateFocusMinutes(el.focusDurationInput.value);
    if (!result.valid) {
      state.focusInputValid = false;
      state.focusInputError = result.message;
      renderTimer();
      return;
    }

    state.focusInputValid = true;
    state.focusInputError = '';
    state.customFocusMinutes = result.minutes;
    TIMER_MODES.focus.seconds = result.minutes * 60;
    safeWrite(STORAGE_KEYS.focusMinutes, String(result.minutes));

    if (state.mode === 'focus' && !state.isRunning) {
      state.isPaused = false;
      state.totalMs = result.minutes * 60 * 1000;
      state.remainingMs = state.totalMs;
    }

    renderTimer();
  }

  function handleTimerComplete() {
    playCompletionChime();

    if (state.mode === 'focus') {
      const completedMinutes = Math.round(state.totalMs / 60000);
      state.sessions.count += 1;
      state.sessions.focusMinutes += completedMinutes;
      saveSessions();
      renderSummary();
      showToast(`Focus session (${completedMinutes} min) complete. Great work.`);
    } else {
      showToast('Break finished. Ready to focus again.');
    }
  }

  function startTimer() {
    if (state.isRunning) return;

    if (state.mode === 'focus') {
      const result = validateFocusMinutes(el.focusDurationInput.value);
      if (!result.valid) {
        state.focusInputValid = false;
        state.focusInputError = result.message;
        renderTimer();
        el.focusDurationInput.focus();
        showToast(result.message);
        return;
      }
      state.focusInputValid = true;
      state.focusInputError = '';
    }

    if (state.remainingMs <= 0) {
      state.remainingMs = state.totalMs;
    }
    state.isRunning = true;
    state.isPaused = false;
    state.endTime = Date.now() + state.remainingMs;
    stopInterval();
    state.intervalId = setInterval(tickTimer, 200);
    renderTimer();
  }

  function pauseTimer() {
    if (!state.isRunning) return;
    tickTimer();
    stopInterval();
    state.isRunning = false;
    state.isPaused = state.remainingMs > 0 && state.remainingMs < state.totalMs;
    state.endTime = null;
    renderTimer();
  }

  function resetTimer() {
    stopInterval();
    state.isRunning = false;
    state.isPaused = false;
    state.endTime = null;
    state.totalMs = TIMER_MODES[state.mode].seconds * 1000;
    state.remainingMs = state.totalMs;
    renderTimer();
  }

  function setMode(mode) {
    if (!TIMER_MODES[mode] || mode === state.mode) return;
    state.mode = mode;
    resetTimer();
  }

  /* Active focused task spotlight */
  function renderActiveTask() {
    const task = state.tasks.find((t) => t.id === state.activeTaskId && !t.completed);
    if (!task) {
      if (state.activeTaskId) {
        state.activeTaskId = '';
        saveActiveTaskId();
      }
      el.activeTaskBar.hidden = true;
      return;
    }
    el.activeTaskTitle.textContent = task.title;
    el.activeTaskBar.hidden = false;
  }

  /* Task manager */
  function getFilteredTasks() {
    if (state.filter === 'active') return state.tasks.filter((t) => !t.completed);
    if (state.filter === 'completed') return state.tasks.filter((t) => t.completed);
    return state.tasks;
  }

  function createTaskElement(task) {
    const li = document.createElement('li');
    li.className = 'task-item';
    if (task.completed) li.classList.add('is-completed');
    if (task.id === state.activeTaskId && !task.completed) li.classList.add('is-focused');
    li.dataset.taskId = task.id;

    /* Complete toggle button */
    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'task-check-btn';
    checkBtn.setAttribute(
      'aria-label',
      task.completed ? `Mark "${task.title}" as active` : `Mark "${task.title}" as complete`
    );
    checkBtn.setAttribute('aria-pressed', String(task.completed));
    checkBtn.addEventListener('click', () => toggleTask(task.id));

    const checkBox = document.createElement('span');
    checkBox.className = 'task-check-box';
    checkBox.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    checkBtn.appendChild(checkBox);

    /* Body */
    const body = document.createElement('div');
    body.className = 'task-body';

    const title = document.createElement('p');
    title.className = 'task-title';
    title.textContent = task.title;
    body.appendChild(title);

    if (task.priority && task.priority !== 'normal') {
      const meta = document.createElement('div');
      meta.className = 'task-meta';
      const prioSpan = document.createElement('span');
      if (task.priority === 'high') {
        prioSpan.className = 'priority-high';
        prioSpan.textContent = 'High priority';
      } else {
        prioSpan.className = 'priority-low';
        prioSpan.textContent = 'Low priority';
      }
      meta.appendChild(prioSpan);
      body.appendChild(meta);
    }

    /* Action buttons */
    const actions = document.createElement('div');
    actions.className = 'task-actions';

    if (!task.completed) {
      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = 'icon-btn';
      const isFocused = task.id === state.activeTaskId;
      if (isFocused) focusBtn.classList.add('is-active');
      focusBtn.title = isFocused ? 'Unpin from timer' : 'Focus on this task';
      focusBtn.setAttribute(
        'aria-label',
        isFocused ? `Unpin "${task.title}" from timer` : `Focus timer on "${task.title}"`
      );
      focusBtn.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="3"></circle></svg>';
      focusBtn.addEventListener('click', () => toggleFocusTask(task.id));
      actions.appendChild(focusBtn);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'icon-btn icon-btn-delete';
    deleteBtn.title = 'Delete task';
    deleteBtn.setAttribute('aria-label', `Delete "${task.title}"`);
    deleteBtn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>';
    deleteBtn.addEventListener('click', () => deleteTask(task.id));
    actions.appendChild(deleteBtn);

    li.appendChild(checkBtn);
    li.appendChild(body);
    li.appendChild(actions);
    return li;
  }

  function renderTasks() {
    const total = state.tasks.length;
    const completed = state.tasks.filter((t) => t.completed).length;
    const remaining = total - completed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    el.taskSummary.textContent = `${remaining} remaining · ${completed} completed`;
    el.clearCompletedBtn.hidden = completed === 0;

    el.filterButtons.forEach((btn) => {
      const active = btn.dataset.filter === state.filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const filtered = getFilteredTasks();
    el.taskList.innerHTML = '';

    if (filtered.length === 0) {
      el.taskList.hidden = true;
      el.emptyState.hidden = false;

      if (total === 0) {
        el.emptyStateTitle.textContent = 'No study tasks yet';
        el.emptyStateDesc.textContent =
          'Add your first goal above to keep track of what you want to finish today.';
        el.emptyStateBtn.hidden = true;
      } else if (state.filter === 'active') {
        el.emptyStateTitle.textContent = 'All caught up';
        el.emptyStateDesc.textContent = 'Every task on your list has been marked complete.';
        el.emptyStateBtn.hidden = false;
      } else {
        el.emptyStateTitle.textContent = 'No completed tasks yet';
        el.emptyStateDesc.textContent = 'Check off a task as you finish it to see progress here.';
        el.emptyStateBtn.hidden = false;
      }
    } else {
      el.taskList.hidden = false;
      el.emptyState.hidden = true;
      const frag = document.createDocumentFragment();
      filtered.forEach((task) => frag.appendChild(createTaskElement(task)));
      el.taskList.appendChild(frag);
    }

    el.completionFill.style.transform = `scaleX(${rate / 100})`;
    el.completionCaption.textContent = `${rate}% completed`;

    renderActiveTask();
    renderSummary();
  }

  function renderSummary() {
    const freshSessions = loadSessions();
    if (freshSessions.date !== state.sessions.date) {
      state.sessions = freshSessions;
    }

    const total = state.tasks.length;
    const completed = state.tasks.filter((t) => t.completed).length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    el.statFocusTime.textContent = formatFocusDuration(state.sessions.focusMinutes);
    el.statSessions.textContent = String(state.sessions.count);
    el.statTasksDone.textContent = `${completed} / ${total}`;
    el.statCompletionRate.textContent = `${rate}%`;
  }

  function addTask(title, priority) {
    const trimmed = title.trim();
    if (!trimmed) {
      el.taskInput.focus();
      return;
    }

    const newTask = {
      id: generateId(),
      title: trimmed,
      priority: priority || 'normal',
      completed: false,
      createdAt: Date.now(),
    };

    state.tasks.unshift(newTask);
    if (state.filter === 'completed') {
      state.filter = 'all';
    }
    saveTasks();
    renderTasks();

    el.taskInput.value = '';
    el.taskPriority.value = 'normal';
    el.taskInput.focus();
  }

  function toggleTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    saveTasks();
    renderTasks();
  }

  function toggleFocusTask(id) {
    if (state.activeTaskId === id) {
      state.activeTaskId = '';
    } else {
      state.activeTaskId = id;
    }
    saveActiveTaskId();
    renderTasks();
  }

  function deleteTask(id) {
    const index = state.tasks.findIndex((t) => t.id === id);
    if (index === -1) return;

    const [removed] = state.tasks.splice(index, 1);
    state.lastDeleted = { task: removed, index };
    if (state.activeTaskId === id) {
      state.activeTaskId = '';
      saveActiveTaskId();
    }

    saveTasks();
    renderTasks();
    showToast('Task deleted', 'Undo', undoDelete);
  }

  function undoDelete() {
    if (!state.lastDeleted) return;
    const { task, index } = state.lastDeleted;
    state.tasks.splice(Math.min(index, state.tasks.length), 0, task);
    state.lastDeleted = null;
    saveTasks();
    renderTasks();
  }

  function clearCompletedTasks() {
    const removedCount = state.tasks.filter((t) => t.completed).length;
    if (removedCount === 0) return;

    state.tasks = state.tasks.filter((t) => !t.completed);
    saveTasks();
    renderTasks();
    showToast(`Cleared ${removedCount} completed ${removedCount === 1 ? 'task' : 'tasks'}`);
  }

  /* Event bindings */
  function bindEvents() {
    el.themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    el.pastelButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        applyPastelTheme(btn.dataset.pastelChoice, true);
      });
    });

    el.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.dataset.mode));
    });

    el.focusDurationInput.addEventListener('input', handleFocusDurationInput);
    el.focusDurationInput.addEventListener('change', handleFocusDurationInput);
    el.focusDurationInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleFocusDurationInput();
        if (state.focusInputValid) {
          el.focusDurationInput.blur();
        }
      }
    });

    el.startBtn.addEventListener('click', startTimer);
    el.pauseBtn.addEventListener('click', pauseTimer);
    el.resetBtn.addEventListener('click', resetTimer);

    el.soundToggle.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      safeWrite(STORAGE_KEYS.sound, String(state.soundEnabled));
      renderSoundToggle();
    });

    el.clearActiveTask.addEventListener('click', () => {
      state.activeTaskId = '';
      saveActiveTaskId();
      renderTasks();
    });

    el.taskForm.addEventListener('submit', (event) => {
      event.preventDefault();
      addTask(el.taskInput.value, el.taskPriority.value);
    });

    el.filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        renderTasks();
      });
    });

    el.clearCompletedBtn.addEventListener('click', clearCompletedTasks);

    el.emptyStateBtn.addEventListener('click', () => {
      state.filter = 'all';
      renderTasks();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.isRunning) {
        tickTimer();
      }
    });

    document.addEventListener('keydown', (event) => {
      const tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      const isFormField =
        tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button';
      if (isFormField || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.code === 'Space') {
        event.preventDefault();
        if (state.isRunning) {
          pauseTimer();
        } else {
          startTimer();
        }
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        resetTimer();
      }
    });
  }

  /* Initialization */
  function init() {
    el.todayDate.textContent = formatTodayHeading();
    initTheme();
    buildDialTicks();
    el.focusDurationInput.value = String(state.customFocusMinutes);
    renderSoundToggle();
    renderTimer();
    renderTasks();
    bindEvents();
  }

  init();
})();
