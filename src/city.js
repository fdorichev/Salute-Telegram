// Snowy city on the far bank: merged buildings, lit windows, roofs, clock tower,
// embankment, lampposts and garlands. Everything is procedural.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_SEED, LOW_POWER } from './config.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ground level of the town: high enough for doors to show above the embankment.
const BASE_Y = 2.0;

// Window atlas: 4x4 cells. 0-11 lit windows, 12-13 dark windows, 14-15 doors.
const CELL = 256;
const LIT_CELLS = 11;
const COLD_CELL = 11;

function makeWindowAtlas(rand) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 4;
  const ctx = canvas.getContext('2d');

  const outline = (x, y, w, h, arched) => {
    ctx.beginPath();
    if (arched) {
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y + w / 2);
      ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
    } else {
      ctx.rect(x, y, w, h);
    }
  };

  for (let i = 0; i < 16; i++) {
    const ox = (i % 4) * CELL;
    const oy = Math.floor(i / 4) * CELL;
    const door = i >= 14;
    const lit = i <= COLD_CELL;
    const cold = i === COLD_CELL;
    const arched = door || i % 3 === 1;
    const x = ox + 40;
    const y = oy + 14;
    const w = CELL - 80;
    const h = CELL - 44;

    // Stone surround.
    ctx.fillStyle = '#8d8898';
    outline(x - 18, y - 12, w + 36, h + 18, arched);
    ctx.fill();

    if (door) {
      ctx.fillStyle = i === 14 ? '#4a2418' : '#173a33';
      outline(x, y, w, h + 6, true);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let k = 1; k < 6; k++) ctx.fillRect(x + (w / 6) * k, y + 50, 4, h - 44);
      ctx.fillStyle = '#ffd890';
      outline(x + 34, y + 26, w - 68, 76, true);
      ctx.fill();
      ctx.fillStyle = '#e0b050';
      ctx.beginPath();
      ctx.arc(x + w - 30, y + 150, 9, 0, Math.PI * 2);
      ctx.fill();
      // Wreath.
      ctx.strokeStyle = '#1f6b3a';
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + 140, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#d8323c';
      ctx.fillRect(x + w / 2 - 12, y + 162, 24, 14);
      continue;
    }

    ctx.save();
    outline(x, y, w, h, arched);
    ctx.clip();

    if (lit) {
      const hue = cold ? 208 + rand() * 10 : 30 + rand() * 12;
      const g = ctx.createRadialGradient(x + w / 2, y + h * 0.62, 8, x + w / 2, y + h * 0.55, h * 0.75);
      if (cold) {
        g.addColorStop(0, 'hsl(205, 55%, 90%)');
        g.addColorStop(0.55, 'hsl(214, 48%, 64%)');
        g.addColorStop(1, 'hsl(222, 42%, 34%)');
      } else {
        g.addColorStop(0, `hsl(${hue + 10}, 100%, 82%)`);
        g.addColorStop(0.55, `hsl(${hue}, 98%, 62%)`);
        g.addColorStop(1, `hsl(${hue - 12}, 85%, 36%)`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);

      const kind = i % 4;
      if (kind === 0 || kind === 2) {
        // Curtains.
        ctx.fillStyle = cold
          ? (kind === 0 ? 'rgba(70,100,150,0.55)' : 'rgba(190,215,245,0.45)')
          : (kind === 0 ? 'rgba(150,34,30,0.82)' : 'rgba(240,215,170,0.6)');
        for (const side of [0, 1]) {
          const ex = side ? x + w : x;
          const dir = side ? -1 : 1;
          ctx.beginPath();
          ctx.moveTo(ex, y);
          ctx.lineTo(ex + dir * w * 0.42, y);
          ctx.quadraticCurveTo(ex + dir * w * 0.34, y + h * 0.55, ex + dir * w * 0.1, y + h * 0.66);
          ctx.lineTo(ex + dir * w * 0.2, y + h);
          ctx.lineTo(ex, y + h);
          ctx.fill();
        }
      } else if (kind === 1) {
        // Christmas tree silhouette with baubles.
        const cx = x + w / 2;
        ctx.fillStyle = cold ? 'rgba(26,44,78,0.92)' : 'rgba(16,58,34,0.95)';
        for (let t = 0; t < 3; t++) {
          const ty = y + h * (0.28 + t * 0.19);
          ctx.beginPath();
          ctx.moveTo(cx, ty);
          ctx.lineTo(cx + 36 + t * 14, ty + h * 0.28);
          ctx.lineTo(cx - 36 - t * 14, ty + h * 0.28);
          ctx.fill();
        }
        const dots = ['#ff4b4b', '#ffe066', '#7fd4ff', '#ffffff'];
        for (let k = 0; k < 16; k++) {
          const t = rand();
          ctx.fillStyle = dots[k % 4];
          ctx.beginPath();
          ctx.arc(cx + (rand() - 0.5) * (30 + t * 90), y + h * (0.36 + t * 0.55), 5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Lamp shade and a sill plant.
        ctx.fillStyle = cold ? 'rgba(46,64,104,0.75)' : 'rgba(90,40,20,0.7)';
        ctx.fillRect(x + w / 2 - 3, y, 6, h * 0.22);
        ctx.beginPath();
        ctx.moveTo(x + w / 2 - 34, y + h * 0.34);
        ctx.lineTo(x + w / 2 - 14, y + h * 0.2);
        ctx.lineTo(x + w / 2 + 14, y + h * 0.2);
        ctx.lineTo(x + w / 2 + 34, y + h * 0.34);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + w * 0.24, y + h * 0.88, 24, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#2b4266');
      g.addColorStop(0.5, '#0e1830');
      g.addColorStop(1, '#1b2c4a');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();

    // Wooden frame.
    ctx.strokeStyle = lit ? (cold ? '#3a4a66' : '#43261a') : '#565a70';
    ctx.lineWidth = 12;
    outline(x, y, w, h, arched);
    ctx.stroke();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + h);
    ctx.moveTo(x, y + h * 0.42);
    ctx.lineTo(x + w, y + h * 0.42);
    ctx.stroke();

    // Sill with snow.
    ctx.fillStyle = '#6d687a';
    ctx.fillRect(x - 24, y + h, w + 48, 16);
    ctx.fillStyle = '#b9cbe4';
    ctx.beginPath();
    ctx.moveTo(x - 24, y + h + 3);
    for (let k = 0; k <= 6; k++) ctx.lineTo(x - 24 + ((w + 48) * k) / 6, y + h - 6 - rand() * 12);
    ctx.lineTo(x + w + 24, y + h + 3);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Grayscale plaster / brick detail, tinted per building by vertex colors.
function makeWallTexture(rand) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < 16; row++) {
    for (let col = -1; col < 8; col++) {
      const v = 180 + Math.floor(rand() * 60);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeClockTexture(nowFn) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  function draw() {
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(c, c, 8, c, c, c);
    grad.addColorStop(0, '#fff2cf');
    grad.addColorStop(0.72, '#ffd79a');
    grad.addColorStop(0.95, '#a8752f');
    grad.addColorStop(1, 'rgba(60,40,15,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.95, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#3a2a12';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.82, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#4a3418';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r1 = c * (i % 3 === 0 ? 0.6 : 0.7);
      const r2 = c * 0.78;
      ctx.lineWidth = i % 3 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      ctx.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
      ctx.stroke();
    }

    /* Live hands from the real wall clock. */
    const now = nowFn();
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    const hours = (now.getHours() % 12) + minutes / 60;
    const hand = (angle, len, width, color) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(angle);
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(0, c * 0.14);
      ctx.lineTo(0, -len);
      ctx.stroke();
      ctx.restore();
    };
    hand((hours / 12) * Math.PI * 2, c * 0.5, 11, '#2e2110');
    hand((minutes / 60) * Math.PI * 2, c * 0.72, 7, '#2e2110');

    ctx.fillStyle = '#2e2110';
    ctx.beginPath();
    ctx.arc(c, c, 10, 0, Math.PI * 2);
    ctx.fill();

    tex.needsUpdate = true;
  }

  draw();
  return { texture: tex, update: draw };
}

// Warm street light spilling up the facades, baked into the shader.
function addStreetGlow(material, strength) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeight = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float street = exp(-max(vHeight - ${BASE_Y.toFixed(1)}, 0.0) * 0.2);
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.07, 0.09, 0.17) + vec3(1.0, 0.56, 0.24) * street * ${strength.toFixed(2)});`
      );
  };
}

// Strips indices and paints every vertex with one color, ready for merging.
function paint(geometry, color) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function box(w, h, d, x, y, z, color) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  return paint(geo, color);
}

// Rounded, lumpy snow pillow.
function snowCap(w, h, d, x, y, z, rand) {
  const sx = LOW_POWER
    ? Math.max(1, Math.min(2, Math.ceil(w / 3.2)))
    : Math.max(2, Math.min(4, Math.ceil(w / 2.4)));
  const geo = new THREE.BoxGeometry(w, h, d, sx, 1, 1);
  const pos = geo.attributes.position;
  const phase = rand() * 6.28;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const edge = 1 - Math.pow(Math.abs(px) / (w / 2), 8) * 0.7;
    const lump = 1 + Math.sin(px * 1.7 + phase) * 0.22 + Math.sin(px * 4.1 - phase) * 0.12;
    if (py > 0) pos.setY(i, py * lump * edge);
  }
  geo.computeVertexNormals();
  geo.translate(x, y, z);
  return geo.toNonIndexed();
}

// Extrudes a front-facing outline (gable, mansard) into a solid.
function prism(points, depth, x, y, z) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(x, y, z - depth / 2);
  return geo;
}

// Flat slab following one roof edge from (x0, y0) to (x1, y1).
function slope(x0, y0, x1, y1, thick, depth, z, lift) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const geo = new THREE.BoxGeometry(len + thick * 0.6, thick, depth);
  geo.rotateZ(angle);
  geo.translate((x0 + x1) / 2 - Math.sin(angle) * lift, (y0 + y1) / 2 + Math.cos(angle) * lift, z);
  return geo;
}

function atlasQuad(cell, w, h, flip) {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  const cx = cell % 4;
  const cy = 3 - Math.floor(cell / 4);
  for (let i = 0; i < uv.count; i++) {
    const u = flip ? 1 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, (cx + u) / 4, (cy + uv.getY(i)) / 4);
  }
  return geo;
}

function makeSpillTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,180,90,0.55)');
  g.addColorStop(0.5, 'rgba(255,140,60,0.18)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSmoke(chimneys, rand) {
  const maxSources = LOW_POWER ? 8 : 14;
  const perChimney = LOW_POWER ? 5 : 10;
  const sorted = chimneys.slice().sort((a, b) => a[0] - b[0]);
  const chosen = [];
  if (sorted.length) {
    const n = Math.min(maxSources, sorted.length);
    for (let i = 0; i < n; i++) {
      const idx = Math.min(sorted.length - 1, Math.round(((i + 0.5) * sorted.length) / n - 0.5));
      chosen.push(sorted[idx]);
    }
  }
  const positions = [];
  const phases = [];
  const seeds = [];
  for (const [x, y, z] of chosen) {
    const offset = rand();
    const seed = rand();
    for (let i = 0; i < perChimney; i++) {
      positions.push(x, y, z);
      phases.push(offset + i / perChimney + (rand() - 0.5) * 0.05);
      seeds.push(seed + i * 0.137);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelScale: { value: 900 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSeed;
      varying float vAlpha;
      varying float vSeed;
      varying float vT;
      uniform float uTime;
      uniform float uPixelScale;
      void main() {
        float t = fract(aPhase + uTime * 0.075);
        vec3 p = position + vec3(
          t * t * 4.8 + sin(aPhase * 21.0 + uTime * 0.35) * 0.4 * t,
          t * 6.6 - t * t * 0.5,
          sin(aPhase * 11.0 + t * 3.0) * 0.5 * t
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vAlpha = smoothstep(0.0, 0.14, t) * pow(1.0 - t, 1.5) * 0.3;
        vSeed = aSeed;
        vT = t;
        gl_PointSize = clamp((0.85 + t * 3.9) * uPixelScale / max(-mv.z, 0.1), 1.0, 140.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      varying float vSeed;
      varying float vT;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float n = sin(p.x * 9.0 + vSeed * 17.0 + vT * 4.0) * sin(p.y * 8.0 - vSeed * 11.0 + vT * 3.0);
        n += 0.5 * sin(p.x * 21.0 - vSeed * 7.0 + p.y * 13.0);
        float edge = smoothstep(0.5, 0.1, d + n * 0.045);
        float a = edge * clamp(0.62 + 0.38 * n, 0.0, 1.0) * vAlpha;
        if (a < 0.003) discard;
        vec3 col = mix(vec3(0.19, 0.24, 0.35), vec3(0.32, 0.38, 0.53), vT);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, material);
  points.name = 'chimney-smoke';
  points.frustumCulled = false;
  return points;
}

function lampGlowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelScale: { value: 900 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aPhase;
      varying vec3 vColor;
      varying float vPhase;
      uniform float uPixelScale;
      void main() {
        vColor = aColor;
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelScale / max(-mv.z, 0.1), 1.0, 64.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying float vPhase;
      uniform float uTime;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float halo = exp(-d * d * 18.0);
        float core = exp(-d * d * 90.0);
        float tw = 0.75 + 0.25 * sin(uTime * 1.7 + vPhase * 6.2831);
        float a = (halo * 0.45 + core) * tw;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColor * (1.2 + core * 2.2) * tw, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
}

const WALL_COLORS = ['#5c443c', '#6a5638', '#3f544d', '#3a4a63', '#5c3f52', '#6d6355', '#4a3f38', '#45505f'];
const ROOF_COLORS = ['#2b2529', '#263b45', '#35414f', '#3a3038', '#2e3a4f'];
const GARLAND_COLORS = [
  [2.0, 1.35, 0.55],
  [1.9, 0.5, 0.35],
  [1.9, 1.6, 0.6],
  [0.6, 1.0, 1.9],
  [0.5, 1.7, 0.8],
];

export function createCity() {
  const rand = mulberry32(CITY_SEED);
  const group = new THREE.Group();
  group.name = 'city';

  const walls = [];
  const trim = [];
  const snow = [];
  const windowGeo = [];
  const spill = [];
  const detailGeo = [];
  const chimneys = [];
  const glowPositions = [];
  const glowColors = [];
  const glowSizes = [];
  const glowPhases = [];
  const roofPeaks = [];
  const noteRoof = (cx, y, z) => {
    if (Math.abs(cx) < 78) roofPeaks.push(new THREE.Vector3(cx, y, z));
  };

  const pick = (list) => list[Math.floor(rand() * list.length)];
  const WHITE = new THREE.Color(1, 1, 1);

  const addGlow = (x, y, z, color, size) => {
    glowPositions.push(x, y, z);
    glowColors.push(color[0], color[1], color[2]);
    glowSizes.push(size);
    glowPhases.push(rand());
  };

  // Per-house state used for window tone and facade halos.
  const cur = { detailed: false, tone: 1 };

  // One window: atlas quad plus, for warm lit windows of the front row, a
  // soft halo on the wall (baked away on low-power).
  const addWindow = (x, y, z, w, h, side, cell) => {
    const cold = cell === COLD_CELL;
    const lit = cell <= 11 || cell > 13;
    const quad = atlasQuad(cell, w * (0.94 + rand() * 0.1), h, rand() < 0.5);
    if (side) quad.rotateY(side * Math.PI * 0.5);
    quad.translate(x, y, z);
    const base = lit ? (cold ? 0.78 + rand() * 0.16 : 0.95 + rand() * 0.34) : 0.62 + rand() * 0.12;
    const tone = base * cur.tone;
    windowGeo.push(
      paint(
        quad,
        cold ? new THREE.Color(tone * 0.82, tone * 0.94, tone * 1.12) : new THREE.Color(tone, tone * 0.97, tone * 0.9)
      )
    );
    if (cur.detailed && lit && !cold && !side && !LOW_POWER) {
      const halo = new THREE.PlaneGeometry(w * 2.4, h * 2.1);
      halo.translate(x, y - h * 0.16, z - 0.02);
      spill.push(halo);
    }
  };

  // 34% warm lit, 8% cool moon-lit, 58% dark (doors are added separately).
  const windowCell = () => {
    const r = rand();
    if (r < 0.08) return COLD_CELL;
    if (r < 0.42) return Math.floor(rand() * LIT_CELLS);
    return 12 + Math.floor(rand() * 2);
  };

  const WIRE_DARK = new THREE.Color('#111827');
  const WIRE_WARM = new THREE.Color('#3b2a1e');
  const addWire = (x0, y0, x1, y1, z, thick, color) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const g = new THREE.BoxGeometry(len + thick, thick, thick);
    g.rotateZ(Math.atan2(dy, dx));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    detailGeo.push(paint(g, color || WIRE_DARK));
  };

  const addGarland = (x0, x1, y, z, sag, bulbs) => {
    const pt = (t) => [x0 + (x1 - x0) * t, y - Math.sin(t * Math.PI) * sag];
    const wire = 8;
    let [px, py] = pt(0);
    for (let i = 1; i <= wire; i++) {
      const [nx, ny0] = pt(i / wire);
      const ny = ny0 + 0.02;
      addWire(px, py, nx, ny, z, 0.06, WIRE_WARM);
      px = nx;
      py = ny;
    }
    for (let i = 1; i < bulbs; i++) {
      const [gx, gy] = pt(i / bulbs);
      const c = GARLAND_COLORS[Math.floor(rand() * GARLAND_COLORS.length)];
      addGlow(gx, gy - 0.06, z + 0.02, c, 0.62);
    }
  };

  // Body with wall texture scaled to world units.
  const addBody = (w, h, d, x, z, color) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    const n = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const du = Math.abs(n.getX(i)) > 0.5 ? d : w;
      uv.setXY(i, (uv.getX(i) * du) / 7, (uv.getY(i) * h) / 7);
    }
    geo.translate(x, BASE_Y + h / 2, z);
    walls.push(paint(geo, color));
  };

  const addIcicles = (x0, x1, y, z) => {
    if (LOW_POWER) return;
    for (let x = x0; x < x1; x += 0.42 + rand() * 0.55) {
      const len = 0.18 + rand() * rand() * 0.9;
      const cone = new THREE.ConeGeometry(0.06, len, 4, 1, true);
      cone.rotateX(Math.PI);
      cone.translate(x, y - len / 2, z);
      snow.push(cone.toNonIndexed());
    }
  };

  const addChimney = (x, y, z) => {
    trim.push(box(0.8, 2.2, 0.8, x, y + 1.1, z, new THREE.Color('#3a2d2a')));
    snow.push(snowCap(1.05, 0.4, 1.05, x, y + 2.38, z, rand));
    if (rand() < 0.65 && z > -52) chimneys.push([x, y + 2.7, z]);
  };

  // style: 0 gable, 1 stepped gable, 2 mansard, 3 flat with parapet.
  const addHouse = (cx, z, w, h, d, style, detailed, rowIdx) => {
    const color = new THREE.Color(pick(WALL_COLORS));
    const roofColor = new THREE.Color(pick(ROOF_COLORS));
    const stone = color.clone().lerp(WHITE, 0.28);
    const top = BASE_Y + h;
    const front = z + d / 2;
    cur.detailed = detailed;
    cur.tone = 0.82 + rand() * 0.36;
    addBody(w, h, d, cx, z, color);

    // Cornices between floors.
    const floors = Math.max(2, Math.floor(h / 3.1));
    const floorH = h / floors;
    for (let f = 1; f <= floors; f++) {
      const y = BASE_Y + f * floorH - 0.08;
      trim.push(box(w + 0.35, f === floors ? 0.36 : 0.18, d + 0.35, cx, y, z, stone));
      if (detailed && f < floors && !LOW_POWER) {
        snow.push(snowCap(w + 0.4, 0.14, 0.32, cx, y + 0.14, front + 0.14, rand));
      }
    }

    // Windows and the door. Back-row lower floors are hidden, so skip them.
    const cols = Math.max(2, Math.floor(w / 2.3));
    const colW = w / cols;
    const winW = Math.min(1.7, colW * 0.76);
    const winH = Math.min(2.2, floorH * 0.7);
    const doorCol = Math.floor(rand() * cols);
    const minFloor = rowIdx === 0 ? Math.max(0, floors - 2) : 0;
    for (let f = minFloor; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        const x = cx - w / 2 + colW * (c + 0.5);
        const y = BASE_Y + floorH * (f + 0.5);
        if (f === 0 && c === doorCol && detailed) {
          const doorH = Math.min(3, floorH * 0.95);
          addWindow(x, BASE_Y + doorH / 2, front + 0.06, winW * 1.15, doorH, 0, 14 + Math.floor(rand() * 2));
          addGlow(x, BASE_Y + doorH + 0.25, front + 0.3, [2.0, 1.2, 0.5], 1.1);
        } else {
          addWindow(x, y, front + 0.06, winW, winH, 0, windowCell());
        }
      }
      // Side wall that faces the middle of the scene.
      const hasSides = rowIdx >= 1 && (!LOW_POWER || rowIdx === 2);
      if (hasSides) {
        const side = cx > 0 ? -1 : 1;
        const sideCols = Math.floor(d / 2.6);
        for (let c = 0; c < sideCols; c++) {
          const wz = z - d / 2 + (d / sideCols) * (c + 0.5);
          addWindow(cx + side * (w / 2 + 0.06), BASE_Y + floorH * (f + 0.5), wz, winW, winH, side, windowCell());
        }
      }
    }

    if (detailed && !LOW_POWER && rand() < 0.55) {
      addGarland(cx - w / 2 + 0.4, cx + w / 2 - 0.4, top - 0.48, front + 0.16, 0.42, 14);
    }

    if (style === 3) {
      trim.push(box(w + 0.5, 0.7, d + 0.5, cx, top + 0.35, z, stone));
      snow.push(snowCap(w + 0.6, 0.9, d + 0.6, cx, top + 0.95, z, rand));
      if (detailed) addIcicles(cx - w / 2, cx + w / 2, top, front + 0.25);
      if (rand() < 0.7) addChimney(cx + (rand() - 0.5) * w * 0.6, top + 0.8, z);
      noteRoof(cx, top + 1.9, z);
      return;
    }

    const hw = w / 2;
    if (style === 1) {
      // True stepped gable: one extruded stepped silhouette with snow on ledges.
      const steps = 4;
      const stepH = Math.min(1.35, w * 0.13);
      const halfs = [hw, hw * 0.72, hw * 0.46, hw * 0.24];
      const pts = [
        [-halfs[0], 0], [-halfs[0], stepH],
        [-halfs[1], stepH], [-halfs[1], stepH * 2],
        [-halfs[2], stepH * 2], [-halfs[2], stepH * 3],
        [-halfs[3], stepH * 3], [-halfs[3], stepH * 4],
        [halfs[3], stepH * 4], [halfs[3], stepH * 3],
        [halfs[2], stepH * 3], [halfs[2], stepH * 2],
        [halfs[1], stepH * 2], [halfs[1], stepH],
        [halfs[0], stepH], [halfs[0], 0],
      ];
      walls.push(paint(prism(pts, d - 0.2, cx, top, z), color));
      const rh = stepH * steps * 0.72;
      for (const dir of [-1, 1]) {
        trim.push(paint(slope(cx + dir * hw, top, cx, top + rh, 0.3, d - 1, z - 0.5, 0), roofColor));
        snow.push(slope(cx + dir * hw, top, cx, top + rh, 0.36, d - 1, z - 0.5, 0.28).toNonIndexed());
      }
      for (let st = 0; st < steps - 1; st++) {
        const y = top + (st + 1) * stepH;
        const ledge = Math.abs(halfs[st] - halfs[st + 1]) + 0.24;
        for (const dir of [-1, 1]) {
          const xm = cx + dir * (halfs[st] + halfs[st + 1]) * 0.5;
          snow.push(snowCap(ledge, 0.34, d + 0.2, xm, y + 0.17, z, rand));
        }
      }
      snow.push(snowCap(halfs[3] * 2 + 0.3, 0.42, d + 0.2, cx, top + steps * stepH + 0.2, z, rand));
      addWindow(cx, top + stepH * 1.9, z + (d - 0.2) / 2 + 0.04, 1.1, 1.4, 0, 1 + 3 * Math.floor(rand() * 4));
      addChimney(cx + w * 0.2, top + rh * 0.5, z - d * 0.2);
      if (detailed) addIcicles(cx - hw, cx + hw, top, front + 0.22);
      noteRoof(cx, top + steps * stepH + 0.7, z);
      return;
    }

    const rh = style === 0 ? Math.min(6, w * 0.55) : Math.min(4, w * 0.34);
    const outline =
      style === 0
        ? [[-hw, 0], [0, rh], [hw, 0]]
        : [[-hw, 0], [-hw * 0.72, rh * 0.72], [0, rh], [hw * 0.72, rh * 0.72], [hw, 0]];
    walls.push(paint(prism([...outline].reverse(), d - 0.2, cx, top, z), color));
    for (let i = 0; i < outline.length - 1; i++) {
      const [ax, ay] = outline[i];
      const [bx, by] = outline[i + 1];
      // Run every edge left to right so "lift" always points outwards.
      trim.push(paint(slope(cx + ax, top + ay, cx + bx, top + by, 0.34, d + 0.8, z, 0.08), roofColor));
      snow.push(slope(cx + ax, top + ay, cx + bx, top + by, 0.42, d + 0.6, z, 0.42).toNonIndexed());
    }
    snow.push(snowCap(1.3, 0.6, d + 0.6, cx, top + rh + 0.5, z, rand));
    if (detailed) addIcicles(cx - hw, cx + hw, top - 0.2, front + 0.22);
    addWindow(cx, top + rh * 0.36, front + 0.06, 1.3, 1.6, 0, 1 + 3 * Math.floor(rand() * 4));
    if (rand() < 0.8) addChimney(cx + (rand() < 0.5 ? -1 : 1) * w * 0.26, top + rh * 0.45, z - d * 0.2);
    noteRoof(cx, top + rh + 0.8, z);
  };

  const rows = [
    { z: -64, hMin: 17, hMax: 27, wMin: 8, wMax: 13, gap: 0.6, detailed: false },
    { z: -49, hMin: 11, hMax: 19, wMin: 7, wMax: 11, gap: 0.8, detailed: false },
    { z: -35, hMin: 6.5, hMax: 11.5, wMin: 6, wMax: 9.5, gap: 1.0, detailed: true },
  ];

  const towerX = 3;
  const towerZ = -52;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    let x = -108;
    let previous = -1;
    while (x < 108) {
      const w = row.wMin + rand() * (row.wMax - row.wMin);
      const h = row.hMin + rand() * (row.hMax - row.hMin);
      const d = 6 + rand() * 3;
      const cx = x + w / 2;
      const cz = row.z + (rand() - 0.5) * 2.5;
      let style = Math.floor(rand() * (r === 2 ? 3 : 4));
      if (style === previous) style = (style + 1) % 3;
      previous = style;
      // Keep the plaza in front of the clock tower clear on the near rows.
      if (!(Math.abs(cx - towerX) < 10 && r >= 1)) {
        addHouse(cx, cz, w, h, d, style, row.detailed, r);
      }
      x += w + row.gap + rand() * 1.2;
    }
  }

  // Clock tower.
  const towerW = 9;
  const towerH = 34;
  const towerTop = BASE_Y + towerH;
  const towerFront = towerZ + towerW / 2;
  const towerColor = new THREE.Color('#9a6a55');
  const towerStone = new THREE.Color('#d8c8b0');
  addBody(towerW, towerH, towerW, towerX, towerZ, towerColor);
  for (const dx of [-1, 1]) {
    trim.push(box(0.8, towerH, 0.8, towerX + (dx * towerW) / 2, BASE_Y + towerH / 2, towerFront, towerStone));
  }
  for (let y = BASE_Y + 6; y <= towerTop; y += 6) {
    trim.push(box(towerW + 0.8, 0.4, towerW + 0.8, towerX, y, towerZ, towerStone));
    snow.push(snowCap(towerW + 0.9, 0.22, 0.6, towerX, y + 0.3, towerFront + 0.2, rand));
  }
  for (let y = BASE_Y + 3; y < towerTop - 11; y += 6) {
    for (const dx of [-2, 2]) addWindow(towerX + dx, y, towerFront + 0.06, 1.7, 3, 0, 1 + 3 * Math.floor(rand() * 4));
  }
  for (const dx of [-2.6, 0, 2.6]) addWindow(towerX + dx, towerTop - 1.9, towerFront + 0.06, 1.4, 2.4, 0, 1);

  const spireColor = new THREE.Color('#2f5f66');
  const spire = new THREE.ConeGeometry(towerW * 0.78, 12, 4);
  spire.rotateY(Math.PI / 4);
  spire.translate(towerX, towerTop + 6, towerZ);
  trim.push(paint(spire, spireColor));
  snow.push(snowCap(towerW + 1.4, 0.9, towerW + 1.4, towerX, towerTop + 0.45, towerZ, rand));
  const snowTip = new THREE.ConeGeometry(2.3, 4.2, 4);
  snowTip.rotateY(Math.PI / 4);
  snowTip.translate(towerX, towerTop + 10.2, towerZ);
  snow.push(snowTip.toNonIndexed());
  addIcicles(towerX - towerW / 2, towerX + towerW / 2, towerTop, towerFront + 0.75);
  snow.push(snowCap(1.9, 0.34, 0.55, towerX, towerTop - 7.2 + 2.9, towerFront + 0.42, rand));

  const spireTip = new THREE.CylinderGeometry(0.05, 0.12, 4.2, 6);
  spireTip.translate(towerX, towerTop + 14, towerZ);
  detailGeo.push(paint(spireTip, new THREE.Color('#3b3f52')));
  addGlow(towerX, towerTop + 16.2, towerZ, [2.4, 1.7, 0.6], 2.2);

  // Clock face, facing the river, with hands driven by the real wall clock.
  let clockOverride = null;
  const clockTex = makeClockTexture(() => clockOverride || new Date());
  const clockMat = new THREE.MeshBasicMaterial({
    map: clockTex.texture,
    color: new THREE.Color(1.1, 0.98, 0.8),
    transparent: true,
    fog: false,
  });
  const clockY = towerTop - 7.2;
  const clock = new THREE.Mesh(new THREE.CircleGeometry(2.8, 48), clockMat);
  clock.name = 'clock';
  clock.position.set(towerX, clockY, towerFront + 0.3);
  group.add(clock);
  const rim = new THREE.TorusGeometry(2.8, 0.28, 8, 48);
  rim.translate(towerX, clockY, towerFront + 0.3);
  trim.push(paint(rim, towerStone));

  // Snowy quay the town stands on.
  snow.push(snowCap(236, 0.5, 46, 0, BASE_Y - 0.25, -45.5, rand));

  const snowMat = new THREE.MeshStandardMaterial({ color: 0xb9cbe4, roughness: 0.92 });
  addStreetGlow(snowMat, 0.06);

  // Embankment wall and snow cap (merged into trim/snow meshes).
  trim.push(box(236, 2.6, 1.6, 0, 1.3, -22.2, new THREE.Color('#232b3d')));
  snow.push(new THREE.BoxGeometry(236.4, 0.28, 1.9).translate(0, 2.7, -22.2).toNonIndexed());

  // Lampposts along the embankment, with sagging wires and garland swags.
  for (let x = -104; x <= 104; x += 18) {
    const pole = new THREE.CylinderGeometry(0.09, 0.16, 4.6, 7);
    pole.translate(x, 2.3, -21.1);
    detailGeo.push(paint(pole, new THREE.Color('#161e2e')));

    const arm = new THREE.BoxGeometry(0.7, 0.09, 0.09);
    arm.translate(x + 0.28, 4.55, -21.1);
    detailGeo.push(paint(arm, new THREE.Color('#161e2e')));

    glowPositions.push(x + 0.6, 4.45, -21.1);
    glowColors.push(2.2, 1.35, 0.55);
    glowSizes.push(2.8);
    glowPhases.push(rand());

    if (x < 104) {
      // Garland swag to the next lamp.
      const swag = (t) => [x + t * 18, 4.35 - Math.sin(t * Math.PI) * 0.75];
      const bulbs = LOW_POWER ? 10 : 15;
      for (let i = 1; i < bulbs; i++) {
        const [gx, gy] = swag(i / bulbs);
        glowPositions.push(gx, gy, -21.1);
        const warm = i % 3 === 0 ? [1.7, 1.4, 0.5] : i % 3 === 1 ? [1.8, 0.5, 0.35] : [0.6, 0.9, 1.8];
        glowColors.push(warm[0], warm[1], warm[2]);
        glowSizes.push(0.5);
        glowPhases.push(rand());
      }
      // Thin wire just above the bulbs.
      const segs = LOW_POWER ? 5 : 8;
      let px = x;
      let py = 4.45;
      for (let i = 1; i <= segs; i++) {
        const [nx, ny0] = swag(i / segs);
        const ny = ny0 + 0.1;
        addWire(px, py, nx, ny, -21.08, 0.07, WIRE_WARM);
        px = nx;
        py = ny;
      }
    }
  }

  const addMesh = (geos, material, name) => {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.name = name;
    group.add(mesh);
    geos.forEach((g) => g.dispose());
    return mesh;
  };

  const wallMat = new THREE.MeshStandardMaterial({ map: makeWallTexture(rand), vertexColors: true, roughness: 0.92 });
  addStreetGlow(wallMat, 0.12);
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  addStreetGlow(trimMat, 0.09);

  addMesh(walls, wallMat, 'buildings');
  addMesh(trim.concat(detailGeo), trimMat, 'trim');
  addMesh(snow, snowMat, 'roof-snow');
  addMesh(
    windowGeo,
    new THREE.MeshBasicMaterial({ map: makeWindowAtlas(rand), vertexColors: true, alphaTest: 0.5 }),
    'windows'
  );
  let spillMesh = null;
  if (!LOW_POWER && spill.length) {
    spillMesh = addMesh(
      spill,
      new THREE.MeshBasicMaterial({
        map: makeSpillTexture(),
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      'window-light'
    );
  }

  const smoke = makeSmoke(chimneys, rand);
  group.add(smoke);

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPositions, 3));
  glowGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(glowColors, 3));
  glowGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(glowSizes, 1));
  glowGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(glowPhases, 1));
  const glowMat = lampGlowMaterial();
  const glow = new THREE.Points(glowGeo, glowMat);
  glow.name = 'city-lights';
  glow.frustumCulled = false;
  group.add(glow);

  const hiddenInReflection = [smoke];
  if (spillMesh) hiddenInReflection.push(spillMesh);

  let lastClock = -999;

  return {
    group,
    glowMaterial: glowMat,
    smokeMaterial: smoke.material,
    hiddenInReflection,
    landmarks: {
      towerTop: new THREE.Vector3(towerX, towerTop + 16.2, towerZ),
      towerMid: new THREE.Vector3(towerX, towerTop - 7.2, towerZ),
      wallBase: new THREE.Vector3(0, 2.7, -22.2),
      spireL: new THREE.Vector3(towerX - 4.5, towerTop - 4, towerZ),
      spireR: new THREE.Vector3(towerX + 4.5, towerTop - 4, towerZ),
      roofPeaks,
      towerX,
      towerZ,
    },
    setClock(date) {
      // Deterministic test mode pins the wall clock to a fixed moment.
      clockOverride = date || null;
      clockTex.update();
      lastClock = -999;
    },
    update(time) {
      glowMat.uniforms.uTime.value = time;
      smoke.material.uniforms.uTime.value = time;
      if (time - lastClock > 10 || time < lastClock) {
        lastClock = time;
        clockTex.update();
      }
    },
  };
}
