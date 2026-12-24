// Shell library: procedural bursts, rockets, comets and text formation.
import * as THREE from 'three';
import { BURST_SCALE, LOW_POWER, PALETTES } from '../config.js';
import { rand } from '../rng.js';

const PALETTE_COLORS = PALETTES.map((p) => p.colors.map((hex) => new THREE.Color(hex)));
const GOLD = new THREE.Color('#ffb65c');
const GOLD_SOFT = new THREE.Color('#ffd27a');
const CREAM = new THREE.Color('#ffe6b8');
const WHITE = new THREE.Color('#fff3d6');
const ICE = new THREE.Color('#bfe8ff');
const ICE_DEEP = new THREE.Color('#7fd4ff');
const AMBER = new THREE.Color('#ff8a3c');
const ROCKET_HOT = new THREE.Color('#fff0cf');

const LAYER_K = LOW_POWER ? 0.55 : 1.0;

// Each base colour gets five precomputed hue/lightness variants so shells do
// not look flat, without allocating a Color per particle.
const variantCache = new WeakMap();
function variantOf(color, index) {
  let arr = variantCache.get(color);
  if (!arr) {
    arr = [];
    for (let k = 0; k < 5; k++) {
      const c = color.clone();
      c.offsetHSL((k - 2) * 0.022, 0, ((k * 37) % 5 - 2) * 0.045);
      arr.push(c);
    }
    variantCache.set(color, arr);
  }
  return arr[index % 5];
}

function pickColor(colors) {
  const base = colors[(rand() * colors.length) | 0];
  return variantOf(base, (rand() * 5) | 0);
}

function fibDirections(n) {
  const out = new Array(n);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / Math.max(1, n - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = ga * i;
    out[i] = [Math.cos(a) * r, y, Math.sin(a) * r];
  }
  return out;
}

function speedFor(radius, life, drag) {
  return (radius * drag) / Math.max(0.001, 1 - Math.exp(-drag * life));
}

function motionAt(p0, v0, age, drag, gravity) {
  const k = Math.max(drag, 0.05);
  const f = (1 - Math.exp(-k * age)) / k;
  return {
    x: p0.x + v0.x * f,
    y: p0.y + v0.y * f - 0.5 * gravity * age * age,
    z: p0.z + v0.z * f,
  };
}

function makeParticle(
  px, py, pz, vx, vy, vz, t0, life, seed, color,
  size, drag, gravity, trail, flicker, twinkle, extra
) {
  const e = extra || null;
  return {
    px, py, pz, vx, vy, vz, t0, life, seed, color,
    color2: e && e.color2 ? e.color2 : color,
    size, drag, gravity, trail, flicker, twinkle,
    heat: e && e.heat !== undefined ? e.heat : 0.5,
    snap: e && e.snap !== undefined ? e.snap : 0,
    fade: e && e.fade !== undefined ? e.fade : 0.72,
    drift: e && e.drift !== undefined ? e.drift : 1.0,
  };
}

