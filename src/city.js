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

function makeWindowTexture(rand) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#101724';
  ctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 5;
  const cw = size / cols;
  const ch = size / rows;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cw + cw * 0.24;
      const py = y * ch + ch * 0.22;
      const w = cw * 0.52;
      const h = ch * 0.5;
      const r = rand();
      let color;
      if (r < 0.42) color = `rgba(255, ${170 + Math.floor(rand() * 55)}, ${80 + Math.floor(rand() * 60)}, 1)`;
      else if (r < 0.6) color = `rgba(${150 + Math.floor(rand() * 50)}, ${190 + Math.floor(rand() * 40)}, 255, 1)`;
      else color = 'rgba(22, 32, 48, 1)';

      ctx.save();
      if (r < 0.6) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 9;
      }
      ctx.fillStyle = color;
      ctx.fillRect(px, py, w, h);
      ctx.restore();

      // Window cross.
      ctx.fillStyle = 'rgba(8, 12, 20, 0.75)';
      ctx.fillRect(px + w * 0.47, py, Math.max(1, w * 0.06), h);
      ctx.fillRect(px, py + h * 0.47, w, Math.max(1, h * 0.06));
    }
  }

  // Floor lines and weathering.
  ctx.fillStyle = 'rgba(5, 8, 14, 0.45)';
  for (let y = 0; y < rows; y++) ctx.fillRect(0, y * ch, size, 2);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.04 + rand() * 0.08})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 4 + rand() * 22);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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

function scaleBoxUV(geometry, cols, rows) {
  const uv = geometry.attributes.uv;
  const normal = geometry.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ny = Math.abs(normal.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, uv.getX(i) * 0.1, uv.getY(i) * 0.1);
    } else {
      uv.setXY(i, uv.getX(i) * (cols / 4), uv.getY(i) * (rows / 5));
    }
  }
  uv.needsUpdate = true;
}

