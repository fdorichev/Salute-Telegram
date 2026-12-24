// HUD: shell chips, action buttons, sheets, idle dimming.
import { SHELL_TYPES } from './fireworks/shells.js';
import { PALETTES } from './config.js';

const ICON = (paths) =>
  `<svg class="chip-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

// Short label, full accessible name, palette index and inline-SVG glyph for
// every shell chip. Icons are plain strings, so no network assets are needed.
const CHIP_META = {
  auto: {
    short: 'Микс',
    full: 'Случайный залп',
    pal: 0,
    icon: ICON('<path d="M12 3l1.6 4.6L18 9l-4.4 1.4L12 15l-1.6-4.6L6 9l4.4-1.4z"/><path d="M18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
  },
  peony: {
    short: 'Пион',
    full: 'Пион',
    pal: 0,
    icon: ICON('<circle cx="12" cy="12" r="1.6"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3M6.3 6.3l2.1 2.1M15.6 15.6l2.1 2.1M17.7 6.3l-2.1 2.1M8.4 15.6l-2.1 2.1"/>'),
  },
  chrysanthemum: {
    short: 'Хризантема',
    full: 'Хризантема',
    pal: 5,
    icon: ICON('<path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5M5.3 5.3l3.5 3.5M15.2 15.2l3.5 3.5M18.7 5.3l-3.5 3.5M8.8 15.2l-3.5 3.5"/><circle cx="12" cy="12" r="2"/>'),
  },
  willow: {
    short: 'Ива',
    full: 'Ива',
    pal: 0,
    icon: ICON('<path d="M12 4v5M12 9c-3 0-5 1.5-6 4M12 9c3 0 5 1.5 6 4M12 9c-1.6.2-2.6 2-2.8 4.5M12 9c1.6.2 2.6 2 2.8 4.5"/><circle cx="12" cy="10" r="1.2" fill="currentColor" stroke="none"/>'),
  },
  palm: {
    short: 'Пальма',
    full: 'Пальма',
    pal: 0,
    icon: ICON('<path d="M12 20V11M12 11C9 7 6 6.5 3.5 7M12 11c0-4 1.5-7 4-8.5M12 11c3 0 6 1 8 3.5M12 11c-2.5 0-5 1-7 3"/>'),
  },
  ring: {
    short: 'Кольцо',
    full: 'Кольцо',
    pal: 1,
    icon: ICON('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>'),
  },
  heart: {
    short: 'Сердце',
    full: 'Сердце',
    pal: 2,
    icon: ICON('<path d="M12 19.5S5 15.3 5 10.2A3.7 3.7 0 0 1 12 8a3.7 3.7 0 0 1 7 2.2c0 5.1-7 9.3-7 9.3z"/>'),
  },
  star: {
    short: 'Звезда',
    full: 'Звезда',
    pal: 1,
    icon: ICON('<path d="M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 5.9L12 17l-5.3 2.9 1.1-5.9L3.4 9.8l6-.8z"/>'),
  },
  snowflake: {
    short: 'Снежинка',
    full: 'Снежинка',
    pal: 1,
    icon: ICON('<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9 4.8l3 2 3-2M9 19.2l3-2 3 2"/>'),
  },
  crossette: {
    short: 'Кроссет',
    full: 'Кроссет',
    pal: 3,
    icon: ICON('<path d="M5 5l6 6M19 5l-6 6M5 19l6-6M19 19l-6-6"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="4.5" cy="4.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="19.5" cy="4.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.5" cy="19.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="19.5" cy="19.5" r="1.3" fill="currentColor" stroke="none"/>'),
  },
  crackle: {
    short: 'Треск',
    full: 'Треск',
    pal: 3,
    icon: ICON('<path d="M6.5 6.5l1.4 2.8L10.7 11l-2.8 1.4L6.5 15l-1.4-2.6L2.3 11l2.8-1.7zM15.5 5l.9 1.6 1.7.7-1.7.8-.9 1.7-.9-1.7-1.7-.8 1.7-.7zM16 14.5l.8 1.5 1.6.7-1.6.8-.8 1.5-.8-1.5-1.6-.8 1.6-.7z"/>'),
  },
  double: {
    short: 'Двойной',
    full: 'Двойной',
    pal: 5,
    icon: ICON('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>'),
  },
  spiral: {
    short: 'Спираль',
    full: 'Спираль',
    pal: 4,
    icon: ICON('<path d="M12.8 12.2a1.3 1.3 0 1 1-2.6 0 3 3 0 0 1 6 0 4.8 4.8 0 0 1-9.6 0 6.6 6.6 0 0 1 13.2 0 8.2 8.2 0 0 1-8.2 8"/>'),
  },
};

function hexRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function chipColors(palIndex) {
  const pal = PALETTES[palIndex % PALETTES.length] || PALETTES[0];
  const c1 = pal.colors[0];
  const c2 = pal.colors[2] || pal.colors[1];
  const rgb = hexRgb(c1);
  return { c1, c2, glow: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.4)` };
}

