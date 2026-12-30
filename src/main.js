import * as THREE from 'three';
import {
  LIGHT_COUNT,
  LOW_POWER,
  PARTICLE_CAPACITY,
  REDUCED_MOTION,
} from './config.js';
import { rand, setSeed as setRngSeed } from './rng.js';
import { Quality } from './quality.js';
import { createSky } from './sky.js';
import { createCity } from './city.js';
import { createTerrain } from './terrain.js';
import { ParticleSystem } from './fireworks/particles.js';
import {
  SHELL_TYPES,
  launchShell,
  makeTextParticles,
  randomPalette,
  paletteColors,
  finaleTimeline,
} from './fireworks/shells.js';
import { sampleText } from './fireworks/text.js';
import { createPost } from './post.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { initTelegram } from './telegram.js';

const LIGHT_GAIN = 1900;
const LIGHT_RADIUS = LOW_POWER ? 72 : 86;
const AUTO_FIRST_DELAY = 1.35;
// Camera keyframes: the tower spire sits in the upper third, the quay stays
// above the HUD and the sky above the roofline is free for bursts and text.
const CAMERA_PORTRAIT = { pos: [0, 8, 52], target: [3, 28, -30], fov: 66, wordDist: 62 };
const CAMERA_DESKTOP = { pos: [0, 10, 60], target: [3, 22, -30], fov: 54, wordDist: 70 };
const PORTRAIT_ASPECT = 0.75;
const DESKTOP_ASPECT = 1.35;
// Bursts are placed on a camera-facing plane at this distance so their screen
// position and apparent size are stable across aspect ratios.
const BURST_DIST = 100;

