// HUD: bottom bar, sheets, New Year countdown, toasts, idle dimming.
import { SHELL_TYPES } from './fireworks/shells.js';

const MIDNIGHT_KEY = 'salute.midnight';
const pad = (n) => String(n).padStart(2, '0');

export class UI {
  constructor(handlers) {
    this.handlers = handlers;
    this.selected = 'auto';
    this.idleTimer = 0;
    this.toastTimer = 0;
    this.hadLaunch = false;

    const $ = (id) => document.getElementById(id);
    this.hud = $('hud');
    this.hint = $('hint');
    this.shells = $('shells');
    this.shellName = $('shell-name');
    this.wordModal = $('modal-word');
    this.helpModal = $('modal-help');
    this.shellsModal = $('modal-shells');
    this.moreModal = $('modal-more');
    this.modals = [this.wordModal, this.helpModal, this.shellsModal, this.moreModal];
    this.wordForm = $('word-form');
    this.wordInput = $('word-input');
    this.btnFinale = $('btn-finale');
    this.btnAuto = $('btn-auto');
    this.btnSound = $('btn-sound');
    this.soundState = $('sound-state');
    this.btnWord = $('btn-word');
    this.btnHelp = $('btn-help');
    this.btnShells = $('btn-shells');
    this.btnMore = $('btn-more');
    this.btnMidnight = $('btn-midnight');
    this.volume = $('volume');
    this.toastEl = $('toast');
    this.cdValue = $('cd-value');
    this.cdLabel = $('cd-label');

    this.buildChips();

    this.shells.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      this.setSelected(chip.dataset.id);
      this.tick('tap');
      this.closeModals();
    });

    this.btnWord.addEventListener('click', () => this.openWord());
    this.btnHelp.addEventListener('click', () => this.open(this.helpModal));
    this.btnShells.addEventListener('click', () => this.open(this.shellsModal));
    this.btnMore.addEventListener('click', () => this.open(this.moreModal));

    this.btnFinale.addEventListener('click', () => {
      this.bump();
      this.handlers.onFinale();
    });
    this.btnAuto.addEventListener('click', () => {
      const next = !this.btnAuto.classList.contains('on');
      this.setAuto(next);
      this.tick(next ? 'on' : 'off');
      this.handlers.onAuto(next);
      this.bump();
    });
    this.btnSound.addEventListener('click', () => {
      const next = !this.btnSound.classList.contains('on');
      this.setSound(next);
      this.handlers.onSound(next);
      if (next) this.tick('on');
      this.bump();
    });
    this.btnMidnight.addEventListener('click', () => {
      this.setMidnight(!this.midnight);
      this.tick(this.midnight ? 'on' : 'off');
    });
    this.volume.addEventListener('input', () => this.handlers.onVolume(this.volume.value / 100));
    this.volume.addEventListener('change', () => this.tick('tap'));

    $('btn-save').addEventListener('click', async () => {
      this.closeModals();
      const res = await this.handlers.onSave();
      this.toast(res ? 'Кадр отправлен на скачивание' : 'Не удалось сохранить кадр');
    });
    $('btn-share').addEventListener('click', async () => {
      this.closeModals();
      const res = await this.handlers.onShare();
      if (res === 'copied') this.toast('Ссылка скопирована');
      else if (!res) this.toast('Не удалось поделиться');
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
      el.addEventListener('click', () => {
        this.tick('off');
        this.closeModals();
      });
    });

    this.modals.forEach((modal) => {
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

    let saved = null;
    try {
      saved = localStorage.getItem(MIDNIGHT_KEY);
    } catch (e) {}
    this.setMidnight(saved !== 'off', false);

    // Next 1 January 00:00 in the viewer's time zone. Tests may overwrite it.
    this.target = this.nextNewYear(new Date());
    this.updateCountdown();
    setInterval(() => this.updateCountdown(), 1000);

    this.bump();
  }

  tick(kind) {
    if (this.handlers.onTick) this.handlers.onTick(kind);
  }

  nextNewYear(now) {
    return new Date(now.getFullYear() + 1, 0, 1).getTime();
  }

  updateCountdown() {
    const now = new Date();
    const t = now.getTime();
    if (t >= this.target) {
      if (t - this.target < 90000 && this.midnight) this.handlers.onMidnight();
      this.target = this.nextNewYear(now);
    }
    if (now.getMonth() === 0 && now.getDate() === 1) {
      this.cdLabel.textContent = '';
      this.cdValue.textContent = 'С Новым годом';
      this.cdValue.classList.remove('is-soon');
      return;
    }
    const left = Math.max(0, Math.floor((this.target - t) / 1000));
    const d = Math.floor(left / 86400);
    const h = Math.floor((left % 86400) / 3600);
    const m = Math.floor((left % 3600) / 60);
    const s = left % 60;
    this.cdLabel.textContent = 'до Нового года';
    this.cdValue.textContent = (d > 0 ? `${d} дн ` : '') + `${pad(h)}:${pad(m)}:${pad(s)}`;
    this.cdValue.classList.toggle('is-soon', left < 3600);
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
      b.setAttribute('role', 'option');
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
      if (on) this.shellName.textContent = c.textContent;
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

  toast(text) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-shown');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('is-shown'), 2400);
  }

  isModalOpen() {
    return this.modals.some((m) => !m.hidden);
  }

  open(modal) {
    this.tick('open');
    this.modals.forEach((m) => (m.hidden = m !== modal));
    this.hud.classList.remove('is-idle');
    this.handlers.onModal(true);
  }

  openWord() {
    this.open(this.wordModal);
    setTimeout(() => {
      try {
        this.wordInput.focus({ preventScroll: true });
      } catch (e) {}
    }, 90);
  }

  closeModals() {
    const wasOpen = this.isModalOpen();
    this.modals.forEach((m) => (m.hidden = true));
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
    this.btnAuto.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  setMidnight(on, persist = true) {
    this.midnight = !!on;
    this.btnMidnight.classList.toggle('on', this.midnight);
    this.btnMidnight.setAttribute('aria-checked', this.midnight ? 'true' : 'false');
    if (!persist) return;
    try {
      localStorage.setItem(MIDNIGHT_KEY, this.midnight ? 'on' : 'off');
    } catch (e) {}
  }

  setSound(on) {
    this.btnSound.classList.toggle('on', !!on);
    this.btnSound.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.soundState.textContent = on ? 'вкл' : 'выкл';
  }

  setVolume(v) {
    this.volume.value = Math.round(v * 100);
  }

  setFinale(running) {
    this.btnFinale.classList.toggle('is-running', running);
    this.btnFinale.querySelector('.cell-main').textContent = running ? 'Стоп' : 'Финал';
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
