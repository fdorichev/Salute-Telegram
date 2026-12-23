import * as THREE from 'three';

const vertexShader = /* glsl */ `
  precision highp float;

  attribute vec3 aP0;
  attribute vec3 aV0;
  attribute vec3 aT;
  attribute vec3 aColor;
  attribute vec3 aColor2;
  attribute vec4 aParams;
  attribute vec4 aExtra;
  attribute vec2 aFade;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uPixelScale;
  uniform vec3 uWind;

  varying vec3 vHead;
  varying vec3 vTail;
  varying float vAlong;
  varying float vAcross;
  varying float vGlow;
  varying float vHeat;
  varying float vSeed;

  vec3 motion(vec3 p0, vec3 v0, float age, float drag, float gravity, float drift) {
    float k = max(drag, 0.05);
    vec3 p = p0 + v0 * (1.0 - exp(-k * age)) / k;
    p.y -= 0.5 * gravity * age * age;
    p += uWind * age * drift;
    return p;
  }

  vec3 turbulence(float age, float seed, float drift) {
    return vec3(
      sin(seed * 43.0 + age * 3.1),
      sin(seed * 17.0 + age * 2.3) * 0.7,
      cos(seed * 31.0 + age * 2.7)
    ) * (age * 0.24 * drift);
  }

  void main() {
    float age = uTime - aT.x;
    float life = aT.y;

    if (age < 0.0 || life <= 0.0 || age > life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float drag = aParams.y;
    float gravity = aParams.z;
    float drift = aFade.y;
    vec3 pos = motion(aP0, aV0, age, drag, gravity, drift) + turbulence(age, aT.z, drift);

    // Bend the tail with the same turbulence so trails curve slightly.
    float tailAge = max(age - aParams.w, 0.0);
    vec3 prev = motion(aP0, aV0, tailAge, drag, gravity, drift) + turbulence(tailAge, aT.z, drift);

    vec4 clipA = projectionMatrix * viewMatrix * vec4(pos, 1.0);
    vec4 clipB = projectionMatrix * viewMatrix * vec4(prev, 1.0);
    if (clipA.w <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    if (clipB.w <= 0.001) clipB = clipA;

    vec2 ndcA = clipA.xy / clipA.w;
    vec2 ndcB = clipB.xy / clipB.w;
    vec2 diffPx = (ndcA - ndcB) * uResolution * 0.5;
    float lenPx = length(diffPx);
    vec2 dir = lenPx > 0.001 ? diffPx / lenPx : vec2(0.0, 1.0);

    float widthPx = aParams.x * uPixelScale / max(clipA.w, 1.0);
    widthPx = clamp(widthPx, 1.0, 14.0);

    // Zero-length particles (flashes) still get a small vertical glint.
    float segLen = max(lenPx, widthPx * 1.05);
    if (lenPx < widthPx * 1.05) {
      ndcB = ndcA - dir * segLen * 2.0 / uResolution;
      clipB = vec4(ndcB * clipA.w, clipA.zw);
    }

    vec2 perp = vec2(-dir.y, dir.x);
    float taper = mix(0.28, 1.0, position.x);
    vec2 offset = perp * position.y * widthPx * taper * 2.0 / uResolution;
    vec4 outPos = mix(clipB, clipA, position.x);
    outPos.xy += offset * outPos.w;
    gl_Position = outPos;

    float lifeN = clamp(age / max(life, 0.001), 0.0, 1.0);
    float fadeIn = smoothstep(0.0, 0.05, age);
    float fadeStart = clamp(aFade.x, 0.3, 0.99);
    float fadeOut = 1.0 - smoothstep(fadeStart, 1.0, lifeN);

    float flicker = clamp(aExtra.x, 0.0, 1.0);
    float twinkleRaw = 0.5 + 0.5 * sin(aT.z * 91.0 + age * aExtra.y * 6.2831);
    float twinkle = pow(twinkleRaw, 1.5 + (1.0 - flicker) * 1.2);
    float brightness = mix(1.0, 0.16 + 1.08 * twinkle, flicker);
    float snap = exp(-age * 16.0) * aExtra.w;

    vHead = aColor;
    vTail = aColor2;
    vAlong = position.x;
    vAcross = position.y;
    vGlow = (fadeIn * brightness + snap) * fadeOut;
    vHeat = aExtra.z;
    vSeed = aT.z;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec3 vHead;
  varying vec3 vTail;
  varying float vAlong;
  varying float vAcross;
  varying float vGlow;
  varying float vHeat;
  varying float vSeed;

  void main() {
    float across = abs(vAcross);
    float core = exp(-across * across * 26.0);
    float halo = exp(-across * across * 3.6);

    float along = smoothstep(0.0, 0.18, vAlong) * (1.0 - smoothstep(0.97, 1.0, vAlong));
    float headMix = smoothstep(0.12, 0.9, vAlong);

    vec3 col = mix(vTail, vHead, headMix);
    vec3 hotCol = vec3(1.0, 0.93, 0.82);
    float heat = clamp(vHeat, 0.0, 1.0);
    float heatMask = core * smoothstep(0.5, 0.98, vAlong) * heat;
    col = mix(col, hotCol, heatMask * 0.62);

    float coreEnergy = core * (0.42 + 0.82 * vAlong);
    float haloEnergy = halo * 0.14;
    float energy = (coreEnergy * 1.05 + haloEnergy) * vGlow * along;
    if (energy < 0.004) discard;

    gl_FragColor = vec4(col * energy, 1.0);
  }
`;