function main() {
  const audio = new AudioEngine();

  let renderer = null;
  let scene = null;
  let camera = null;
  let post = null;
  let sky = null;
  let city = null;
  let terrain = null;
  let particles = null;
  let quality = null;
  let tg = null;

  let elapsed = 0;
  let lastNow = 0;
  let raf = 0;
  let paused = false;
  let disposed = false;
  let contextLost = false;
  let frameCount = 0;

  let autoEnabled = !REDUCED_MOTION;
  let autoNext = AUTO_FIRST_DELAY;

  let finaleActive = false;
  let finaleStart = 0;
  let finalePlan = [];
  let finaleIndex = 0;

  const lights = [];
  const slotLights = Array.from({ length: LIGHT_COUNT }, () => ({
    position: new THREE.Vector3(0, -999, 0),
    color: new THREE.Color(0, 0, 0),
    power: 0,
  }));
  let pointLights = [];

  const lightPowers = new Float32Array(64);
  const activeOrder = [];

  const pointer = { x: 0, y: 0 };
  const tmpVec = new THREE.Vector3();
  const camRight = new THREE.Vector3(1, 0, 0);
  const camUp = new THREE.Vector3(0, 1, 0);
  const camForward = new THREE.Vector3(0, 0, -1);
  const cameraBasis = { right: camRight, up: camUp, forward: camForward };
  const camBasePos = new THREE.Vector3(0, 10, 60);
  const camBaseTarget = new THREE.Vector3(0, 22, -30);
  const camPos = new THREE.Vector3().copy(camBasePos);
  const camTarget = new THREE.Vector3().copy(camBaseTarget);
  const camFrame = { fov: 54, wordDist: 70 };

  // Screen-space layout and live safe sky bounds, in viewport fractions (0..1
  // from the top-left). Recomputed on resize and every frame for landmarks.
  const hudLayout = { top: 0.07, left: 0.12, right: 0.88, hudTop: 0.86 };
  const skyZone = {
    top: 0.07,
    bottom: 0.42,
    left: 0.12,
    right: 0.88,
    spireX: 0.5,
    spireY: 0.28,
    roofY: 0.42,
    towerL: 0.46,
    towerR: 0.54,
    wordTop: 0.08,
    wordBottom: 0.25,
    wordLeft: 0.06,
    wordRight: 0.94,
  };
  let projX = 0;
  let projY = 0;

  let reflectionRT = null;
  let reflectionEnabled = true;
  let reflectionCleared = false;
  // Planar mirror of the ice plane (y = ICE_Y): a mirrored camera renders the
  // city, trees, sky and fireworks into a half-res target for the ice shader.
  const ICE_Y = 0.01;
  const REFL_SCALE = LOW_POWER ? 0.35 : 0.5;
  const reflCamera = new THREE.PerspectiveCamera();
  const reflMatrix = new THREE.Matrix4();
  const reflPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ICE_Y);
  const reflClip = new THREE.Vector4();
  const reflQ = new THREE.Vector4();
  const reflTmpA = new THREE.Vector3();
  const reflTmpB = new THREE.Vector3();
  const reflTmpC = new THREE.Vector3();
  const reflTmpD = new THREE.Vector3();
  const reflHidden = [];

  const dom = {
    canvas: document.getElementById('scene'),
  };

  function isFinaleRunning() {
    return finaleActive;
  }

  const ui = new UI({
    onWord: (text) => {
      audio.ensure();
      ui.hideHint();
      launchWord(text);
      tg && tg.haptic('light');
    },
    onFinale: () => startFinale(),
    onAuto: (on) => {
      autoEnabled = on;
      autoNext = elapsed + (on ? 1.2 : 99999);
    },
    onSound: (on) => {
      audio.ensure();
      audio.setEnabled(on);
    },
    onModal: (open) => {
      tg && tg.showBack(open);
    },
    isFinaleRunning,
  });

  tg = initTelegram({
    onBack: () => {
      if (ui.closeModals()) return;
      try {
        const t = window.Telegram && window.Telegram.WebApp;
        if (t && t.close) t.close();
      } catch (e) {}
    },
    onPause: () => pause(),
    onResume: () => resume(),
    onViewport: () => applySize(),
  });

  ui.setAuto(autoEnabled);
  ui.setSound(audio.enabled);

  try {
    renderer = new THREE.WebGLRenderer({
      canvas: dom.canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch (e) {
    ui.showNoWebGL();
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x05070f, 1);
  renderer.autoClear = true;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070c18, 0.0042);

  camera = new THREE.PerspectiveCamera(camFrame.fov, 1, 0.1, 900);
  camera.position.copy(camPos);
  camera.lookAt(camTarget);

  // Environment.
  sky = createSky();
  scene.add(sky.mesh);

  city = createCity();
  scene.add(city.group);

  terrain = createTerrain();
  scene.add(terrain.group);

  // Ambient lighting: cold moon + hemisphere.
  const hemi = new THREE.HemisphereLight(0x31466f, 0x0a0f18, 0.45);
  scene.add(hemi);

  const moon = new THREE.DirectionalLight(0x93b0f2, 0.5);
  moon.position.set(-50, 70, -35);
  scene.add(moon);

  // Soft front fill so facades and roofs keep their shape.
  const fill = new THREE.DirectionalLight(0x7f95d8, 0.75);
  fill.position.set(25, 45, 60);
  scene.add(fill);

  pointLights = [];
  for (let i = 0; i < LIGHT_COUNT; i++) {
    const pl = new THREE.PointLight(0xffffff, 0, LIGHT_RADIUS, 2);
    pl.position.set(0, -999, 0);
    scene.add(pl);
    pointLights.push(pl);
  }

  // Fireworks.
  particles = new ParticleSystem(PARTICLE_CAPACITY);
  scene.add(particles.mesh);

  reflectionRT = new THREE.WebGLRenderTarget(64, 64, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
  });
  reflectionRT.texture.minFilter = THREE.LinearFilter;
  reflectionRT.texture.magFilter = THREE.LinearFilter;
  reflectionRT.texture.generateMipmaps = false;

  // Meshes skipped by the mirror pass (the ice itself is hidden separately).
  const hiddenInReflection = city.hiddenInReflection || [];
  if (terrain.sparkles) hiddenInReflection.push(terrain.sparkles);
  if (terrain.snowfall) hiddenInReflection.push(terrain.snowfall);

  terrain.reflectionUniform.value = reflectionRT.texture;

  post = createPost(renderer, scene, camera, LOW_POWER);

  quality = new Quality(() => applySize());

  let width = 1;
  let height = 1;

  function frameCamera(aspect) {
    const t = Math.max(0, Math.min(1, (aspect - PORTRAIT_ASPECT) / (DESKTOP_ASPECT - PORTRAIT_ASPECT)));
    const s = t * t * (3 - 2 * t);
    const lerp = (a, b) => a + (b - a) * s;
    camBasePos.set(
      lerp(CAMERA_PORTRAIT.pos[0], CAMERA_DESKTOP.pos[0]),
      lerp(CAMERA_PORTRAIT.pos[1], CAMERA_DESKTOP.pos[1]),
      lerp(CAMERA_PORTRAIT.pos[2], CAMERA_DESKTOP.pos[2])
    );
    camBaseTarget.set(
      lerp(CAMERA_PORTRAIT.target[0], CAMERA_DESKTOP.target[0]),
      lerp(CAMERA_PORTRAIT.target[1], CAMERA_DESKTOP.target[1]),
      lerp(CAMERA_PORTRAIT.target[2], CAMERA_DESKTOP.target[2])
    );
    camFrame.fov = lerp(CAMERA_PORTRAIT.fov, CAMERA_DESKTOP.fov);
    camFrame.wordDist = lerp(CAMERA_PORTRAIT.wordDist, CAMERA_DESKTOP.wordDist);
  }

  function measureHud() {
    const vh = Math.max(1, window.innerHeight);
    const vw = Math.max(1, window.innerWidth);
    const hint = document.getElementById('hint');
    const bottom = document.getElementById('hud-bottom');
    let top = 0.06;
    let hudTop = 0.86;
    if (hint) {
      const r = hint.getBoundingClientRect();
      const hud = document.getElementById('hud');
      const hintGone =
        hint.classList.contains('is-hidden') || (hud && hud.classList.contains('is-idle'));
      if (!hintGone && r.height > 0) {
        top = Math.min(0.22, (r.bottom + Math.min(10, vh * 0.025)) / vh);
      } else {
        top = 0.04;
      }
    }
    if (bottom) {
      const r = bottom.getBoundingClientRect();
      if (r.height > 0) hudTop = Math.max(0.55, (r.top - 10) / vh);
    }
    hudLayout.top = Math.max(0.045, top);
    hudLayout.hudTop = hudTop;
    hudLayout.left = vw / vh < 0.85 ? 0.10 : 0.07;
    hudLayout.right = 1 - hudLayout.left;
  }

  function projectFraction(v) {
    tmpVec.copy(v).project(camera);
    projX = tmpVec.x * 0.5 + 0.5;
    projY = 0.5 - tmpVec.y * 0.5;
  }

  function updateSkyBounds() {
    const lm = city.landmarks;
    projectFraction(lm.towerTop);
    const spireX = projX;
    const spireY = projY;
    projectFraction(lm.spireL);
    const towerL = projX;
    projectFraction(lm.spireR);
    const towerR = projX;

    let roofY = 1;
    const peaks = lm.roofPeaks;
    for (let i = 0; i < peaks.length; i++) {
      projectFraction(peaks[i]);
      if (projY < roofY) roofY = projY;
    }
    roofY = Math.min(0.78, Math.max(spireY + 0.04, roofY));

    const top = hudLayout.top;
    skyZone.top = top;
    skyZone.left = hudLayout.left;
    skyZone.right = hudLayout.right;
    skyZone.spireX = spireX;
    skyZone.spireY = spireY;
    skyZone.roofY = roofY;
    skyZone.towerL = Math.min(towerL, spireX - 0.02);
    skyZone.towerR = Math.max(towerR, spireX + 0.02);
    skyZone.bottom = Math.max(top + 0.12, Math.min(hudLayout.hudTop - 0.02, roofY - 0.015));
    skyZone.wordLeft = 0.06;
    skyZone.wordRight = 0.94;
    skyZone.wordTop = top + 0.004;
    skyZone.wordBottom = Math.max(top + 0.09, Math.min(skyZone.bottom - 0.02, spireY - 0.022));
  }

  function skyPointFromScreen(sx, sy, dist, out) {
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const nx = (sx * 2 - 1) * tanHalf * camera.aspect;
    const ny = (1 - sy * 2) * tanHalf;
    const e = camera.matrixWorld.elements;
    out.set(
      camera.position.x + (-e[8] + e[0] * nx + e[4] * ny) * dist,
      camera.position.y + (-e[9] + e[1] * nx + e[5] * ny) * dist,
      camera.position.z + (-e[10] + e[2] * nx + e[6] * ny) * dist
    );
    return out;
  }

  function skyPointFromUV(u, v, dist, out) {
    const sx = skyZone.left + (u * 0.5 + 0.5) * (skyZone.right - skyZone.left);
    const sy = skyZone.bottom + (skyZone.top - skyZone.bottom) * v;
    return skyPointFromScreen(sx, sy, dist, out);
  }

  function sampleSkyScreen() {
    const spanX = skyZone.right - skyZone.left;
    const aboveH = Math.max(0.03, skyZone.spireY - skyZone.top - 0.055);
    const pocketTop = skyZone.spireY + 0.02;
    const pocketH = Math.max(0.03, skyZone.bottom - pocketTop - 0.03);
    let sx;
    let sy;
    if (rand() < 0.5 || pocketH < 0.04) {
      sx = skyZone.left + rand() * spanX;
      sy = skyZone.top + 0.025 + rand() * aboveH;
    } else {
      const gapL = skyZone.towerL - 0.02;
      const gapR = skyZone.towerR + 0.02;
      const leftW = Math.max(0.06, gapL - skyZone.left);
      const rightW = Math.max(0.06, skyZone.right - gapR);
      sy = pocketTop + rand() * pocketH;
      if (rand() < leftW / (leftW + rightW)) {
        sx = skyZone.left + rand() * leftW;
      } else {
        sx = gapR + rand() * rightW;
      }
    }
    return [sx, sy];
  }

  function applySize() {
    if (!renderer || disposed) return;
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    const pr = quality.pixelRatio;

    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);

    frameCamera(width / height);
    camera.aspect = width / height;
    camera.fov = camFrame.fov;
    camera.updateProjectionMatrix();
    camPos.copy(camBasePos);
    camTarget.copy(camBaseTarget);
    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    measureHud();
    updateSkyBounds();

    post.resize(width, height, pr);

    const bw = Math.round(width * pr);
    const bh = Math.round(height * pr);

    particles.resize(bw, bh, camera.fov);
    const pixelScale = (bh * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
    city.glowMaterial.uniforms.uPixelScale.value = pixelScale;
    city.smokeMaterial.uniforms.uPixelScale.value = pixelScale;
    if (terrain.sparkleMaterial) terrain.sparkleMaterial.uniforms.uPixelScale.value = pixelScale;

    terrain.iceUniforms.uResolution.value.set(bw, bh);
    reflectionRT.setSize(Math.max(2, Math.floor(bw * REFL_SCALE)), Math.max(2, Math.floor(bh * REFL_SCALE)));
    reflectionCleared = false;
  }

  applySize();
  window.addEventListener('resize', applySize);
  window.addEventListener('orientationchange', () => setTimeout(applySize, 80));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', applySize);

  // ---------------------------------------------------------------------------
  // Launching

  function addLight(position, color, start, life, peak) {
    lights.push({
      position: position.clone(),
      color: color.clone(),
      start,
      life,
      peak,
    });
    if (lights.length > 64) lights.shift();
  }

  function refreshCameraBasis() {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    camRight.set(e[0], e[1], e[2]).normalize();
    camUp.set(e[4], e[5], e[6]).normalize();
    camForward.set(-e[8], -e[9], -e[10]).normalize();
  }

  function randomAutoTarget() {
    const [sx, sy] = sampleSkyScreen();
    return skyPointFromScreen(sx, sy, BURST_DIST, new THREE.Vector3());
  }

  function launchAt(target, typeId, palette) {
    if (!particles) return;
    const type =
      !typeId || typeId === 'auto'
        ? SHELL_TYPES[(rand() * SHELL_TYPES.length) | 0].id
        : typeId;

    refreshCameraBasis();
    const shot = launchShell(type, target, elapsed, palette, cameraBasis);
    particles.spawn(shot.particles);

    const boomLife = type === 'willow' || type === 'palm' ? 3.4 : 2.5;
    addLight(shot.origin, shot.color, shot.burstTime, boomLife, 1.0);
    const flight = Math.max(0.3, shot.burstTime - elapsed);
    addLight(shot.start, new THREE.Color('#ffcf8a'), elapsed, Math.min(0.55, flight), 0.22);

    const pan = Math.max(-1, Math.min(1, target.x / 70));
    audio.launch(pan, 0);
    audio.boom(pan, flight, type === 'willow' || type === 'double' ? 1.05 : 0.92, type);

    return shot;
  }

  // On narrow portrait screens a long single-line phrase would be too small to
  // read, so split it into two balanced lines instead.
  function wrapWordForScreen(text) {
    if (/\n/.test(text) || camera.aspect >= 0.85 || text.replace(/\s/g, '').length <= 8) {
      return text;
    }
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      let best = null;
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' ');
        const b = words.slice(k).join(' ');
        const score = Math.max(a.length, b.length);
        if (!best || score < best.score) best = { score, text: `${a}\n${b}` };
      }
      return best.text;
    }
    const mid = Math.ceil(text.length / 2);
    return `${text.slice(0, mid)}\n${text.slice(mid)}`;
  }

  function launchWord(rawText) {
    const text = (rawText || '').trim();
    if (!text) return false;

    // The hint pill hides on launch, freeing the top of the sky for the word
    // (this matters most on short landscape screens).
    measureHud();
    updateSkyBounds();
    refreshCameraBasis();
    const right = camRight;
    const up = camUp;

    const dist = camFrame.wordDist;
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const visW = 2 * dist * tanHalf * camera.aspect;
    const visH = 2 * dist * tanHalf;
    const bandW = (skyZone.wordRight - skyZone.wordLeft) * visW;
    const bandH = Math.max(0.02, skyZone.wordBottom - skyZone.wordTop) * visH;
    const center = skyPointFromScreen(
      0.5,
      (skyZone.wordTop + skyZone.wordBottom) / 2,
      dist,
      new THREE.Vector3()
    );

    const sampled = sampleText(wrapWordForScreen(text), {
      maxWidth: Math.max(6, bandW * 0.94),
      maxHeight: Math.max(2.2, bandH * 0.93),
      maxPoints: LOW_POWER ? 1250 : 1700,
    });
    if (!sampled.points.length) return false;

    const t0 = elapsed + 0.15;
    const parts = makeTextParticles(sampled.points, center, t0, {
      right,
      up,
      forward: camForward,
    });
    particles.spawn(parts);

    const flashColor = new THREE.Color('#ffe2b0');
    addLight(center, flashColor, t0 + 0.15, 2.8, 0.7);

    audio.ensure();
    audio.launch(0, 0);
    audio.boom(0, 0.22, 0.85, 'chrysanthemum');

    return true;
  }

  function autoTick() {
    if (!autoEnabled || finaleActive || paused) return;
    if (elapsed < autoNext) return;
    if (ui.isModalOpen()) {
      autoNext = elapsed + 0.8;
      return;
    }
    launchAt(randomAutoTarget(), 'auto', randomPalette());
    autoNext = elapsed + 2.5 + rand() * 2.3;
  }

  function startFinale() {
    audio.ensure();
    if (finaleActive) {
      stopFinale();
      return;
    }
    finaleActive = true;
    finaleStart = elapsed;
    finalePlan = finaleTimeline();
    finalePlan.sort((a, b) => a.at - b.at);
    finaleIndex = 0;
    ui.setFinale(true);
  }

  function stopFinale() {
    finaleActive = false;
    ui.setFinale(false);
    autoNext = elapsed + 1.6;
  }

  function finaleTick() {
    if (!finaleActive) return;
    const local = elapsed - finaleStart;

    while (finaleIndex < finalePlan.length && finalePlan[finaleIndex].at <= local) {
      const ev = finalePlan[finaleIndex++];
      if (ev.text) {
        launchWord('С НОВЫМ ГОДОМ');
      } else if (ev.u !== undefined) {
        const target = skyPointFromUV(ev.u, ev.v, BURST_DIST, new THREE.Vector3());
        launchAt(target, ev.type, ev.palette);
      } else {
        launchAt(new THREE.Vector3(ev.x, ev.y, ev.z), ev.type, ev.palette);
      }
    }

    if (local > 22.6) stopFinale();
  }

  function screenToSky(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    let sx = (clientX - rect.left) / Math.max(1, rect.width);
    let sy = (clientY - rect.top) / Math.max(1, rect.height);
    sx = Math.max(skyZone.left, Math.min(skyZone.right, sx));
    sy = Math.max(skyZone.top, Math.min(skyZone.bottom, sy));
    // A tap on the tower body lands in the open sky next to it, not behind it.
    if (sy > skyZone.spireY - 0.01 && sx > skyZone.towerL && sx < skyZone.towerR) {
      sx = sx < skyZone.spireX ? skyZone.towerL - 0.035 : skyZone.towerR + 0.035;
      sx = Math.max(skyZone.left, Math.min(skyZone.right, sx));
    }
    return skyPointFromScreen(sx, sy, BURST_DIST, new THREE.Vector3());
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    audio.ensure();
    tg && tg.expand();
    if (e.target !== dom.canvas) return;

    const target = screenToSky(e.clientX, e.clientY);
    launchAt(target, ui.selected, undefined);

    ui.hideHint();
    tg && tg.haptic('light');
    if (autoEnabled) autoNext = Math.max(autoNext, elapsed + 2.4);
  }

  dom.canvas.addEventListener('pointerdown', onPointerDown);

  // First gesture anywhere unlocks the audio context.
  const unlockAudio = () => {
    audio.ensure();
    audio.resume();
    window.removeEventListener('pointerdown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio, { passive: true });

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      pointer.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.y = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    },
    { passive: true }
  );

  // ---------------------------------------------------------------------------
  // Per-frame updates

  function updateCamera(t) {
    camPos.copy(camBasePos);
    camTarget.copy(camBaseTarget);

    if (!REDUCED_MOTION && !deterministic) {
      camPos.x += Math.sin(t * 0.065) * 0.85 + pointer.x * 0.8;
      camPos.y += Math.sin(t * 0.11) * 0.22 - pointer.y * 0.45;
      camPos.z += Math.cos(t * 0.05) * 0.5;
      camTarget.x += pointer.x * 0.4 + Math.sin(t * 0.04) * 0.35;
      camTarget.y += -pointer.y * 0.25;
    }

    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    updateSkyBounds();
  }

  function updateLights(t) {
    for (let i = lights.length - 1; i >= 0; i--) {
      if (t > lights[i].start + lights[i].life + 0.5) lights.splice(i, 1);
    }

    activeOrder.length = 0;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      lightPowers[i] = 0;
      const age = t - l.start;
      if (age < 0) continue;
      const attack = Math.min(1, age / 0.07);
      const decay = Math.exp(-age * 1.55);
      const end = 1 - Math.max(0, Math.min(1, (age - l.life * 0.65) / (l.life * 0.35)));
      const p = l.peak * attack * decay * end;
      if (p > 0.003) {
        lightPowers[i] = p;
        activeOrder.push(i);
      }
    }
    activeOrder.sort((a, b) => lightPowers[b] - lightPowers[a]);

    // Soft-limit the summed power so several simultaneous bursts stay local
    // instead of washing the city and snow white.
    let totalPower = 0;
    for (let i = 0; i < LIGHT_COUNT && i < activeOrder.length; i++) {
      totalPower += lightPowers[activeOrder[i]];
    }
    const lightNorm = 1 / (1 + 0.55 * totalPower);

    for (let i = 0; i < LIGHT_COUNT; i++) {
      const slot = slotLights[i];
      const pl = pointLights[i];
      if (i < activeOrder.length) {
        const l = lights[activeOrder[i]];
        const p = lightPowers[activeOrder[i]] * lightNorm;
        slot.position.copy(l.position);
        slot.color.copy(l.color);
        slot.power = p;
        pl.position.copy(l.position);
        pl.color.copy(l.color);
        pl.intensity = LIGHT_GAIN * p;
      } else {
        slot.power = 0;
        pl.intensity = 0;
      }
    }

    sky.update(t, slotLights);
    terrain.update(t, slotLights);
    city.update(t);
  }

  // Mirror the main camera across the ice plane and build an oblique near
  // plane at the water level, so nothing below the ice leaks into the mirror.
  function updateReflectionCamera() {
    reflCamera.position.set(camPos.x, 2 * ICE_Y - camPos.y, camPos.z);
    camera.getWorldDirection(reflTmpA);
    reflTmpA.y = -reflTmpA.y;
    reflTmpB.copy(reflCamera.position).add(reflTmpA);
    const e = camera.matrixWorld.elements;
    reflCamera.up.set(e[4], -e[5], e[6]);
    reflCamera.lookAt(reflTmpB);
    reflCamera.near = camera.near;
    reflCamera.far = camera.far;
    reflCamera.updateMatrixWorld();

    reflMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    reflMatrix.multiply(camera.projectionMatrix);
    reflMatrix.multiply(reflCamera.matrixWorldInverse);
    terrain.iceUniforms.uReflMatrix.value.copy(reflMatrix);

    // Oblique near-plane clipping (Lengyel), same as THREE.Reflector.
    reflCamera.projectionMatrix.copy(camera.projectionMatrix);
    reflPlane.setFromNormalAndCoplanarPoint(reflTmpC.set(0, 1, 0), reflTmpD.set(0, ICE_Y, 0));
    reflPlane.applyMatrix4(reflCamera.matrixWorldInverse);
    reflClip.set(reflPlane.normal.x, reflPlane.normal.y, reflPlane.normal.z, reflPlane.constant);
    const pe = reflCamera.projectionMatrix.elements;
    reflQ.x = (Math.sign(reflClip.x) + pe[8]) / pe[0];
    reflQ.y = (Math.sign(reflClip.y) + pe[9]) / pe[5];
    reflQ.z = -1.0;
    reflQ.w = (1.0 + pe[10]) / pe[14];
    reflClip.multiplyScalar(2.0 / reflClip.dot(reflQ));
    pe[2] = reflClip.x;
    pe[6] = reflClip.y;
    pe[10] = reflClip.z + 1.0 - 0.003;
    pe[14] = reflClip.w;
    reflCamera.projectionMatrixInverse.copy(reflCamera.projectionMatrix).invert();
  }

  function clearReflection() {
    if (reflectionCleared) return;
    reflectionCleared = true;
    renderer.setRenderTarget(reflectionRT);
    const prev = new THREE.Color();
    renderer.getClearColor(prev);
    const prevA = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.setClearColor(prev, prevA);
    renderer.setRenderTarget(null);
  }

  function renderReflection() {
    if (!reflectionEnabled) {
      clearReflection();
      return;
    }
    reflectionCleared = false;
    reflHidden.length = 0;
    const ice = terrain.iceMesh;
    if (ice && ice.visible) {
      ice.visible = false;
      reflHidden.push(ice);
    }
    for (let i = 0; i < hiddenInReflection.length; i++) {
      const o = hiddenInReflection[i];
      if (o && o.visible) {
        o.visible = false;
        reflHidden.push(o);
      }
    }
    renderer.setRenderTarget(reflectionRT);
    renderer.render(scene, reflCamera);
    renderer.setRenderTarget(null);
    for (let i = 0; i < reflHidden.length; i++) reflHidden[i].visible = true;
  }

  let lastFps = 60;
  // Preallocated frame-time ring for p50/p95 profiling on real devices.
  const frameTimes = new Float32Array(300);
  let frameTimeIdx = 0;
  let frameTimeCount = 0;
  // Debug determinism: tests call setSeed(n) to freeze RNG, camera drift and
  // simulation time, then drive the scene with advance()/setTime().
  let deterministic = false;
  let timeFrozen = false;

  function frame(now) {
    if (disposed) return;
    // Context lost: stop rescheduling; onContextRestored restarts the loop.
    if (contextLost) {
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(frame);
    if (paused) {
      lastNow = now;
      return;
    }

    let dt = (now - lastNow) / 1000;
    if (!isFinite(dt) || dt <= 0) dt = 0.016;
    dt = Math.min(dt, 0.05);
    lastNow = now;

    if (frameCount > 6 && dt > 0) {
      lastFps = lastFps * 0.94 + (1 / dt) * 0.06;
      frameTimes[frameTimeIdx] = dt * 1000;
      frameTimeIdx = (frameTimeIdx + 1) % frameTimes.length;
      if (frameTimeCount < frameTimes.length) frameTimeCount++;
    }

    if (!timeFrozen) elapsed += dt;

    updateCamera(elapsed);
    updateLights(elapsed);
    particles.update(elapsed);

    updateReflectionCamera();
    const doReflection = !LOW_POWER || frameCount % 2 === 0;
    if (doReflection) renderReflection();

    post.render(dt, elapsed);
    quality.update(dt);

    autoTick();
    finaleTick();

    frameCount++;

    if (frameCount === 2) {
      ui.finishLoading();
    }
  }

  function pause() {
    if (paused || disposed) return;
    paused = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    audio.suspend();
  }

  function resume() {
    if (disposed || !paused || document.hidden) return;
    paused = false;
    audio.resume();
    lastNow = performance.now();
    if (!raf) raf = requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else resume();
  });
  window.addEventListener('pagehide', pause);

  // WebGL context loss: preventDefault keeps the canvas restorable. The loop
  // stops while the context is gone; on restore three.js re-inits GL state
  // and every resource re-uploads on the next frame, so we just re-apply the
  // size and resume. Listeners are removed in dispose().
  function onContextLost(e) {
    if (disposed) return;
    e.preventDefault();
    contextLost = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function onContextRestored() {
    if (disposed || !contextLost) return;
    contextLost = false;
    lastNow = performance.now();
    applySize();
    if (!paused && !document.hidden && !raf) raf = requestAnimationFrame(frame);
  }

  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  function dispose() {
    if (disposed) return;
    disposed = true;
    paused = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    try {
      audio.dispose();
    } catch (e) {}
    try {
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (const m of mats) {
          for (const key in m) {
            const v = m[key];
            if (v && v.isTexture) v.dispose();
          }
          m.dispose();
        }
      });
      particles.dispose();
      post.dispose();
      reflectionRT.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.dispose();
    } catch (e) {}
    if (window.__salute) window.__salute.disposed = true;
  }

  // Boot.
  applySize();
  lastNow = performance.now();
  raf = requestAnimationFrame(frame);

  // Debug / test hooks.
  window.__salute = {
    renderer,
    scene,
    camera,
    particles,
    post,
    sky,
    city,
    terrain,
    quality,
    lights,
    audio,
    ui,
    launch(type, x, y, z) {
      const target = new THREE.Vector3(x, y, z);
      return launchAt(target, type || 'auto', randomPalette());
    },
    launchSky(type, u, v, paletteIndex) {
      const target = skyPointFromUV(u, v, BURST_DIST, new THREE.Vector3());
      const palette = paletteIndex !== undefined ? paletteColors(paletteIndex) : randomPalette();
      return launchAt(target, type || 'auto', palette);
    },
    skyBounds() {
      return { ...skyZone };
    },
    profile() {
      const out = [];
      scene.traverse((o) => {
        if (!o.isMesh && !o.isPoints) return;
        const g = o.geometry;
        const tris = g && g.index ? g.index.count / 3 : g && g.attributes.position ? g.attributes.position.count / 3 : 0;
        const inst = g && g.instanceCount ? g.instanceCount : 1;
        out.push({
          name: o.name || o.type,
          tris: Math.round(tris * inst),
          verts: g && g.attributes.position ? g.attributes.position.count * inst : 0,
        });
      });
      return out.sort((a, b) => b.tris - a.tris);
    },
    autoScreen() {
      return sampleSkyScreen();
    },
    word(text) {
      return launchWord(text);
    },
    finale() {
      startFinale();
    },
    setReflection(on) {
      reflectionEnabled = !!on;
      if (!reflectionEnabled) clearReflection();
      else reflectionCleared = false;
    },
    setSeed(n) {
      deterministic = true;
      timeFrozen = true;
      const seed = setRngSeed(n);
      city.setClock(new Date(2027, 0, 1, 0, 0, 0));
      return seed;
    },
    setTime(t) {
      elapsed = Math.max(0, Number(t) || 0);
      updateCamera(elapsed);
      updateLights(elapsed);
      particles.update(elapsed);
      updateReflectionCamera();
      return elapsed;
    },
    deterministic(on = true) {
      deterministic = !!on;
      timeFrozen = !!on;
      if (!deterministic) city.setClock(null);
      return deterministic;
    },
    perf() {
      // Frame-time percentiles (ms) over the last 300 frames; debug only.
      const n = frameTimeCount;
      if (!n) return { samples: 0, p50: 0, p95: 0, fps: 0 };
      const arr = Array.from(frameTimes.subarray(0, n)).sort((a, b) => a - b);
      const pick = (q) => arr[Math.min(n - 1, Math.floor(q * n))];
      const p50 = pick(0.5);
      return {
        samples: n,
        p50: +p50.toFixed(2),
        p95: +pick(0.95).toFixed(2),
        fps: +(1000 / Math.max(0.01, p50)).toFixed(1),
      };
    },
    frameStats() {
      // Deterministic one-frame breakdown: mirror pass + main scene + post.
      renderer.info.autoReset = false;
      renderer.info.reset();
      updateReflectionCamera();
      renderReflection();
      const reflCalls = renderer.info.render.calls;
      const reflTris = renderer.info.render.triangles;
      post.render(1 / 60, elapsed);
      const out = {
        mainCalls: renderer.info.render.calls - reflCalls,
        mainTris: renderer.info.render.triangles - reflTris,
        reflCalls,
        reflTris,
        programs: renderer.info.programs ? renderer.info.programs.length : 0,
        textures: renderer.info.memory.textures,
      };
      renderer.info.autoReset = true;
      return out;
    },
    dispose,
    disposed: false,
    advance(sec) {
      // Test hook: jump simulation time forward without waiting real seconds.
      elapsed += sec;
      updateCamera(elapsed);
      updateLights(elapsed);
      particles.update(elapsed);
      updateReflectionCamera();
      autoTick();
      finaleTick();
    },
    state() {
      return {
        time: elapsed,
        frames: frameCount,
        fps: lastFps,
        paused,
        auto: autoEnabled,
        finale: finaleActive,
        selected: ui.selected,
        lights: lights.length,
        pixelRatio: quality.pixelRatio,
        scale: quality.scale,
        cursor: particles.cursor,
        capacity: particles.capacity,
        spawned: particles.spawned,
        disposed,
        contextLost,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        programs: renderer.info.programs ? renderer.info.programs.length : 0,
        lowPower: LOW_POWER,
        deterministic,
        timeFrozen,
        fov: camera.fov,
        skyTop: skyZone.top,
        skyBottom: skyZone.bottom,
        spireY: skyZone.spireY,
      };
    },
    capture() {
      post.render(0.016, elapsed);
      return renderer.domElement.toDataURL('image/png');
    },
  };
}

main();
