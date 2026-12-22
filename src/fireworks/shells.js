// Shell library: procedural bursts, rockets, comets and text formation.
import * as THREE from 'three';
import { BURST_SCALE, PALETTES } from '../config.js';

const PALETTE_COLORS = PALETTES.map((p) => p.colors.map((hex) => new THREE.Color(hex)));
const GOLD = new THREE.Color('#ffd27a');
const WHITE = new THREE.Color('#fff3d6');
const ICE = new THREE.Color('#bfe8ff');

const rand = Math.random;

function pickColor(colors) {
  return colors[(rand() * colors.length) | 0];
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

function makeParticle(px, py, pz, vx, vy, vz, t0, life, seed, color, size, drag, gravity, trail, flicker, twinkle) {
  return { px, py, pz, vx, vy, vz, t0, life, seed, color, size, drag, gravity, trail, flicker, twinkle };
}

function sphereBurst(origin, t0, opt) {
  const count = Math.max(24, Math.round(opt.count * BURST_SCALE));
  const dirs = fibDirections(count);
  const baseSpeed = speedFor(opt.radius, opt.expand || opt.life, opt.drag);
  const particles = new Array(count);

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

    const speed = baseSpeed * (0.93 + rand() * 0.15);
    const life = opt.life * (0.82 + rand() * 0.3);
    const color = pickColor(opt.colors);

    particles[i] = makeParticle(
      origin.x + dx * 0.4,
      origin.y + dy * 0.4,
      origin.z + dz * 0.4,
      dx * speed,
      dy * speed,
      dz * speed,
      t0 + rand() * 0.035,
      life,
      rand(),
      color,
      opt.size * (0.75 + rand() * 0.55),
      opt.drag,
      opt.gravity,
      opt.trail * (0.8 + rand() * 0.4),
      opt.flicker * (0.55 + rand() * 0.45),
      opt.twinkle * (0.7 + rand() * 0.6)
    );
  }
  return particles;
}

function ringBurst(origin, t0, opt) {
  const count = Math.max(40, Math.round(opt.count * BURST_SCALE));
  const baseSpeed = speedFor(opt.radius, opt.life, opt.drag);
  const n = new THREE.Vector3(rand() * 0.5, (rand() - 0.5) * 0.7, 1).normalize();
  const u = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  const particles = new Array(count);

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.04;
    const dx = u.x * Math.cos(a) + v.x * Math.sin(a) + n.x * (rand() - 0.5) * 0.09;
    const dy = u.y * Math.cos(a) + v.y * Math.sin(a) + n.y * (rand() - 0.5) * 0.09;
    const dz = u.z * Math.cos(a) + v.z * Math.sin(a) + n.z * (rand() - 0.5) * 0.09;
    const l = Math.hypot(dx, dy, dz) || 1;
    const speed = baseSpeed * (0.95 + rand() * 0.1);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      (dx / l) * speed, (dy / l) * speed, (dz / l) * speed,
      t0 + rand() * 0.03,
      opt.life * (0.85 + rand() * 0.25),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.8 + rand() * 0.5),
      opt.drag,
      opt.gravity,
      opt.trail * (0.85 + rand() * 0.3),
      0.06,
      4
    );
  }
  return particles;
}

function heartBurst(origin, t0, opt) {
  const count = Math.max(80, Math.round(opt.count * BURST_SCALE));
  const particles = new Array(count);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(a), 3);
    const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    const scale = (opt.radius / 17) * (0.92 + rand() * 0.12);
    const dz = (rand() - 0.5) * 2.6;
    const speed = opt.speed * (0.96 + rand() * 0.08);
    const l = Math.hypot(hx * scale, hy * scale, dz) || 1;
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      (hx * scale / l) * speed,
      (hy * scale / l) * speed,
      (dz / l) * speed,
      t0 + rand() * 0.03,
      opt.life * (0.9 + rand() * 0.18),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.8 + rand() * 0.5),
      opt.drag,
      opt.gravity,
      opt.trail,
      0.08,
      5
    );
  }
  return particles;
}