function makeBuilding(w, h, d, rand) {
  const cols = Math.max(2, Math.round(w / 3.3));
  const rows = Math.max(2, Math.round(h / 3.5));
  const geo = new THREE.BoxGeometry(w, h, d);
  scaleBoxUV(geo, cols, rows);

  const tint = 0.68 + rand() * 0.32;
  const cool = rand() * 0.12;
  const colors = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < geo.attributes.position.count; i++) {
    colors[i * 3 + 0] = tint * (1.0 - cool);
    colors[i * 3 + 1] = tint * (1.0 - cool * 0.45);
    colors[i * 3 + 2] = tint;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function gableGeometry(w, h, d) {
  const A = [-w / 2, 0, -d / 2];
  const B = [w / 2, 0, -d / 2];
  const C = [w / 2, 0, d / 2];
  const D = [-w / 2, 0, d / 2];
  const E = [-w / 2, h, 0];
  const F = [w / 2, h, 0];
  const tris = [
    A, F, B, A, E, F,
    D, C, F, D, F, E,
    A, D, E,
    B, F, C,
    A, B, C, A, C, D,
  ];
  const pos = new Float32Array(tris.length * 3);
  const uv = new Float32Array(tris.length * 2);
  for (let i = 0; i < tris.length; i++) {
    pos[i * 3] = tris[i][0];
    pos[i * 3 + 1] = tris[i][1];
    pos[i * 3 + 2] = tris[i][2];
    uv[i * 2] = 0.5;
    uv[i * 2 + 1] = 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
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

export function createCity() {
  const rand = mulberry32(CITY_SEED);
  const group = new THREE.Group();
  group.name = 'city';

  const windows = makeWindowTexture(rand);

  const buildingGeo = [];
  const roofGeo = [];
  const detailGeo = [];
  const glowPositions = [];
  const glowColors = [];
  const glowSizes = [];
  const glowPhases = [];

  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: windows,
    emissive: 0xffb45e,
    emissiveMap: windows,
    emissiveIntensity: 1.05,
    roughness: 0.86,
    metalness: 0.05,
    vertexColors: true,
  });

  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xdfe9ff,
    roughness: 0.94,
    metalness: 0.0,
  });

  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x2a3142,
    roughness: 0.9,
    metalness: 0.1,
  });

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x323b4f,
    roughness: 0.95,
    metalness: 0.02,
  });

  const rows = [
    { z: -64, hMin: 18, hMax: 34, wMin: 10, wMax: 18, dMin: 8, dMax: 13, gap: 0.8 },
    { z: -48, hMin: 12, hMax: 27, wMin: 8, wMax: 16, dMin: 7, dMax: 11, gap: 1.4 },
    { z: -33, hMin: 7, hMax: 16, wMin: 7, wMax: 12, dMin: 6, dMax: 10, gap: 2.0 },
  ];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    let x = -108;
    while (x < 108) {
      const w = row.wMin + rand() * (row.wMax - row.wMin);
      const h = row.hMin + rand() * (row.hMax - row.hMin);
      const d = row.dMin + rand() * (row.dMax - row.dMin);
      const cx = x + w / 2;
      const cz = row.z + (rand() - 0.5) * 5;
      const gap = row.gap + rand() * 2.2;

      const skipTower = Math.abs(cx - 3) < 11 && r > 0;
      if (!skipTower) {
        const b = makeBuilding(w, h, d, rand);
        b.translate(cx, h / 2, cz);
        buildingGeo.push(b);

        if (r === 2 || rand() < 0.4) {
          const rh = Math.min(4.5, 1.8 + w * 0.18);
          const roof = gableGeometry(w + 0.8, rh, d + 0.8);
          roof.translate(cx, h, cz);
          roofGeo.push(roof);

          if (rand() < 0.65) {
            const cw = 0.7 + rand() * 0.5;
            const chimney = new THREE.BoxGeometry(cw, 2.2 + rand(), cw);
            chimney.translate(cx + (rand() - 0.5) * w * 0.5, h + rh * 0.7, cz + (rand() - 0.5) * d * 0.4);
            detailGeo.push(chimney);
          }
        } else {
          const cap = new THREE.BoxGeometry(w + 0.5, 0.55, d + 0.5);
          cap.translate(cx, h + 0.2, cz);
          roofGeo.push(cap);

          if (rand() < 0.5) {
            const ant = new THREE.CylinderGeometry(0.06, 0.1, 2 + rand() * 5, 5);
            ant.translate(cx + (rand() - 0.5) * w * 0.5, h + 1.5, cz + (rand() - 0.5) * d * 0.5);
            detailGeo.push(ant);
            glowPositions.push(cx, h + 4.2, cz);
            glowColors.push(1.6, 0.25, 0.18);
            glowSizes.push(0.5);
            glowPhases.push(rand());
          }
        }
      }

      x += w + gap;
    }
  }

  // Clock tower.
  const towerX = 3;
  const towerZ = -52;
  const towerW = 10;
  const towerH = 41;
  const tower = makeBuilding(towerW, towerH, 10, rand);
  tower.translate(towerX, towerH / 2, towerZ);
  buildingGeo.push(tower);

  const towerRoof = gableGeometry(towerW + 1.2, 7, 11);
  towerRoof.translate(towerX, towerH, towerZ);
  roofGeo.push(towerRoof);

  const spire = new THREE.ConeGeometry(2.4, 12, 8);
  spire.translate(towerX, towerH + 9.2, towerZ);
  roofGeo.push(spire);

  const spireTip = new THREE.CylinderGeometry(0.05, 0.12, 4.2, 6);
  spireTip.translate(towerX, towerH + 16.5, towerZ);
  detailGeo.push(spireTip);

  // Clock face, facing the river.
  const clockTex = makeClockTexture();
  const clockMat = new THREE.MeshBasicMaterial({
    map: clockTex,
    color: new THREE.Color(0.98, 0.88, 0.72),
    transparent: true,
    toneMapped: true,
    fog: false,
  });
  const clock = new THREE.Mesh(new THREE.CircleGeometry(2.5, 48), clockMat);
  clock.position.set(towerX, towerH - 7, towerZ + 5.06);
  group.add(clock);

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

  if (buildingGeo.length) {
    const merged = mergeGeometries(buildingGeo, false);
    const mesh = new THREE.Mesh(merged, facadeMat);
    mesh.name = 'buildings';
    group.add(mesh);
    buildingGeo.forEach((g) => g.dispose());
  }

  if (roofGeo.length) {
    const flat = roofGeo.map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = mergeGeometries(flat, false);
    const mesh = new THREE.Mesh(merged, snowMat);
    mesh.name = 'roofs';
    group.add(mesh);
    roofGeo.forEach((g) => g.dispose());
  }

  if (detailGeo.length) {
    const merged = mergeGeometries(detailGeo, false);
    const mesh = new THREE.Mesh(merged, darkMat);
    mesh.name = 'details';
    group.add(mesh);
    detailGeo.forEach((g) => g.dispose());
  }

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
    update(time) {
      glowMat.uniforms.uTime.value = time;
    },
  };
}
