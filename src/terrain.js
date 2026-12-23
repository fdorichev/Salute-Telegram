// Snow banks, frozen river with planar reflections, spruces, snowfall and sparkle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LIGHT_COUNT, LOW_POWER, REDUCED_MOTION, SNOW_COUNT } from './config.js';

function hash2(x, y) {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

function fbm2(x, y) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < 4; i++) {
    s += a * valueNoise2(x, y);
    x = x * 2.03 + 11.7;
    y = y * 2.01 - 7.3;
    a *= 0.5;
  }
  return s;
}

function tileNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const h = (ix, iy) => {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = h(x0, y0);
  const b = h(x1, y0);
  const c = h(x0, y1);
  const d = h(x1, y1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function tileFbm(u, v, period, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let k = 0; k < octaves; k++) {
    sum += amp * tileNoise(u * p, v * p, p, seed + k * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

// Baked ice map: R large blotches, G crack ridges, B fine ripples, A frost patches.
function makeIceTexture() {
  const size = LOW_POWER ? 128 : 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const ridge = Math.abs(tileFbm(u, v, 5, 3, 67) * 2 - 1);
      data[i] = tileFbm(u, v, 4, 4, 11) * 255;
      data[i + 1] = ridge * 255;
      data[i + 2] = tileFbm(u, v, 12, 3, 29) * 255;
      data[i + 3] = tileFbm(u, v, 7, 3, 43) * 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeSnowNormalMap() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const height = (x, y) => fbm2(x * 0.045, y * 0.045) + fbm2(x * 0.16 + 7, y * 0.16 - 3) * 0.35;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height(x - 1, y);
      const hR = height(x + 1, y);
      const hD = height(x, y - 1);
      const hU = height(x, y + 1);
      let nx = (hL - hR) * 2.2;
      let ny = (hD - hU) * 2.2;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.needsUpdate = true;
  return tex;
}

function snowHeight(x, z) {
  const dune = fbm2(x * 0.03 + 13, z * 0.03 - 9);
  const ripple = fbm2(x * 0.14, z * 0.14) * 0.18;
  return (dune - 0.45) * 2.4 + ripple;
}

function snowGroundGeo(width, depth, segX, segZ, centerZ, amplitude) {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) + centerZ;
    const dune = fbm2(x * 0.03 + 13, z * 0.03 - 9);
    const ripple = fbm2(x * 0.14, z * 0.14) * 0.18;
    pos.setY(i, (dune - 0.45) * amplitude + ripple);
  }
  geo.computeVertexNormals();
  geo.translate(0, 0, centerZ);
  return geo;
}

// Shores on both sides of the river framing the ice. Low at the water edge,
// rising into soft snow drifts towards the far left/right edges of the frame.
function nearBankGeo(side, rand) {
  const width = 64;
  const depth = 64;
  const centerZ = 9;
  const inner = 43;
  const segX = LOW_POWER ? 5 : 10;
  const segZ = LOW_POWER ? 8 : 16;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const xl = pos.getX(i);
    const zl = pos.getZ(i) + centerZ;
    const x = side * (inner + (xl + width / 2));
    const t = Math.min(1, Math.max(0, (Math.abs(x) - inner) / width));
    const dune = fbm2(x * 0.05 + side * 7, zl * 0.05 - 3);
    const ripple = fbm2(x * 0.16, zl * 0.16) * 0.22;
    pos.setX(i, x);
    pos.setY(i, -0.18 + Math.pow(t, 0.72) * (1.5 + dune * 3.0) + ripple * (0.3 + t * 0.7));
    pos.setZ(i, zl);
  }
  geo.computeVertexNormals();
  return geo;
}

function bankHeight(side, x, z) {
  const inner = 43;
  const width = 64;
  const t = Math.min(1, Math.max(0, (Math.abs(x) - inner) / width));
  const dune = fbm2(x * 0.05 + side * 7, z * 0.05 - 3);
  const ripple = fbm2(x * 0.16, z * 0.16) * 0.22;
  return -0.18 + Math.pow(t, 0.72) * (1.5 + dune * 3.0) + ripple * (0.3 + t * 0.7);
}

function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function makeSpruceGeometry(rand, scale) {
  const green = [];
  const white = [];
  const trunk = new THREE.CylinderGeometry(0.16 * scale, 0.28 * scale, 2.1 * scale, 6);
  trunk.translate(0, 1.05 * scale, 0);

  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = (2.5 - t * 1.9) * scale;
    const h = (2.9 - t * 1.1) * scale;
    const y = (1.5 + i * 1.55) * scale;

    const cone = new THREE.ConeGeometry(r, h, 7, 1, false);
    const pos = cone.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      const a = Math.atan2(z, x);
      const wobble = 1 + Math.sin(a * 5 + i * 2.1) * 0.09 + (rand() - 0.5) * 0.06;
      pos.setX(v, x * wobble);
      pos.setZ(v, z * wobble);
    }
    cone.computeVertexNormals();
    cone.translate(0, y, 0);
    green.push(cone);

    const snow = new THREE.ConeGeometry(r * 0.93, h * 0.3, 7, 1, false);
    snow.translate(0, y + h * 0.36, 0);
    white.push(snow);
  }

  const g = mergeGeometries(green, false);
  const w = mergeGeometries(white, false);
  green.forEach((x) => x.dispose());
  white.forEach((x) => x.dispose());
  return { green: g, white: w, trunk };
}

