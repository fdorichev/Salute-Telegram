// Post stack: HDR scene -> bloom -> AgX tonemap -> FXAA + grade.
// Desktop keeps UnrealBloom + OutputPass + grade (5 mips, 15 post draws).
// lowPower uses a compact 3-quad path (bright -> quarter-res blur -> merged
// tonemap/FXAA/grade) so the whole frame fits the 24 draw-call budget.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const gradeChunk = /* glsl */ `
  float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  vec3 grade(vec3 col, vec2 vUv, vec2 resolution, float uTime) {
    float l = luma(col);
    // Cool shadows, slightly warm highlights.
    col = mix(col, col * vec3(0.955, 1.0, 1.065), 0.26 * (1.0 - l));
    col = mix(col, col * vec3(1.04, 1.01, 0.965), 0.10 * l);

    // Gentle vibrance so bursts keep their colour in the mid-tones.
    float lum = luma(col);
    col = mix(vec3(lum), col, 1.08);

    // Gentle contrast S-curve; AgX alone keeps midtones flat.
    col = clamp(col, 0.0, 1.0);
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);

    // Vignette.
    vec2 q = vUv - 0.5;
    float vig = smoothstep(0.90, 0.30, length(q * vec2(1.0, 1.08)));
    col *= mix(0.82, 1.0, vig);

    // Fine film grain in shadows, plus half-LSB dither against banding.
    float g = fract(sin(dot(gl_FragCoord.xy + uTime * 55.0, vec2(12.9898, 78.233))) * 43758.5453);
    col += (g - 0.5) * 0.008 * (1.0 - luma(col));
    float d = fract(sin(dot(gl_FragCoord.xy, vec2(52.9829189, 78.233))) * 43758.5453) - 0.5;
    col += d / 255.0;

    return max(col, 0.0);
  }
`;

const fxaaChunk = /* glsl */ `
  vec3 fxaa(sampler2D tex, vec2 uv, vec2 rcp) {
    vec3 rgbNW = texture2D(tex, uv + vec2(-1.0, -1.0) * rcp).rgb;
    vec3 rgbNE = texture2D(tex, uv + vec2(1.0, -1.0) * rcp).rgb;
    vec3 rgbSW = texture2D(tex, uv + vec2(-1.0, 1.0) * rcp).rgb;
    vec3 rgbSE = texture2D(tex, uv + vec2(1.0, 1.0) * rcp).rgb;
    vec3 rgbM = texture2D(tex, uv).rgb;

    float lNW = luma(rgbNW);
    float lNE = luma(rgbNE);
    float lSW = luma(rgbSW);
    float lSE = luma(rgbSE);
    float lM = luma(rgbM);

    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));

    if (lMax - lMin < max(0.035, lMax * 0.14)) return rgbM;

    vec2 dir = vec2(
      -((lNW + lNE) - (lSW + lSE)),
      ((lNW + lSW) - (lNE + lSE))
    );
    float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * rcp;

    vec3 rgbA = 0.5 * (
      texture2D(tex, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
      texture2D(tex, uv + dir * (2.0 / 3.0 - 0.5)).rgb
    );
    vec3 rgbB = rgbA * 0.5 + 0.25 * (
      texture2D(tex, uv + dir * -0.5).rgb +
      texture2D(tex, uv + dir * 0.5).rgb
    );
    float lB = luma(rgbB);
    return (lB < lMin || lB > lMax) ? rgbA : rgbB;
  }
`;

const gradeShader = {
  name: 'SaluteGrade',
  uniforms: {
    tDiffuse: { value: null },
    resolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    uniform float uTime;
    varying vec2 vUv;

    ${gradeChunk}
    ${fxaaChunk}

    void main() {
      vec3 col = fxaa(tDiffuse, vUv, 1.0 / resolution);
      gl_FragColor = vec4(grade(col, vUv, resolution, uTime), 1.0);
    }
  `,
};

const fullscreenVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Quarter-res bright pass: 4 bilinear taps also downsample the HDR scene.
const brightFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform vec2 texel;
  uniform float threshold;
  uniform float smoothWidth;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv + texel * vec2(-0.75, -0.75)).rgb;
    c += texture2D(tScene, vUv + texel * vec2(0.75, -0.75)).rgb;
    c += texture2D(tScene, vUv + texel * vec2(-0.75, 0.75)).rgb;
    c += texture2D(tScene, vUv + texel * vec2(0.75, 0.75)).rgb;
    c *= 0.25;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    float w = smoothstep(threshold, threshold + smoothWidth, l);
    gl_FragColor = vec4(c * w, 1.0);
  }
