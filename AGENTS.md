---
title: "Salute-Telegram Agent Notes"
type: doc
status: active
updated: 2026-12-29
summary: "Project-level instructions and architecture reference for AI agents working on Salute-Telegram."
---

# AGENTS.md — notes for AI agents

Project: **Salute-Telegram** — interactive winter fireworks over the night city (Telegram Mini App and regular browser).
Stack: three.js 0.160 (core + post-processing addons), esbuild 0.28, plain JS (ES modules) and CSS. No frameworks.

## Main rules

1. **Edit sources, not the bundle.** Code lives in `src/`, `index.html`, `style.css`, `build.mjs`. `app.js` is a built minified bundle; do not touch it by hand.
2. After any changes in `src/`:
   ```bash
   npm install        # once, if node_modules is missing
   npm run build      # esbuild -> app.js
   node --check app.js
   ```
3. Commit both `src/` and the rebuilt `app.js` (local runs open it directly). GitHub Pages builds with the `.github/workflows/deploy.yml` workflow: on every push to `main` it runs `npm ci && npm run build && node --check app.js` and publishes `index.html`, `style.css`, `app.js`.
4. **No external assets**: no textures, models, or audio files. The entire environment, particles, windows, ice, and sound are procedural (canvas/DataTexture/shaders/Web Audio).
5. Project documentation is in English while runtime UI strings and localization remain unchanged; code comments are in English, short, and in the style of the surrounding code.
6. Do not break performance: particles remain a single `InstancedBufferGeometry` (1 draw call), physics runs in the vertex shader, and there are no object allocations per frame. New dependencies only when clearly necessary.
7. Verify by running: start a local server and look at the page in a browser (see "Local run").

## Where to change what

| Task | File(s) |
| --- | --- |
| Quality tiers, particle capacity, light count, palettes | `src/config.js` |
| Adaptive render scale (DPR, 0.6–1.0 by FPS) | `src/quality.js` |
| Sky: stars, Milky Way, clouds, moon, aurora, salvo lighting | `src/sky.js` |
| City: houses, windows, roofs, clock tower, embankment, streetlights, garlands | `src/city.js` |
| Ice and reflections, snow bank, firs, snowfall, sparks | `src/terrain.js` |
| Post-processing: bloom → AgX → FXAA + grade + vignette + grain; compact 3-pass path on lowPower | `src/post.js` |
| PRNG for salvos/text/auto and `setSeed(n)` for tests | `src/rng.js` |
| Determinism: `setSeed(n)`, `setTime(t)`, `deterministic`/`timeFrozen` flags, `perf()` profiling | `src/main.js` |
| Particles: shaders, ring buffer, `spawn/resize/dispose` | `src/fireworks/particles.js` |
| Shell types, rocket, finale, text sparks, palettes | `src/fireworks/shells.js` |
| Rasterizing a custom word into a point cloud | `src/fireworks/text.js` |
| Scene, camera, light, launches, finale, auto mode, `window.__salute` | `src/main.js` |
| Sound (Web Audio, no files) | `src/audio.js` |
| Telegram WebApp (BackButton, haptics, events, pause) | `src/telegram.js` |
| HUD: 12 shell chips with inline SVG/palette, glass dock, modals (0/16 counter, letters/digits/space/punctuation), idle fade-out, loader | `src/ui.js`, `index.html`, `style.css` |
| Build | `build.mjs` |

## Architecture in brief

