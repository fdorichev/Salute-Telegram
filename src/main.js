import * as THREE from 'three';
import {
  LIGHT_COUNT,
  LOW_POWER,
  PARTICLE_CAPACITY,
  REDUCED_MOTION,
} from './config.js';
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
  finaleTimeline,
} from './fireworks/shells.js';
import { sampleText } from './fireworks/text.js';
import { createPost } from './post.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { initTelegram } from './telegram.js';

const FOV = 50;
const SKY_RADIUS = 78;
const LIGHT_GAIN = 2600;
const AUTO_FIRST_DELAY = 1.35;
// Portrait screens get a wider vertical FOV so the town does not feel cramped.
const PORTRAIT_MIN_TAN_H = 0.29;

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
  let frameCount = 0;
  let lastLaunch = -10;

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

  const pointer = { x: 0, y: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpVec = new THREE.Vector3();
  const camTarget = new THREE.Vector3(0, 21, -30);
  const camPos = new THREE.Vector3(0, 8.4, 42);

  let reflectionRT = null;
  let reflectionScene = null;
  let reflectionEnabled = true;
  const horizonVec = new THREE.Vector3();

  const dom = {
    canvas: document.getElementById('scene'),
  };

  function isFinaleRunning() {
    return finaleActive;
  }

  const ui = new UI({
    onWord: (text) => {
      audio.ensure();
      launchWord(text);
      ui.hideHint();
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
    onTick: (kind) => {
      audio.ensure();
      audio.tick(kind);
      tg && tg.haptic('select');
    },
    onVolume: (v) => {
      audio.ensure();
      audio.setVolume(v);
    },
    onMidnight: () => {
      audio.ensure();
      audio.chime(12, 1.2);
      if (!finaleActive) startFinale();
    },
    onSave: () => saveFrame(),
    onShare: () => shareSite(),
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
  ui.setVolume(audio.volume);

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

  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 900);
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
    const pl = new THREE.PointLight(0xffffff, 0, 150, 2);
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
    depthBuffer: false,
    stencilBuffer: false,
  });
  reflectionRT.texture.minFilter = THREE.LinearFilter;
  reflectionRT.texture.magFilter = THREE.LinearFilter;
  reflectionRT.texture.generateMipmaps = false;

  // Reflection pass: sky + fireworks from the main camera, screen-space.
  reflectionScene = new THREE.Scene();
  const reflectionSky = sky.mesh.clone();
  reflectionSky.name = 'sky-reflection';
  reflectionScene.add(reflectionSky);

  const reflectionMesh = new THREE.Mesh(particles.geometry, particles.material);
  reflectionMesh.frustumCulled = false;
  reflectionMesh.renderOrder = 10;
  reflectionScene.add(reflectionMesh);

  terrain.reflectionUniform.value = reflectionRT.texture;

  post = createPost(renderer, scene, camera, LOW_POWER);

  quality = new Quality(() => applySize());

  let width = 1;
  let height = 1;

  function applySize() {
    if (!renderer || disposed) return;
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    const pr = quality.pixelRatio;

    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);

    camera.aspect = width / height;
    let vfov = FOV;
    if (camera.aspect < 1) {
      const need = PORTRAIT_MIN_TAN_H / camera.aspect;
      const baseTan = Math.tan((FOV * Math.PI) / 360);
      if (need > baseTan) vfov = Math.min(70, (Math.atan(need) * 360) / Math.PI);
    }
    camera.fov = vfov;
    camera.updateProjectionMatrix();

    post.resize(width, height, pr);

    const bw = Math.round(width * pr);
    const bh = Math.round(height * pr);

    particles.resize(bw, bh, camera.fov);
    const pixelScale = (bh * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
    city.glowMaterial.uniforms.uPixelScale.value = pixelScale;
    city.smokeMaterial.uniforms.uPixelScale.value = pixelScale;
    if (terrain.sparkleMaterial) terrain.sparkleMaterial.uniforms.uPixelScale.value = pixelScale;

    terrain.iceUniforms.uResolution.value.set(bw, bh);
    reflectionRT.setSize(Math.max(2, Math.floor(bw * 0.5)), Math.max(2, Math.floor(bh * 0.5)));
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

  function randomAutoTarget() {
    return new THREE.Vector3(
      (Math.random() - 0.5) * 104,
      27 + Math.random() * 25,
      -22 - Math.random() * 24
    );
  }

  function launchAt(target, typeId, palette) {
    if (!particles) return;
    const type =
      !typeId || typeId === 'auto'
        ? SHELL_TYPES[(Math.random() * SHELL_TYPES.length) | 0].id
        : typeId;

    const shot = launchShell(type, target, elapsed, palette);
    particles.spawn(shot.particles);

    const boomLife = type === 'willow' || type === 'palm' ? 3.4 : 2.5;
    addLight(shot.origin, shot.color, shot.burstTime, boomLife, 1.0);

    const pan = Math.max(-1, Math.min(1, target.x / 70));
    const flight = Math.max(0.3, shot.burstTime - elapsed);
    audio.launch(pan, 0);
    audio.boom(pan, flight, type === 'willow' || type === 'double' ? 1.05 : 0.92, type);

    lastLaunch = elapsed;
    return shot;
  }

  function launchWord(rawText) {
    const text = (rawText || '').trim();
    if (!text) return false;

    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const right = new THREE.Vector3(e[0], e[1], e[2]).normalize();
    const up = new THREE.Vector3(e[4], e[5], e[6]).normalize();
    const forward = new THREE.Vector3(-e[8], -e[9], -e[10]).normalize();

    const dist = 72;
    const center = camera.position.clone().addScaledVector(forward, dist).addScaledVector(up, 4.0);
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const visW = 2 * dist * tanHalf * camera.aspect;
    const visH = 2 * dist * tanHalf;

    const sampled = sampleText(text, {
      maxWidth: Math.min(48, visW * 0.86),
      maxHeight: Math.min(9.2, visH * 0.34),
    });
    if (!sampled.points.length) return false;

    const t0 = elapsed + 0.15;
    const parts = makeTextParticles(sampled.points, center, t0, { right, up });
    particles.spawn(parts);

    const flashColor = new THREE.Color('#ffe2b0');
    addLight(center, flashColor, t0 + 0.15, 2.8, 0.85);

    audio.ensure();
    audio.launch(0, 0);
    audio.boom(0, 0.22, 0.85, 'chrysanthemum');

    lastLaunch = elapsed;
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
    autoNext = elapsed + 2.5 + Math.random() * 2.3;
  }

  function startFinale() {
    audio.ensure();
    if (finaleActive) {
      stopFinale();
      return;
    }
    finaleActive = true;
    audio.swell(1.8);
    finaleStart = elapsed;
    finalePlan = finaleTimeline(elapsed);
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
      } else {
        launchAt(new THREE.Vector3(ev.x, ev.y, ev.z), ev.type, ev.palette);
      }
    }

    if (local > 22.6) stopFinale();
  }

  async function saveFrame() {
    // Render and read back in the same task: the buffer is not preserved.
    post.render(0.016, elapsed);
    const blob = await new Promise((resolve) => dom.canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    const file = new File([blob], 'salute.png', { type: 'image/png' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return true;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'salute.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }

  async function shareSite() {
    const url = location.href.split(/[?#]/)[0];
    const text = 'Зимний салют над ночным городом';
    if (tg && tg.available && tg.share(url, text)) return 'shared';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Зимний салют', text, url });
        return 'shared';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'shared';
    }
    try {
      await navigator.clipboard.writeText(url);
      return 'copied';
    } catch (e) {
      return false;
    }
  }

  function screenToSky(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    raycaster.setFromCamera(ndc, camera);
    tmpVec.copy(camera.position).addScaledVector(raycaster.ray.direction, SKY_RADIUS);
    tmpVec.x = Math.max(-68, Math.min(68, tmpVec.x));
    tmpVec.y = Math.max(16, Math.min(58, tmpVec.y));
    tmpVec.z = Math.max(-48, Math.min(-12, tmpVec.z));
    return tmpVec.clone();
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
    camPos.set(0, 8.4, 42);
    camTarget.set(0, 21, -30);

    if (!REDUCED_MOTION) {
      camPos.x += Math.sin(t * 0.065) * 1.25 + pointer.x * 1.3;
      camPos.y += Math.sin(t * 0.11) * 0.32 - pointer.y * 0.7;
      camPos.z += Math.cos(t * 0.05) * 0.8;
      camTarget.x += pointer.x * 0.7 + Math.sin(t * 0.04) * 0.6;
      camTarget.y += -pointer.y * 0.4;
    }

    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
  }

  function updateLights(t) {
    for (let i = lights.length - 1; i >= 0; i--) {
      if (t > lights[i].start + lights[i].life + 0.5) lights.splice(i, 1);
    }

    const active = [];
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      const age = t - l.start;
      if (age < 0) continue;
      const attack = Math.min(1, age / 0.07);
      const decay = Math.exp(-age * 1.55);
      const end = 1 - Math.max(0, Math.min(1, (age - l.life * 0.65) / (l.life * 0.35)));
      const p = l.peak * attack * decay * end;
      if (p > 0.003) active.push({ l, p });
    }
    active.sort((a, b) => b.p - a.p);

    for (let i = 0; i < LIGHT_COUNT; i++) {
      const slot = slotLights[i];
      const pl = pointLights[i];
      const a = active[i];
      if (a) {
        slot.position.copy(a.l.position);
        slot.color.copy(a.l.color);
        slot.power = a.p;
        pl.position.copy(a.l.position);
        pl.color.copy(a.l.color);
        pl.intensity = LIGHT_GAIN * a.p;
      } else {
        slot.power = 0;
        pl.intensity = 0;
      }
    }

    sky.update(t, slotLights);
    terrain.update(t, slotLights);
    city.update(t);
  }

  function updateHorizon() {
    camera.getWorldDirection(tmpVec);
    tmpVec.y = 0;
    if (tmpVec.lengthSq() < 1e-6) return;
    tmpVec.normalize();
    horizonVec.copy(camera.position).addScaledVector(tmpVec, 4000);
    horizonVec.project(camera);
    terrain.iceUniforms.uHorizonY.value = Math.max(0.02, Math.min(0.98, horizonVec.y * 0.5 + 0.5));
  }

  function renderReflection() {
    renderer.setRenderTarget(reflectionRT);
    renderer.render(reflectionScene, camera);
    renderer.setRenderTarget(null);
  }

  let lastFps = 60;

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (paused) {
      lastNow = now;
      return;
    }

    let dt = (now - lastNow) / 1000;
    if (!isFinite(dt) || dt <= 0) dt = 0.016;
    dt = Math.min(dt, 0.05);
    lastNow = now;

    if (frameCount > 6 && dt > 0) lastFps = lastFps * 0.94 + (1 / dt) * 0.06;

    elapsed += dt;

    updateCamera(elapsed);
    updateHorizon();
    updateLights(elapsed);
    particles.update(elapsed);

    const doReflection = reflectionEnabled && (!LOW_POWER || frameCount % 2 === 0);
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
    word(text) {
      return launchWord(text);
    },
    finale() {
      startFinale();
    },
    setReflection(on) {
      reflectionEnabled = !!on;
    },
    dispose,
    disposed: false,
    advance(sec) {
      // Test hook: jump simulation time forward without waiting real seconds.
      elapsed += sec;
      updateCamera(elapsed);
      updateLights(elapsed);
      particles.update(elapsed);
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
        disposed,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        programs: renderer.info.programs ? renderer.info.programs.length : 0,
        lowPower: LOW_POWER,
      };
    },
    capture() {
      post.render(0.016, elapsed);
      return renderer.domElement.toDataURL('image/png');
    },
  };
}

main();
