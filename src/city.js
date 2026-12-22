// Snowy city on the far bank: merged buildings, lit windows, roofs, clock tower,
// embankment, lampposts and garlands. Everything is procedural.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_SEED } from './config.js';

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
const LIT_CELLS = 12;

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
    const lit = i < LIT_CELLS;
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
      const hue = 30 + rand() * 12;
      const g = ctx.createRadialGradient(x + w / 2, y + h * 0.62, 8, x + w / 2, y + h * 0.55, h * 0.75);
      g.addColorStop(0, `hsl(${hue + 10}, 100%, 82%)`);
      g.addColorStop(0.55, `hsl(${hue}, 98%, 62%)`);
      g.addColorStop(1, `hsl(${hue - 12}, 85%, 36%)`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);

      const kind = i % 4;
      if (kind === 0 || kind === 2) {
        // Curtains.
        ctx.fillStyle = kind === 0 ? 'rgba(150,34,30,0.82)' : 'rgba(240,215,170,0.6)';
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
        ctx.fillStyle = 'rgba(16,58,34,0.95)';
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
        ctx.fillStyle = 'rgba(90,40,20,0.7)';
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
    ctx.strokeStyle = lit ? '#43261a' : '#565a70';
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
    ctx.fillStyle = '#e8f0ff';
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

function makeClockTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 8, c, c, c);
  grad.addColorStop(0, '#fff6d8');
  grad.addColorStop(0.72, '#ffdca0');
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

  ctx.strokeStyle = '#2e2110';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + c * 0.05, c - c * 0.44);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + c * 0.42, c + c * 0.16);
  ctx.stroke();

  ctx.fillStyle = '#2e2110';
  ctx.beginPath();
  ctx.arc(c, c, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  const geo = new THREE.BoxGeometry(w, h, d, Math.max(2, Math.ceil(w / 0.9)), 2, 2);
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

function atlasQuad(cell, w, h) {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  const cx = cell % 4;
  const cy = 3 - Math.floor(cell / 4);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / 4, (cy + uv.getY(i)) / 4);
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
  const perChimney = 9;
  const positions = [];
  const phases = [];
  for (const [x, y, z] of chimneys) {
    const offset = rand();
    for (let i = 0; i < perChimney; i++) {
      positions.push(x, y, z);
      phases.push(offset + i / perChimney);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelScale: { value: 900 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying float vAlpha;
      uniform float uTime;
      uniform float uPixelScale;
      void main() {
        float t = fract(aPhase + uTime * 0.11);
        vec3 p = position + vec3(t * t * 3.2 + sin(aPhase * 23.0 + uTime) * 0.25, t * 5.5, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - t) * 0.34;
        gl_PointSize = clamp((0.8 + t * 2.6) * uPixelScale / max(-mv.z, 0.1), 1.0, 96.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.42, 0.48, 0.64, a);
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

const WALL_COLORS = ['#a8503c', '#c08a3e', '#5f8f7a', '#56749e', '#9a5670', '#b9a283', '#7d5a48', '#6c6f9c'];
const ROOF_COLORS = ['#7a2f28', '#2f4f5c', '#4a3550', '#5a3a2a', '#33415e'];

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

  // One window: atlas quad plus, for lit ones, a soft halo on the wall.
  const addWindow = (x, y, z, w, h, side, cell) => {
    const lit = cell < LIT_CELLS || cell > 13;
    const quad = atlasQuad(cell, w, h);
    if (side) quad.rotateY(side * Math.PI * 0.5);
    quad.translate(x, y, z);
    const tone = lit ? 0.95 + rand() * 0.4 : 0.75;
    windowGeo.push(paint(quad, new THREE.Color(tone, tone, tone)));
    if (lit && !side) {
      const halo = new THREE.PlaneGeometry(w * 2.6, h * 2.3);
      halo.translate(x, y - h * 0.18, z - 0.02);
      spill.push(halo);
    }
  };

  const windowCell = () => (rand() < 0.62 ? Math.floor(rand() * LIT_CELLS) : 12 + Math.floor(rand() * 2));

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
    for (let x = x0; x < x1; x += 0.22 + rand() * 0.35) {
      const len = 0.18 + rand() * rand() * 0.95;
      const cone = new THREE.ConeGeometry(0.055, len, 4);
      cone.rotateX(Math.PI);
      cone.translate(x, y - len / 2, z);
      snow.push(cone.toNonIndexed());
    }
  };

  const addChimney = (x, y, z) => {
    trim.push(box(0.8, 2.2, 0.8, x, y + 1.1, z, new THREE.Color('#6b3b33')));
    snow.push(snowCap(1.05, 0.4, 1.05, x, y + 2.38, z, rand));
    if (rand() < 0.6) chimneys.push([x, y + 2.7, z]);
  };

  // style: 0 gable, 1 stepped gable, 2 mansard, 3 flat with parapet.
  const addHouse = (cx, z, w, h, d, style, detailed) => {
    const color = new THREE.Color(pick(WALL_COLORS));
    const roofColor = new THREE.Color(pick(ROOF_COLORS));
    const stone = color.clone().lerp(WHITE, 0.35);
    const top = BASE_Y + h;
    const front = z + d / 2;
    addBody(w, h, d, cx, z, color);

    // Cornices between floors.
    const floors = Math.max(2, Math.floor(h / 3.1));
    const floorH = h / floors;
    for (let f = 1; f <= floors; f++) {
      const y = BASE_Y + f * floorH - 0.08;
      trim.push(box(w + 0.35, f === floors ? 0.36 : 0.18, d + 0.35, cx, y, z, stone));
      if (detailed && f < floors) snow.push(snowCap(w + 0.4, 0.14, 0.32, cx, y + 0.14, front + 0.14, rand));
    }

    // Windows and the door.
    const cols = Math.max(2, Math.floor(w / 2.3));
    const colW = w / cols;
    const winW = Math.min(1.7, colW * 0.76);
    const winH = Math.min(2.2, floorH * 0.7);
    const doorCol = Math.floor(rand() * cols);
    for (let f = 0; f < floors; f++) {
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
      const side = cx > 0 ? -1 : 1;
      for (let c = 0; c < Math.floor(d / 2.6); c++) {
        const wz = z - d / 2 + (d / Math.floor(d / 2.6)) * (c + 0.5);
        addWindow(cx + side * (w / 2 + 0.06), BASE_Y + floorH * (f + 0.5), wz, winW, winH, side, windowCell());
      }
    }

    if (style === 3) {
      trim.push(box(w + 0.5, 0.7, d + 0.5, cx, top + 0.35, z, stone));
      snow.push(snowCap(w + 0.6, 0.9, d + 0.6, cx, top + 0.95, z, rand));
      addIcicles(cx - w / 2, cx + w / 2, top, front + 0.25);
      if (rand() < 0.7) addChimney(cx + (rand() - 0.5) * w * 0.6, top + 0.8, z);
      noteRoof(cx, top + 1.9, z);
      return;
    }

    const hw = w / 2;
    if (style === 1) {
      // Stepped gable in wall color with snow on every step.
      const steps = 4;
      const stepH = Math.min(1.3, w * 0.14);
      for (let s = 0; s < steps; s++) {
        const sw = w * (1 - s / (steps + 0.4));
        const y = top + s * stepH;
        walls.push(paint(new THREE.BoxGeometry(sw, stepH, 0.9).translate(cx, y + stepH / 2, front - 0.45), color));
        trim.push(box(sw + 0.2, 0.16, 1.05, cx, y + stepH, front - 0.45, stone));
        snow.push(snowCap(sw + 0.2, 0.42, 1.1, cx, y + stepH + 0.24, front - 0.45, rand));
      }
      addWindow(cx, top + stepH * 1.1, front + 0.06, 1.4, 1.7, 0, 1 + 3 * Math.floor(rand() * 4));
      const rh = stepH * steps * 0.72;
      for (const dir of [-1, 1]) {
        trim.push(paint(slope(cx + dir * hw, top, cx, top + rh, 0.3, d - 1, z - 0.5, 0), roofColor));
        snow.push(slope(cx + dir * hw, top, cx, top + rh, 0.38, d - 1, z - 0.5, 0.3).toNonIndexed());
      }
      addChimney(cx + w * 0.28, top + rh * 0.4, z - d * 0.2);
      noteRoof(cx, top + rh + 0.6, z);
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
    addIcicles(cx - hw - 0.3, cx - hw + 0.5, top, front + 0.4);
    addIcicles(cx + hw - 0.5, cx + hw + 0.3, top, front + 0.4);
    addIcicles(cx - hw, cx + hw, top - 0.2, front + 0.22);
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
        addHouse(cx, cz, w, h, d, style, row.detailed);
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

  const spireTip = new THREE.CylinderGeometry(0.05, 0.12, 4.2, 6);
  spireTip.translate(towerX, towerTop + 14, towerZ);
  detailGeo.push(spireTip);
  addGlow(towerX, towerTop + 16.2, towerZ, [2.4, 1.7, 0.6], 2.2);

  // Clock face, facing the river.
  const clockTex = makeClockTexture();
  const clockMat = new THREE.MeshBasicMaterial({
    map: clockTex,
    color: new THREE.Color(1.1, 0.98, 0.8),
    transparent: true,
    fog: false,
  });
  const clockY = towerTop - 7.2;
  const clock = new THREE.Mesh(new THREE.CircleGeometry(2.8, 48), clockMat);
  clock.position.set(towerX, clockY, towerFront + 0.3);
  group.add(clock);
  const rim = new THREE.TorusGeometry(2.8, 0.28, 8, 48);
  rim.translate(towerX, clockY, towerFront + 0.3);
  trim.push(paint(rim, towerStone));

  // Snowy quay the town stands on.
  snow.push(snowCap(236, 0.5, 46, 0, BASE_Y - 0.25, -45.5, rand));

  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe4edff, roughness: 0.9 });
  addStreetGlow(snowMat, 0.1);
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a3142, roughness: 0.9, metalness: 0.1 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x323b4f, roughness: 0.95, metalness: 0.02 });

  // Embankment wall and snow cap.
  const wall = new THREE.Mesh(new THREE.BoxGeometry(236, 2.6, 1.6), stoneMat);
  wall.position.set(0, 1.3, -22.2);
  group.add(wall);

  const wallCap = new THREE.Mesh(new THREE.BoxGeometry(236.4, 0.28, 1.9), snowMat);
  wallCap.position.set(0, 2.7, -22.2);
  group.add(wallCap);

  // Lampposts along the embankment.
  for (let x = -104; x <= 104; x += 18) {
    const pole = new THREE.CylinderGeometry(0.09, 0.16, 4.6, 7);
    pole.translate(x, 2.3, -21.1);
    detailGeo.push(pole);

    const arm = new THREE.BoxGeometry(0.7, 0.09, 0.09);
    arm.translate(x + 0.28, 4.55, -21.1);
    detailGeo.push(arm);

    glowPositions.push(x + 0.6, 4.45, -21.1);
    glowColors.push(2.2, 1.35, 0.55);
    glowSizes.push(2.6);
    glowPhases.push(rand());

    // Garland swag to the next lamp.
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const gx = x + t * 18;
      const gy = 4.35 - Math.sin(t * Math.PI) * 0.75;
      glowPositions.push(gx, gy, -21.1);
      const warm = i % 3 === 0 ? [1.7, 1.4, 0.5] : i % 3 === 1 ? [1.8, 0.5, 0.35] : [0.6, 0.9, 1.8];
      glowColors.push(warm[0], warm[1], warm[2]);
      glowSizes.push(0.42);
      glowPhases.push(rand());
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
  addStreetGlow(wallMat, 0.34);
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  addStreetGlow(trimMat, 0.3);

  addMesh(walls, wallMat, 'buildings');
  addMesh(trim, trimMat, 'trim');
  addMesh(snow, snowMat, 'roof-snow');
  addMesh(detailGeo, darkMat, 'details');
  addMesh(
    windowGeo,
    new THREE.MeshBasicMaterial({ map: makeWindowAtlas(rand), vertexColors: true, alphaTest: 0.5 }),
    'windows'
  );
  addMesh(
    spill,
    new THREE.MeshBasicMaterial({
      map: makeSpillTexture(),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    'window-light'
  );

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

  return {
    group,
    glowMaterial: glowMat,
    smokeMaterial: smoke.material,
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
    update(time) {
      glowMat.uniforms.uTime.value = time;
      smoke.material.uniforms.uTime.value = time;
    },
  };
}
