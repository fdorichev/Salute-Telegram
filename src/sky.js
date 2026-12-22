// Procedural winter sky: stars, milky way, clouds, moon, burst-light scattering.
import * as THREE from 'three';
import { LIGHT_COUNT, LOW_POWER } from './config.js';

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

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  float fbm(vec3 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      s += a * noise3(p);
      p *= 2.07;
      a *= 0.5;
    }
    return s;
  }

  float starLayer(vec3 dir, float scale, float cutoff, float time) {
    vec3 p = dir * scale;
    vec3 id = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash31(id);
    if (h < cutoff) return 0.0;
    vec3 off = vec3(hash31(id + 1.7), hash31(id + 3.1), hash31(id + 5.3)) - 0.5;
    float d = length(f - off * 0.65);
    float core = smoothstep(0.085, 0.0, d);
    float twinkle = 0.55 + 0.45 * sin(time * (0.7 + h * 2.6) + h * 61.0);
    return core * twinkle * (0.45 + h * 1.3);
  }

  void main() {
    vec3 dir = normalize(vDir);

    float h = clamp(dir.y, -1.0, 1.0);
    vec3 zenith = vec3(0.003, 0.005, 0.014);
    vec3 horizon = vec3(0.020, 0.038, 0.085);
    vec3 col = mix(horizon, zenith, smoothstep(-0.05, 0.72, h));

    // Warm city glow along the horizon.
    float cityGlow = exp(-max(h, 0.0) * 13.0) * 0.55;
    col += vec3(0.085, 0.058, 0.055) * cityGlow;

    // Stars.
    float starMask = smoothstep(-0.02, 0.18, h) * (1.0 - smoothstep(0.75, 1.0, h) * 0.35);
    float stars = 0.0;
    stars += starLayer(dir, 170.0, 0.955, uTime) * 1.0;
    stars += starLayer(dir, 300.0, 0.972, uTime) * 0.7;
    stars += starLayer(dir, 460.0, 0.982, uTime) * 0.45 * uDetail;
    col += vec3(0.82, 0.88, 1.0) * stars * starMask * 1.5;

    // Milky way dust band.
    vec3 bandNormal = normalize(vec3(0.42, 0.28, -0.86));
    float band = exp(-pow(dot(dir, bandNormal), 2.0) * 16.0);
    float dust = fbm(dir * 7.0 + vec3(1.3, 2.1, 0.7));
    col += vec3(0.16, 0.18, 0.30) * band * (0.25 + dust * 0.75) * 0.28 * starMask;

    // Thin moon with halo.
    float md = acos(clamp(dot(dir, normalize(uMoonDir)), -1.0, 1.0));
    float disc = smoothstep(0.0145, 0.0115, md);
    float halo = exp(-md * 34.0) * 0.22 + exp(-md * 7.0) * 0.04;
    col += vec3(1.0, 0.94, 0.80) * (disc * 1.5 + halo);

    // Clouds, drifting slowly.
    float az = atan(dir.z, dir.x);
    vec2 cuv = vec2(az * 0.85 + uTime * 0.0035, h * 3.1);
    float n1 = fbm(vec3(cuv * 1.55, uTime * 0.012));
    float n2 = fbm(vec3(cuv * 3.1 + 7.0, uTime * 0.02));
    float cloud = smoothstep(0.50, 0.80, n1 * 0.7 + n2 * 0.42);
    cloud *= smoothstep(0.0, 0.24, h) * (1.0 - smoothstep(0.62, 0.98, h));
    cloud *= 0.85;

    vec3 cloudCol = vec3(0.055, 0.075, 0.125) * (0.8 + n2 * 0.5);

    // Burst light scattering: local, energy-limited so bursts tint the sky
    // and clouds without flooding the whole frame with white.
    vec3 hazeScatter = vec3(0.0);
    vec3 cloudTint = vec3(0.0);
    for (int i = 0; i < LIGHT_COUNT; i++) {
      vec3 ld = normalize(uLightPos[i] - cameraPosition);
      float ang = max(dot(dir, ld), 0.0);
      float power = min(uLightPower[i], 1.0);
      float broad = pow(ang, 12.0) * 0.018;
      float tight = pow(ang, 140.0) * 0.085;
      hazeScatter += uLightColor[i] * power * (broad + tight);
      cloudTint += uLightColor[i] * power * pow(ang, 22.0) * 0.26;
    }
    hazeScatter = hazeScatter / (1.0 + hazeScatter * 2.0);
    float cloudPeak = max(max(cloudTint.r, cloudTint.g), cloudTint.b);
    cloudTint = cloudTint / (1.0 + cloudPeak * 1.4);

    col = mix(col, cloudCol + cloudTint, cloud * 0.85);
    col += hazeScatter + vec3(0.10, 0.14, 0.22) * cloud * 0.10;

    // Very subtle high-altitude aurora curtains.
    float auroraBand = exp(-pow((h - 0.46) * 4.6, 2.0));
    float curtain = fbm(vec3(az * 2.2 + uTime * 0.02, h * 7.0, uTime * 0.03));
    float aurora = auroraBand * smoothstep(0.46, 0.82, curtain) * 0.065;
    col += vec3(0.10, 0.55, 0.38) * aurora * smoothstep(0.08, 0.42, h);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSky() {
  const uniforms = {
    uTime: { value: 0 },
    uLightPos: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Vector3(0, -999, 0)) },
    uLightColor: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Color(0, 0, 0)) },
    uLightPower: { value: new Array(LIGHT_COUNT).fill(0) },
    uMoonDir: { value: new THREE.Vector3(-0.42, 0.38, -0.82).normalize() },
    uDetail: { value: LOW_POWER ? 0.0 : 1.0 },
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

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(520, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'sky';

  return {
    mesh,
    uniforms,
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
