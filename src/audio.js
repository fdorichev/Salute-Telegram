// Fully synthesised soundscape: wind, rocket whoosh, booms, crackle, reverb.
// No audio assets; the graph is created on the first user gesture.

export class AudioEngine {
  constructor() {
    let saved = null;
    try {
      saved = localStorage.getItem('salute.sound');
    } catch (e) {}
    this.enabled = saved !== 'off';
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
      master.gain.value = this.enabled ? 0.78 : 0.0;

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
    const ctx = this.ctx;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const out = this.panner(pan);

    // Sub thump.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(96 * power, t0);
    osc.frequency.exponentialRampToValueAtTime(34, t0 + 0.6);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.55 * power, t0 + 0.015);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.7);
    osc.connect(og);
    og.connect(out);
    osc.start(t0);
    osc.stop(t0 + 1.8);

    // Body noise.
    const src = this.noiseSource(0.75);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t0);
    lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.1);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.exponentialRampToValueAtTime(0.30 * power, t0 + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(out);
    src.start(t0);
    src.stop(t0 + 1.5);

    // Crisp opening crack.
    const crack = this.noiseSource(1.6);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.14 * power, t0);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
    crack.connect(hp);
    hp.connect(cg);
    cg.connect(out);
    crack.start(t0);
    crack.stop(t0 + 0.1);

    if (kind === 'crackle' || kind === 'crossette' || kind === 'chrysanthemum') {
      this.crackle(pan, delay + 0.25, kind === 'crackle' ? 1.6 : 1.0, power);
    }

    if (kind === 'willow' || kind === 'palm') {
      // Falling shimmer.
      const w = ctx.createOscillator();
      w.type = 'sine';
      w.frequency.setValueAtTime(1500, t0 + 0.12);
      w.frequency.exponentialRampToValueAtTime(620, t0 + 1.8);
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.0001, t0 + 0.1);
      wg.gain.exponentialRampToValueAtTime(0.022, t0 + 0.3);
      wg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
      w.connect(wg);
      wg.connect(out);
      w.start(t0 + 0.1);
      w.stop(t0 + 2.0);
    }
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
      this.master.gain.setTargetAtTime(this.enabled ? 0.78 : 0.0, now, 0.08);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  dispose() {
    try {
      if (this.ctx) this.ctx.close();
    } catch (e) {}
    this.ctx = null;
  }
}