`;

// Normalised 9-tap Gaussian spread wider than the usual separable pair so a
// single pass at quarter res reads as a soft halo.
const blurFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D tBloom;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tBloom, vUv).rgb * 0.25;
    vec2 o1 = texel * 1.3846;
    c += (texture2D(tBloom, vUv + vec2(o1.x, 0.0)).rgb + texture2D(tBloom, vUv - vec2(o1.x, 0.0)).rgb) * 0.14;
    c += (texture2D(tBloom, vUv + vec2(0.0, o1.y)).rgb + texture2D(tBloom, vUv - vec2(0.0, o1.y)).rgb) * 0.14;
    vec2 o2 = texel * 3.2307;
    c += (texture2D(tBloom, vUv + vec2(o2.x, o2.y)).rgb + texture2D(tBloom, vUv + vec2(-o2.x, o2.y)).rgb) * 0.0475;
    c += (texture2D(tBloom, vUv + vec2(o2.x, -o2.y)).rgb + texture2D(tBloom, vUv + vec2(-o2.x, -o2.y)).rgb) * 0.0475;
    gl_FragColor = vec4(c, 1.0);
  }
`;

// Merged final pass for lowPower: FXAA on linear HDR, bloom add, AgX + sRGB
// (injected by three for screen-bound ShaderMaterial), then the same grade.
const compactFinalFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform vec2 resolution;
  uniform float uBloom;
  uniform float uTime;
  varying vec2 vUv;

  ${gradeChunk}
  ${fxaaChunk}

  void main() {
    vec3 col = fxaa(tScene, vUv, 1.0 / resolution);
    col += texture2D(tBloom, vUv).rgb * uBloom;
    col = toneMapping(col);
    col = linearToOutputTexel(vec4(col, 1.0)).rgb;
    gl_FragColor = vec4(grade(col, vUv, resolution, uTime), 1.0);
  }
`;

function makeHdrTarget(depth) {
  const rt = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    stencilBuffer: false,
    depthBuffer: depth,
  });
  rt.texture.minFilter = THREE.LinearFilter;
  rt.texture.magFilter = THREE.LinearFilter;
  rt.texture.generateMipmaps = false;
  return rt;
}

function createCompactPost(renderer, scene, camera) {
  const rtScene = makeHdrTarget(true);
  const rtBloomA = makeHdrTarget(false);
  const rtBloomB = makeHdrTarget(false);

  const brightMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      texel: { value: new THREE.Vector2(1, 1) },
      threshold: { value: 0.86 },
      smoothWidth: { value: 0.22 },
    },
    vertexShader: fullscreenVert,
    fragmentShader: brightFrag,
    depthTest: false,
    depthWrite: false,
  });
  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tBloom: { value: null },
      texel: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: fullscreenVert,
    fragmentShader: blurFrag,
    depthTest: false,
    depthWrite: false,
  });
  const finalMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      resolution: { value: new THREE.Vector2(1, 1) },
      uBloom: { value: 0.42 },
      uTime: { value: 0 },
    },
    vertexShader: fullscreenVert,
    fragmentShader: compactFinalFrag,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(brightMat);

  return {
    render(dt, time) {
      finalMat.uniforms.uTime.value = time;
      renderer.setRenderTarget(rtScene);
      renderer.render(scene, camera);

      brightMat.uniforms.tScene.value = rtScene.texture;
      brightMat.uniforms.texel.value.set(1 / rtScene.width, 1 / rtScene.height);
      quad.material = brightMat;
      renderer.setRenderTarget(rtBloomA);
      quad.render(renderer);

      blurMat.uniforms.tBloom.value = rtBloomA.texture;
      blurMat.uniforms.texel.value.set(1 / rtBloomA.width, 1 / rtBloomA.height);
      quad.material = blurMat;
      renderer.setRenderTarget(rtBloomB);
      quad.render(renderer);

      finalMat.uniforms.tScene.value = rtScene.texture;
      finalMat.uniforms.tBloom.value = rtBloomB.texture;
      quad.material = finalMat;
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
    resize(cssW, cssH, pixelRatio) {
      const w = Math.max(2, Math.round(cssW * pixelRatio));
      const h = Math.max(2, Math.round(cssH * pixelRatio));
      rtScene.setSize(w, h);
      const bw = Math.max(2, Math.round(w / 4));
      const bh = Math.max(2, Math.round(h / 4));
      rtBloomA.setSize(bw, bh);
      rtBloomB.setSize(bw, bh);
      finalMat.uniforms.resolution.value.set(w, h);
    },
    dispose() {
      rtScene.dispose();
      rtBloomA.dispose();
      rtBloomB.dispose();
      brightMat.dispose();
      blurMat.dispose();
      finalMat.dispose();
      quad.dispose();
    },
  };
}

export function createPost(renderer, scene, camera, lowPower) {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.45;

  if (lowPower) {
    const compact = createCompactPost(renderer, scene, camera);
    return {
      composer: null,
      bloom: null,
      grade: null,
      compact: true,
      render: compact.render,
      resize: compact.resize,
      dispose: compact.dispose,
    };
  }

  const rt = makeHdrTarget(true);

  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    0.34,
    0.55,
    0.86
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const grade = new ShaderPass(gradeShader);
  composer.addPass(grade);

  return {
    composer,
    bloom,
    grade,
    compact: false,
    render(dt, time) {
      grade.uniforms.uTime.value = time;
      composer.render(dt);
    },
    resize(cssW, cssH, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(cssW, cssH);
      grade.uniforms.resolution.value.set(Math.round(cssW * pixelRatio), Math.round(cssH * pixelRatio));
    },
    dispose() {
      composer.dispose();
      rt.dispose();
    },
  };
}