// Camera-facing basis with a small random tilt, so planar shapes always read
// as shapes instead of collapsing edge-on.
function shapeBasis(cameraBasis, tiltDeg) {
  let rx = 1, ry = 0, rz = 0;
  let ux = 0, uy = 1, uz = 0;
  let fx = 0, fy = 0, fz = -1;
  if (cameraBasis) {
    const r = cameraBasis.right;
    const u = cameraBasis.up;
    const f = cameraBasis.forward;
    rx = r.x; ry = r.y; rz = r.z;
    ux = u.x; uy = u.y; uz = u.z;
    fx = f.x; fy = f.y; fz = f.z;
  }
  const a = ((rand() < 0.5 ? -1 : 1) * (tiltDeg * 0.7 + rand() * tiltDeg * 0.6) * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const r2x = rx * ca + ux * sa;
  const r2y = ry * ca + uy * sa;
  const r2z = rz * ca + uz * sa;
  const u2x = ux * ca - rx * sa;
  const u2y = uy * ca - ry * sa;
  const u2z = uz * ca - rz * sa;
  const b = (((rand() - 0.5) * 8) * Math.PI) / 180;
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  const u3x = u2x * cb + fx * sb;
  const u3y = u2y * cb + fy * sb;
  const u3z = u2z * cb + fz * sb;
  const f2x = fx * cb - u2x * sb;
  const f2y = fy * cb - u2y * sb;
  const f2z = fz * cb - u2z * sb;
  return {
    rx: r2x, ry: r2y, rz: r2z,
    ux: u3x, uy: u3y, uz: u3z,
    fx: f2x, fy: f2y, fz: f2z,
  };
}

function planeVel(b, x, y, z) {
  return {
    x: b.rx * x + b.ux * y + b.fx * z,
    y: b.ry * x + b.uy * y + b.fy * z,
    z: b.rz * x + b.uz * y + b.fz * z,
  };
}

function flashParticle(parts, origin, t0, color, color2, life, size) {
  parts.push(makeParticle(
    origin.x, origin.y, origin.z,
    0, 0.35, 0,
    t0, life, rand(), color,
    size, 3.0, 0.0, 0.0, 0.0, 0.0,
    { color2, heat: 1.0, snap: 1.0, fade: 0.55 }
  ));
}

function burstFlash(parts, origin, t0, colors, cool) {
  const core = cool ? WHITE : CREAM;
  flashParticle(parts, origin, t0, core, WHITE, 0.11, 2.1);
  flashParticle(parts, origin, t0, colors[0], colors[1] || colors[0], 0.19, 1.5);
  if (!LOW_POWER) {
    flashParticle(parts, origin, t0 + 0.025, colors[1] || colors[0], colors[2] || colors[0], 0.16, 1.1);
  }
}

function sphereBurst(origin, t0, opt) {
  const count = Math.max(24, Math.round(opt.count * BURST_SCALE));
  const dirs = fibDirections(count);
  const baseSpeed = speedFor(opt.radius, opt.expand || opt.life, opt.drag);
  const particles = new Array(count);
  const tailColors = opt.tailColors || opt.colors;
  const coreColors = opt.coreColors || null;
  const coreShare = opt.coreShare !== undefined ? opt.coreShare : 0.24;
  const heat = opt.heat !== undefined ? opt.heat : 0.55;
  const snap = opt.snap !== undefined ? opt.snap : 0.35;
  const fade = opt.fade !== undefined ? opt.fade : 0.7;
  const delay = opt.delay || 0;

  for (let i = 0; i < count; i++) {
    let [dx, dy, dz] = dirs[i];
    if (opt.upper) {
      dy = Math.abs(dy);
      const l = Math.hypot(dx, dy, dz);
      dx /= l;
      dy /= l;
      dz /= l;
    }
    dx += (rand() - 0.5) * opt.thickness;
    dy += (rand() - 0.5) * opt.thickness;
    dz += (rand() - 0.5) * opt.thickness;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;

    const speed = baseSpeed * (0.92 + rand() * 0.16);
    const life = opt.life * (0.82 + rand() * 0.3);
    const useCore = coreColors && rand() < coreShare;
    const color = useCore ? pickColor(coreColors) : pickColor(opt.colors);
    const tail = pickColor(tailColors);

    particles[i] = makeParticle(
      origin.x + dx * 0.35,
      origin.y + dy * 0.35,
      origin.z + dz * 0.35,
      dx * speed,
      dy * speed,
      dz * speed,
      t0 + delay + rand() * 0.035,
      life,
      rand(),
      color,
      opt.size * (0.72 + rand() * 0.55),
      opt.drag,
      opt.gravity,
      opt.trail * (0.8 + rand() * 0.45),
      opt.flicker * (0.55 + rand() * 0.45),
      opt.twinkle * (0.7 + rand() * 0.6),
      { color2: tail, heat: heat * (0.8 + rand() * 0.4), snap, fade }
    );
  }
  return particles;
}

function ringBurst(origin, t0, opt, cameraBasis) {
  const count = Math.max(40, Math.round(opt.count * BURST_SCALE));
  const baseSpeed = speedFor(opt.radius, opt.life, opt.drag);
  const b = shapeBasis(cameraBasis, 12);
  const particles = new Array(count);
  const tailColors = opt.tailColors || opt.colors;

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.05;
    const depth = (rand() - 0.5) * 0.14;
    const speed = baseSpeed * (0.95 + rand() * 0.1);
    const v = planeVel(b, Math.cos(a) * speed, Math.sin(a) * speed, depth * speed);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0 + rand() * 0.03,
      opt.life * (0.86 + rand() * 0.24),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.75 + rand() * 0.5),
      opt.drag,
      opt.gravity,
      opt.trail * (0.85 + rand() * 0.3),
      0.07,
      4,
      { color2: pickColor(tailColors), heat: opt.heat !== undefined ? opt.heat : 0.6, snap: 0.4, fade: 0.7 }
    );
  }
  return particles;
}

function heartBurst(origin, t0, opt, cameraBasis) {
  const count = Math.max(80, Math.round(opt.count * BURST_SCALE));
  const b = shapeBasis(cameraBasis, 11);
  const particles = new Array(count);
  const innerColors = opt.innerColors || opt.colors;
  const tailColors = opt.tailColors || opt.colors;

  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(a), 3);
    const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    const inner = i % 4 === 0;
    let scale = (opt.radius / 17) * (inner ? 0.56 + rand() * 0.06 : 0.92 + rand() * 0.12);
    if (!inner && i % 13 === 7) scale *= 0.35 + rand() * 0.5;
    const z = (rand() - 0.5) * 1.2;
    const px = hx * scale;
    const py = hy * scale;
    const speed = opt.speed * (0.95 + rand() * 0.09);
    const v = planeVel(b, (px / opt.radius) * speed, (py / opt.radius) * speed, (z / opt.radius) * speed);
    const color = inner ? pickColor(innerColors) : pickColor(opt.colors);

    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0 + rand() * 0.03,
      opt.life * (0.88 + rand() * 0.2),
      rand(),
      color,
      opt.size * (inner ? 0.82 : 0.86 + rand() * 0.4),
      opt.drag,
      opt.gravity,
      opt.trail,
      inner ? 0.18 : 0.08,
      inner ? 6 : 4.5,
      { color2: pickColor(tailColors), heat: inner ? 0.8 : 0.62, snap: 0.45, fade: 0.7 }
    );
  }
  return particles;
}