export class ParticleSystem {
  constructor(capacity) {
    this.capacity = capacity;
    this.cursor = 0;
    this.spawned = 0;

    this.p0 = new Float32Array(capacity * 3);
    this.v0 = new Float32Array(capacity * 3);
    this.t = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.color2 = new Float32Array(capacity * 3);
    this.params = new Float32Array(capacity * 4);
    this.extra = new Float32Array(capacity * 4);
    this.fade = new Float32Array(capacity * 2);

    for (let i = 0; i < capacity; i++) {
      this.t[i * 3 + 1] = -1;
    }

    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([
      0, -1, 0,
      0, 1, 0,
      1, -1, 0,
      1, 1, 0,
    ], 3));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.index = quad.index;
    geometry.attributes.position = quad.attributes.position;

    const attr = (array, size) => {
      const a = new THREE.InstancedBufferAttribute(array, size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };

    this.aP0 = attr(this.p0, 3);
    this.aV0 = attr(this.v0, 3);
    this.aT = attr(this.t, 3);
    this.aColor = attr(this.color, 3);
    this.aColor2 = attr(this.color2, 3);
    this.aParams = attr(this.params, 4);
    this.aExtra = attr(this.extra, 4);
    this.aFade = attr(this.fade, 2);

    geometry.setAttribute('aP0', this.aP0);
    geometry.setAttribute('aV0', this.aV0);
    geometry.setAttribute('aT', this.aT);
    geometry.setAttribute('aColor', this.aColor);
    geometry.setAttribute('aColor2', this.aColor2);
    geometry.setAttribute('aParams', this.aParams);
    geometry.setAttribute('aExtra', this.aExtra);
    geometry.setAttribute('aFade', this.aFade);
    geometry.instanceCount = capacity;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uPixelScale: { value: 900 },
        uWind: { value: new THREE.Vector3(0.22, 0.0, -0.06) },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });

    this.geometry = geometry;
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.name = 'fireworks';
  }

  writeOne(index, p) {
    const i3 = index * 3;
    const i4 = index * 4;

    this.p0[i3] = p.px;
    this.p0[i3 + 1] = p.py;
    this.p0[i3 + 2] = p.pz;

    this.v0[i3] = p.vx;
    this.v0[i3 + 1] = p.vy;
    this.v0[i3 + 2] = p.vz;

    this.t[i3] = p.t0;
    this.t[i3 + 1] = p.life;
    this.t[i3 + 2] = p.seed;

    const head = p.color;
    const tail = p.color2 || p.color;
    this.color[i3] = head.r;
    this.color[i3 + 1] = head.g;
    this.color[i3 + 2] = head.b;
    this.color2[i3] = tail.r;
    this.color2[i3 + 1] = tail.g;
    this.color2[i3 + 2] = tail.b;

    this.params[i4] = p.size;
    this.params[i4 + 1] = p.drag;
    this.params[i4 + 2] = p.gravity;
    this.params[i4 + 3] = p.trail;

    this.extra[i4] = p.flicker;
    this.extra[i4 + 1] = p.twinkle;
    this.extra[i4 + 2] = p.heat !== undefined ? p.heat : 0.5;
    this.extra[i4 + 3] = p.snap !== undefined ? p.snap : 0;
    this.fade[index * 2] = p.fade !== undefined ? p.fade : 0.72;
    this.fade[index * 2 + 1] = p.drift !== undefined ? p.drift : 1.0;
  }

  spawn(particles) {
    const n = particles.length;
    if (!n) return;

    const start = this.cursor;
    const first = Math.min(n, this.capacity - start);
    const second = n - first;

    for (let i = 0; i < first; i++) this.writeOne(start + i, particles[i]);
    for (let i = 0; i < second; i++) this.writeOne(i, particles[first + i]);

    this.addRange(start, first);
    if (second > 0) this.addRange(0, second);

    this.cursor = (start + n) % this.capacity;
    this.spawned += n;
  }

  addRange(start, count) {
    if (count <= 0) return;
    this.aP0.addUpdateRange(start * 3, count * 3);
    this.aV0.addUpdateRange(start * 3, count * 3);
    this.aT.addUpdateRange(start * 3, count * 3);
    this.aColor.addUpdateRange(start * 3, count * 3);
    this.aColor2.addUpdateRange(start * 3, count * 3);
    this.aParams.addUpdateRange(start * 4, count * 4);
    this.aExtra.addUpdateRange(start * 4, count * 4);
    this.aFade.addUpdateRange(start * 2, count * 2);

    this.aP0.needsUpdate = true;
    this.aV0.needsUpdate = true;
    this.aT.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aColor2.needsUpdate = true;
    this.aParams.needsUpdate = true;
    this.aExtra.needsUpdate = true;
    this.aFade.needsUpdate = true;
  }

  update(time) {
    this.material.uniforms.uTime.value = time;
  }

  resize(width, height, fov) {
    this.material.uniforms.uResolution.value.set(width, height);
    this.material.uniforms.uPixelScale.value = (height * 0.5) / Math.tan((fov * Math.PI) / 360);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
