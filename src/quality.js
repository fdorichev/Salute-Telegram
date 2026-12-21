// Adaptive render scale. Keeps phones smooth without making desktop blurry.
import { DPR_CAP } from './config.js';

export class Quality {
  constructor(onChange) {
    this.cap = DPR_CAP;
    this.scale = 1;
    this.onChange = onChange;
    this.acc = 0;
    this.frames = 0;
    this.cooldown = 2.5;
    this.goodTime = 0;
    this.frozen = false;
  }

  get pixelRatio() {
    const device = Math.min(window.devicePixelRatio || 1, this.cap);
    return Math.max(0.55, device * this.scale);
  }

  update(dt) {
    if (this.frozen || dt <= 0 || dt > 0.5) return;
    this.acc += dt;
    this.frames += 1;
    this.cooldown -= dt;
    if (this.acc < 2.0) return;

    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;

    if (this.cooldown > 0) return;

    if (fps < 38 && this.scale > 0.6) {
      this.scale = Math.max(0.6, this.scale - 0.1);
      this.cooldown = 3.0;
      this.goodTime = 0;
      this.onChange();
    } else if (fps > 56) {
      this.goodTime += 2.0;
      if (this.goodTime > 6 && this.scale < 1) {
        this.scale = Math.min(1, this.scale + 0.05);
        this.cooldown = 4.0;
        this.goodTime = 0;
        this.onChange();
      }
    } else {
      this.goodTime = 0;
    }
  }
}