function starBurst(origin, t0, opt, cameraBasis) {
  const count = Math.max(80, Math.round(opt.count * BURST_SCALE));
  const b = shapeBasis(cameraBasis, 10);
  const points = [];
  const spikes = 5;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? opt.radius : opt.radius * 0.42;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const particles = new Array(count);
  const innerColors = opt.innerColors || opt.colors;
  const tailColors = opt.tailColors || opt.colors;

  for (let i = 0; i < count; i++) {
    const edge = (rand() * points.length) | 0;
    const next = (edge + 1) % points.length;
    const f = rand();
    let x = points[edge][0] * (1 - f) + points[next][0] * f;
    let y = points[edge][1] * (1 - f) + points[next][1] * f;
    const inner = i % 5 === 0;
    if (inner) {
      x *= 0.5;
      y *= 0.5;
    }
    const z = (rand() - 0.5) * 1.2;
    const speed = opt.speed * (0.95 + rand() * 0.09);
    const v = planeVel(b, (x / opt.radius) * speed, (y / opt.radius) * speed, (z / opt.radius) * speed);

    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0 + rand() * 0.03,
      opt.life * (0.88 + rand() * 0.22),
      rand(),
      inner ? pickColor(innerColors) : pickColor(opt.colors),
      opt.size * (0.82 + rand() * 0.42),
      opt.drag,
      opt.gravity,
      opt.trail,
      inner ? 0.18 : 0.08,
      inner ? 6 : 4.5,
      { color2: pickColor(tailColors), heat: inner ? 0.8 : 0.62, snap: 0.45, fade: 0.7 }
    );
  }
  return particles;
}

function snowflakeBurst(origin, t0, opt, cameraBasis) {
  const count = Math.max(120, Math.round(opt.count * BURST_SCALE));
  const b = shapeBasis(cameraBasis, 8);
  const particles = new Array(count);
  const arms = 6;
  const R = opt.radius;
  const tailColors = opt.tailColors || opt.colors;

  for (let i = 0; i < count; i++) {
    const arm = i % arms;
    const armAngle = (arm / arms) * Math.PI * 2;
    const kind = rand();
    let x;
    let y;
    if (kind < 0.42) {
      const side = rand() < 0.5 ? 1 : -1;
      const root = (0.3 + rand() * 0.52) * R;
      const bl = rand() * 0.3 * R;
      const ba = armAngle + side * (Math.PI / 3);
      x = Math.cos(armAngle) * root + Math.cos(ba) * bl;
      y = Math.sin(armAngle) * root + Math.sin(ba) * bl;
    } else if (kind < 0.52) {
      const rr = R * (0.11 + rand() * 0.06);
      const a2 = armAngle + (rand() - 0.5) * 1.1;
      x = Math.cos(a2) * rr;
      y = Math.sin(a2) * rr;
    } else {
      const r = Math.pow(rand(), 0.62) * R;
      x = Math.cos(armAngle) * r;
      y = Math.sin(armAngle) * r;
    }
    const z = (rand() - 0.5) * 1.4;
    const speed = opt.speed * (0.95 + rand() * 0.1);
    const v = planeVel(b, (x / opt.radius) * speed, (y / opt.radius) * speed, (z / opt.radius) * speed);

    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0 + rand() * 0.04,
      opt.life * (0.85 + rand() * 0.3),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.72 + rand() * 0.5),
      opt.drag,
      opt.gravity,
      opt.trail,
      0.28 + rand() * 0.5,
      8 + rand() * 8,
      { color2: pickColor(tailColors), heat: 0.32 + rand() * 0.3, snap: 0.45, fade: 0.68 }
    );
  }
  return particles;
}

function crossetteBurst(origin, t0, opt) {
  const comets = Math.max(6, Math.round(opt.comets * BURST_SCALE));
  const dirs = fibDirections(comets);
  const particles = [];
  const splitTime = 0.82;

  for (let i = 0; i < comets; i++) {
    const [dx, dy0, dz] = dirs[i];
    const dy = Math.abs(dy0) * 0.9 + 0.12;
    const l = Math.hypot(dx, dy, dz) || 1;
    const speed = opt.speed * (0.92 + rand() * 0.16);
    const v = { x: (dx / l) * speed, y: (dy / l) * speed, z: (dz / l) * speed };
    const color = pickColor(opt.colors);
    const tail = pickColor(opt.colors);

    particles.push(makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0, splitTime, rand(), color,
      opt.size * 1.25, opt.drag, opt.gravity, opt.trail * 1.5, 0.05, 4,
      { color2: tail, heat: 0.8, snap: 0.6, fade: 0.85 }
    ));

    const split = motionAt(origin, v, splitTime, opt.drag, opt.gravity);
    flashParticle(particles, split, t0 + splitTime, CREAM, color, 0.12, 1.25);
    flashParticle(particles, split, t0 + splitTime, color, tail, 0.18, 1.0);

    const childCount = Math.max(4, Math.round(12 * BURST_SCALE));
    for (let c = 0; c < childCount; c++) {
      const a = rand() * Math.PI * 2;
      const bb = Math.acos(rand() * 2 - 1);
      const cs = opt.childSpeed * (0.82 + rand() * 0.42);
      particles.push(makeParticle(
        split.x, split.y, split.z,
        Math.sin(bb) * Math.cos(a) * cs,
        Math.cos(bb) * cs,
        Math.sin(bb) * Math.sin(a) * cs,
        t0 + splitTime + rand() * 0.025,
        1.5 * (0.82 + rand() * 0.36),
        rand(),
        c % 4 === 0 ? pickColor([WHITE]) : color,
        opt.size * 0.84 * (0.8 + rand() * 0.38),
        1.3, 2.2, 0.14,
        0.22, 8,
        { color2: tail, heat: 0.8, snap: 0.65, fade: 0.7 }
      ));
    }
  }
  return particles;
}