- `src/main.js` assembles the scene: `createSky()`, `createCity()`, `createTerrain()`, `ParticleSystem`, a `PointLight` pool (4 desktop / 3 lowPower), and `createPost()`.
- Camera and safe sky (`src/main.js`): `frameCamera(aspect)` interpolates keyframes `CAMERA_PORTRAIT` (portrait) and `CAMERA_DESKTOP` (landscape/16:9); `updateSkyBounds()` projects the spire, roofs, and HUD into `skyZone` every frame (screen fractions from the top-left corner). `launchWord()`, `randomAutoTarget()`, `screenToSky()`, and finale events take coordinates from `skyZone` (`u ∈ [-1,1]`, `v ∈ [0,1]`).
- Salvos: `launchShell(type, target, time, palette, cameraBasis)` in `shells.js` returns an array of particles and `burstTime`. Flat shapes (ring, heart, star, snowflake, spiral) are built in the camera's right/up/forward basis with an 8–15° tilt. A particle is written to the `ParticleSystem` ring buffer (`t0 = time + flight` for a salvo, `t0 = time` for a rocket). In the shader, a particle lives analytically: drag + gravity + wind + turbulence (both trail points); the trail is an elongated billboard between `t` and `t - trail`. Attributes: `aP0,aV0,aT(3),aColor,aColor2,aParams(4),aExtra(4: flicker,twinkle,heat,snap),aFade(2: fadeStart,drift)`.
- Active salvos emit light: `updateLights()` with soft sum normalization distributes the brightest ones across `slotLights` slots, updates `PointLight` (radius 86/72, `LIGHT_GAIN = 1900`), and passes the same positions/colors/power to the `sky` and `terrain` (ice) uniforms. A rocket launch gives a weak warm pulse at startup.
- Sky (`src/sky.js`): one dome shader on a sphere of radius 520; procedural `DataTexture`s (256/128 tileable noise, 96 moon texture) are generated once. The shader has 3 star layers (cross flares only on desktop), the Milky Way, the moon with maria/limb darkening/two-layer halo, two cloud layers (veil + dense haze at the horizon), aurora ribbons; salvo light — a narrow Mie halo + a wide spot with `1 - exp(-x)` and local cloud lighting. `LOW_POWER` reduces the number of layers and texture resolution, and removes the third star layer/cross flares.
- City (`src/city.js`): three rows of houses and a tower, after M3 — muted walls/roofs from tokens, snow `#b9cbe4`, 42% lit windows (34% warm, 8% cold moonlit, 58% dark; window brightness and scale vary per building), a stepped gable as one extruded contour, snow caps `snowCap` with low segmentation (1–2 segments on lowPower), icicles only on the front row/tower (disabled on lowPower), smoke from 14 sources (8 on lowPower) with procedural noise and wind, sagging wires and garlands on some facades, a clock with live hands (canvas redraws based on real time every 10 s). All static parts are merged into `buildings`, `trim` (with details and wires), `roof-snow`, `windows`, `clock`; lights are one `Points` `city-lights`; `hiddenInReflection` lists what is not rendered into the mirror (smoke, window halos).
- Weather and shore (`src/terrain.js`): snowfall as one `InstancedBufferGeometry` in 3 depth layers (distant grains, medium flakes, near bokeh) with wind gusts and a soft round sprite; behind the city — a merged silhouette of hills and firs; near snow banks at the frame edges and framing firs with snow pillows at the base; everything static (banks, firs, hills) — two meshes `snow-banks` and `trees`.
- Ice reflection (planar, M3): the mirror camera `reflCamera` is built relative to the ice plane `y = 0.01` (position/direction/up are reflected across Y), the projection is copied from the main camera, and oblique clipping (Lengyel, as in `THREE.Reflector`) is applied to the near plane so that under-ice geometry does not get into the mirror. The main scene (city, firs, banks, sky, particles; without `ice`, smoke, `window-light`, sparks, and snowfall) is rendered into `reflectionRT` (HalfFloat + depth, 0.5 resolution desktop / 0.35 lowPower, on lowPower every other frame) from `reflCamera`; `uReflMatrix` (bias × projection × view) provides screen UVs. In the ice shader (`src/terrain.js`): a dark base, 2 samples of the baked `DataTexture` (cracks/ripples/frost/spots), ripples distort UVs and blur the reflection with 3 vertical taps, Fresnel `0.04 + 0.9·(1−N·V)^3.4`, a moon path, stretched colored highlights from active salvos, snow dust near the banks; under `REDUCED_MOTION`, ripples slow down (`uMotion 0.18`). `__salute.setReflection(false)` clears the target (the ice remains a dark base).
- Custom word: `sampleText()` rasterizes text into a canvas (up to 16 characters — letters, digits, space, punctuation, and symbols such as `?!$/:,.` and others; uppercase, up to 2 lines), picks ~36% of points along the contour and the rest inside; `makeTextParticles()` lays out points in the screen plane (camera right/up/forward) with spark size based on word height, a left-to-right sweep, and a scatter of free sparks. On a narrow portrait screen, a long phrase automatically wraps to two lines (`wrapWordForScreen` in `main.js`).
- Finale: `finaleTimeline(now)` returns a list of events `{at, type, u, v, palette}` (normalized safe-sky coordinates) and a text event; `finaleTick()` in `main.js` converts `u, v` to world coordinates via `skyPointFromUV()` and launches events as local time advances.
- Sound: `AudioEngine` creates the graph on the first gesture (master → compressor → destination, a convolver with a procedural impulse, wind from noise). `launch()` — whistle, `boom()` — sub + noise + click + reverb, `crackle()` — crackle.
- Telegram: `initTelegram()` safely does nothing outside Telegram (`!tg.initData || tg.platform === 'unknown'`); inside, it handles `ready/expand`, `disableVerticalSwipes`, header/background/bottom-bar colors (`setHeaderColor`, `setBackgroundColor`, `setBottomBarColor` from `#05070f` tokens), `BackButton` for modals, `HapticFeedback`, pause on `deactivated` and `visibilitychange`.
- Post-processing (`src/post.js`): desktop — `EffectComposer` with `RenderPass` + `UnrealBloomPass` (0.34, radius 0.55, threshold 0.86, 5 mips) + `OutputPass` + `ShaderPass` (FXAA, grade, vignette, grain); 30 draw calls total. lowPower — a compact path without `EffectComposer`: HDR scene → quarter-res bright/blur (two targets) → one final shader (FXAA + bloom + AgX + sRGB + grade) = 3 post passes, 17 draw calls for scene+post; with the every-other-frame mirror, an average of ~22 draw calls (target ≤24).
- HUD (`src/ui.js` + `style.css`): one glass dock with 13 chips (mix + 12 types; short label, inline SVG, `--c1/--c2/--glow` from the palette, full name in `aria-label`/`title`, the active chip is tinted with its palette) and 5 buttons at 44×44; on narrow screens the chip strip scrolls with snap and a soft edge, on wide screens (≥760×600) it wraps to several rows without scrolling (at 1280 all 13 fit in one row, on a 768 tablet — in two). The `Слово` modal counts `0/16`, accepts letters, digits, space, and punctuation/symbols (`?!$/:,.` and others), validates empty input and disallowed control characters (`role=status`, `aria-invalid`), clears the error when input is corrected (restoring the default hint), traps Tab inside the dialog, and returns focus to the opener button. When idle, the dock fades to `opacity 0.14`; the hint hides once after the first launch. The loader is an SVG mark (spark + city silhouette) with CSS animations disabled under `prefers-reduced-motion`.