function starBurst(origin, t0, opt) {
  const count = Math.max(80, Math.round(opt.count * BURST_SCALE));
  const points = [];
  const spikes = 5;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? opt.radius : opt.radius * 0.42;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const particles = new Array(count);
  for (let i = 0; i < count; i++) {
    const edge = (rand() * points.length) | 0;
    const next = (edge + 1) % points.length;
    const f = rand();
    const x = points[edge][0] * (1 - f) + points[next][0] * f;
    const y = points[edge][1] * (1 - f) + points[next][1] * f;
    const dz = (rand() - 0.5) * 2.4;
    const l = Math.hypot(x, y, dz) || 1;
    const speed = opt.speed * (0.96 + rand() * 0.08);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      (x / l) * speed, (y / l) * speed, (dz / l) * speed,
      t0 + rand() * 0.03,
      opt.life * (0.9 + rand() * 0.2),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.8 + rand() * 0.5),
      opt.drag,
      opt.gravity,
      opt.trail,
      0.08,
      5
    );
  }
  return particles;
}

function snowflakeBurst(origin, t0, opt) {
  const count = Math.max(120, Math.round(opt.count * BURST_SCALE));
  const particles = new Array(count);
  const arms = 6;

  for (let i = 0; i < count; i++) {
    const arm = i % arms;
    const armAngle = (arm / arms) * Math.PI * 2;
    const r = Math.pow(rand(), 0.7) * opt.radius;
    const branch = rand();
    let angle = armAngle;
    let radius = r;

    if (branch < 0.34 && r > opt.radius * 0.25) {
      const dir = rand() < 0.5 ? 1 : -1;
      angle = armAngle + dir * (0.75 + rand() * 0.25);
      radius = r * (0.72 + rand() * 0.22);
    }

    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const dz = (rand() - 0.5) * 2.2;
    const l = Math.hypot(x, y, dz) || 1;
    const speed = opt.speed * (0.95 + rand() * 0.1);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      (x / l) * speed, (y / l) * speed, (dz / l) * speed,
      t0 + rand() * 0.04,
      opt.life * (0.85 + rand() * 0.3),
      rand(),
      pickColor(opt.colors),
      opt.size * (0.7 + rand() * 0.55),
      opt.drag,
      opt.gravity,
      opt.trail,
      0.35 + rand() * 0.5,
      8 + rand() * 8
    );
  }
  return particles;
}

function crossetteBurst(origin, t0, opt) {
  const comets = Math.max(6, Math.round(opt.comets * BURST_SCALE));
  const dirs = fibDirections(comets);
  const particles = [];
  const splitTime = 0.72;

  for (let i = 0; i < comets; i++) {
    const [dx, dy0, dz] = dirs[i];
    const dy = Math.abs(dy0) * 0.9 + 0.12;
    const l = Math.hypot(dx, dy, dz) || 1;
    const speed = opt.speed * (0.92 + rand() * 0.16);
    const v = { x: (dx / l) * speed, y: (dy / l) * speed, z: (dz / l) * speed };
    const color = pickColor(opt.colors);

    particles.push(makeParticle(
      origin.x, origin.y, origin.z,
      v.x, v.y, v.z,
      t0, splitTime, rand(), color,
      opt.size * 1.25, opt.drag, opt.gravity, opt.trail * 1.4, 0.05, 4
    ));

    const split = motionAt(origin, v, splitTime, opt.drag, opt.gravity);
    const childCount = Math.max(3, Math.round(5 * BURST_SCALE));
    for (let c = 0; c < childCount; c++) {
      const a = rand() * Math.PI * 2;
      const b = Math.acos(rand() * 2 - 1);
      const cs = opt.childSpeed * (0.8 + rand() * 0.5);
      particles.push(makeParticle(
        split.x, split.y, split.z,
        Math.sin(b) * Math.cos(a) * cs,
        Math.cos(b) * cs,
        Math.sin(b) * Math.sin(a) * cs,
        t0 + splitTime,
        1.35 * (0.8 + rand() * 0.4),
        rand(), color,
        opt.size * 0.8, 1.3, 2.2, 0.12, 0.2, 7
      ));
    }
  }
  return particles;
}

