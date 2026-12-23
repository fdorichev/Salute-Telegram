// Procedural winter sky: stars, milky way, clouds, moon, aurora, burst-light scattering.
import * as THREE from 'three';
import { LIGHT_COUNT, LOW_POWER } from './config.js';

export const MOON_DIR = new THREE.Vector3(-0.18, 0.28, -0.94).normalize();

function hash2(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function tileFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let k = 0; k < octaves; k++) {
    sum += amp * tileNoise(u * p, v * p, p, seed + k * 19);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function makeSkyNoise(size) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      data[i] = tileFbm(u, v, 4, 4, 11) * 255;
      data[i + 1] = tileFbm(u, v, 8, 3, 23) * 255;
      data[i + 2] = tileFbm(u, v, 5, 4, 37) * 255;
      data[i + 3] = tileFbm(u, v, 16, 2, 51) * 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeMoonTexture(size) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const maria = tileFbm(u, v, 3, 3, 71);
      const crater = tileFbm(u, v, 12, 2, 97);
      const shade = 0.66 + 0.34 * maria - 0.2 * Math.max(0, 0.55 - crater) * 2;
      const c = Math.max(0, Math.min(1, shade)) * 255;
      data[i] = c;
      data[i + 1] = c * 0.97;
      data[i + 2] = c * 0.92;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const frag = /* glsl */ `
  precision highp float;

  varying vec3 vDir;

  uniform float uTime;
  uniform vec3 uLightPos[LIGHT_COUNT];
  uniform vec3 uLightColor[LIGHT_COUNT];
  uniform float uLightPower[LIGHT_COUNT];
  uniform vec3 uMoonDir;
  uniform float uDetail;
  uniform sampler2D uNoise;
  uniform sampler2D uMoonTex;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  vec3 starLayer(vec3 dir, float scale, float cutoff, float time, float sizeK) {
    vec3 p = dir * scale;
    vec3 id = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash31(id);
    if (h < cutoff) return vec3(0.0);
    vec3 off = vec3(hash31(id + 1.7), hash31(id + 3.1), hash31(id + 5.3)) - 0.5;
    vec3 d = f - off * 0.65;
    float dist = length(d);
    float core = 1.0 - smoothstep(0.0, 0.085 * sizeK, dist);
    float twinkle = 0.55 + 0.45 * sin(time * (0.7 + h * 2.6) + h * 61.0);
    float temp = hash31(id + 9.7);
    vec3 tint = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.89, 0.72), temp * temp);
    float bright = core * twinkle * (0.4 + h * 1.25);
    vec3 col = tint * bright;

    // Small cross glint on the brightest stars (desktop only).
    if (uDetail > 0.5 && h > max(cutoff, 0.994)) {
      float armX = (1.0 - smoothstep(0.0, 0.028, abs(d.y))) * (1.0 - smoothstep(0.03, 0.26, abs(d.x)));
      float armY = (1.0 - smoothstep(0.0, 0.028, abs(d.x))) * (1.0 - smoothstep(0.03, 0.26, abs(d.y)));
      col += tint * (armX + armY) * 0.45 * twinkle;
    }
    return col;
  }

  vec3 sampleNoise(vec2 uv) {
    return texture2D(uNoise, uv).rgb;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, -1.0, 1.0);
    vec3 moonDir = normalize(uMoonDir);

    // Deep night gradient: near-black zenith, dark blue-teal horizon.
    vec3 zenith = vec3(0.0016, 0.0029, 0.0085);
    vec3 horizon = vec3(0.014, 0.029, 0.064);
    vec3 col = mix(horizon, zenith, smoothstep(-0.06, 0.72, h));

    // Weak warm city glow right at the skyline.
    float cityGlow = exp(-max(h, 0.0) * 15.0) * 0.5;
    col += vec3(0.07, 0.048, 0.046) * cityGlow;

    float starMask = smoothstep(-0.02, 0.18, h) * (1.0 - smoothstep(0.78, 1.0, h) * 0.3);

    // Three star layers with different density, size and temperature.
    vec3 stars = vec3(0.0);
    stars += starLayer(dir, 170.0, 0.952, uTime, 1.0) * 1.0;
    stars += starLayer(dir, 290.0, 0.968, uTime, 0.85) * 0.72;
    if (uDetail > 0.5) {
      stars += starLayer(dir, 460.0, 0.982, uTime, 0.7) * 0.45;
    }
    col += stars * starMask * 1.55;

    // Milky way dust band with softer texture-driven structure.
    vec3 bandNormal = normalize(vec3(0.42, 0.28, -0.86));
    float band = exp(-pow(dot(dir, bandNormal), 2.0) * 14.0);
    float az = atan(dir.z, dir.x);
    vec2 mwUv = vec2(az * 0.42 + 0.2, h * 1.55 + 0.4);
    vec3 mwNoise = sampleNoise(mwUv);
    float dust = mwNoise.r * 0.65 + mwNoise.b * 0.35;
    float lane = smoothstep(0.42, 0.72, mwNoise.g);
    col += vec3(0.13, 0.16, 0.27) * band * (0.2 + dust * 0.85) * (1.0 - lane * 0.55) * starMask * 0.52;

    // Moon: textured disc, limb darkening and a soft two-layer halo.
    float md = acos(clamp(dot(dir, moonDir), -1.0, 1.0));
    float moonRadius = 0.017;
    vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
    vec3 mUp = cross(moonDir, mRight);
    vec2 muv = vec2(dot(dir, mRight), dot(dir, mUp)) / moonRadius;
    float mr2 = dot(muv, muv);
    float disc = 1.0 - smoothstep(moonRadius * 0.93, moonRadius, md);
    float limb = sqrt(max(0.0, 1.0 - mr2));
    vec3 moonTex = texture2D(uMoonTex, clamp(muv * 0.5 + 0.5, vec2(0.01), vec2(0.99))).rgb;
    vec3 moonCol = vec3(1.0, 0.95, 0.83) * moonTex * (0.55 + 0.55 * limb);
    float halo = exp(-md * 46.0) * 0.28 + exp(-md * 9.0) * 0.055;
    col += moonCol * disc * 1.35 + vec3(0.74, 0.83, 1.0) * halo * smoothstep(-0.02, 0.1, h);

    // Two cloud layers driven by the baked noise texture (no per-pixel fbm).
    vec2 cuv = vec2(az * 0.62 + uTime * 0.0032, h * 2.15);
    vec3 warpTex = sampleNoise(cuv * 0.5 + vec2(uTime * 0.0018, 0.13));
    vec2 warp = (warpTex.rg - 0.5) * 0.34;
    vec3 nLow = sampleNoise(cuv * 0.55 + warp);
    vec3 nDetail = sampleNoise(cuv * 1.55 + warp * 0.6 + 0.31);

    // High thin veil.
    float veil = smoothstep(0.5, 0.82, nLow.r * 0.72 + nDetail.g * 0.38);
    veil *= smoothstep(0.06, 0.3, h) * (1.0 - smoothstep(0.66, 0.98, h));
    // Dense cloud bank near the horizon.
    float bank = smoothstep(0.44, 0.78, nLow.r * 0.52 + nDetail.r * 0.58);
    bank *= exp(-max(h - 0.02, 0.0) * 6.5) * smoothstep(0.0, 0.1, h);
    float cloud = clamp(max(veil * 0.62, bank), 0.0, 1.0);

    float moonLit = pow(max(dot(dir, moonDir), 0.0), 5.0) * 0.55 + 0.1;
    vec3 cloudCol = mix(vec3(0.026, 0.04, 0.075), vec3(0.075, 0.1, 0.155), moonLit + nDetail.b * 0.18);
    cloudCol *= 0.72 + nDetail.g * 0.45;

    // Burst light scattering: energy-limited local halo plus cloud tint.
    vec3 hazeScatter = vec3(0.0);
    vec3 cloudTint = vec3(0.0);
    for (int i = 0; i < LIGHT_COUNT; i++) {
      vec3 ld = normalize(uLightPos[i] - cameraPosition);
      float ang = max(dot(dir, ld), 0.0);
      float power = min(uLightPower[i], 1.15);
      float broad = pow(ang, 14.0) * 0.02;
      float tight = pow(ang, 150.0) * 0.095;
      hazeScatter += uLightColor[i] * power * (broad + tight);
      cloudTint += uLightColor[i] * power * pow(ang, 26.0) * 0.3;
    }
    hazeScatter = 1.0 - exp(-hazeScatter * 1.35);
    float cloudPeak = max(max(cloudTint.r, cloudTint.g), cloudTint.b);
    cloudTint = cloudTint / (1.0 + cloudPeak * 1.15);

    col = mix(col, cloudCol + cloudTint, cloud * 0.9);
    col += hazeScatter + vec3(0.09, 0.13, 0.21) * cloud * 0.1;

    // Aurora curtains in one part of the sky (teal-green with violet tops).
    float dAz = az + 1.42;
    float bandMask = exp(-dAz * dAz * 10.0);
    float hBase = 0.43 + 0.075 * sin(az * 5.0 + uTime * 0.05) + 0.028 * sin(az * 11.0 - uTime * 0.03);
    float ribbon = exp(-pow((h - hBase) * 6.5, 2.0)) * bandMask;
    vec3 auroraTex = sampleNoise(vec2(az * 1.55 + uTime * 0.008, h * 0.19 + 0.27));
    float rays = smoothstep(0.36, 0.82, uDetail > 0.5 ? auroraTex.b * 0.65 + auroraTex.g * 0.35 : auroraTex.b);
    float curtain = ribbon * rays * smoothstep(0.1, 0.3, h);
    vec3 auroraCol = mix(vec3(0.1, 0.68, 0.45), vec3(0.36, 0.28, 0.76), smoothstep(hBase, hBase + 0.2, h));
    col += auroraCol * curtain * (uDetail > 0.5 ? 0.15 : 0.11);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSky() {
  const noiseTex = makeSkyNoise(LOW_POWER ? 128 : 256);
  const moonTex = makeMoonTexture(96);

  const uniforms = {
    uTime: { value: 0 },
    uLightPos: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Vector3(0, -999, 0)) },
    uLightColor: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Color(0, 0, 0)) },
    uLightPower: { value: new Array(LIGHT_COUNT).fill(0) },
    uMoonDir: { value: MOON_DIR.clone() },
    uDetail: { value: LOW_POWER ? 0.0 : 1.0 },
    uNoise: { value: noiseTex },
    uMoonTex: { value: moonTex },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vert,
    fragmentShader: frag,
    defines: { LIGHT_COUNT: String(LIGHT_COUNT) },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(520, LOW_POWER ? 32 : 48, LOW_POWER ? 20 : 32),
    material
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'sky';

  return {
    mesh,
    uniforms,
    textures: [noiseTex, moonTex],
    update(time, lights) {
      uniforms.uTime.value = time;
      for (let i = 0; i < LIGHT_COUNT; i++) {
        const light = lights[i];
        if (light) {
          uniforms.uLightPos.value[i].copy(light.position);
          uniforms.uLightColor.value[i].copy(light.color);
          uniforms.uLightPower.value[i] = light.power;
        } else {
          uniforms.uLightPower.value[i] = 0;
        }
      }
    },
  };
}
