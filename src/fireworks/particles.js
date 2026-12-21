import * as THREE from 'three';

const vertexShader = /* glsl */ `
  precision highp float;

  attribute vec3 aP0;
  attribute vec3 aV0;
  attribute vec3 aT;
  attribute vec3 aColor;
  attribute vec4 aParams;
  attribute vec2 aExtra;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uPixelScale;
  uniform vec3 uWind;

  varying vec3 vColor;
  varying float vAlong;
  varying float vAcross;
  varying float vGlow;
  varying float vSeed;

  vec3 motion(vec3 p0, vec3 v0, float age, float drag, float gravity) {
    float k = max(drag, 0.05);
    vec3 p = p0 + v0 * (1.0 - exp(-k * age)) / k;
    p.y -= 0.5 * gravity * age * age;
    p += uWind * age;
    return p;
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
    vec3 pos = motion(aP0, aV0, age, drag, gravity);

    // Soft curl turbulence grows with age.
    float turb = age * 0.24;
    pos += vec3(
      sin(aT.z * 43.0 + age * 3.1),
      sin(aT.z * 17.0 + age * 2.3) * 0.7,
      cos(aT.z * 31.0 + age * 2.7)
    ) * turb;

    float tailAge = max(age - aParams.w, 0.0);
    vec3 prev = motion(aP0, aV0, tailAge, drag, gravity);

    vec4 clipA = projectionMatrix * viewMatrix * vec4(pos, 1.0);
    vec4 clipB = projectionMatrix * viewMatrix * vec4(prev, 1.0);
    if (clipA.w <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    if (clipB.w <= 0.001) clipB = clipA;

    vec2 ndcA = clipA.xy / clipA.w;
    vec2 ndcB = clipB.xy / clipB.w;
    vec2 dirPx = (ndcA - ndcB) * uResolution * 0.5;
    float lenPx = length(dirPx);
    vec2 dir = lenPx > 0.0001 ? dirPx / lenPx : vec2(0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);

    float widthPx = aParams.x * uPixelScale / max(clipA.w, 1.0);
    widthPx = clamp(widthPx, 0.9, 22.0);

    vec2 offset = perp * position.y * widthPx * 2.0 / uResolution;
    vec4 outPos = mix(clipB, clipA, position.x);
    outPos.xy += offset * outPos.w;
    gl_Position = outPos;

    float lifeN = clamp(age / max(life, 0.001), 0.0, 1.0);
    float fadeIn = smoothstep(0.0, 0.085, age);
    float fadeOut = 1.0 - smoothstep(0.62, 1.0, lifeN);

    float flicker = aExtra.x;
    float twinkle = 0.5 + 0.5 * sin(aT.z * 91.0 + age * aExtra.y * 6.2831);
    float brightness = mix(1.0, 0.35 + 0.9 * twinkle, flicker);

    vColor = aColor;
    vAlong = position.x;
    vAcross = position.y;
    vGlow = fadeIn * fadeOut * brightness;
    vSeed = aT.z;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vAlong;
  varying float vAcross;
  varying float vGlow;
  varying float vSeed;

  void main() {
    float across = abs(vAcross);
    float core = exp(-across * across * 15.0);
    float halo = exp(-across * across * 3.0);
    float along = smoothstep(0.0, 0.32, vAlong) * (1.0 - smoothstep(0.68, 1.0, vAlong));

    float alpha = (core * 0.78 + halo * 0.15) * along * vGlow;
    if (alpha < 0.004) discard;

    vec3 col = mix(vColor, vec3(1.0, 0.95, 0.85), smoothstep(0.5, 1.0, core) * 0.2);
    float intensity = 0.72 + core * 1.08;
    gl_FragColor = vec4(col * alpha * intensity, alpha);
  }
`;

export class ParticleSystem {
  constructor(capacity) {
    this.capacity = capacity;
    this.cursor = 0;

    this.p0 = new Float32Array(capacity * 3);
    this.v0 = new Float32Array(capacity * 3);
    this.t = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.params = new Float32Array(capacity * 4);
    this.extra = new Float32Array(capacity * 2);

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
    this.aParams = attr(this.params, 4);
    this.aExtra = attr(this.extra, 2);

    geometry.setAttribute('aP0', this.aP0);
    geometry.setAttribute('aV0', this.aV0);
    geometry.setAttribute('aT', this.aT);
    geometry.setAttribute('aColor', this.aColor);
    geometry.setAttribute('aParams', this.aParams);
    geometry.setAttribute('aExtra', this.aExtra);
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
    const i2 = index * 2;

    this.p0[i3] = p.px;
    this.p0[i3 + 1] = p.py;
    this.p0[i3 + 2] = p.pz;

    this.v0[i3] = p.vx;
    this.v0[i3 + 1] = p.vy;
    this.v0[i3 + 2] = p.vz;

    this.t[i3] = p.t0;
    this.t[i3 + 1] = p.life;
    this.t[i3 + 2] = p.seed;

    this.color[i3] = p.color.r;
    this.color[i3 + 1] = p.color.g;
    this.color[i3 + 2] = p.color.b;

    this.params[i4] = p.size;
    this.params[i4 + 1] = p.drag;
    this.params[i4 + 2] = p.gravity;
    this.params[i4 + 3] = p.trail;

    this.extra[i2] = p.flicker;
    this.extra[i2 + 1] = p.twinkle;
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
  }

  addRange(start, count) {
    if (count <= 0) return;
    this.aP0.addUpdateRange(start * 3, count * 3);
    this.aV0.addUpdateRange(start * 3, count * 3);
    this.aT.addUpdateRange(start * 3, count * 3);
    this.aColor.addUpdateRange(start * 3, count * 3);
    this.aParams.addUpdateRange(start * 4, count * 4);
    this.aExtra.addUpdateRange(start * 2, count * 2);

    this.aP0.needsUpdate = true;
    this.aV0.needsUpdate = true;
    this.aT.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aParams.needsUpdate = true;
    this.aExtra.needsUpdate = true;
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
