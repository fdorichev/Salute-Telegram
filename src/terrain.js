// Snow banks, frozen river with planar reflections, spruces, snowfall and sparkle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LIGHT_COUNT, LOW_POWER, SNOW_COUNT } from './config.js';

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

function snowGround(width, depth, segX, segZ, centerZ, amplitude, material) {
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
  geo.translate(0, 0.0, centerZ);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = false;
  return mesh;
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
  const trunkMerged = trunk;
  return { green: g, white: w, trunk: trunkMerged };
}

// Low-poly hills and distant spruces behind the town, merged into one mesh.
function makeBackdrop(rand) {
  const geos = [];
  const hills = LOW_POWER ? 5 : 8;
  for (let i = 0; i < hills; i++) {
    const r = 26 + rand() * 30;
    const g = new THREE.SphereGeometry(r, LOW_POWER ? 6 : 8, LOW_POWER ? 3 : 4, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1.7, 0.42 + rand() * 0.35, 0.7);
    const x = -175 + (i / Math.max(1, hills - 1)) * 350 + (rand() - 0.5) * 22;
    g.translate(x, -1.5, -130 - rand() * 14);
    geos.push(g);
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
    geos.push(g);
  }
  const geo = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x0d1c2f }));
  mesh.name = 'far-backdrop';
  return mesh;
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
      varying float vPhase;
      uniform float uPixelScale;
      void main() {
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelScale / max(-mv.z, 0.1), 1.0, 6.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vPhase;
      uniform float uTime;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float a = exp(-d * d * 26.0);
        float tw = pow(0.5 + 0.5 * sin(uTime * (2.0 + vPhase * 3.0) + vPhase * 40.0), 6.0);
        a *= 0.25 + tw * 0.9;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * (1.0 + tw), a);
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
    color: 0xe9f2ff,
    roughness: 0.93,
    metalness: 0.0,
    normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
  });

  const far = snowGround(320, 74, LOW_POWER ? 80 : 140, LOW_POWER ? 26 : 44, -57, 2.4, snowMat);
  far.name = 'far-bank';
  group.add(far);

  // Frozen river.
  const reflectionUniform = { value: null };
  const iceUniforms = {
    uTime: { value: 0 },
    uReflection: reflectionUniform,
    uHorizonY: { value: 0.31 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uLightPos: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Vector3(0, -999, 0)) },
    uLightColor: { value: Array.from({ length: LIGHT_COUNT }, () => new THREE.Color(0, 0, 0)) },
    uLightPower: { value: new Array(LIGHT_COUNT).fill(0) },
    uMoonDir: { value: new THREE.Vector3(-0.42, 0.38, -0.82).normalize() },
  };

  const iceMat = new THREE.ShaderMaterial({
    uniforms: iceUniforms,
    defines: { LIGHT_COUNT: String(LIGHT_COUNT) },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      uniform float uTime;
      uniform sampler2D uReflection;
      uniform float uHorizonY;
      uniform vec2 uResolution;
      uniform vec3 uLightPos[LIGHT_COUNT];
      uniform vec3 uLightColor[LIGHT_COUNT];
      uniform float uLightPower[LIGHT_COUNT];
      uniform vec3 uMoonDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          s += a * noise2(p);
          p = p * 2.02 + 17.3;
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec2 p = vWorld.xz;
        vec3 viewDir = normalize(cameraPosition - vWorld);

        float n1 = fbm(p * 0.055);
        float n2 = fbm(p * 0.22 + 5.0);
        float n3 = fbm(p * 0.9 - 3.0);

        vec3 base = mix(vec3(0.008, 0.022, 0.042), vec3(0.020, 0.052, 0.085), n1);
        base += vec3(0.020, 0.045, 0.070) * smoothstep(0.62, 0.9, n3) * 0.7;

        // Cracks.
        float crack = smoothstep(0.035, 0.0, abs(n2 - 0.5)) * smoothstep(0.3, 0.8, n1);
        base += vec3(0.10, 0.22, 0.34) * crack * 0.5;

        // Snow dust along the embankment side.
        float bank = smoothstep(9.0, 1.5, abs(vWorld.z + 21.0));
        base = mix(base, vec3(0.32, 0.38, 0.47), bank * smoothstep(0.55, 0.9, n3) * 0.6);

        // Screen-space reflection: mirror the sky/fireworks pass about the horizon.
        vec2 suv = gl_FragCoord.xy / uResolution;
        vec2 ripple = vec2(
          fbm(p * 0.18 + vec2(uTime * 0.03, 0.0)) - 0.5,
          fbm(p * 0.18 + vec2(0.0, uTime * 0.025) + 8.0) - 0.5
        );
        float ry = clamp(2.0 * uHorizonY - suv.y, 0.0, 0.985);
        vec2 ruv = vec2(suv.x, ry) + ripple * vec2(0.010, 0.028);
        vec3 refl = texture2D(uReflection, clamp(ruv, vec2(0.002), vec2(0.998))).rgb;
        refl += texture2D(uReflection, clamp(ruv + vec2(0.0, 0.014), vec2(0.002), vec2(0.998))).rgb;
        refl += texture2D(uReflection, clamp(ruv - vec2(0.0, 0.014), vec2(0.002), vec2(0.998))).rgb;
        refl *= 0.3333 * 1.3;

        vec3 n = normalize(vec3(ripple.x * 0.25, 1.0, ripple.y * 0.25));
        float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
        float reflAmount = 0.32 + fresnel * 0.62;

        vec3 col = base + refl * reflAmount * vec3(0.78, 0.88, 1.0);

        // Burst light pools on the ice.
        for (int i = 0; i < LIGHT_COUNT; i++) {
          float d = distance(vWorld.xz, uLightPos[i].xz);
          float pool = exp(-d * d / 1500.0);
          float core = exp(-d * d / 180.0);
          col += uLightColor[i] * uLightPower[i] * (pool * 0.16 + core * 0.22);
        }

        // Moon glitter.
        vec3 moonDir = normalize(uMoonDir);
        float spec = pow(max(dot(reflect(-viewDir, n), moonDir), 0.0), 90.0);
        float sparkle = step(0.985, hash21(floor(p * 9.0) + floor(uTime * 2.0)));
        col += vec3(0.55, 0.68, 1.0) * spec * 0.7;
        col += vec3(0.6, 0.75, 1.0) * sparkle * (0.15 + n3 * 0.4);

        // Drifting snow haze near the far bank edge.
        float edge = 1.0 - smoothstep(-21.0, -7.0, vWorld.z);
        float drift = 0.6 * n1 + 0.4 * n2 + 0.08 * sin(uTime * 0.22 + p.x * 0.12);
        float mist = edge * smoothstep(0.42, 0.78, drift);
        col = mix(col, vec3(0.10, 0.15, 0.24), mist * 0.4);

        // Darken with distance to blend into the fog.
        float dist = length(cameraPosition - vWorld);
        col *= 1.0 - smoothstep(80.0, 260.0, dist) * 0.45;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const ice = new THREE.Mesh(new THREE.PlaneGeometry(340, 84), iceMat);
  ice.rotation.x = -Math.PI / 2;
  ice.position.set(0, 0.01, 19);
  ice.name = 'ice';
  group.add(ice);

  // Spruces on both banks.
  const greenGeos = [];
  const whiteGeos = [];
  const trunkGeos = [];

  const treeSpots = [
    [-38, -29, 0.95], [-27, -30.5, 0.78], [27, -30.5, 0.85], [39, -29, 1.0],
    [-58, -29, 1.15], [-70, -30, 1.0], [-85, -29, 1.3], [-99, -35, 1.3],
    [60, -29, 1.1], [72, -30, 1.0], [86, -29, 1.25], [100, -35, 1.3],
    [-49, -31, 0.85], [50, -31, 0.9],
    [-112, -45, 0.95], [112, -45, 1.0],
  ];

  for (const [x, z, s] of treeSpots) {
    const parts = makeSpruceGeometry(rand, s);
    parts.green.translate(x, 1.9, z);
    parts.white.translate(x, 1.9, z);
    parts.trunk.translate(x, 1.9, z);
    greenGeos.push(parts.green);
    whiteGeos.push(parts.white);
    trunkGeos.push(parts.trunk);
  }

  const greenMat = new THREE.MeshStandardMaterial({ color: 0x123b2c, roughness: 0.92, metalness: 0.0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.95 });
  const greenMesh = new THREE.Mesh(mergeGeometries(greenGeos, false), greenMat);
  const whiteMesh = new THREE.Mesh(mergeGeometries(whiteGeos, false), snowMat);
  const trunkMesh = new THREE.Mesh(mergeGeometries(trunkGeos, false), trunkMat);
  greenGeos.forEach((g) => g.dispose());
  whiteGeos.forEach((g) => g.dispose());
  trunkGeos.forEach((g) => g.dispose());
  greenMesh.name = 'spruces';
  whiteMesh.name = 'spruce-snow';
  trunkMesh.name = 'spruce-trunks';
  group.add(greenMesh, whiteMesh, trunkMesh);
  group.add(makeBackdrop(rand));

  // Ground sparkles.
  const sparkleCount = LOW_POWER ? 900 : 1800;
  const sp = new Float32Array(sparkleCount * 3);
  const ss = new Float32Array(sparkleCount);
  const sph = new Float32Array(sparkleCount);
  const snowHeight = (x, z) =>
    (fbm2(x * 0.03 + 13, z * 0.03 - 9) - 0.45) * 2.4 + fbm2(x * 0.14, z * 0.14) * 0.18;
  for (let i = 0; i < sparkleCount; i++) {
    const x = (rand() - 0.5) * 260;
    const z = -88 + rand() * 63;
    const y = snowHeight(x, z) + 0.10 + rand() * 0.14;
    sp[i * 3] = x;
    sp[i * 3 + 1] = y;
    sp[i * 3 + 2] = z;
    ss[i] = 0.05 + rand() * 0.1;
    sph[i] = rand();
  }
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sparkleGeo.setAttribute('aSize', new THREE.BufferAttribute(ss, 1));
  sparkleGeo.setAttribute('aPhase', new THREE.BufferAttribute(sph, 1));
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
      // Near bokeh: large, slow, soft.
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
    reflectionUniform,
    sparkleMaterial: sparkleMat,
    update(time, lights) {
      iceUniforms.uTime.value = time;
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
