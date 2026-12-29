---
title: "Salute-Telegram — Winter Fireworks over the Night City"
type: project
status: active
updated: 2026-12-29
summary: "Interactive 3D winter fireworks mini-app for Telegram and the browser, built with three.js and fully procedural assets."
---

# Salute-Telegram — winter fireworks over the night city

An interactive 3D mini-project for Telegram (Mini App) and regular browsers: a snowy city by a frozen river, a clock on a tower, garlands, and fireworks controlled by the user. The entire environment, particles, and sound are procedural — the project contains no texture, model, or audio files.

Demo: <https://fdorichev.github.io/Salute-Telegram/>

## Features

- **12 shell types**: peony, chrysanthemum, willow, palm, ring, heart, star, snowflake, crossette, crackle, double, spiral. The rocket launches from the embankment and flies to the touch point.
- **Custom word**: up to 16 characters — letters, digits, space, and punctuation/symbols (`?!$/:,.` and others); the text is rasterized to a canvas and turned into golden sparks that "sweep" across the sky from left to right.
- **Finale**: a choreographed show of about 20 seconds (26 salvos, the word `С НОВЫМ ГОДОМ`, pairs, willows, palms, chrysanthemums). Pressing again stops it.
- **Auto mode**: occasional random salvos when nobody touches the screen.
- **Sound** is fully synthesized in Web Audio: wind, rocket whistle and hum, sub-boom, crackle, convolution echo with a procedural impulse, panning along X. It turns on after the first touch, and the state is stored in `localStorage`.
- **Telegram WebApp**: `ready/expand`, `disableVerticalSwipes`, header, background, and bottom-bar colors (`setHeaderColor`/`setBackgroundColor`/`setBottomBarColor`), `BackButton` for modals, `HapticFeedback`, pause on `deactivated` and `visibilitychange`. Outside Telegram everything works as a regular website.
- **HUD (M4)**: a glass dock with 13 chips (inline SVG icons, palette accents, active chip with a gradient), a `Слово` modal with a 0/16 counter and validation (letters, digits, space, and punctuation), a `?` modal with focus trap, a loader with an SVG mark, idle panel fade-out, `focus-visible`, no-WebGL fallback.
- **Determinism (M4)**: `setSeed(n)` for reproducible tests, `setTime(t)` to freeze time, `deterministic`/`timeFrozen` flags, `perf()` p50/p95 profiling. Seed 1234 — two runs are identical (changedPct 0, meanDiff 0.022), seed 9999 — noticeably different (changedPct 6.2, meanDiff 3.95). Stress run: 5 minutes of auto + 3 finales, no leaks (geometries/textures/programs stable, disposed=false).
- **Accessibility**: `prefers-reduced-motion` disables auto mode and camera drift; when WebGL is unavailable, a clear message is shown.

## Controls

| Action | What it does |
| --- | --- |
| Tap/click on the sky | Launches a rocket with the selected shell to the touch point |
| Chip on the bottom panel | Selects the shell type (`Случайный` — any of the 12) |
| `Слово` | Enter up to 16 letters, digits, spaces, and punctuation (`?!$/:,.` and others) and launch it over the city |
| `Финал` / `Стоп` | Starts and stops the show |
| `Авто` | Automatic salvos |
| `Звук` | Turns synthesized sound on/off |
| `?` | Controls hint |

## Optimizations