## Local run and debugging

```bash
npm run dev    # esbuild --watch
# or
npm run build
python3 -m http.server 8124
# open http://localhost:8124/
```

Debug hooks in the console: `window.__salute`:

```js
__salute.state()                       // time, frames, fps, pixelRatio, scale, particle cursor/capacity/total, lowPower, disposed
__salute.launch('heart', 0, 34, -28)   // salvo to point (x, y, z)
__salute.launchSky('heart', 0.5, 0.6, 0) // salvo by sky coordinates (u, v) and palette index
__salute.skyBounds()                   // current safe-sky bounds as screen fractions
__salute.autoScreen()                  // random auto-salvo point (sx, sy) as screen fractions
__salute.word('С НОВЫМ ГОДОМ!')        // word in the sky (letters, digits, space, symbols)
__salute.finale()                      // start finale
__salute.advance(0.2)                  // advance simulation without waiting
__salute.setReflection(false)          // disable reflection pass (target is cleared)
__salute.profile()                     // scene meshes: name, triangles, vertices
__salute.frameStats()                  // frame draw calls/triangles: main, reflection, programs, textures
__salute.perf()                        // p50/p95 frame time (ms) over the last 300 frames
__salute.setSeed(1234)                 // tests: PRNG seed for salvos/text/auto + lock camera/time and clock
__salute.setTime(0)                    // tests: set simulation time
__salute.deterministic(false)          // exit test mode (restore live clock/camera)
__salute.capture()                     // frame dataURL
__salute.dispose()                     // free resources
__salute.ui.btnAuto.click()            // disable auto mode
__salute.quality.frozen = true         // freeze adaptive scale
```