// Low-poly hills and distant spruces behind the town (vertex-painted, merged
// with the spruces into one mesh).
function makeBackdropGeos(rand, color) {
  const geos = [];
  const hills = LOW_POWER ? 5 : 8;
  for (let i = 0; i < hills; i++) {
    const r = 26 + rand() * 30;
    const g = new THREE.SphereGeometry(r, LOW_POWER ? 6 : 8, LOW_POWER ? 3 : 4, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1.7, 0.42 + rand() * 0.35, 0.7);
    const x = -175 + (i / Math.max(1, hills - 1)) * 350 + (rand() - 0.5) * 22;
    g.translate(x, -1.5, -130 - rand() * 14);
    geos.push(paint(g, color));
  }
  const trees = LOW_POWER ? 34 : 68;
  for (let i = 0; i < trees; i++) {
    const far = Math.abs(rand() - 0.5) * 2;
    const x = (rand() - 0.5) * 370;
    const z = -90 - rand() * 28;
    const edge = Math.abs(x) > 105 ? 1 : 0;
    const h = 7 + rand() * 8 + edge * 5;
    const r = 2.1 + rand() * 1.9 + edge * 1.3;
    const g = new THREE.ConeGeometry(r, h, 5, 1, false);
    g.translate(x, h * 0.5 - 1.8 + far * 1.5, z);
    geos.push(paint(g, color.clone().multiplyScalar(0.8)));
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function sparkleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelScale: { value: 900 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute float aLit;
      varying float vPhase;
      varying float vLit;
      uniform float uPixelScale;
      void main() {
        vPhase = aPhase;
        vLit = aLit;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelScale / max(-mv.z, 0.1), 1.0, 5.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vPhase;
      varying float vLit;
      uniform float uTime;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float a = exp(-d * d * 26.0);
        float tw = pow(0.5 + 0.5 * sin(uTime * (1.6 + vPhase * 2.6) + vPhase * 40.0), 8.0);
        a *= (0.12 + tw * (0.35 + vLit * 1.1));
        if (a < 0.008) discard;
        vec3 col = mix(vec3(0.6, 0.76, 1.0), vec3(1.0, 0.82, 0.58), clamp(vLit, 0.0, 1.0) * 0.55);
        gl_FragColor = vec4(col * (0.8 + tw * 1.1), a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
}

export function createTerrain() {
  const rand = (() => {
    let s = 1234567;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  const group = new THREE.Group();
  group.name = 'terrain';

  const normalMap = makeSnowNormalMap();
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xb9cbe4,
    roughness: 0.92,
    metalness: 0.0,
    normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
  });

  const bankGeos = [
    snowGroundGeo(320, 74, LOW_POWER ? 44 : 84, LOW_POWER ? 14 : 26, -57, 2.4),
    nearBankGeo(-1, rand),
    nearBankGeo(1, rand),
  ];
  const bankMesh = new THREE.Mesh(mergeGeometries(bankGeos, false), snowMat);
  bankGeos.forEach((g) => g.dispose());
  bankMesh.name = 'snow-banks';
  group.add(bankMesh);

  // Frozen river with a planar mirror rendered from a reflected camera.
  const iceTex = makeIceTexture();
  const reflectionUniform = { value: null };
  const iceUniforms = {
    uTime: { value: 0 },
    uMotion: { value: REDUCED_MOTION ? 0.18 : 1.0 },
    uReflection: reflectionUniform,
    uReflMatrix: { value: new THREE.Matrix4() },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uLightPos: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Vector3(0, -999, 0)) },
    uLightColor: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Color(0, 0, 0)) },
    uLightPower: { value: new Array(LIGHT_COUNT).fill(0) },
    uMoonDir: { value: new THREE.Vector3(-0.18, 0.28, -0.94).normalize() },
    uIceTex: { value: iceTex },
  };

  const iceMat = new THREE.ShaderMaterial({
    uniforms: iceUniforms,
    defines: { LIGHT_COUNT: String(LIGHT_COUNT) },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vWorld;
      uniform float uTime;
      uniform float uMotion;
      uniform sampler2D uReflection;
      uniform sampler2D uIceTex;
      uniform mat4 uReflMatrix;
      uniform vec2 uResolution;
      uniform vec3 uLightPos[LIGHT_COUNT];
      uniform vec3 uLightColor[LIGHT_COUNT];
      uniform float uLightPower[LIGHT_COUNT];
      uniform vec3 uMoonDir;

      void main() {
        vec2 p = vWorld.xz;
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float t = uTime * uMotion;

        // Two baked procedural samples: large blotches + crack/frost/ripple.
        vec4 t1 = texture2D(uIceTex, p * 0.017 + vec2(t * 0.0009, t * 0.0006));
        vec4 t2 = texture2D(uIceTex, p * 0.073 + vec2(-t * 0.0018, t * 0.0012) + t1.rg * 0.05);

        float n1 = t1.r;
        float crack = smoothstep(0.12, 0.02, t2.g) * smoothstep(0.22, 0.72, n1 + t1.a * 0.35);
        vec3 deep = vec3(0.0022, 0.0075, 0.016);
        vec3 shallow = vec3(0.009, 0.028, 0.046);
        vec3 base = mix(deep, shallow, n1);
        float frost = smoothstep(0.58, 0.84, t2.a) * (0.35 + 0.35 * t2.b);
        base += vec3(0.030, 0.050, 0.070) * frost;
        base += vec3(0.055, 0.12, 0.20) * crack * 0.45;

        // Ripple normal derived from the baked maps and drifting with time.
        vec2 rip = vec2(t2.b - 0.5, t1.g - 0.5) * 2.0;
        vec3 n = normalize(vec3(rip.x * 0.26, 1.0, rip.y * 0.26));

        // Planar reflection: sample the mirrored scene by the reflection matrix.
        vec4 ruv4 = uReflMatrix * vec4(vWorld, 1.0);
        vec2 ruv = ruv4.xy / max(ruv4.w, 1e-4);
        ruv += rip * vec2(0.006, 0.017);
        vec3 refl = texture2D(uReflection, clamp(ruv, vec2(0.002), vec2(0.998))).rgb;
        refl += texture2D(uReflection, clamp(ruv + vec2(0.0, 0.006), vec2(0.002), vec2(0.998))).rgb;
        refl += texture2D(uReflection, clamp(ruv - vec2(0.0, 0.006), vec2(0.002), vec2(0.998))).rgb;
        refl *= 0.3333;

        float ndv = max(dot(n, viewDir), 0.0);
        float reflAmount = 0.04 + 0.9 * pow(1.0 - ndv, 3.4);
        vec3 col = base * (1.0 - reflAmount * 0.55) + refl * reflAmount * vec3(0.88, 0.94, 1.0);

        // Frosted snow dust along the far bank and both shores.
        float farEdge = 1.0 - smoothstep(-21.0, -13.0, vWorld.z);
        float shore = smoothstep(40.0, 46.0, abs(vWorld.x));
        float dust = max(farEdge, shore) * smoothstep(0.4, 0.8, t1.a * 0.65 + t2.b * 0.35);
        col = mix(col, vec3(0.14, 0.20, 0.31), dust * 0.42);

        // Coloured pools and stretched highlights from active bursts.
        for (int i = 0; i < LIGHT_COUNT; i++) {
          vec2 dp = vWorld.xz - uLightPos[i].xz;
          float pool = exp(-(dp.x * dp.x / 900.0 + dp.y * dp.y / 3600.0));
          float core = exp(-(dp.x * dp.x / 200.0 + dp.y * dp.y / 560.0));
          float glint = 0.62 + 0.38 * t2.b * 2.0;
          col += uLightColor[i] * uLightPower[i] * (pool * 0.12 + core * 0.2) * glint;
          vec3 toL = normalize(vec3(uLightPos[i].x, max(uLightPos[i].y, 4.0), uLightPos[i].z) - vWorld);
          float spec = pow(max(dot(reflect(-viewDir, n), toL), 0.0), 42.0);
          col += uLightColor[i] * uLightPower[i] * spec * 0.45;
        }

        // Moon path: broken glints where the rippled normal mirrors the moon.
        vec3 moonDir = normalize(uMoonDir);
        float mspec = pow(max(dot(reflect(-viewDir, n), moonDir), 0.0), 60.0);
        float mBreak = smoothstep(0.32, 0.75, t2.b * 1.15 + 0.22 * sin(p.x * 0.8 + t * 0.6));
        col += vec3(0.62, 0.74, 1.0) * mspec * (0.3 + mBreak * 0.85);

        float dist = length(cameraPosition - vWorld);
        col *= 1.0 - smoothstep(90.0, 300.0, dist) * 0.4;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const ice = new THREE.Mesh(new THREE.PlaneGeometry(340, 84), iceMat);
  ice.rotation.x = -Math.PI / 2;
  ice.position.set(0, 0.01, 19);
  ice.name = 'ice';
  group.add(ice);

  // Spruces, near-shore framing trees, base snow pillows and the far backdrop,
  // all vertex-painted and merged into a single draw call.
  const treeGeos = [];
  const treeGreen = new THREE.Color('#143d2e');
  const treeTrunk = new THREE.Color('#2a1c14');
  const treeSnow = new THREE.Color('#b9cbe4');
  const treeSpots = [
    [-38, -29, 0.95], [-27, -30.5, 0.78], [27, -30.5, 0.85], [39, -29, 1.0],
    [-58, -29, 1.15], [-70, -30, 1.0], [-85, -29, 1.3], [-99, -35, 1.3],
    [-49, -31, 0.85], [50, -31, 0.9], [-112, -45, 0.95], [112, -45, 1.0],
  ];
  const nearTrees = [
    [-48, -9, 1.1], [-53, 2, 1.3], [-46, 13, 0.95],
    [49, -7, 1.15], [54, 4, 1.32], [47, 15, 1.0],
  ];

  const addTree = (x, y, z, s) => {
    const parts = makeSpruceGeometry(rand, s);
    const green = paint(parts.green, treeGreen);
    const white = paint(parts.white, treeSnow);
    const trunk = paint(parts.trunk, treeTrunk);
    for (const g of [green, white, trunk]) {
      g.translate(x, y, z);
      treeGeos.push(g);
    }
    parts.green.dispose();
    parts.white.dispose();
    parts.trunk.dispose();
    // Snow pillow at the base.
    const pillow = new THREE.SphereGeometry(1.5 * s, 6, 3);
    pillow.scale(1.5, 0.32, 1.1);
    pillow.translate(x, y + 0.12, z);
    treeGeos.push(paint(pillow, treeSnow));
  };

  for (const [x, z, s] of treeSpots) addTree(x, 1.9, z, s);
  for (const [x, z, s] of nearTrees) {
    const side = x < 0 ? -1 : 1;
    addTree(x, bankHeight(side, x, z) + 0.15, z, s);
  }
  treeGeos.push(makeBackdropGeos(rand, new THREE.Color('#0e1e32')));

  const treeMesh = new THREE.Mesh(
    mergeGeometries(treeGeos, false),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 })
  );
  treeGeos.forEach((g) => g.dispose());
  treeMesh.name = 'trees';
  group.add(treeMesh);

  // Ground sparkles: fewer, concentrated near the lit quay and trees, and
  // only on the snow banks (never on the bare ice).
  const sparkleCount = LOW_POWER ? 600 : 900;
  const sp = new Float32Array(sparkleCount * 3);
  const ss = new Float32Array(sparkleCount);
  const sph = new Float32Array(sparkleCount);
  const sl = new Float32Array(sparkleCount);
  const lampXs = [];
  for (let x = -104; x <= 104; x += 18) lampXs.push(x + 0.6);
  for (let i = 0; i < sparkleCount; i++) {
    const z = -23 - rand() * 42;
    const x = (rand() - 0.5) * 250;
    const y = snowHeight(x, z) + 0.08 + rand() * 0.12;
    sp[i * 3] = x;
    sp[i * 3 + 1] = y;
    sp[i * 3 + 2] = z;
    ss[i] = 0.055 + rand() * 0.09;
    sph[i] = rand();
    let best = 99;
    for (let k = 0; k < lampXs.length; k++) {
      const d = Math.abs(x - lampXs[k]);
      if (d < best) best = d;
    }
    const nearLamp = Math.exp(-(best * best) / 150);
    const nearQuay = Math.exp(-Math.pow((z + 25) / 16, 2));
    sl[i] = Math.max(nearLamp * 0.9, nearQuay * 0.35);
  }
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sparkleGeo.setAttribute('aSize', new THREE.BufferAttribute(ss, 1));
  sparkleGeo.setAttribute('aPhase', new THREE.BufferAttribute(sph, 1));
  sparkleGeo.setAttribute('aLit', new THREE.BufferAttribute(sl, 1));
  const sparkleMat = sparkleMaterial();
  const sparkles = new THREE.Points(sparkleGeo, sparkleMat);
  sparkles.name = 'snow-sparkles';
  sparkles.frustumCulled = false;
  group.add(sparkles);

  // Snowfall in three depth layers: far pellets, mid flakes, near bokeh.
  const snowGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  snowGeo.index = quad.index;
  snowGeo.attributes.position = quad.attributes.position;
  const base = new Float32Array(SNOW_COUNT * 3);
  const size = new Float32Array(SNOW_COUNT);
  const speed = new Float32Array(SNOW_COUNT);
  const phase = new Float32Array(SNOW_COUNT);
  const layer = new Float32Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    const pick = rand();
    let z;
    if (pick < 0.08) {
      layer[i] = 2;
      z = 8 + rand() * 36;
      base[i * 3] = (rand() - 0.5) * 104;
      size[i] = 0.55 + rand() * 0.4;
      speed[i] = 0.3 + rand() * 0.5;
    } else if (pick < 0.35) {
      layer[i] = 1;
      z = -30 + rand() * 58;
      base[i * 3] = (rand() - 0.5) * 140;
      size[i] = 0.28 + rand() * 0.18;
      speed[i] = 0.55 + rand() * 0.75;
    } else {
      layer[i] = 0;
      z = -58 + rand() * 46;
      base[i * 3] = (rand() - 0.5) * 170;
      size[i] = 0.17 + rand() * 0.13;
      speed[i] = 0.8 + rand() * 1.2;
    }
    base[i * 3 + 1] = rand() * 46;
    base[i * 3 + 2] = z;
    phase[i] = rand() * 6.2831;
  }
  snowGeo.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3));
  snowGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 1));
  snowGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speed, 1));
  snowGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  snowGeo.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layer, 1));
  snowGeo.instanceCount = SNOW_COUNT;

  const snowUniforms = { uTime: { value: 0 }, uRange: { value: 46 } };
  const snowfallMat = new THREE.ShaderMaterial({
    uniforms: snowUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aBase;
      attribute float aSize;
      attribute float aSpeed;
      attribute float aPhase;
      attribute float aLayer;
      uniform float uTime;
      uniform float uRange;
      varying float vAlpha;
      varying float vSoft;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float layerN = clamp(aLayer, 0.0, 2.0);
        float soft = clamp(layerN * 0.5, 0.0, 1.0);
        float y = mod(aBase.y - uTime * aSpeed, uRange);
        float gust = sin(uTime * 0.23 + aPhase * 0.35) * 1.1 + sin(uTime * 0.09 + 1.3) * 1.7;
        float halfX = mix(85.0, 52.0, soft);
        float x = mod(aBase.x + uTime * mix(0.24, 0.16, soft) + gust * mix(0.4, 0.65, soft) + halfX, halfX * 2.0) - halfX;
        vec3 p = vec3(
          x + sin(uTime * 0.35 + aPhase) * 1.2,
          y,
          aBase.z + cos(uTime * 0.27 + aPhase * 1.7) * mix(0.7, 1.3, soft)
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        mv.xy += position.xy * aSize;
        float vFade = smoothstep(0.0, 4.0, y) * (1.0 - smoothstep(uRange - 8.0, uRange, y));
        vAlpha = vFade * mix(0.6, 0.34, soft) * mix(1.0, 0.72, soft);
        vSoft = soft;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      varying float vSoft;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float edge = max(0.0, 1.0 - d);
        float a = pow(edge, mix(1.6, 2.8, vSoft)) * vAlpha;
        if (a < 0.006) discard;
        vec3 col = mix(vec3(0.84, 0.91, 1.0), vec3(0.78, 0.87, 1.0), vSoft);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const snowfall = new THREE.Mesh(snowGeo, snowfallMat);
  snowfall.frustumCulled = false;
  snowfall.name = 'snowfall';
  group.add(snowfall);

  return {
    group,
    iceUniforms,
    iceMaterial: iceMat,
    iceMesh: ice,
    reflectionUniform,
    sparkleMaterial: sparkleMat,
    sparkles,
    snowfall,
    update(time, lights) {
      iceUniforms.uTime.value = time;
      iceUniforms.uMotion.value = REDUCED_MOTION ? 0.18 : 1.0;
      sparkleMat.uniforms.uTime.value = time;
      snowUniforms.uTime.value = time;
      for (let i = 0; i < LIGHT_COUNT; i++) {
        const light = lights[i];
        if (light) {
          iceUniforms.uLightPos.value[i].copy(light.position);
          iceUniforms.uLightColor.value[i].copy(light.color);
          iceUniforms.uLightPower.value[i] = light.power;
        } else {
          iceUniforms.uLightPower.value[i] = 0;
        }
      }
    },
  };
}