function palmBurst(origin, t0, opt) {
  const fronds = Math.max(6, Math.round(9 * BURST_SCALE));
  const followers = LOW_POWER ? 12 : 22;
  const particles = [];
  const baseSpeed = speedFor(opt.radius, opt.expand || opt.life, opt.drag);
  const tailColors = opt.tailColors || opt.colors;
  const beadColors = opt.beadColors || [CREAM, GOLD_SOFT];
  const puff = [];

  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rand() * 0.22;
    const up = 0.55 + rand() * 0.45;
    const dx = Math.cos(a) * (1 - up * 0.5);
    const dz = Math.sin(a) * (1 - up * 0.5);
    const l = Math.hypot(dx, up, dz) || 1;
    const ux = dx / l;
    const uy = up / l;
    const uz = dz / l;
    const speed = baseSpeed * (0.9 + rand() * 0.2);
    const color = pickColor(opt.colors);
    const tail = pickColor(tailColors);

    // Main frond: a long tapered comet that droops under gravity.
    particles.push(makeParticle(
      origin.x, origin.y, origin.z,
      ux * speed, uy * speed, uz * speed,
      t0, opt.life * (0.94 + rand() * 0.12), rand(), color,
      opt.size * 1.25, opt.drag, opt.gravity, opt.trail * 1.8, 0.05, 4,
      { color2: tail, heat: 0.75, snap: 0.6, fade: 0.64 }
    ));

    // Followers leave later and slower, tracing each frond back to the core.
    for (let k = 1; k <= followers; k++) {
      const f2 = k / (followers + 1);
      const delay = f2 * 0.42;
      const mult = 0.92 - f2 * 0.64;
      const bead = k % 3 === 0;
      const yaw = (rand() - 0.5) * 0.16;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      particles.push(makeParticle(
        origin.x + (rand() - 0.5) * 0.3,
        origin.y + (rand() - 0.5) * 0.3,
        origin.z + (rand() - 0.5) * 0.3,
        (ux * cy - uz * sy) * speed * mult + (rand() - 0.5) * 0.9,
        uy * speed * mult + (rand() - 0.5) * 0.9,
        (ux * sy + uz * cy) * speed * mult + (rand() - 0.5) * 0.9,
        t0 + delay + rand() * 0.03,
        Math.max(0.6, opt.life * (0.85 + rand() * 0.3) - delay * 0.4),
        rand(),
        bead ? pickColor(beadColors) : color,
        opt.size * (bead ? 0.92 : 0.62) * (0.8 + rand() * 0.4),
        opt.drag, opt.gravity,
        opt.trail * (0.75 + rand() * 0.5),
        bead ? 0.45 : 0.12,
        bead ? 9 : 5,
        { color2: tail, heat: bead ? 0.85 : 0.55, snap: 0.48, fade: 0.66 }
      ));
    }
  }

  // Small bright core puff inside the fronds.
  const coreCount = Math.round(140 * LAYER_K);
  const dirs = fibDirections(coreCount);
  const coreSpeed = speedFor(6.5, 2.0, 1.1);
  for (let i = 0; i < coreCount; i++) {
    const [dx, dy, dz] = dirs[i];
    const sp = coreSpeed * (0.92 + rand() * 0.16);
    puff.push(makeParticle(
      origin.x, origin.y, origin.z,
      dx * sp, dy * sp, dz * sp,
      t0 + 0.04 + rand() * 0.03,
      2.0 * (0.82 + rand() * 0.3),
      rand(),
      pickColor(opt.coreColors || [GOLD_SOFT, colors2First(opt), GOLD]),
      opt.size * 0.72 * (0.75 + rand() * 0.5),
      1.1, 2.6, 0.16,
      0.25, 7,
      { color2: pickColor([AMBER, GOLD]), heat: 0.7, snap: 0.45, fade: 0.68 }
    ));
  }
  return particles.concat(puff);
}

function colors2First(opt) {
  return opt.tailColors && opt.tailColors[0] ? opt.tailColors[0] : GOLD_SOFT;
}

function spiralBurst(origin, t0, opt, cameraBasis) {
  const count = Math.max(90, Math.round(opt.count * BURST_SCALE));
  const particles = new Array(count);
  const b = shapeBasis(cameraBasis, 14);
  const baseSpeed = speedFor(opt.radius, opt.life, opt.drag);
  const strandColors = [opt.colors[0], opt.colors[1] || opt.colors[0], opt.colors[2] || opt.colors[0]];
  const tailColors = opt.tailColors || opt.colors;

  for (let i = 0; i < count; i++) {
    const strand = i % 3;
    const f = (i + rand()) / count;
    const a = f * Math.PI * 4.6 + (strand / 3) * Math.PI * 2;
    const r = 0.16 + 0.84 * f;
    const z = Math.sin(a * 0.5 + strand * 2.1) * 0.34 * r;
    const jitterR = 0.94 + rand() * 0.12;
    const sp = baseSpeed * jitterR;
    const v = planeVel(b, Math.cos(a) * r * sp, Math.sin(a) * r * sp, z * sp);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0 + rand() * 0.035,
      opt.life * (0.86 + rand() * 0.22),
      rand(),
      pickColor([strandColors[strand]]),
      opt.size * (0.78 + rand() * 0.45),
      opt.drag,
      opt.gravity,
      opt.trail * (0.85 + rand() * 0.3),
      0.12,
      6,
      { color2: pickColor(tailColors), heat: 0.62, snap: 0.45, fade: 0.7 }
    );
  }
  return particles;
}

