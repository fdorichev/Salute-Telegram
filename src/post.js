// Post stack: HDR scene -> half-res bloom -> AgX tonemap -> merged FXAA + grade.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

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

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 fxaa(sampler2D tex, vec2 uv) {
      vec2 rcp = 1.0 / resolution;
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

    void main() {
      vec3 col = fxaa(tDiffuse, vUv);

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

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export function createPost(renderer, scene, camera, lowPower) {
  const rt = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    stencilBuffer: false,
    depthBuffer: true,
  });

  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    lowPower ? 0.28 : 0.34,
    0.55,
    0.86
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const grade = new ShaderPass(gradeShader);
  composer.addPass(grade);

  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.45;

  return {
    composer,
    bloom,
    grade,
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