Useful for checks in headless Chromium (SwiftShader): `advance()` advances the simulation without real time, and `quality.frozen = true` keeps screenshots sharp. On a real GPU everything runs in normal real time.

## Testing

- `node --check app.js` after every build.
- Visual QA run: `python scripts/visual_check.py` (requires Playwright in the environment, not an npm dependency; you can also use `~/.local/share/scrapling/venv/bin/python scripts/visual_check.py`). The script starts the server itself, captures desktop 1280×800, 1920×1080, mobile 390×844, tablet 768×1024, landscape 844×390 in idle, salvo, word, and finale states, as well as a gallery of all 12 shells and the word `2027` on desktop/mobile, writes PNGs and `metrics.json` to `.cache/visual_check/` (the folder is not committed), and checks metrics, safe sky, particle peak in the finale, night sky (stars, moon, clouds, aurora), interactivity, and, since M3 — ice reflection (frame with mirror vs without), dark ice base, snow color and its response to salvos, word density, `roof-snow`/world/shaders/textures budgets, and draw calls (≤40 desktop, ≤24 lowPower on average with the mirror). Since M4, it additionally checks: HUD (dock height ≤20.5% at 390×844 and 320×568, ≤32% in landscape, no horizontal overflow, targets ≥44 px, text contrast ≥4.5:1, `aria-label`/`title` and palette highlight of the active chip, reachability of all 12 shells, idle fade-out, `focus-visible`), loader (SVG mark and CSS animations), `Слово` modal (`0/16` counter, valid `С НОВЫМ ГОДОМ!` 14/16 and `2027!?/:,.` 10/16, empty-input and control-character errors, clearing the error and restoring the hint, focus trap, launching `2027!?/:,.` and the all-symbol word `?!$/:,.` via `__salute.word` with particle growth) and `?` modal (Escape, focus return, focus trap), `prefers-reduced-motion` (all animations disabled), no-WebGL fallback, determinism (`setSeed(1234)` two runs match, another seed differs, `setTime(0)` freezes time, `deterministic(false)` restores the live clock), and stress run (5 min auto + 3 finales: no leaks of textures/geometries/programs). Flags: `--cases desktop,mobile`, `--no-gallery`, `--gallery-only`.
- Headless run: loading without console errors, tapping the canvas launches a salvo, chips change the type, `Слово` and `?` modals open/close (Escape, close button, backdrop click), the word (including letters, digits, space, and punctuation) and the finale work, the `Финал` button turns into `Стоп`, sound toggles and is saved to `localStorage['salute.sound']`.
- Mobile mode (390×844, mobile UA) enables the `lowPower` tier: fewer particles (×0.72), lights (3), snow, and meshes; in portrait the vertical FOV widens.
- Do not forget `prefers-reduced-motion` (auto off, camera without drift) and the `#nowebgl` fallback when WebGL is unavailable.

## Deploy

- Repository: `fdorichev/Salute-Telegram`, branch `main`, site: <https://fdorichev.github.io/Salute-Telegram/>.
- Publishing: GitHub Pages with the source set to **GitHub Actions**. The `.github/workflows/deploy.yml` workflow on every push to `main` (and manually via `workflow_dispatch`) runs `npm ci`, `npm run build`, `node --check app.js`, puts `index.html`, `style.css`, `app.js`, and `.nojekyll` into `_site`, and deploys via `actions/deploy-pages`.
- After a push to `main`, the build takes a minute or two. You can verify it with `curl -s "https://fdorichev.github.io/Salute-Telegram/app.js?t=$(date +%s)" | sha1sum` and compare it with the local `app.js`, and check the run status via the API `GET /repos/fdorichev/Salute-Telegram/actions/runs?per_page=1`.
- Always before pushing: `npm run build && node --check app.js` and commit the updated `app.js` together with `src/`.
- Editing `.github/workflows/*` and configuring Pages via the API requires the `workflow` scope on the token (the current token in `~/.config/opencode/github.env` has `repo, workflow`, etc.).