function doubleBurst(origin, t0, opt) {
  const innerCount = Math.round(300 * LAYER_K);
  const coreCount = Math.round(70 * LAYER_K);
  return [
    ...sphereBurst(origin, t0, {
      ...opt,
      count: innerCount,
      radius: opt.radius * 0.52,
      life: opt.life * 0.82,
      colors: opt.colors2,
      coreColors: [WHITE],
      coreShare: 0.12,
      size: opt.size * 0.92,
      trail: opt.trail * 0.8,
      heat: 0.78,
      flicker: 0.16,
    }),
    ...sphereBurst(origin, t0 + 0.02, {
      ...opt,
      count: coreCount,
      radius: opt.radius * 0.28,
      life: opt.life * 0.6,
      colors: [WHITE],
      coreColors: null,
      size: opt.size * 0.7,
      trail: opt.trail * 0.6,
      flicker: 0.65,
      twinkle: 12,
      heat: 0.9,
    }),
    ...sphereBurst(origin, t0 + 0.11, {
      ...opt,
      count: opt.count,
      radius: opt.radius,
      life: opt.life,
      flicker: 0.05,
      heat: 0.55,
    }),
  ];
}

const BASE = {
  count: 900,
  radius: 17,
  life: 2.5,
  drag: 1.0,
  gravity: 1.8,
  size: 0.56,
  trail: 0.13,
  flicker: 0.05,
  twinkle: 4,
  thickness: 0.12,
  upper: false,
};

export const SHELL_TYPES = [
  { id: 'peony', label: 'Пион' },
  { id: 'chrysanthemum', label: 'Хризантема' },
  { id: 'willow', label: 'Ива' },
  { id: 'palm', label: 'Пальма' },
  { id: 'ring', label: 'Кольцо' },
  { id: 'heart', label: 'Сердце' },
  { id: 'star', label: 'Звезда' },
  { id: 'snowflake', label: 'Снежинка' },
  { id: 'crossette', label: 'Кроссет' },
  { id: 'crackle', label: 'Треск' },
  { id: 'double', label: 'Двойной' },
  { id: 'spiral', label: 'Спираль' },
];

export function shellLabel(id) {
  const t = SHELL_TYPES.find((x) => x.id === id);
  return t ? t.label : 'Залп';
}