function palmBurst(origin, t0, opt) {
  const fronds = Math.max(6, Math.round(9 * BURST_SCALE));
  const particles = [];
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rand() * 0.2;
    const up = 0.55 + rand() * 0.45;
    const dx = Math.cos(a) * (1 - up * 0.55);
    const dz = Math.sin(a) * (1 - up * 0.55);
    const l = Math.hypot(dx, up, dz) || 1;
    const maxSpeed = speedFor(opt.radius, opt.expand || opt.life, opt.drag);
    const color = pickColor(opt.colors);

    for (let i = 0; i < 42 * BURST_SCALE; i++) {
      const f2 = 0.55 + rand() * 0.45;
      const speed = maxSpeed * f2;
      particles.push(makeParticle(
        origin.x, origin.y, origin.z,
        (dx / l) * speed, (up / l) * speed, (dz / l) * speed,
        t0 + rand() * 0.05,
        opt.life * (0.75 + rand() * 0.35),
        rand(), color,
        opt.size * (0.7 + rand() * 0.6),
        opt.drag, opt.gravity,
        opt.trail * (0.8 + rand() * 0.5),
        0.05, 4
      ));
    }
  }
  return particles;
}

function spiralBurst(origin, t0, opt) {
  const count = Math.max(80, Math.round(opt.count * BURST_SCALE));
  const particles = new Array(count);
  const baseSpeed = speedFor(opt.radius, opt.life, opt.drag);
  for (let i = 0; i < count; i++) {
    const f = i / count;
    const y = 1 - 2 * f;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = f * Math.PI * 9.0;
    const dx = Math.cos(a) * r;
    const dz = Math.sin(a) * r;
    const speed = baseSpeed * (0.95 + rand() * 0.1);
    particles[i] = makeParticle(
      origin.x, origin.y, origin.z,
      dx * speed, y * speed, dz * speed,
      t0 + rand() * 0.03,
      opt.life * (0.88 + rand() * 0.22),
      rand(), pickColor(opt.colors),
      opt.size * (0.8 + rand() * 0.5),
      opt.drag, opt.gravity, opt.trail, 0.1, 5
    );
  }
  return particles;
}

function doubleBurst(origin, t0, opt) {
  return [
    ...sphereBurst(origin, t0, {
      ...opt,
      count: opt.count * 0.45,
      radius: opt.radius * 0.52,
      life: opt.life * 0.82,
      colors: opt.colors2,
      flicker: 0.2,
    }),
    ...sphereBurst(origin, t0 + 0.08, {
      ...opt,
      count: opt.count * 0.7,
      radius: opt.radius,
      life: opt.life,
      flicker: 0.05,
    }),
  ];
}

