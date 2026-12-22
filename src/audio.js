// Fully synthesised soundscape: wind, rocket whoosh, booms, crackle, reverb.
// No audio assets; the graph is created on the first user gesture.

const MASTER = 0.78;

// Per-shell voice: sub pitch, tail length, body cutoff, crack level, extras.
const PROFILES = {
  peony: { sub: 84, subDur: 1.7, lp: 1000, crack: 0.12 },
  chrysanthemum: { sub: 96, subDur: 1.6, lp: 1300, crack: 0.16, crackle: 1.0 },
  willow: { sub: 78, subDur: 2.4, lp: 800, crack: 0.07, willow: true },
  palm: { sub: 90, subDur: 1.8, lp: 1500, crack: 0.14, sizzle: true },
  ring: { sub: 110, subDur: 1.1, lp: 1700, crack: 0.1, chime: [1318, 1760, 2349] },
  heart: { sub: 104, subDur: 1.2, lp: 1500, crack: 0.1, chime: [988, 1318, 1976] },
  star: { sub: 112, subDur: 1.0, lp: 1900, crack: 0.12, chime: [1568, 2093, 2637] },
  snowflake: { sub: 100, subDur: 1.3, lp: 1400, crack: 0.08, chime: [2093, 2794, 3520] },
  crossette: { sub: 98, subDur: 1.3, lp: 1500, crack: 0.15, split: 3 },
  crackle: { sub: 92, subDur: 1.4, lp: 1400, crack: 0.14, crackle: 1.8 },
  double: { sub: 88, subDur: 1.6, lp: 1200, crack: 0.14, again: 0.32 },
  spiral: { sub: 106, subDur: 1.2, lp: 1600, crack: 0.1, swirl: true },
};