- **Particles**: one `InstancedBufferGeometry` for the entire fireworks display (including rockets, trails, and text) — one draw call. Motion (drag + gravity + wind + turbulence) is computed analytically in the vertex shader; the CPU only writes parameters of new particles into a ring buffer and uploads changed ranges via `addUpdateRange`. An elongated billboard between the position at time `t` and `t - trail` (turbulence at both points), a thin colored core with a separate halo, a hot head and snap at birth, additive blending.
- **Post-processing**: desktop — HalfFloat HDR target → bloom at half resolution (`UnrealBloomPass`, 5 mip levels) → AgX tone mapping → one pass of FXAA + color grade + vignette + grain + dithering. On lowPower — a compact path: HDR scene → bright and blur at quarter resolution (2 passes) → one final pass of FXAA + bloom + AgX/sRGB + grade, only 3 post draw calls instead of 15.
- **Ice reflections**: planar reflection — a mirrored camera relative to the ice plane with an oblique clipping plane renders the city, clock tower, firs, embankment, sky, and fireworks into a half-res target (0.5 on desktop, 0.35 on lowPower every other frame). Ice shader: a dark blue-turquoise base, a baked procedural texture of cracks/ripples/frost (2 samples instead of fbm per pixel), ripple with vertical blur, correct Fresnel, a moon path, stretched colored highlights of salvos, and snow dust near the banks. Under `prefers-reduced-motion`, ripples slow down.
- **Adaptive quality**: DPR is capped at 1.5 (1.25 on lowPower); the render scale automatically drops to 0.6 when FPS is below 38 and rises when FPS is above 56.
- **lowPower tier** (mobile UA or weak hardware): fewer particles, light sources, snow, and polygons (light snow caps and banks, no icicles or window halos), a compact 3-pass post (bright/blur at 1/4 resolution + final shader), reflections update less often (0.35 resolution every other frame), and fine star noise is disabled. Total ~17 draw calls for scene+post and an average of ~22 with the mirror (target ≤24).
- **Sky and weather**: procedural `DataTexture`s (tileable noise and moon texture) are generated at startup instead of expensive fbm in every pixel; three layers of stars, the Milky Way, the moon with maria and a halo, two layers of clouds, aurora; salvo light is energy-limited. Snowfall — three depth layers with wind gusts; behind the city, a merged silhouette of hills and firs.
- **City**: muted facades and roofs from night tokens, snow `#b9cbe4`; 42% lit windows (34% warm, 8% cold moonlit, 58% dark) with brightness and scale variation per building; stepped gable — one extruded contour; smoke from 14 sources (8 on lowPower) with procedural noise; sagging wires and garlands on facades; a clock with live hands showing real time. Geometry is lightened: `roof-snow` 29k vertices on desktop / 14k on lowPower (was 130k).
- **Environment** merged into static meshes: houses, roofs, pipes, antennas, embankment, windows, firs, snow banks, distant hills and forest; windows, clock face, ice, and snow — canvas/Data textures; sky, snowfall, sparks, streetlight glows — shaders.
- **Dynamic light**: a fixed `PointLight` pool (4 on desktop, 3 on lowPower) is reused by active salvos; the same positions, colors, and power go to the sky and ice shaders.
- `dispose()` frees geometry, materials, targets, the audio context, and the renderer.

## Structure

```
index.html            HUD, modals, loader, and canvas markup
style.css             dark glass, warm gold accent, responsive layout and safe-area
app.js                built minified bundle (IIFE)
build.mjs             esbuild build
src/
  main.js             scene, camera, frame loop, shell launches, words, finale
  config.js           quality tiers, capacities, palettes
  quality.js          adaptive render scale
  sky.js              sky shader: stars, Milky Way, clouds, moon, salvo lighting
  city.js             procedural city: houses, windows, roofs, clock tower, streetlights, garlands
  terrain.js          ice with reflections, snow bank, firs, snowfall, sparks
  post.js             bloom + AgX + FXAA/grade (compact path on lowPower)
  rng.js              seeded PRNG for salvos/text/auto and setSeed for tests
  audio.js            Web Audio sound synthesis
  telegram.js         Telegram WebApp wrapper (works safely outside Telegram)
  ui.js               chips, buttons, modals, idle HUD dimming
  fireworks/
    particles.js      InstancedBufferGeometry + particle shaders
    shells.js         generators for 12 shell types, rocket, text, finale timeline
    text.js           rasterizing text into a point cloud
```

## Run and build

```bash
npm install
npm run dev          # esbuild --watch: rebuild app.js on changes
npm run build        # one-off build of app.js
python3 -m http.server 8124   # local preview: http://localhost:8124/
```

Stack: [three.js 0.160](https://threejs.org/) (core and post-processing/geometry-merging addons only) and esbuild 0.28.

## Debugging

`window.__salute` is available in the console: `state()`, `launch(type, x, y, z)`, `launchSky(type, u, v)`, `skyBounds()`, `autoScreen()`, `word(text)` (accepts letters, digits, space, and punctuation, e.g. `?!$/:,.`), `finale()`, `advance(sec)`, `setReflection(bool)`, `profile()`, `frameStats()`, `perf()`, `dispose()`, as well as `scene`, `camera`, `renderer`, `post`, `quality`, `audio`. For reproducible tests: `setSeed(n)` (PRNG seed, camera/time lock, and clock lock), `setTime(t)`, `deterministic(false)`; they are not called in production and do not affect normal operation.

For visual verification, the repository includes `scripts/visual_check.py` (requires Playwright in the environment, not an npm dependency): it captures a matrix of screens (1280×800, 1920×1080, 390×844 DPR2, 768×1024, 844×390, 320×568) and states, checks HUD/loader/modals/accessibility, `setSeed` determinism, a stress run (5 minutes of auto + 3 finales), and writes PNGs and `metrics.json` to `.cache/visual_check/`.

## Deploy

The site is static: `index.html`, `style.css`, and `app.js`. GitHub Pages is built automatically from `src/` via the `.github/workflows/deploy.yml` workflow (GitHub Actions) on every push to `main`; the result is published at `https://fdorichev.github.io/Salute-Telegram/`.