const BASE = {
  count: 900,
  radius: 17,
  life: 2.5,
  drag: 1.0,
  gravity: 1.8,
  size: 0.5,
  trail: 0.10,
  flicker: 0.06,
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

function buildBurst(type, origin, t0, colors, colors2) {
  switch (type) {
    case 'chrysanthemum':
      return sphereBurst(origin, t0, { ...BASE, colors, count: 920, radius: 18, life: 2.9, drag: 0.95, gravity: 2.4, size: 0.42, trail: 0.2, flicker: 0.25, twinkle: 8 });
    case 'willow':
      return sphereBurst(origin, t0, { ...BASE, colors: [GOLD, GOLD, WHITE, ...colors.slice(0, 1)], count: 600, radius: 15, expand: 1.35, life: 4.0, drag: 0.9, gravity: 4.6, size: 0.3, trail: 0.34, flicker: 0.08, twinkle: 3 });
    case 'palm':
      return palmBurst(origin, t0, { ...BASE, colors: [GOLD, GOLD, GOLD, WHITE, ...colors.slice(0, 1)], radius: 17, expand: 1.1, life: 3.0, drag: 1.0, gravity: 4.2, size: 0.5, trail: 0.3 });
    case 'ring':
      return ringBurst(origin, t0, { ...BASE, colors, count: 380, radius: 15, life: 2.3, drag: 1.1, gravity: 1.4, size: 0.4, trail: 0.15 });
    case 'heart':
      return heartBurst(origin, t0, { ...BASE, colors, count: 480, radius: 15, speed: 16, life: 2.7, drag: 1.0, gravity: 1.5, size: 0.4, trail: 0.15 });
    case 'star':
      return starBurst(origin, t0, { ...BASE, colors, count: 470, radius: 16, speed: 17, life: 2.8, drag: 1.0, gravity: 1.6, size: 0.38, trail: 0.15 });
    case 'snowflake':
      return snowflakeBurst(origin, t0, { ...BASE, colors: [ICE, WHITE, ...colors.slice(0, 1)], count: 560, radius: 16, speed: 16, life: 3.0, drag: 1.0, gravity: 1.3, size: 0.32, trail: 0.14 });
    case 'crossette':
      return crossetteBurst(origin, t0, { ...BASE, colors, comets: 16, speed: 17, drag: 1.0, gravity: 2.2, size: 0.55, trail: 0.2, childSpeed: 7.5 });
    case 'crackle':
      return sphereBurst(origin, t0, { ...BASE, colors: [WHITE, ...colors], count: 640, radius: 14, life: 2.1, drag: 1.3, gravity: 2.0, size: 0.32, trail: 0.08, flicker: 0.95, twinkle: 18 });
    case 'double':
      return doubleBurst(origin, t0, { ...BASE, colors, colors2, count: 820, radius: 18, life: 2.6, drag: 1.0, gravity: 2.0, size: 0.44, trail: 0.16 });
    case 'spiral':
      return spiralBurst(origin, t0, { ...BASE, colors, count: 600, radius: 16, life: 2.7, drag: 1.0, gravity: 1.8, size: 0.4, trail: 0.16 });
    case 'peony':
    default:
      return sphereBurst(origin, t0, { ...BASE, colors, count: 780, radius: 17, life: 2.5, drag: 1.0, gravity: 1.8, size: 0.46, trail: 0.16 });
  }
}

export function randomPalette() {
  return PALETTE_COLORS[(rand() * PALETTE_COLORS.length) | 0];
}

export function launchShell(type, target, time, palette) {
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

  const particles = [];
  const rocketColor = new THREE.Color('#ffd9a0');

  particles.push(makeParticle(
    start.x, start.y, start.z,
    vx, vy, vz,
    time, flight, rand(), rocketColor,
    0.95, 0.06, g, 0.24, 0.12, 9
  ));

  // Rocket trail.
  const trailCount = Math.max(12, Math.round(26 * BURST_SCALE));
  for (let i = 0; i < trailCount; i++) {
    const f = (i + 1) / (trailCount + 1);
    const age = f * flight;
    const p = motionAt(start, { x: vx, y: vy, z: vz }, age, 0.06, g);
    particles.push(makeParticle(
      p.x + (rand() - 0.5) * 0.4,
      p.y + (rand() - 0.5) * 0.4,
      p.z + (rand() - 0.5) * 0.4,
      (rand() - 0.5) * 1.2,
      -1 - rand() * 1.5,
      (rand() - 0.5) * 1.2,
      time + age,
      0.42 + rand() * 0.3,
      rand(), GOLD,
      0.22, 2.2, 1.4, 0.08, 0.35, 10
    ));
  }

  const burstTime = time + flight;
  const burst = buildBurst(type, target, burstTime, colors, colors2);

  return {
    particles: particles.concat(burst),
    burstTime,
    origin: target,
    color: colors[0],
    type,
  };
}

export function makeTextParticles(points, center, t0, basis) {
  const particles = new Array(points.length);
  const maxPoints = Math.min(points.length, 1500);

  for (let i = 0; i < maxPoints; i++) {
    const p = points[i];
    const color = i % 5 === 0 ? ICE : i % 3 === 0 ? WHITE : GOLD;
    const wx = center.x + basis.right.x * p.x + basis.up.x * p.y;
    const wy = center.y + basis.right.y * p.x + basis.up.y * p.y;
    const wz = center.z + basis.right.z * p.x + basis.up.z * p.y;
    const delay = (p.x / 24 + 0.5) * 0.34;

    particles[i] = makeParticle(
      wx + (rand() - 0.5) * 0.25,
      wy + (rand() - 0.5) * 0.25,
      wz + (rand() - 0.5) * 1.2,
      (rand() - 0.5) * 0.5,
      (rand() - 0.5) * 0.35,
      (rand() - 0.5) * 0.4,
      t0 + delay,
      4.3 + rand() * 1.2,
      rand(),
      color,
      0.3 + rand() * 0.14,
      1.4,
      0.18,
      0.05,
      0.22,
      6 + rand() * 4
    );
  }
  return particles;
}

// Finale events are authored in safe-sky coordinates: u in [-1, 1] across the
// free sky window, v in [0, 1] from the roofline up to the top margin. The
// scene converts them to world space, so the show adapts to any aspect ratio.
export function finaleTimeline(now) {
  const plan = [];
  const palette = randomPalette();
  const types = SHELL_TYPES.map((t) => t.id);

  for (let i = 0; i < 26; i++) {
    const t = i * 0.72 + rand() * 0.18;
    const side = i % 2 === 0 ? -1 : 1;
    plan.push({
      at: t,
      type: types[(rand() * types.length) | 0],
      u: side * (0.4 + rand() * 0.42),
      v: 0.24 + rand() * 0.58,
      palette: rand() < 0.55 ? palette : randomPalette(),
    });
  }

  plan.push({ at: 9.4, text: true });
  plan.push({ at: 12.0, type: 'double', u: -0.58, v: 0.42, palette: PALETTE_COLORS[1] });
  plan.push({ at: 12.4, type: 'double', u: 0.58, v: 0.46, palette: PALETTE_COLORS[0] });
  plan.push({ at: 13.2, type: 'snowflake', u: 0.0, v: 0.84, palette: PALETTE_COLORS[1] });
  plan.push({ at: 14.0, type: 'willow', u: -0.68, v: 0.38, palette: PALETTE_COLORS[0] });
  plan.push({ at: 14.0, type: 'willow', u: 0.68, v: 0.38, palette: PALETTE_COLORS[0] });
  plan.push({ at: 15.2, type: 'palm', u: 0.0, v: 0.88, palette: PALETTE_COLORS[0] });
  plan.push({ at: 16.0, type: 'crackle', u: -0.78, v: 0.3, palette: PALETTE_COLORS[1] });
  plan.push({ at: 16.0, type: 'crackle', u: 0.78, v: 0.3, palette: PALETTE_COLORS[1] });
  plan.push({ at: 17.2, type: 'peony', u: -0.34, v: 0.78, palette: PALETTE_COLORS[2] });
  plan.push({ at: 17.2, type: 'peony', u: 0.34, v: 0.78, palette: PALETTE_COLORS[2] });
  plan.push({ at: 18.2, type: 'double', u: 0.0, v: 0.88, palette: PALETTE_COLORS[4] });
  plan.push({ at: 19.2, type: 'chrysanthemum', u: -0.62, v: 0.62, palette: PALETTE_COLORS[0] });
  plan.push({ at: 19.2, type: 'chrysanthemum', u: 0.62, v: 0.62, palette: PALETTE_COLORS[0] });
  plan.push({ at: 20.4, type: 'palm', u: 0.0, v: 0.9, palette: PALETTE_COLORS[0] });

  return plan;
}