export class AudioEngine {
  constructor() {
    let saved = null;
    try {
      saved = localStorage.getItem('salute.sound');
    } catch (e) {}
    this.enabled = saved !== 'off';
    let vol = 1;
    try {
      const v = parseFloat(localStorage.getItem('salute.volume'));
      if (isFinite(v)) vol = Math.max(0, Math.min(1, v));
    } catch (e) {}
    this.volume = vol;
    this.lastChime = '';
    this.ambience = 0;
    this.ctx = null;
    this.master = null;
    this.wet = null;
    this.noise = null;
    this.started = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    try {
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;

      const master = ctx.createGain();
      // Soft start so the first gesture does not click.
      master.gain.value = 0.0;
      master.gain.setTargetAtTime(this.level(), ctx.currentTime, 0.25);

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.24;

      master.connect(comp);
      comp.connect(ctx.destination);
      this.master = master;

      // Noise bed.
      const len = Math.floor(ctx.sampleRate * 2.2);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      this.noise = buf;

      // Procedural reverb impulse.
      const irLen = Math.floor(ctx.sampleRate * 2.6);
      const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.4) * (i < 600 ? i / 600 : 1);
        }
      }
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.42;
      conv.connect(wet);
      wet.connect(master);
      this.wet = conv;

      this.startWind();
      this.ambience = setInterval(() => this.ambientTick(), 5000);
      this.started = true;
    } catch (e) {
      this.ctx = null;
    }
  }

  startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    lp.Q.value = 0.6;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 540;
    bp.Q.value = 0.5;

    const g = ctx.createGain();
    g.gain.value = 0.05;

    const g2 = ctx.createGain();
    g2.gain.value = 0.018;

    src.connect(lp);
    lp.connect(g);
    g.connect(this.master);

    src.connect(bp);
    bp.connect(g2);
    g2.connect(this.master);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain);
    lfoGain.connect(g.gain);

    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.11;
    const lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 180;
    lfo2.connect(lfo2Gain);
    lfo2Gain.connect(bp.frequency);

    src.start();
    lfo.start();
    lfo2.start();
  }

  panner(pan) {
    const ctx = this.ctx;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan * 0.75));
      p.connect(this.master);
      p.connect(this.wet);
      return p;
    }
    return this.master;
  }

  noiseSource(rate = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    src.loop = true;
    return src;
  }

  launch(pan = 0, delay = 0) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const out = this.panner(pan);

    // Whoosh.
    const src = this.noiseSource(1.4);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(420, t0);
    bp.frequency.exponentialRampToValueAtTime(1650, t0 + 0.55);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.14, t0 + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);

    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t0);
    src.stop(t0 + 1.0);

    // Rising whistle.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t0);
    osc.frequency.exponentialRampToValueAtTime(700, t0 + 0.72);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.035, t0 + 0.12);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.82);
    osc.connect(og);
    og.connect(out);
    osc.start(t0);
    osc.stop(t0 + 0.9);
  }

  boom(pan = 0, delay = 0, power = 1, kind = '') {
    if (!this.ctx || !this.enabled) return;
    const p = PROFILES[kind] || PROFILES.peony;
    const out = this.panner(pan);
    const t0 = this.ctx.currentTime + Math.max(0, delay);

    this.burst(out, t0, power, p);
    if (p.again) this.burst(out, t0 + p.again, power * 0.72, { ...p, sub: p.sub * 1.18, again: 0 });
    if (p.crackle) this.crackle(pan, delay + 0.25, p.crackle, power);
    if (p.split) {
      for (let i = 0; i < p.split; i++) this.pop(out, t0 + 0.34 + i * 0.17, power);
    }
    if (p.chime) {
      p.chime.forEach((f, i) => this.partial(out, t0 + 0.05 + i * 0.07, f, 0.022 * power, 1.5));
    }
    if (p.sizzle) this.sizzle(out, t0 + 0.1, power);
    if (p.swirl) this.swirl(out, t0 + 0.05, power);
    if (p.willow) {
      this.partial(out, t0 + 0.1, 1500, 0.022 * power, 1.8, 620);
    }
  }

  // Core thump: sub sine, filtered body noise and a short crack.
  burst(out, t0, power, p) {
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(p.sub * power, t0);
    osc.frequency.exponentialRampToValueAtTime(34, t0 + 0.6);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.55 * power, t0 + 0.015);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + p.subDur);
    osc.connect(og);
    og.connect(out);
    osc.start(t0);
    osc.stop(t0 + p.subDur + 0.1);

    const src = this.noiseSource(0.75);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(p.lp, t0);
    lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.1);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.exponentialRampToValueAtTime(0.3 * power, t0 + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(out);
    src.start(t0);
    src.stop(t0 + 1.5);

    const crack = this.noiseSource(1.6);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(p.crack * power, t0);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
    crack.connect(hp);
    hp.connect(cg);
    cg.connect(out);
    crack.start(t0);
    crack.stop(t0 + 0.1);
  }

  // Single decaying sine, optionally gliding down to `to`.
  partial(out, t, freq, gain, dur, to = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  pop(out, t, power) {
    const ctx = this.ctx;
    const s = this.noiseSource(1.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 * power, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    s.connect(lp);
    lp.connect(g);
    g.connect(out);
    s.start(t, Math.random());
    s.stop(t + 0.2);
  }

  sizzle(out, t, power) {
    const ctx = this.ctx;
    const s = this.noiseSource(1.9);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * power, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    s.connect(hp);
    hp.connect(g);
    g.connect(out);
    s.start(t, Math.random());
    s.stop(t + 1.8);
  }

  swirl(out, t, power) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(700, t);
    o.frequency.exponentialRampToValueAtTime(1900, t + 0.6);
    o.frequency.exponentialRampToValueAtTime(800, t + 1.3);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const lg = ctx.createGain();
    lg.gain.value = 70;
    lfo.connect(lg);
    lg.connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.025 * power, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
    o.connect(g);
    g.connect(out);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.4);
    lfo.stop(t + 1.4);
  }

  // Rising whoosh into the finale.
  swell(dur = 1.8) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const out = this.panner(0);

    const src = this.noiseSource(1.0);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(250, t0);
    bp.frequency.exponentialRampToValueAtTime(3800, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.2);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t0);
    src.stop(t0 + dur + 0.3);

    this.partial(out, t0, 55, 0.2, dur + 0.2, 80);
  }

  // Short interface blip: tap, open, on, off.
  tick(kind = 'tap') {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const f = { off: 620, on: 1180, open: 840 }[kind] || 1500;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t0);
    o.frequency.exponentialRampToValueAtTime(f * 0.72, t0 + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
    o.connect(g);
    g.connect(this.master);
    o.start(t0);
    o.stop(t0 + 0.12);
    this.partial(this.master, t0, f * 2.4, 0.012, 0.08);
  }

  // Tower bell: n strokes, each a handful of inharmonic partials.
  chime(n = 1, spacing = 1.7) {
    if (!this.ctx || !this.enabled) return;
    const out = this.panner(0.15);
    const t0 = this.ctx.currentTime + 0.05;
    const ratios = [1, 2.01, 2.76, 5.4];
    const gains = [0.05, 0.026, 0.018, 0.008];
    const decays = [3.2, 2.2, 1.5, 0.9];
    for (let i = 0; i < Math.min(12, n); i++) {
      ratios.forEach((r, k) => this.partial(out, t0 + i * spacing, 196 * r, gains[k], decays[k]));
    }
  }

  // Far-off thud that only reaches us through the reverb.
  distant() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.05;
    const pan = Math.random() * 1.6 - 0.8;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = p || this.wet;
    if (p) {
      p.pan.value = pan;
      p.connect(this.wet);
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    lp.connect(out);
    this.partial(lp, t0, 74, 0.2, 1.2, 38);
    const s = this.noiseSource(0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.1, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
    s.connect(lp);
    lp.connect(g);
    g.connect(out);
    s.start(t0);
    s.stop(t0 + 1);
  }

  // Sleigh-bell sparkle from the garlands.
  jingle() {
    const out = this.panner(Math.random() * 1.4 - 0.7);
    const t0 = this.ctx.currentTime + 0.05;
    const notes = [2637, 3136, 3951, 2093];
    for (let i = 0; i < 5; i++) {
      this.partial(out, t0 + i * 0.07 + Math.random() * 0.03, notes[(Math.random() * 4) | 0], 0.007, 0.7);
    }
  }

  ambientTick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.enabled) return;
    const now = new Date();
    const key = `${now.getDate()}-${now.getHours()}`;
    if (now.getMinutes() === 0 && this.lastChime !== key) {
      this.lastChime = key;
      this.chime(now.getHours() % 12 || 12);
      return;
    }
    const r = Math.random();
    if (r < 0.3) this.distant();
    else if (r < 0.5) this.jingle();
  }

  crackle(pan = 0, delay = 0, dur = 1.2, power = 1) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + Math.max(0, delay);
    const out = this.panner(pan);
    const n = Math.round(dur * 24);

    for (let i = 0; i < n; i++) {
      const t = start + Math.random() * dur;
      const s = this.noiseSource(1.8 + Math.random());
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800 + Math.random() * 1800;
      const g = ctx.createGain();
      const peak = (0.025 + Math.random() * 0.05) * power;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035 + Math.random() * 0.04);
      s.connect(hp);
      hp.connect(g);
      g.connect(out);
      s.start(t, Math.random() * 1.2);
      s.stop(t + 0.1);
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    try {
      localStorage.setItem('salute.sound', this.enabled ? 'on' : 'off');
    } catch (e) {}
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.level(), now, 0.08);
    }
  }

  // Squared slider position feels linear to the ear.
  level() {
    return this.enabled ? MASTER * this.volume * this.volume : 0;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem('salute.volume', String(this.volume));
    } catch (e) {}
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.05);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  dispose() {
    clearInterval(this.ambience);
    try {
      if (this.ctx) this.ctx.close();
    } catch (e) {}
    this.ctx = null;
  }
}