function buildBurst(type, origin, t0, colors, colors2, cameraBasis) {
  const parts = [];
  const inner = Math.max(20, Math.round(180 * LAYER_K));
  switch (type) {
    case 'chrysanthemum': {
      parts.push(...sphereBurst(origin, t0, {
        ...BASE, colors, tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 760, radius: 18.5, life: 3.0, drag: 0.95, gravity: 2.4,
        size: 0.48, trail: 0.28, flicker: 0.2, twinkle: 7, heat: 0.55, snap: 0.4,
      }));
      parts.push(...sphereBurst(origin, t0 + 0.05, {
        ...BASE, colors: [WHITE, CREAM, ...colors.slice(0, 2)], coreColors: null,
        count: 190, radius: 18.8, life: 3.15, drag: 0.95, gravity: 2.4,
        size: 0.38, trail: 0.2, flicker: 0.95, twinkle: 16, heat: 0.85, snap: 0.7,
      }));
      if (!LOW_POWER) {
        parts.push(...sphereBurst(origin, t0, {
          ...BASE, colors: colors2, tailColors: colors2,
          count: 160, radius: 10, life: 2.3, drag: 1.0, gravity: 2.0,
          size: 0.44, trail: 0.16, flicker: 0.1, twinkle: 5, heat: 0.75,
        }));
      }
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'willow': {
      parts.push(...sphereBurst(origin, t0, {
        ...BASE, colors: [GOLD, GOLD_SOFT, colors[0], AMBER], tailColors: [AMBER, colors[0]],
        count: 560, radius: 16, expand: 1.45, life: 4.3, drag: 0.78, gravity: 5.2,
        size: 0.4, trail: 0.46, flicker: 0.06, twinkle: 2.5, heat: 0.32, snap: 0.2, fade: 0.58,
      }));
      parts.push(...sphereBurst(origin, t0 + 0.04, {
        ...BASE, colors: [GOLD_SOFT, colors[1] || GOLD], tailColors: [AMBER, GOLD],
        count: inner, radius: 8.5, expand: 1.2, life: 3.4, drag: 0.85, gravity: 4.4,
        size: 0.34, trail: 0.34, flicker: 0.1, twinkle: 3, heat: 0.4, snap: 0.2, fade: 0.6,
      }));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'palm': {
      parts.push(...palmBurst(origin, t0, {
        ...BASE, colors: [GOLD_SOFT, GOLD, colors[0], CREAM],
        tailColors: [GOLD, AMBER, colors[0]],
        radius: 17, expand: 1.15, life: 3.3, drag: 1.0, gravity: 4.4,
        size: 0.56, trail: 0.34,
      }));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'ring': {
      parts.push(...ringBurst(origin, t0, {
        ...BASE, colors, tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 380, radius: 15.5, life: 2.4, drag: 1.1, gravity: 1.4,
        size: 0.52, trail: 0.16, heat: 0.65,
      }, cameraBasis));
      parts.push(...ringBurst(origin, t0 + 0.05, {
        ...BASE, colors: colors2, tailColors: colors2,
        count: Math.round(150 * LAYER_K), radius: 9.2, life: 2.1, drag: 1.1, gravity: 1.3,
        size: 0.44, trail: 0.13, heat: 0.75,
      }, cameraBasis));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'heart': {
      parts.push(...heartBurst(origin, t0, {
        ...BASE, colors, innerColors: colors2, tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 480, radius: 15.5, speed: 16, life: 2.8, drag: 1.0, gravity: 1.4,
        size: 0.58, trail: 0.16,
      }, cameraBasis));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'star': {
      parts.push(...starBurst(origin, t0, {
        ...BASE, colors, innerColors: colors2, tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 470, radius: 16.5, speed: 16.5, life: 2.85, drag: 1.0, gravity: 1.5,
        size: 0.56, trail: 0.16,
      }, cameraBasis));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'snowflake': {
      parts.push(...snowflakeBurst(origin, t0, {
        ...BASE, colors: [ICE, ICE, WHITE, ICE_DEEP, ...colors.slice(0, 1)],
        tailColors: [ICE_DEEP, colors[1] || ICE_DEEP],
        count: 620, radius: 16.5, speed: 15.5, life: 3.1, drag: 1.0, gravity: 1.15,
        size: 0.44, trail: 0.15,
      }, cameraBasis));
      parts.push(...snowflakeBurst(origin, t0 + 0.04, {
        ...BASE, colors: colors2, tailColors: colors2,
        count: Math.round(120 * LAYER_K), radius: 8.5, speed: 15.5, life: 2.4, drag: 1.0, gravity: 1.1,
        size: 0.36, trail: 0.12,
      }, cameraBasis));
      burstFlash(parts, origin, t0, colors, true);
      break;
    }
    case 'crossette': {
      parts.push(...crossetteBurst(origin, t0, {
        ...BASE, colors, tailColors: colors2,
        comets: 16, speed: 17, drag: 1.0, gravity: 2.2, size: 0.62, trail: 0.26, childSpeed: 12.0,
      }));
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'crackle': {
      parts.push(...sphereBurst(origin, t0, {
        ...BASE, colors: [colors[0], colors[1] || colors[0], WHITE], tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 560, radius: 14.5, life: 2.2, drag: 1.35, gravity: 2.2,
        size: 0.42, trail: 0.1, flicker: 0.55, twinkle: 18, heat: 0.78, snap: 0.65, fade: 0.65,
      }));
      if (!LOW_POWER) {
        parts.push(...sphereBurst(origin, t0 + 0.03, {
          ...BASE, colors: colors2, tailColors: colors2,
          count: 180, radius: 8.5, life: 1.8, drag: 1.35, gravity: 2.0,
          size: 0.38, trail: 0.09, flicker: 0.95, twinkle: 24, heat: 0.85, snap: 0.7, fade: 0.65,
        }));
      }
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'double': {
      parts.push(...doubleBurst(origin, t0, {
        ...BASE, colors, colors2, count: 620, radius: 18.2, life: 2.6, drag: 1.0, gravity: 2.0,
        size: 0.54, trail: 0.16,
      }));
      burstFlash(parts, origin, t0, colors2);
      flashParticle(parts, origin, t0 + 0.11, CREAM, colors[0], 0.12, 1.1);
      break;
    }
    case 'spiral': {
      parts.push(...spiralBurst(origin, t0, {
        ...BASE, colors, tailColors: [colors[2] || colors[0], colors[1] || colors[0]],
        count: 640, radius: 16, life: 2.8, drag: 1.0, gravity: 1.8,
        size: 0.52, trail: 0.2,
      }, cameraBasis));
      if (!LOW_POWER) {
        parts.push(...sphereBurst(origin, t0 + 0.05, {
          ...BASE, colors: [WHITE, ...colors], tailColors: colors,
          count: 100, radius: 5.5, life: 1.9, drag: 1.2, gravity: 1.6,
          size: 0.38, trail: 0.12, flicker: 0.7, twinkle: 12, heat: 0.85,
        }));
      }
      burstFlash(parts, origin, t0, colors);
      break;
    }
    case 'peony':
    default: {
      parts.push(...sphereBurst(origin, t0, {
        ...BASE, colors, tailColors: [colors[1] || colors[0], colors[2] || colors[0]],
        count: 760, radius: 17.2, life: 2.55, drag: 1.0, gravity: 1.8,
        size: 0.58, trail: 0.14, flicker: 0.05, twinkle: 4, heat: 0.75, snap: 0.4,
      }));
      parts.push(...sphereBurst(origin, t0 + 0.03, {
        ...BASE, colors: colors2, tailColors: colors2, coreColors: [WHITE], coreShare: 0.2,
        count: inner, radius: 9.4, life: 1.95, drag: 1.05, gravity: 1.6,
        size: 0.46, trail: 0.11, flicker: 0.18, twinkle: 6, heat: 0.72, snap: 0.55,
      }));
      burstFlash(parts, origin, t0, colors);
      break;
    }
  }
  return parts;
}

export function randomPalette() {
  return PALETTE_COLORS[(rand() * PALETTE_COLORS.length) | 0];
}

export function paletteColors(index) {
  return PALETTE_COLORS[((index | 0) % PALETTE_COLORS.length + PALETTE_COLORS.length) % PALETTE_COLORS.length];
}

export function launchShell(type, target, time, palette, cameraBasis) {
  const colors = palette || randomPalette();
  const colors2 = randomPalette();

  const start = new THREE.Vector3(
    target.x * 0.55 + (rand() - 0.5) * 16,
    1.4,
    -18.5 + rand() * 3.5
  );
  const dist = start.distanceTo(target);
  const flight = Math.min(1.65, 0.85 + dist * 0.011);
  const g = 2.2;

  const vx = (target.x - start.x) / flight;
  const vz = (target.z - start.z) / flight;
  const vy = (target.y - start.y + 0.5 * g * flight * flight) / flight;
  const v = { x: vx, y: vy, z: vz };

  const particles = [];
  flashParticle(particles, start, time, GOLD_SOFT, AMBER, 0.13, 1.0);

  // Thin comet head: the shader draws a narrow core and a soft halo.
  particles.push(makeParticle(
    start.x, start.y, start.z,
    vx, vy, vz,
    time, flight + 0.04, rand(), ROCKET_HOT,
    0.44, 0.06, g, 0.32, 0.04, 8,
    { color2: GOLD, heat: 1.0, snap: 0.7, fade: 0.99 }
  ));

  // Short-lived sparks shed along the flight path.
  const trailCount = Math.max(14, Math.round(30 * BURST_SCALE));
  for (let i = 0; i < trailCount; i++) {
    const f = (i + 0.4) / trailCount;
    const age = f * flight;
    const p = motionAt(start, v, age, 0.06, g);
    particles.push(makeParticle(
      p.x + (rand() - 0.5) * 0.3,
      p.y + (rand() - 0.5) * 0.3,
      p.z + (rand() - 0.5) * 0.3,
      (rand() - 0.5) * 1.4,
      -0.8 - rand() * 1.6,
      (rand() - 0.5) * 1.4,
      time + age,
      0.34 + rand() * 0.3,
      rand(),
      i % 3 === 0 ? CREAM : i % 2 === 0 ? GOLD_SOFT : GOLD,
      0.3 * (0.8 + rand() * 0.5),
      2.2, 1.5, 0.16,
      0.35 + rand() * 0.35,
      10,
      { color2: AMBER, heat: 0.65, snap: 0.5, fade: 0.62 }
    ));
  }

  const burstTime = time + flight;
  const burst = buildBurst(type, target, burstTime, colors, colors2, cameraBasis);

  return {
    particles: particles.concat(burst),
    burstTime,
    origin: target,
    start,
    color: colors[0],
    type,
  };
}

export function makeTextParticles(points, center, t0, basis) {
  const n = points.length;
  if (!n) return [];

  const right = basis.right;
  const up = basis.up;
  const fwd = basis.forward || { x: 0, y: 0, z: -1 };
  const warm = [CREAM, GOLD_SOFT, GOLD, CREAM, WHITE];
  const cool = [WHITE, ICE, ICE_DEEP];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(0.001, maxX - minX);
  const spanY = Math.max(0.001, maxY - minY);

  // Keep spark size proportional to the word height so long words on narrow
  // phone screens stay readable instead of merging into blobs.
  const sizeK = Math.max(0.5, Math.min(1.35, spanY / 8.5));
  const scatterCount = Math.max(12, Math.round(n * 0.065));
  const particles = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const u = (p.x - minX) / spanX;
    const v = (p.y - minY) / spanY;
    const isEdge = p.edge;
    const useCool = rand() < (isEdge ? 0.24 : 0.1);
    const color = useCool ? pickColor(cool) : pickColor(warm);
    const tail = useCool ? pickColor([ICE_DEEP]) : pickColor([AMBER, GOLD]);

    const depth = (v - 0.5) * 0.8 + (rand() - 0.5) * 0.3;
    const wx = center.x + right.x * p.x + up.x * p.y + fwd.x * depth;
    const wy = center.y + right.y * p.x + up.y * p.y + fwd.y * depth;
    const wz = center.z + right.z * p.x + up.z * p.y + fwd.z * depth;
    const delay = u * 0.44 + (1 - v) * 0.04 + rand() * 0.03;

    particles.push(makeParticle(
      wx + (rand() - 0.5) * 0.12,
      wy + (rand() - 0.5) * 0.12,
      wz + (rand() - 0.5) * 0.2,
      (rand() - 0.5) * 0.1,
      (rand() - 0.5) * 0.1,
      (rand() - 0.5) * 0.08,
      t0 + delay,
      4.6 + rand() * 0.9,
      rand(),
      color,
      (useCool ? 0.55 : 0.64) * sizeK * (0.9 + rand() * 0.25),
      1.4,
      0.18,
      0.06,
      0.05 + rand() * 0.1,
      4 + rand() * 3,
      { color2: tail, heat: useCool ? 0.45 : 0.85, snap: 0.7, fade: 0.62, drift: 0.2 }
    ));
  }

  // A few loose sparks drifting around the letters.
  for (let i = 0; i < scatterCount; i++) {
    const x = minX + (rand() - 0.5) * spanX * 1.24;
    const y = minY + (rand() - 0.5) * spanY * 1.3;
    const depth = (rand() - 0.5) * 2.4;
    const wx = center.x + right.x * x + up.x * y + fwd.x * depth;
    const wy = center.y + right.y * x + up.y * y + fwd.y * depth;
    const wz = center.z + right.z * x + up.z * y + fwd.z * depth;
    const color = pickColor(rand() < 0.4 ? cool : warm);
    particles.push(makeParticle(
      wx, wy, wz,
      (rand() - 0.5) * 0.5,
      (rand() - 0.5) * 0.4 - 0.1,
      (rand() - 0.5) * 0.4,
      t0 + 0.12 + rand() * 0.7,
      3.1 + rand() * 1.5,
      rand(),
      color,
      0.28 + rand() * 0.14,
      1.25,
      0.22,
      0.05,
      0.4 + rand() * 0.3,
      8 + rand() * 5,
      { color2: pickColor([AMBER, ICE_DEEP]), heat: 0.7, snap: 0.6, fade: 0.58, drift: 0.55 }
    ));
  }

  flashParticle(particles, center, t0 + 0.02, CREAM, GOLD_SOFT, 0.15, 1.25);
  flashParticle(particles, center, t0 + 0.08, GOLD_SOFT, AMBER, 0.2, 0.9);

  return particles;
}

// Finale events are authored in safe-sky coordinates: u in [-1, 1] across the
// free sky window, v in [0, 1] from the roofline up to the top margin. The
// scene converts them to world space, so the show adapts to any aspect ratio.
export function finaleTimeline(now) {
  const plan = [];
  const palette = randomPalette();
  const types = SHELL_TYPES.map((t) => t.id);

  // Opening salvo before the text.
  for (let i = 0; i < 14; i++) {
    const t = i * 0.6 + rand() * 0.16;
    const side = i % 2 === 0 ? -1 : 1;
    plan.push({
      at: t,
      type: types[(rand() * types.length) | 0],
      u: side * (0.36 + rand() * 0.42),
      v: 0.28 + rand() * 0.58,
      palette: rand() < 0.55 ? palette : randomPalette(),
    });
  }

  plan.push({ at: 9.4, text: true });
  // Low side bursts frame the word without crossing it.
  plan.push({ at: 11.7, type: 'double', u: -0.72, v: 0.3, palette: PALETTE_COLORS[1] });
  plan.push({ at: 12.2, type: 'double', u: 0.72, v: 0.3, palette: PALETTE_COLORS[0] });
  plan.push({ at: 13.0, type: 'ring', u: -0.76, v: 0.26, palette: PALETTE_COLORS[2] });
  plan.push({ at: 13.3, type: 'ring', u: 0.76, v: 0.26, palette: PALETTE_COLORS[4] });

  // Grand finish after the word has faded.
  plan.push({ at: 15.1, type: 'palm', u: 0.0, v: 0.88, palette: PALETTE_COLORS[0] });
  plan.push({ at: 15.7, type: 'willow', u: -0.68, v: 0.56, palette: PALETTE_COLORS[0] });
  plan.push({ at: 15.7, type: 'willow', u: 0.68, v: 0.56, palette: PALETTE_COLORS[0] });
  plan.push({ at: 16.5, type: 'snowflake', u: 0.0, v: 0.8, palette: PALETTE_COLORS[1] });
  plan.push({ at: 17.2, type: 'crackle', u: -0.78, v: 0.42, palette: PALETTE_COLORS[1] });
  plan.push({ at: 17.2, type: 'crackle', u: 0.78, v: 0.42, palette: PALETTE_COLORS[1] });
  plan.push({ at: 18.0, type: 'peony', u: -0.34, v: 0.78, palette: PALETTE_COLORS[2] });
  plan.push({ at: 18.0, type: 'heart', u: 0.0, v: 0.74, palette: PALETTE_COLORS[2] });
  plan.push({ at: 18.0, type: 'peony', u: 0.34, v: 0.78, palette: PALETTE_COLORS[2] });
  plan.push({ at: 19.0, type: 'double', u: 0.0, v: 0.86, palette: PALETTE_COLORS[4] });
  plan.push({ at: 19.6, type: 'chrysanthemum', u: -0.64, v: 0.66, palette: PALETTE_COLORS[0] });
  plan.push({ at: 19.6, type: 'chrysanthemum', u: 0.64, v: 0.66, palette: PALETTE_COLORS[0] });
  plan.push({ at: 20.4, type: 'palm', u: 0.0, v: 0.9, palette: PALETTE_COLORS[0] });
  plan.push({ at: 20.8, type: 'star', u: -0.42, v: 0.7, palette: PALETTE_COLORS[1] });
  plan.push({ at: 20.8, type: 'star', u: 0.42, v: 0.7, palette: PALETTE_COLORS[1] });

  return plan;
}