export class UI {
  constructor(handlers) {
    this.handlers = handlers;
    this.selected = 'auto';
    this.idleTimer = 0;
    this.hadLaunch = false;
    this.lastFocus = null;

    this.hud = document.getElementById('hud');
    this.hint = document.getElementById('hint');
    this.shells = document.getElementById('shells');
    this.wordModal = document.getElementById('modal-word');
    this.helpModal = document.getElementById('modal-help');
    this.wordForm = document.getElementById('word-form');
    this.wordInput = document.getElementById('word-input');
    this.wordCount = document.getElementById('word-count');
    this.wordHint = document.getElementById('word-hint');
    this.btnFinale = document.getElementById('btn-finale');
    this.btnAuto = document.getElementById('btn-auto');
    this.btnSound = document.getElementById('btn-sound');
    this.btnWord = document.getElementById('btn-word');
    this.btnHelp = document.getElementById('btn-help');

    this.defaultHint = this.wordHint ? this.wordHint.textContent : '';
    this.buildChips();
    this.updateWordState();

    this.shells.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      this.setSelected(chip.dataset.id);
      this.bump();
    });

    this.btnWord.addEventListener('click', () => this.openWord());
    this.btnHelp.addEventListener('click', () => this.openHelp());
    this.btnFinale.addEventListener('click', () => {
      this.bump();
      this.handlers.onFinale();
    });
    this.btnAuto.addEventListener('click', () => {
      const next = !this.btnAuto.classList.contains('on');
      this.setAuto(next);
      this.handlers.onAuto(next);
      this.bump();
    });
    this.btnSound.addEventListener('click', () => {
      const next = !this.btnSound.classList.contains('on');
      this.setSound(next);
      this.handlers.onSound(next);
      this.bump();
    });

    this.wordInput.addEventListener('input', () => {
      this.clearWordError();
      this.updateWordState();
    });

    this.wordForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = this.wordInput.value.replace(/\s+/g, ' ').trim();
      if (!raw) {
        this.showWordError('Введи слово — хотя бы одну букву, цифру или символ.');
        this.wordInput.focus();
        return;
      }
      if (!/^[\p{L}\p{N}\p{P}\p{S} ]+$/u.test(raw)) {
        this.showWordError('Можно использовать буквы, цифры, пробел и знаки пунктуации.');
        this.wordInput.focus();
        return;
      }
      this.closeModals();
      this.handlers.onWord(raw);
    });

    document.querySelectorAll('[data-close]').forEach((el) => {
      el.addEventListener('click', () => this.closeModals());
    });

    [this.wordModal, this.helpModal].forEach((modal) => {
      modal.addEventListener('pointerdown', (e) => {
        if (e.target === modal) this.closeModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeModals();
      } else if (e.key === 'Tab' && this.isModalOpen()) {
        this.trapFocus(e);
      }
      this.bump();
    });

    const activity = () => this.bump();
    window.addEventListener('pointermove', activity, { passive: true });
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('keydown', activity, { passive: true });

    this.bump();
  }

  buildChips() {
    const ids = ['auto', ...SHELL_TYPES.map((t) => t.id)];
    const frag = document.createDocumentFragment();
    for (const id of ids) {
      const meta = CHIP_META[id] || { short: id, full: id, pal: 0, icon: '' };
      const c = chipColors(meta.pal);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (id === 'auto' ? ' is-active' : '');
      b.dataset.id = id;
      b.style.setProperty('--c1', c.c1);
      b.style.setProperty('--c2', c.c2);
      b.style.setProperty('--glow', c.glow);
      b.title = meta.full;
      b.setAttribute('aria-label', meta.full);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', id === 'auto' ? 'true' : 'false');
      b.innerHTML = `${meta.icon}<span class="chip-label">${meta.short}</span>`;
      frag.appendChild(b);
    }
    this.shells.appendChild(frag);
  }

  setSelected(id) {
    this.selected = id;
    this.shells.querySelectorAll('.chip').forEach((c) => {
      const on = c.dataset.id === id;
      c.classList.toggle('is-active', on);
      c.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const active = this.shells.querySelector('.chip.is-active');
    if (active && active.scrollIntoView) {
      try {
        active.scrollIntoView({ block: 'nearest', inline: 'center' });
      } catch (e) {}
    }
  }

  bump() {
    this.hud.classList.remove('is-idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.isModalOpen() && !this.handlers.isFinaleRunning()) {
        this.hud.classList.add('is-idle');
      }
    }, 6500);
  }

  hideHint() {
    if (this.hadLaunch) return;
    this.hadLaunch = true;
    this.hint.classList.add('is-hidden');
  }

  isModalOpen() {
    return !this.wordModal.hidden || !this.helpModal.hidden;
  }

  activeModal() {
    return !this.wordModal.hidden ? this.wordModal : !this.helpModal.hidden ? this.helpModal : null;
  }

  openWord() {
    this.lastFocus = document.activeElement;
    this.helpModal.hidden = true;
    this.wordModal.hidden = false;
    this.clearWordError();
    this.updateWordState();
    this.hud.classList.remove('is-idle');
    this.handlers.onModal(true);
    setTimeout(() => {
      try {
        this.wordInput.focus({ preventScroll: true });
      } catch (e) {}
    }, 90);
  }

  openHelp() {
    this.lastFocus = document.activeElement;
    this.wordModal.hidden = true;
    this.helpModal.hidden = false;
    this.hud.classList.remove('is-idle');
    this.handlers.onModal(true);
  }

  closeModals() {
    const wasOpen = this.isModalOpen();
    this.wordModal.hidden = true;
    this.helpModal.hidden = true;
    try {
      this.wordInput.blur();
    } catch (e) {}
    if (wasOpen) {
      this.handlers.onModal(false);
      this.bump();
      const back = this.lastFocus;
      this.lastFocus = null;
      if (back && back.focus && document.contains(back)) {
        try {
          back.focus({ preventScroll: true });
        } catch (e) {}
      }
    }
    return wasOpen;
  }

  trapFocus(e) {
    const modal = this.activeModal();
    if (!modal) return;
    const nodes = Array.from(
      modal.querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !el.disabled && el.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  updateWordState() {
    const len = this.wordInput.value.length;
    if (this.wordCount) this.wordCount.textContent = `${len}/16`;
  }

  clearWordError() {
    if (!this.wordForm.classList.contains('is-error')) return;
    this.wordForm.classList.remove('is-error');
    this.wordInput.setAttribute('aria-invalid', 'false');
    if (this.wordHint) this.wordHint.textContent = this.defaultHint;
  }

  showWordError(message) {
    this.wordForm.classList.add('is-error');
    this.wordInput.setAttribute('aria-invalid', 'true');
    if (this.wordHint) this.wordHint.textContent = message;
  }

  setAuto(on) {
    this.btnAuto.classList.toggle('on', !!on);
    this.btnAuto.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  setSound(on) {
    this.btnSound.classList.toggle('on', !!on);
    this.btnSound.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  setFinale(running) {
    this.btnFinale.classList.toggle('is-running', running);
    const label = this.btnFinale.querySelector('span');
    if (label) label.textContent = running ? 'Стоп' : 'Финал';
    this.btnFinale.setAttribute('aria-label', running ? 'Остановить финал' : 'Финальный салют');
    if (running) this.hud.classList.remove('is-idle');
  }

  finishLoading() {
    const el = document.getElementById('loader');
    if (el) el.classList.add('is-done');
  }

  showNoWebGL() {
    document.getElementById('nowebgl').hidden = false;
    const el = document.getElementById('loader');
    if (el) el.classList.add('is-done');
    this.hud.style.display = 'none';
  }
}
