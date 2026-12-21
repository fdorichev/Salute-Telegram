// HUD: shell chips, action buttons, sheets, idle dimming.
import { SHELL_TYPES } from './fireworks/shells.js';

export class UI {
  constructor(handlers) {
    this.handlers = handlers;
    this.selected = 'auto';
    this.idleTimer = 0;
    this.hadLaunch = false;

    this.hud = document.getElementById('hud');
    this.hint = document.getElementById('hint');
    this.shells = document.getElementById('shells');
    this.wordModal = document.getElementById('modal-word');
    this.helpModal = document.getElementById('modal-help');
    this.wordForm = document.getElementById('word-form');
    this.wordInput = document.getElementById('word-input');
    this.btnFinale = document.getElementById('btn-finale');
    this.btnAuto = document.getElementById('btn-auto');
    this.btnSound = document.getElementById('btn-sound');
    this.btnWord = document.getElementById('btn-word');
    this.btnHelp = document.getElementById('btn-help');

    this.buildChips();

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

    this.wordForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.wordInput.value.replace(/\s+/g, ' ').trim();
      if (!text) {
        this.wordInput.focus();
        return;
      }
      this.closeModals();
      this.handlers.onWord(text);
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
      if (e.key === 'Escape') this.closeModals();
      this.bump();
    });

    const activity = () => this.bump();
    window.addEventListener('pointermove', activity, { passive: true });
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('keydown', activity, { passive: true });

    this.bump();
  }

  buildChips() {
    const items = [{ id: 'auto', label: 'Случайный' }, ...SHELL_TYPES];
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (item.id === 'auto' ? ' is-active' : '');
      b.dataset.id = item.id;
      b.textContent = item.label;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', item.id === 'auto' ? 'true' : 'false');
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

  openWord() {
    this.helpModal.hidden = true;
    this.wordModal.hidden = false;
    this.hud.classList.remove('is-idle');
    this.handlers.onModal(true);
    setTimeout(() => {
      try {
        this.wordInput.focus({ preventScroll: true });
      } catch (e) {}
    }, 90);
  }

  openHelp() {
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
    }
    return wasOpen;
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
    this.btnFinale.textContent = running ? 'Стоп' : 'Финал';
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
