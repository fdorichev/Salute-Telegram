#!/usr/bin/env python3
"""Визуальный QA-прогон «Салютницы» (M1 + M2 + M3).

Playwright не входит в npm-зависимости проекта. Если он уже есть в окружении
(например, в отдельном venv), скрипт можно запустить так:

    ~/.local/share/scrapling/venv/bin/python scripts/visual_check.py

По умолчанию скрипт сам поднимает локальный HTTP-сервер на корень репозитория,
обходит матрицу экранов и состояний (покой, три залпа, слово, финал), сохраняет
скриншоты и metrics.json в .cache/visual_check/ и печатает сводку проверок.
Для M2 дополнительно снимает галерею всех 12 типов залпов, слово «2027» на
desktop/mobile, пик активных частиц в финале и метрики ночного неба.
Для M3 добавлены проверки льда/отражения (сравнение кадров с отражением и без),
отклика снега на свет залпов, бюджета геометрии/шейдеров/текстур и плотности слова.
Для M4 добавлены проверки HUD (высота дока, цели 44 px, контраст, aria, idle),
лоадера, модалок и счётчика слова, focus-visible, reduced-motion, no-WebGL,
детерминизма setSeed/фиксации времени и стресс-прогона (5 мин авто + 3 финала).
"""

import argparse
import asyncio
import base64
import functools
import http.server
import json
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / ".cache" / "visual_check"
CHROMIUM_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
]
MOBILE_UA = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
)

# (name, width, height, device_scale_factor, mobile)
CASES = [
    ("desktop", 1280, 800, 1, False),
    ("desktop_fhd", 1920, 1080, 1, False),
    ("mobile", 390, 844, 2, True),
    ("tablet", 768, 1024, 2, False),
    ("landscape", 844, 390, 1, True),
]

# Whole-page screenshot stats: luminance, washed-out pixels and chroma.
STATS_JS = """
async (dataUrl) => {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const W = Math.min(480, img.width);
  const H = Math.max(1, Math.round((W * img.height) / img.width));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const bands = [[0, 0.25], [0.25, 0.42], [0.42, 0.70], [0.72, 0.85]];
  const bandLum = [0, 0, 0, 0];
  const bandCnt = [0, 0, 0, 0];
  let lum = 0, clip = 0, bright = 0, chroma = 0;
  const n = W * H;
  for (let y = 0; y < H; y++) {
    let band = -1;
    for (let b = 0; b < bands.length; b++) {
      if (y >= bands[b][0] * H && y < bands[b][1] * H) { band = b; break; }
    }
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const r = d[i], g = d[i + 1], bl = d[i + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      lum += l;
      if (mx >= 250) clip++;
      if (mn >= 200) bright++;
      chroma += mx - mn;
      if (band >= 0) { bandLum[band] += l; bandCnt[band]++; }
    }
  }
  const rnd = (v, p = 2) => +v.toFixed(p);
  return {
    meanLum: rnd(lum / n, 1),
    clipPct: rnd((clip / n) * 100),
    brightPct: rnd((bright / n) * 100),
    meanChroma: rnd(chroma / n, 1),
    bands: bandLum.map((v, i) => rnd(v / Math.max(1, bandCnt[i]), 1)),
  };
}
"""

# Safe-sky window values, HUD margins and 300 auto-target samples.
BOUNDS_JS = """
() => {
  const s = window.__salute;
  const b = s.skyBounds();
  const vw = window.innerWidth, vh = window.innerHeight;
  const hint = document.getElementById('hint').getBoundingClientRect();
  const hud = document.getElementById('hud-bottom').getBoundingClientRect();
  const auto = { samples: 300, outsideScreen: 0, outsideSky: 0, behindTower: 0 };
  for (let i = 0; i < auto.samples; i++) {
    const [sx, sy] = s.autoScreen();
    if (sx < 0 || sx > 1 || sy < 0 || sy > 1) auto.outsideScreen++;
    if (sx < b.left || sx > b.right || sy < b.top || sy > b.bottom) auto.outsideSky++;
    if (sy > b.spireY && sx > b.towerL && sx < b.towerR) auto.behindTower++;
  }
  const st = s.state();
  const rnd = (v) => +v.toFixed(4);
  const quayPt = s.city.landmarks.wallBase.clone().project(s.camera);
  return {
    quayY: rnd(0.5 - quayPt.y * 0.5),
    viewport: [vw, vh],
    fov: st.fov,
    lowPower: st.lowPower,
    pixelRatio: st.pixelRatio,
    bounds: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, rnd(v)])),
    hintBottom: rnd(hint.bottom / vh),
    hudTop: rnd(hud.top / vh),
    wordClearsHint: b.wordTop >= hint.bottom / vh - 0.002,
    wordClearsSpire: b.wordBottom <= b.spireY - 0.02,
    auto,
  };
}
"""

# Sky metrics on the idle frame: isolated stars, moon disc, cloud variance,
# green aurora tint in the right-hand part of the sky.
SKY_STATS_JS = """
async ({ dataUrl, roofY }) => {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const W = Math.min(640, img.width);
  const H = Math.max(1, Math.round((W * img.height) / img.width));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const skyH = Math.max(8, Math.min(H - 1, Math.round(roofY * H)));
  const lum = (x, y) => {
    const i = (y * W + x) * 4;
    return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  };
  let stars = 0, moonArea = 0, sum = 0, sumSq = 0, cnt = 0;
  let aurora = 0, auroraCnt = 0;
  for (let y = 1; y < skyH - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const l = lum(x, y);
      sum += l; sumSq += l * l; cnt++;
      const nb = (lum(x - 1, y) + lum(x + 1, y) + lum(x, y - 1) + lum(x, y + 1)) * 0.25;
      if (l > 48 && l - nb > 14) stars++;
      // The moon sits just above the roofline, so accept the whole visible sky strip.
      if (l > 150 && x < W * 0.62 && y < skyH * 0.97) moonArea++;
      if (x > W * 0.18 && x < W * 0.82 && y > skyH * 0.12 && y < skyH * 0.85) {
        const i = (y * W + x) * 4;
        aurora += Math.max(0, d[i + 1] - (d[i] + d[i + 2]) * 0.5);
        auroraCnt++;
      }
    }
  }
  const mean = sum / Math.max(1, cnt);
  const rnd = (v, p = 2) => +v.toFixed(p);
  return {
    stars,
    moonArea,
    skyMean: rnd(mean, 1),
    skyStd: rnd(Math.sqrt(Math.max(0, sumSq / Math.max(1, cnt) - mean * mean)), 2),
    auroraTint: rnd(aurora / Math.max(1, auroraCnt), 2),
  };
}
"""

# Advance the finale in small steps and measure the peak number of live particles.
FINALE_STEP_JS = """
(count) => {
  const s = window.__salute;
  const tt = s.particles.t;
  const cap = s.particles.capacity;
  let peak = 0;
  for (let k = 0; k < count; k++) {
    __salute.advance(0.1);
    const t = s.state().time;
    let live = 0;
    for (let i = 0; i < cap; i++) {
      const life = tt[i * 3 + 1];
      if (life <= 0) continue;
      const t0 = tt[i * 3];
      if (t >= t0 && t <= t0 + life) live++;
    }
    if (live > peak) peak = live;
  }
  return peak;
}
"""

# M3: ice reflection comparison (frame with mirror pass vs cleared mirror).
ICE_DIFF_JS = """
async ({ onUrl, offUrl, quayY, hudTop }) => {
  const load = async (u) => {
    const img = new Image();
    img.src = u;
    await img.decode();
    const W = Math.min(480, img.width);
    const H = Math.round((W * img.height) / img.width);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    return { W, H, d: ctx.getImageData(0, 0, W, H).data };
  };
  const a = await load(onUrl), b = await load(offUrl);
  const W = a.W, H = a.H;
  const y0 = Math.max(0, Math.round((quayY + 0.012) * H));
  // On short landscape screens the HUD dock sits right under the quay, so
  // measure the whole lower ice area (including the ice behind the glass dock).
  const span = hudTop - quayY;
  const y1 = span >= 0.06
    ? Math.min(Math.round(0.985 * H), Math.round((hudTop - 0.008) * H))
    : Math.round(0.985 * H);
  let n = 0, lumOn = 0, lumOff = 0, warmOn = 0, warmOff = 0, changed = 0, diffSum = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const r1 = a.d[i], g1 = a.d[i + 1], b1 = a.d[i + 2];
    const r2 = b.d[i], g2 = b.d[i + 1], b2 = b.d[i + 2];
    const l1 = 0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1;
    const l2 = 0.2126 * r2 + 0.7152 * g2 + 0.0722 * b2;
    lumOn += l1; lumOff += l2; n++;
    if (r1 - b1 > 18 && l1 > 18) warmOn++;
    if (r2 - b2 > 18 && l2 > 18) warmOff++;
    const md = Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
    diffSum += md;
    if (md > 10) changed++;
  }
  const rnd = (v, p = 2) => +v.toFixed(p);
  const nn = Math.max(1, n);
  return {
    icePx: n,
    lumOn: rnd(lumOn / nn, 1),
    lumOff: rnd(lumOff / nn, 1),
    warmOnPct: rnd((100 * warmOn) / nn),
    warmOffPct: rnd((100 * warmOff) / nn),
    changedPct: rnd((100 * changed) / nn),
    meanDiff: rnd(diffSum / nn),
  };
}
"""

# M3: does burst light tint the snow (coloured shift) without burning it white?
BURST_TINT_JS = """
async ({ idleUrl, burstUrl, roofY, quayY }) => {
  const load = async (u) => {
    const img = new Image();
    img.src = u;
    await img.decode();
    const W = Math.min(480, img.width);
    const H = Math.round((W * img.height) / img.width);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    return { W, H, d: ctx.getImageData(0, 0, W, H).data };
  };
  const a = await load(idleUrl), b = await load(burstUrl);
  const W = a.W, H = a.H;
  const y0 = Math.round((roofY + 0.02) * H), y1 = Math.round((quayY - 0.02) * H);
  let snowN = 0, dR = 0, dG = 0, dB = 0, dSpread = 0, dLum = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const r = a.d[i], g = a.d[i + 1], bl = a.d[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (bl > r + 6 && bl >= g - 2 && l > 32 && l < 150) {
      const dr = b.d[i] - r, dg = b.d[i + 1] - g, db = b.d[i + 2] - bl;
      snowN++;
      dR += dr; dG += dg; dB += db;
      dSpread += Math.max(dr, dg, db) - Math.min(dr, dg, db);
      dLum += 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
    }
  }
  const rnd = (v, p = 2) => +v.toFixed(p);
  const nn = Math.max(1, snowN);
  return {
    snowPx: snowN,
    dR: rnd(dR / nn), dG: rnd(dG / nn), dB: rnd(dB / nn),
    dLum: rnd(dLum / nn),
    dSpread: rnd(dSpread / nn),
  };
}
"""

# M3: word density and footprint in the safe-sky band above the roofline.
WORD_STATS_JS = """
async ({ dataUrl, roofY }) => {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const W = Math.min(480, img.width);
  const H = Math.round((W * img.height) / img.width);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const yLimit = Math.round(Math.min(0.46, Math.max(0.2, roofY - 0.03)) * H);
  let cnt = 0, minX = W, maxX = 0, minY = H, maxY = 0, lumSum = 0;
  for (let y = 0; y < yLimit; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const r = d[i], g = d[i + 1], bl = d[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (l > 95 && r > bl + 10 && r >= g - 6) {
      cnt++; lumSum += l;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const rnd = (v, p = 3) => +v.toFixed(p);
  return {
    brightPx: cnt,
    widthFrac: rnd((maxX - minX) / W),
    heightFrac: rnd((maxY - minY) / H),
    meanLum: cnt ? +((lumSum / cnt).toFixed(1)) : 0,
  };
}
"""

# M3: geometry/shader/texture budgets and city material/clock markers.
SCENE_BUDGET_JS = """
() => {
  const s = window.__salute;
  const prof = s.profile();
  const snow = prof.find((x) => x.name === 'roof-snow');
  const fw = prof.find((x) => x.name === 'fireworks');
  const total = prof.reduce((a, x) => a + x.tris, 0);
  const mesh = s.scene.getObjectByName('roof-snow');
  const clock = s.scene.getObjectByName('clock');
  return {
    pieces: prof.length,
    trisTotal: total,
    trisWorld: total - (fw ? fw.tris : 0),
    roofSnowVerts: snow ? snow.verts : 0,
    snowHex: mesh && mesh.material.color ? '#' + mesh.material.color.getHexString() : null,
    clockPresent: !!clock,
    lowPower: s.state().lowPower,
  };
}
"""

# Live particle count for the current simulation time.
ACTIVE_JS = """
() => {
  const s = window.__salute;
  const tt = s.particles.t;
  const cap = s.particles.capacity;
  const t = s.state().time;
  let live = 0;
  for (let i = 0; i < cap; i++) {
    const life = tt[i * 3 + 1];
    if (life <= 0) continue;
    const t0 = tt[i * 3];
    if (t >= t0 && t <= t0 + life) live++;
  }
  return live;
}
"""

SHELL_ORDER = [
    "peony", "chrysanthemum", "willow", "palm", "ring", "heart",
    "star", "snowflake", "crossette", "crackle", "double", "spiral",
]

# Draw calls for one full frame (scene + reflection + post passes).
RENDER_JS = """
() => {
  const s = window.__salute;
  s.renderer.info.autoReset = false;
  s.renderer.info.reset();
  s.post.render(0.016, s.state().time);
  const out = {
    calls: s.renderer.info.render.calls,
    triangles: s.renderer.info.render.triangles,
    programs: s.renderer.info.programs ? s.renderer.info.programs.length : 0,
    textures: s.renderer.info.memory.textures,
  };
  s.renderer.info.autoReset = true;
  return out;
}
"""


# M4: HUD layout, target sizes, contrast, aria and idle dissolve.
HUD_JS = """
() => {
  const parseRGB = (s) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((v) => !isFinite(v))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const blend = (t, b) => ({
    r: t.r * t.a + b.r * (1 - t.a),
    g: t.g * t.a + b.g * (1 - t.a),
    b: t.b * t.a + b.b * (1 - t.a),
    a: 1,
  });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const base = { r: 5, g: 7, b: 15, a: 1 };
  const backs = (el, depth = 0) => {
    if (!el || depth > 9) return [base];
    const cs = getComputedStyle(el);
    const parent = backs(el.parentElement, depth + 1);
    const bi = cs.backgroundImage;
    if (bi && bi !== 'none') {
      const cols = [...bi.matchAll(/rgba?\\([^)]+\\)/g)].map((m) => parseRGB(m[0])).filter(Boolean);
      if (cols.length) {
        const out = [];
        for (const c of cols) for (const pb of parent) out.push(blend(c, pb));
        return out;
      }
    }
    const c = parseRGB(cs.backgroundColor);
    if (c && c.a > 0) {
      const out = [];
      for (const pb of parent) out.push(blend(c, pb));
      return out;
    }
    return parent;
  };
  const contrastOf = (el) => {
    const fg = parseRGB(getComputedStyle(el).color);
    if (!fg) return 21;
    let worst = 21;
    for (const bg of backs(el)) {
      const c = fg.a >= 0.999 ? fg : blend(fg, bg);
      worst = Math.min(worst, ratio(c, bg));
    }
    return worst;
  };
  const r = (el) => el.getBoundingClientRect();
  const dock = document.querySelector('.dock');
  const chips = [...document.querySelectorAll('.chip')];
  const actions = [...document.querySelectorAll('.action')];
  const hud = document.getElementById('hud');
  const hint = document.getElementById('hint');
  const shells = document.getElementById('shells');
  const vw = innerWidth, vh = innerHeight;

  const sels = ['.chip:not(.is-active)', '.chip.is-active', '.action.toggle', '.action.toggle.on',
    '.action.accent', '.action:not(.toggle):not(.accent)', '#hint'];
  let minContrast = 21, worstSel = null;
  for (const sel of sels) {
    const el = document.querySelector(sel);
    if (!el || el.offsetParent === null) continue;
    const c = contrastOf(el);
    if (c < minContrast) { minContrast = c; worstSel = sel; }
  }
  const targetSizes = [...chips, ...actions].map((el) => {
    const b = el.getBoundingClientRect();
    return Math.min(b.width, b.height);
  });
  const chipAria = chips.every((c) => (c.getAttribute('aria-label') || '').length > 1 && (c.title || '').length > 1);
  const active = chips.find((c) => c.classList.contains('is-active'));
  const activeStyle = active ? getComputedStyle(active) : null;
  const wasIdle = hud.classList.contains('is-idle');
  const hb = document.getElementById('hud-bottom');
  const prevTrans = hb.style.transition;
  hb.style.transition = 'none';
  hud.classList.add('is-idle');
  const idleOpacity = parseFloat(getComputedStyle(hb).opacity);
  if (!wasIdle) hud.classList.remove('is-idle');
  hb.getBoundingClientRect();
  hb.style.transition = prevTrans;
  const hintVisible = !hint.classList.contains('is-hidden') && parseFloat(getComputedStyle(hint).opacity) > 0.5;
  const rr = (el) => { const b = r(el); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
  return {
    vw, vh,
    dock: rr(dock),
    dockPct: +((r(dock).height / vh) * 100).toFixed(2),
    dockBottomPct: +((r(dock).bottom / vh) * 100).toFixed(2),
    chips: chips.length,
    actions: actions.length,
    minTarget: +Math.min(...targetSizes).toFixed(1),
    overflowX: document.documentElement.scrollWidth - vw,
    chipsScrollW: shells.scrollWidth,
    chipsClientW: shells.clientWidth,
    chipAria,
    activeId: active ? active.dataset.id : null,
    activeBg: activeStyle ? activeStyle.backgroundImage : null,
    activeAria: active ? active.getAttribute('aria-selected') : null,
    minContrast: +minContrast.toFixed(2),
    worstSel,
    idleOpacity: +idleOpacity.toFixed(2),
    hintVisible,
  };
}
"""

# M4: alternative input media checks (reduced motion, loader animation).
MOTION_JS = """
() => {
  const anim = (el, pseudo) => {
    if (!el) return null;
    const cs = getComputedStyle(el, pseudo || null);
    return { name: cs.animationName, duration: cs.animationDuration, transition: cs.transitionDuration };
  };
  const loader = document.getElementById('loader');
  const lcs = loader ? getComputedStyle(loader) : null;
  return {
    loaderLine: anim(document.querySelector('.loader-line')),
    loaderSpark: anim(document.querySelector('.loader-spark')),
    hintDot: anim(document.querySelector('.hint-dot')),
    loaderTransition: lcs ? lcs.transitionDuration : null,
    loaderVisible: loader ? (!loader.classList.contains('is-done') && lcs.visibility !== 'hidden') : false,
    markPresent: !!document.querySelector('.loader-mark svg, svg.loader-mark'),
    title: (document.querySelector('.loader-title') || {}).textContent || '',
    sub: (document.querySelector('.loader-sub') || {}).textContent || '',
  };
}
"""

# M4: pixel diff between two screenshots (for deterministic runs).
IMAGE_DIFF_JS = """
async ({ aUrl, bUrl }) => {
  const load = async (u) => {
    const img = new Image();
    img.src = u;
    await img.decode();
    const W = Math.min(480, img.width);
    const H = Math.round((W * img.height) / img.width);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    return { W, H, d: ctx.getImageData(0, 0, W, H).data };
  };
  const a = await load(aUrl), b = await load(bUrl);
  const W = a.W, H = a.H;
  let changed = 0, diffSum = 0;
  const n = W * H;
  for (let i = 0; i < n * 4; i += 4) {
    const d = Math.max(Math.abs(a.d[i] - b.d[i]), Math.abs(a.d[i + 1] - b.d[i + 1]), Math.abs(a.d[i + 2] - b.d[i + 2]));
    diffSum += d;
    if (d > 10) changed++;
  }
  return {
    changedPct: +((100 * changed) / n).toFixed(3),
    meanDiff: +(diffSum / n).toFixed(3),
  };
}
"""

NO_WEBGL_INIT = """
(() => {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    if (typeof type === 'string' && type.toLowerCase().includes('webgl')) return null;
    return orig.apply(this, [type, ...rest]);
  };
})();
"""


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve_root():
    handler = functools.partial(_QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/"


async def shot(page, out_dir, name, extra=None):
    # Wait for two rendered frames so the screenshot reflects the new state.
    await page.evaluate(
        "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    )
    png = await page.screenshot()
    (out_dir / f"{name}.png").write_bytes(png)
    data_url = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    stats = await page.evaluate(STATS_JS, data_url)
    if extra is not None:
        stats.update(await page.evaluate(extra, data_url))
    return stats


async def run_case(browser, url, out_dir, label, vw, vh, dsf, mobile):
    kw = {"viewport": {"width": vw, "height": vh}, "device_scale_factor": dsf}
    if mobile:
        kw.update(user_agent=MOBILE_UA, is_mobile=True, has_touch=True)
    ctx = await browser.new_context(**kw)
    page = await ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"PAGEERROR {e}"))

    await page.goto(url)
    await page.wait_for_function(
        "window.__salute && window.__salute.state().frames > 3", timeout=60000
    )
    # The loader fades out over 0.7s; wait for it to disappear so it is not
    # captured over the scene on slow software renderers.
    await page.wait_for_function(
        "() => { const el = document.getElementById('loader');"
        " return !el || (el.classList.contains('is-done')"
        " && getComputedStyle(el).visibility === 'hidden'); }",
        timeout=30000,
    )
    # Freeze adaptive scale and turn auto off so every run sees the same states.
    await page.evaluate(
        "__salute.quality.frozen = true; __salute.ui.btnAuto.click(); __salute.advance(1.0);"
    )
    layout = await page.evaluate(BOUNDS_JS)
    hud = await page.evaluate(HUD_JS)
    render = await page.evaluate(RENDER_JS)
    render["frame"] = await page.evaluate("__salute.frameStats()")
    render["loadMs"] = await page.evaluate("() => Math.round(performance.now())")
    scene_budget = await page.evaluate(SCENE_BUDGET_JS)

    shots = {}
    roof_y = layout["bounds"]["roofY"]
    quay_y = layout["quayY"]
    hud_top = layout["hudTop"]
    shots["idle"] = await shot(page, out_dir, f"{label}_01_idle")
    idle_png = (out_dir / f"{label}_01_idle.png").read_bytes()
    idle_url = "data:image/png;base64," + base64.b64encode(idle_png).decode("ascii")
    sky_stats = await page.evaluate(SKY_STATS_JS, {"dataUrl": idle_url, "roofY": roof_y})
    shots["idle"]["sky"] = sky_stats

    # M3: same idle frame with the planar mirror cleared, to measure what the
    # ice reflection contributes (city, lamps, tower vs bare ice base).
    await page.evaluate("__salute.setReflection(false);")
    await shot(page, out_dir, f"{label}_01_idle_norefl")
    norefl_png = (out_dir / f"{label}_01_idle_norefl.png").read_bytes()
    norefl_url = "data:image/png;base64," + base64.b64encode(norefl_png).decode("ascii")
    await page.evaluate("__salute.setReflection(true);")
    ice_diff = await page.evaluate(
        ICE_DIFF_JS,
        {"onUrl": idle_url, "offUrl": norefl_url, "quayY": quay_y, "hudTop": hud_top},
    )
    await page.evaluate("__salute.ui.hideHint()")

    await page.evaluate(
        "__salute.launchSky('peony', -0.55, 0.48, 0);"
        "__salute.launchSky('heart', 0.55, 0.5, 1);"
        "__salute.launchSky('snowflake', 0.0, 0.84, 2);"
        "__salute.advance(2.35);"
    )
    shots["bursts"] = await shot(page, out_dir, f"{label}_02_bursts")
    bursts_png = (out_dir / f"{label}_02_bursts.png").read_bytes()
    bursts_url = "data:image/png;base64," + base64.b64encode(bursts_png).decode("ascii")
    burst_tint = await page.evaluate(
        BURST_TINT_JS,
        {"idleUrl": idle_url, "burstUrl": bursts_url, "roofY": roof_y, "quayY": quay_y},
    )

    await page.evaluate("__salute.word('С НОВЫМ ГОДОМ'); __salute.advance(2.0);")
    shots["word"] = await shot(page, out_dir, f"{label}_03_word")
    word_png = (out_dir / f"{label}_03_word.png").read_bytes()
    word_url = "data:image/png;base64," + base64.b64encode(word_png).decode("ascii")
    word_stats = await page.evaluate(WORD_STATS_JS, {"dataUrl": word_url, "roofY": roof_y})
    shots["word"]["wordStats"] = word_stats

    await page.evaluate("__salute.finale()")
    # Step in small increments so timed finale events fire in order.
    steps = [("finale_5s", 56), ("finale_10s", 50), ("finale_16s", 65), ("after_finale", 60)]
    peak_active = 0
    for name, count in steps:
        peak = await page.evaluate(FINALE_STEP_JS, count)
        if peak > peak_active:
            peak_active = peak
        if name != "after_finale":
            shots[name] = await shot(page, out_dir, f"{label}_{name}")

    final = await page.evaluate("__salute.state()")
    errors = [l for l in logs if l.startswith("PAGEERROR") or l.startswith("error:")]
    clip_limit = 5.0 if layout["lowPower"] else 3.0
    particle_limit = 7000 if layout["lowPower"] else 12000
    sky = sky_stats
    frame = render["frame"]
    roof_limit = 18000 if layout["lowPower"] else 40000
    world_limit = 32000 if layout["lowPower"] else 60000
    avg_calls = frame["mainCalls"] + (frame["reflCalls"] * (0.5 if layout["lowPower"] else 1.0))
    checks = {
        "console_errors": not errors,
        "auto_targets_clear": (
            layout["auto"]["outsideScreen"] == 0
            and layout["auto"]["outsideSky"] == 0
            and layout["auto"]["behindTower"] == 0
        ),
        "word_clears_hint": layout["wordClearsHint"],
        "word_clears_spire": layout["wordClearsSpire"],
        "bursts_not_washed_out": shots["bursts"]["clipPct"] < clip_limit,
        "finale_finished": final["finale"] is False,
        "finale_peak_particles": peak_active <= particle_limit,
        "sky_stars_visible": sky["stars"] >= 12,
        "sky_moon_visible": sky["moonArea"] >= 8,
        "sky_clouds_visible": sky["skyStd"] >= 4.0,
        "sky_aurora_tint": sky["auroraTint"] >= 0.2,
        "reflection_in_ice": (
            ice_diff["icePx"] > 100
            and ice_diff["changedPct"] >= 20.0
            and ice_diff["meanDiff"] >= 8.0
            and ice_diff["warmOnPct"] - ice_diff["warmOffPct"] >= 0.8
        ),
        "ice_dark_base": ice_diff["icePx"] > 100 and ice_diff["lumOff"] <= 45.0,
        "snow_cool_material": scene_budget["snowHex"] == "#b9cbe4",
        "clock_live_mesh": scene_budget["clockPresent"],
        "snow_takes_burst_tint": (
            burst_tint["snowPx"] >= 500
            and burst_tint["dLum"] >= 0.4
            and burst_tint["dSpread"] >= 0.8
        ),
        "word_density": word_stats["brightPx"] >= 600 and word_stats["widthFrac"] >= 0.35,
        "roof_snow_budget": scene_budget["roofSnowVerts"] <= roof_limit,
        "world_tris_budget": scene_budget["trisWorld"] <= world_limit,
        "program_texture_budget": frame["programs"] <= 25 and frame["textures"] <= 24,
        "draw_calls_budget": avg_calls <= (24.0 if layout["lowPower"] else 40.0),
        "hud_layout": (
            hud["overflowX"] <= 1
            and hud["chips"] == 13
            and hud["actions"] == 5
            and hud["minTarget"] >= 43.5
            and hud["chipAria"]
        ),
        "hud_height": hud["dockPct"] <= (32.0 if vh < 500 else 20.5),
        "hud_contrast": hud["minContrast"] >= 4.5,
        "hud_idle_dissolve": hud["idleOpacity"] <= 0.2,
    }
    await ctx.close()
    return {
        "label": label,
        "viewport": [vw, vh],
        "layout": layout,
        "hud": hud,
        "render": render,
        "m3": {
            "ice": ice_diff,
            "burstTint": burst_tint,
            "word": word_stats,
            "scene": scene_budget,
        },
        "shots": shots,
        "finale_cursor": final["cursor"],
        "finale_peak_active": peak_active,
        "errors": errors,
        "checks": checks,
        "ok": all(checks.values()),
    }


async def gallery_case(browser, url, out_dir, label, vw, vh, dsf, mobile):
    """All 12 shells at a fixed moment after the burst plus the «2027» word."""
    kw = {"viewport": {"width": vw, "height": vh}, "device_scale_factor": dsf}
    if mobile:
        kw.update(user_agent=MOBILE_UA, is_mobile=True, has_touch=True)
    ctx = await browser.new_context(**kw)
    page = await ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"PAGEERROR {e}"))

    await page.goto(url)
    await page.wait_for_function(
        "window.__salute && window.__salute.state().frames > 3", timeout=60000
    )
    await page.wait_for_function(
        "() => { const el = document.getElementById('loader');"
        " return !el || (el.classList.contains('is-done')"
        " && getComputedStyle(el).visibility === 'hidden'); }",
        timeout=30000,
    )
    await page.evaluate(
        "__salute.quality.frozen = true; __salute.ui.btnAuto.click();"
        "__salute.ui.hideHint(); __salute.advance(1.0);"
    )

    shells = {}
    for idx, stype in enumerate(SHELL_ORDER):
        await page.evaluate(
            f"__salute.launchSky('{stype}', 0.0, 0.58, {idx % 5});"
            "__salute.advance(2.6);"
        )
        live = await page.evaluate(ACTIVE_JS)
        stats = await shot(page, out_dir, f"shell_{label}_{stype}")
        shells[stype] = {
            "active": live,
            "meanLum": stats["meanLum"],
            "clipPct": stats["clipPct"],
            "bands": stats["bands"],
        }
        await page.evaluate("__salute.advance(4.6);")

    await page.evaluate("__salute.word('2027'); __salute.advance(1.9);")
    word_stats = await shot(page, out_dir, f"word2027_{label}")

    errors = [l for l in logs if l.startswith("PAGEERROR") or l.startswith("error:")]
    checks = {
        "console_errors": not errors,
        "all_shells_alive": all(v["active"] >= 30 for v in shells.values()),
    }
    await ctx.close()
    return {
        "label": label,
        "shells": shells,
        "word2027": word_stats,
        "errors": errors,
        "checks": checks,
        "ok": all(checks.values()),
    }


async def interaction_check(browser, url):
    ctx = await browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=1,
        user_agent=MOBILE_UA,
        is_mobile=True,
        has_touch=True,
    )
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_function(
        "window.__salute && window.__salute.state().frames > 3", timeout=60000
    )
    await page.wait_for_function(
        "() => { const el = document.getElementById('loader');"
        " return !el || (el.classList.contains('is-done')"
        " && getComputedStyle(el).visibility === 'hidden'); }",
        timeout=30000,
    )
    await page.evaluate("__salute.quality.frozen = true; __salute.advance(0.3);")
    await page.evaluate("__salute.ui.btnAuto.click()")

    # Tap sky points: above the spire, left pocket, right pocket, and the tower.
    taps = {}
    for name, fx, fy in [
        ("top", 0.5, 0.26),
        ("left", 0.12, 0.4),
        ("right", 0.88, 0.4),
        ("tower", 0.5, 0.42),
    ]:
        before = (await page.evaluate("__salute.state()"))["cursor"]
        await page.mouse.click(fx * 390, fy * 844)
        await page.wait_for_timeout(120)
        after = (await page.evaluate("__salute.state()"))["cursor"]
        taps[name] = after != before

    # HUD controls must not drop shells on the canvas.
    before = (await page.evaluate("__salute.state()"))["cursor"]
    await page.click("#btn-help")
    help_open = await page.evaluate("!document.getElementById('modal-help').hidden")
    await page.keyboard.press("Escape")
    help_closed = await page.evaluate("document.getElementById('modal-help').hidden")
    await page.click(".chip[data-id='heart']")
    selected = (await page.evaluate("__salute.state()"))["selected"]
    hud_clean = (await page.evaluate("__salute.state()"))["cursor"] == before

    await page.click("#btn-word")
    word_open = await page.evaluate("!document.getElementById('modal-word').hidden")
    await page.fill("#word-input", "2027")
    await page.click("#word-form button[type=submit]")
    word_closed = await page.evaluate("document.getElementById('modal-word').hidden")
    word_spawned = (await page.evaluate("__salute.state()"))["cursor"] > before

    await ctx.close()
    checks = {
        "no_page_errors": not errors,
        "taps_launch": all(taps.values()),
        "help_opens_closes": help_open and help_closed,
        "chip_selects": selected == "heart",
        "hud_does_not_launch": hud_clean,
        "word_modal_works": word_open and word_closed and word_spawned,
    }
    return {
        "taps": taps,
        "selected": selected,
        "errors": errors,
        "checks": checks,
        "ok": all(checks.values()),
    }


CONTRAST_JS = """
(selectors) => {
  const parseRGB = (s) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((v) => !isFinite(v))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const blend = (t, b) => ({
    r: t.r * t.a + b.r * (1 - t.a),
    g: t.g * t.a + b.g * (1 - t.a),
    b: t.b * t.a + b.b * (1 - t.a),
    a: 1,
  });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const base = { r: 5, g: 7, b: 15, a: 1 };
  const backs = (el, depth = 0) => {
    if (!el || depth > 9) return [base];
    const cs = getComputedStyle(el);
    const parent = backs(el.parentElement, depth + 1);
    const bi = cs.backgroundImage;
    if (bi && bi !== 'none') {
      const cols = [...bi.matchAll(/rgba?\\([^)]+\\)/g)].map((m) => parseRGB(m[0])).filter(Boolean);
      if (cols.length) {
        const out = [];
        for (const c of cols) for (const pb of parent) out.push(blend(c, pb));
        return out;
      }
    }
    const c = parseRGB(cs.backgroundColor);
    if (c && c.a > 0) {
      const out = [];
      for (const pb of parent) out.push(blend(c, pb));
      return out;
    }
    return parent;
  };
  let min = 21, worst = null;
  const all = [];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el || el.offsetParent === null) continue;
    const fg = parseRGB(getComputedStyle(el).color);
    if (!fg) continue;
    let worstEl = 21;
    for (const bg of backs(el)) {
      const c = fg.a >= 0.999 ? fg : blend(fg, bg);
      worstEl = Math.min(worstEl, ratio(c, bg));
    }
    all.push([sel, +worstEl.toFixed(2)]);
    if (worstEl < min) { min = worstEl; worst = sel; }
  }
  return { min: +min.toFixed(2), worst, items: all };
}
"""


async def wait_ready(page):
    await page.wait_for_function(
        "window.__salute && window.__salute.state().frames > 3", timeout=60000
    )
    await page.wait_for_function(
        "() => { const el = document.getElementById('loader');"
        " return !el || (el.classList.contains('is-done')"
        " && getComputedStyle(el).visibility === 'hidden'); }",
        timeout=30000,
    )


async def m4_ui_check(browser, url, out_dir):
    """Stage 8: loader, dock, chips, modals, focus, contrast, reduced-motion, no-WebGL."""
    kw = {
        "viewport": {"width": 390, "height": 844},
        "device_scale_factor": 1,
        "user_agent": MOBILE_UA,
        "is_mobile": True,
        "has_touch": True,
    }
    ctx = await browser.new_context(**kw)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)

    # Delay the bundle briefly so the loader can be inspected and captured.
    async def slow_bundle(route):
        await asyncio.sleep(0.9)
        await route.continue_()

    await page.route("**/app.js*", slow_bundle)
    await page.goto(url, wait_until="commit")
    await page.wait_for_selector(".loader-mark", state="visible", timeout=15000)
    loader_anim = await page.evaluate(MOTION_JS)
    await page.screenshot(path=str(out_dir / "m4_loader.png"))
    await wait_ready(page)
    await page.evaluate(
        "__salute.quality.frozen = true;"
        " if (__salute.ui.btnAuto.classList.contains('on')) __salute.ui.btnAuto.click();"
        "__salute.advance(0.5);"
    )

    hud = await page.evaluate(HUD_JS)
    hint_before = hud["hintVisible"]

    # Visible focus ring on keyboard navigation.
    await page.evaluate("document.activeElement && document.activeElement.blur();")
    await page.keyboard.press("Tab")
    focus = await page.evaluate(
        "() => { const el = document.activeElement; const cs = el ? getComputedStyle(el) : null;"
        " return { tag: el ? el.tagName : null, id: el ? el.id : null,"
        " visible: !!(el && el.matches(':focus-visible')),"
        " outline: cs ? cs.outlineStyle : null, width: cs ? parseFloat(cs.outlineWidth) : 0 }; }"
    )

    # All 12 shells reachable in the strip, one tap each, none launches a shell.
    cursor0 = (await page.evaluate("__salute.state()"))["cursor"]
    reach = {}
    for stype in SHELL_ORDER:
        await page.click(f".chip[data-id='{stype}']")
        reach[stype] = await page.evaluate(
            """(id) => {
              const s = window.__salute;
              const c = document.querySelector(`.chip[data-id='${id}']`);
              const sh = document.getElementById('shells');
              const cb = c.getBoundingClientRect(), sb = sh.getBoundingClientRect();
              return {
                selected: s.state().selected === id,
                active: c.classList.contains('is-active'),
                aria: c.getAttribute('aria-selected') === 'true',
                tinted: getComputedStyle(c).backgroundImage !== 'none',
                inView: cb.left >= sb.left - 1 && cb.right <= sb.right + 1,
                label: (c.getAttribute('aria-label') || '').length > 1 && (c.title || '').length > 1,
              };
            }""",
            stype,
        )
    cursor_after_chips = (await page.evaluate("__salute.state()"))["cursor"]

    # Launching hides the hint once, and never brings it back.
    await page.mouse.click(195, 220)
    await page.wait_for_timeout(120)
    after_launch = await page.evaluate(
        "() => ({ cursor: __salute.state().cursor, hidden: document.getElementById('hint').classList.contains('is-hidden'),"
        " opacity: parseFloat(getComputedStyle(document.getElementById('hint')).opacity) })"
    )
    await page.evaluate("__salute.ui.hideHint()")

    # Word modal: counter, validation, submission and focus restore.
    await page.click("#btn-word")
    await page.wait_for_timeout(600)
    word_focus = await page.evaluate("document.activeElement && document.activeElement.id")
    word_contrast = await page.evaluate(
        CONTRAST_JS, [".sheet-sub", ".word-hint", ".word-count", "#word-input", ".sheet h2"]
    )
    modal_targets = await page.evaluate(
        "() => { const r = (s) => { const el = document.querySelector(s); return Math.min(el.offsetWidth, el.offsetHeight); };"
        " return { close: r('.sheet-close'), primary: r('.primary'), maxLength: document.getElementById('word-input').maxLength }; }"
    )
    count0 = await page.text_content("#word-count")
    default_hint = (await page.text_content("#word-hint")).strip()
    await page.click("#word-form button[type=submit]")
    await page.wait_for_timeout(80)
    err_empty = await page.evaluate(
        "() => ({ text: document.getElementById('word-hint').textContent,"
        " invalid: document.getElementById('word-input').getAttribute('aria-invalid'),"
        " cls: document.getElementById('word-form').classList.contains('is-error') })"
    )
    # "С НОВЫМ ГОДОМ!" is a valid phrase now (14 chars with space and "!").
    phrase_word = "С НОВЫМ ГОДОМ!"
    await page.fill("#word-input", phrase_word)
    count_phrase = await page.text_content("#word-count")
    phrase_ok = await page.evaluate(
        "() => ({ cls: document.getElementById('word-form').classList.contains('is-error'),"
        " invalid: document.getElementById('word-input').getAttribute('aria-invalid'),"
        " text: document.getElementById('word-hint').textContent.trim() })"
    )
    # A zero-width joiner is neither a letter/number nor punctuation/symbol.
    await page.evaluate(
        "() => { const el = document.getElementById('word-input');"
        " el.value = 'A' + String.fromCharCode(0x200d) + 'B';"
        " el.dispatchEvent(new Event('input', { bubbles: true })); }"
    )
    count_bad = await page.text_content("#word-count")
    await page.click("#word-form button[type=submit]")
    await page.wait_for_timeout(80)
    err_bad = await page.evaluate(
        "() => ({ text: document.getElementById('word-hint').textContent,"
        " invalid: document.getElementById('word-input').getAttribute('aria-invalid'),"
        " cls: document.getElementById('word-form').classList.contains('is-error') })"
    )
    # Symbols and punctuation are accepted, clear the error and count toward 16.
    symbol_word = "2027!?/:,."
    await page.fill("#word-input", symbol_word)
    count_ok = await page.text_content("#word-count")
    cleared = await page.evaluate(
        "() => ({ cls: document.getElementById('word-form').classList.contains('is-error'),"
        " invalid: document.getElementById('word-input').getAttribute('aria-invalid'),"
        " text: document.getElementById('word-hint').textContent.trim() })"
    )
    await page.screenshot(path=str(out_dir / "m4_word_modal.png"))
    before_word = (await page.evaluate("__salute.state()"))["cursor"]
    await page.click("#word-form button[type=submit]")
    await page.wait_for_timeout(80)
    word_closed = await page.evaluate(
        "() => ({ hidden: document.getElementById('modal-word').hidden,"
        " focus: document.activeElement && document.activeElement.id,"
        " cursor: __salute.state().cursor })"
    )

    # A pure symbol word launches via the API: punctuation becomes particles.
    before_symbols = await page.evaluate("__salute.state()")
    await page.evaluate("__salute.word('?!$/:,.'); __salute.advance(0.6);")
    after_symbols = await page.evaluate("__salute.state()")
    word_symbols_spawn = (
        after_symbols["cursor"] > before_symbols["cursor"]
        or after_symbols["spawned"] > before_symbols["spawned"]
    )

    # Help modal: aria, contrast, targets, Escape + focus restore.
    await page.click("#btn-help")
    await page.wait_for_timeout(150)
    help_open = await page.evaluate(
        "() => ({ hidden: document.getElementById('modal-help').hidden,"
        " modal: document.querySelector('#modal-help .sheet').getAttribute('aria-modal'),"
        " label: document.querySelector('#modal-help .sheet').getAttribute('aria-labelledby') })"
    )
    help_contrast = await page.evaluate(
        CONTRAST_JS, [".sheet-sub", ".help-list li", ".help-list b", ".sheet h2"]
    )
    await page.screenshot(path=str(out_dir / "m4_help_modal.png"))
    await page.keyboard.press("Escape")
    help_closed = await page.evaluate(
        "() => ({ hidden: document.getElementById('modal-help').hidden,"
        " focus: document.activeElement && document.activeElement.id })"
    )
    await ctx.close()

    # Small phone 320x568: no overflow, all 12 shells still reachable.
    s_ctx = await browser.new_context(
        viewport={"width": 320, "height": 568},
        device_scale_factor=1,
        user_agent=MOBILE_UA,
        is_mobile=True,
        has_touch=True,
    )
    s_page = await s_ctx.new_page()
    s_errors = []
    s_page.on("pageerror", lambda e: s_errors.append(str(e)))
    await s_page.goto(url)
    await wait_ready(s_page)
    await s_page.evaluate(
        "__salute.quality.frozen = true;"
        " if (__salute.ui.btnAuto.classList.contains('on')) __salute.ui.btnAuto.click();"
        "__salute.advance(0.4);"
    )
    small_hud = await s_page.evaluate(HUD_JS)
    small_reach = {}
    for stype in SHELL_ORDER:
        await s_page.click(f".chip[data-id='{stype}']")
        small_reach[stype] = await s_page.evaluate(
            """(id) => {
              const c = document.querySelector(`.chip[data-id='${id}']`);
              const sh = document.getElementById('shells');
              const cb = c.getBoundingClientRect(), sb = sh.getBoundingClientRect();
              return __salute.state().selected === id && c.classList.contains('is-active')
                && cb.left >= sb.left - 1 && cb.right <= sb.right + 1;
            }""",
            stype,
        )
    await s_page.screenshot(path=str(out_dir / "m4_small_320.png"))
    await s_ctx.close()

    # Reduced motion: loader/hint animations off, app still renders.
    rm_ctx = await browser.new_context(reduced_motion="reduce", **kw)
    rm_page = await rm_ctx.new_page()
    rm_errors = []
    rm_page.on("pageerror", lambda e: rm_errors.append(str(e)))
    await rm_page.goto(url)
    await wait_ready(rm_page)
    rm_anim = await rm_page.evaluate(MOTION_JS)
    rm_state = await rm_page.evaluate(
        "() => { const s = __salute.state(); return { lowPower: s.lowPower, auto: s.auto, frames: s.frames }; }"
    )
    await rm_page.evaluate(
        "__salute.quality.frozen = true; __salute.advance(0.4);"
        "__salute.launchSky('star', 0.0, 0.6, 3); __salute.advance(2.0);"
    )
    await shot(rm_page, out_dir, "m4_reduced_motion")
    await rm_ctx.close()

    # No-WebGL fallback.
    nw_ctx = await browser.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=1
    )
    await nw_ctx.add_init_script(NO_WEBGL_INIT)
    nw_page = await nw_ctx.new_page()
    nw_page_errors = []
    nw_console = []
    nw_page.on("pageerror", lambda e: nw_page_errors.append(str(e)))
    nw_page.on("console", lambda m: nw_console.append(f"{m.type}: {m.text}"))
    await nw_page.goto(url)
    await nw_page.wait_for_selector("#nowebgl:not([hidden])", timeout=15000)
    nw = await nw_page.evaluate(
        "() => ({ nowebgl: !document.getElementById('nowebgl').hidden,"
        " text: document.getElementById('nowebgl').textContent,"
        " hud: getComputedStyle(document.getElementById('hud')).display,"
        " loaderDone: document.getElementById('loader').classList.contains('is-done') })"
    )
    await nw_page.screenshot(path=str(out_dir / "m4_nowebgl.png"))
    await nw_ctx.close()

    anim_names = [
        loader_anim["loaderLine"]["name"],
        loader_anim["loaderSpark"]["name"],
        loader_anim["hintDot"]["name"],
    ]
    rm_names = [
        rm_anim["loaderLine"]["name"],
        rm_anim["loaderSpark"]["name"],
        rm_anim["hintDot"]["name"],
    ]
    rm_trans = [x.strip() for x in (rm_anim["loaderTransition"] or "").split(",")]
    nw_expected = [
        l for l in nw_console
        if l.startswith("error:") and "Error creating WebGL context" not in l
    ]
    word_ok = (
        word_focus == "word-input"
        and count0.strip() == "0/16"
        and count_phrase.strip() == f"{len(phrase_word)}/16"
        and not phrase_ok["cls"] and phrase_ok["invalid"] == "false"
        and phrase_ok["text"] == default_hint
        and count_bad.strip() == "3/16"
        and err_empty["cls"] and err_empty["invalid"] == "true"
        and "символ" in err_empty["text"].lower()
        and err_bad["cls"] and err_bad["invalid"] == "true"
        and "пунктуац" in err_bad["text"].lower()
        and count_ok.strip() == f"{len(symbol_word)}/16"
        and not cleared["cls"] and cleared["invalid"] == "false"
        and cleared["text"] == default_hint
        and word_closed["hidden"] and word_closed["focus"] == "btn-word"
        and word_closed["cursor"] > before_word
    )
    checks = {
        "no_page_errors": not errors,
        "loader_mark_and_anim": (
            loader_anim["markPresent"] and "САЛЮТ" in loader_anim["title"]
            and all(n and n != "none" for n in anim_names)
        ),
        "hud_layout": (
            hud["overflowX"] <= 1 and hud["chips"] == 13 and hud["actions"] == 5
            and hud["minTarget"] >= 43.5 and hud["chipAria"]
        ),
        "hud_height": hud["dockPct"] <= 20.5,
        "hud_contrast": hud["minContrast"] >= 4.5,
        "hud_tinted_active": bool(hud["activeBg"]) and hud["activeBg"] != "none" and hud["activeAria"] == "true",
        "hud_idle_dissolve": hud["idleOpacity"] <= 0.2,
        "focus_visible": (
            bool(focus["visible"]) and focus["outline"] != "none" and focus["width"] >= 2
        ),
        "all_12_shells": (
            len(reach) == 12
            and all(v["selected"] and v["active"] and v["aria"] and v["tinted"] and v["inView"] and v["label"] for v in reach.values())
            and cursor_after_chips == cursor0
        ),
        "small_320_layout": (
            not s_errors and small_hud["overflowX"] <= 1 and small_hud["dockPct"] <= 20.5
            and small_hud["minTarget"] >= 43.5 and small_hud["chips"] == 13
            and len(small_reach) == 12 and all(small_reach.values())
        ),
        "hint_once": hint_before and after_launch["hidden"] and after_launch["cursor"] > cursor0,
        "word_modal": word_ok and modal_targets["close"] >= 43.5 and modal_targets["primary"] >= 43.5 and modal_targets["maxLength"] == 16,
        "word_symbols_spawn": word_symbols_spawn,
        "word_modal_contrast": word_contrast["min"] >= 4.5,
        "help_modal": (
            not help_open["hidden"] and help_open["modal"] == "true"
            and bool(help_open["label"]) and help_closed["hidden"] and help_closed["focus"] == "btn-help"
            and help_contrast["min"] >= 4.5
        ),
        "reduced_motion": (
            not rm_errors and all(n == "none" for n in rm_names)
            and all(d.strip() in ("0s", "") for d in rm_trans)
            and rm_state["lowPower"] and rm_state["auto"] is False
            and rm_anim["markPresent"]
        ),
        "no_webgl_fallback": (
            nw["nowebgl"] and "WebGL" in nw["text"] and nw["hud"] == "none"
            and nw["loaderDone"] and not nw_page_errors and not nw_expected
        ),
    }
    return {
        "loader": loader_anim,
        "hud": hud,
        "focus": focus,
        "chipsReach": reach,
        "word": {
            "count0": count0, "countPhrase": count_phrase, "countBad": count_bad, "countOk": count_ok,
            "defaultHint": default_hint, "phrase": phrase_ok,
            "errEmpty": err_empty, "errBad": err_bad, "cleared": cleared,
            "closed": word_closed, "contrast": word_contrast, "targets": modal_targets,
            "symbols": {
                "before": {"cursor": before_symbols["cursor"], "spawned": before_symbols["spawned"]},
                "after": {"cursor": after_symbols["cursor"], "spawned": after_symbols["spawned"]},
                "spawned": word_symbols_spawn,
            },
        },
        "help": {"open": help_open, "closed": help_closed, "contrast": help_contrast},
        "small320": {"hud": small_hud, "reach": small_reach, "errors": s_errors},
        "reducedMotion": {"anim": rm_anim, "state": rm_state, "errors": rm_errors},
        "noWebgl": {"state": nw, "pageErrors": nw_page_errors, "console": nw_console},
        "errors": errors,
        "checks": checks,
        "ok": all(checks.values()),
    }


async def determinism_check(browser, url, out_dir):
    """Stage 9: setSeed + fixed time/camera give repeatable screenshots."""
    async def run(seed, name):
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844},
            device_scale_factor=1,
            user_agent=MOBILE_UA,
            is_mobile=True,
            has_touch=True,
        )
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(url)
        await wait_ready(page)
        await page.evaluate(
            f"""() => {{
              const s = window.__salute;
              s.quality.scale = 1;
              s.quality.frozen = true;
              s.setSeed({seed});
              s.setTime(0);
              s.ui.btnAuto.click();
              s.ui.hideHint();
              s.ui.setSelected('heart');
              s.launchSky('peony', -0.45, 0.5, 0);
              s.launchSky('heart', 0.35, 0.55, 2);
              s.advance(2.3);
            }}"""
        )
        t_before = (await page.evaluate("__salute.state()"))["time"]
        await page.wait_for_timeout(300)
        st = await page.evaluate("__salute.state()")
        await shot(page, out_dir, name)
        await ctx.close()
        png = (out_dir / f"{name}.png").read_bytes()
        return {
            "png": png,
            "url": "data:image/png;base64," + base64.b64encode(png).decode("ascii"),
            "time": st["time"],
            "timeFrozen": st["time"] == t_before and st.get("deterministic") is True,
            "errors": errs,
        }

    a = await run(1234, "m4_determinism_a")
    b = await run(1234, "m4_determinism_b")
    c = await run(9999, "m4_determinism_c")
    # Pixel diff is done in a throwaway page (canvas decoding needs a browser).
    ctx = await browser.new_context(viewport={"width": 390, "height": 844})
    page = await ctx.new_page()
    await page.goto(url)
    await wait_ready(page)
    same = await page.evaluate(IMAGE_DIFF_JS, {"aUrl": a["url"], "bUrl": b["url"]})
    diff = await page.evaluate(IMAGE_DIFF_JS, {"aUrl": a["url"], "bUrl": c["url"]})
    await ctx.close()

    checks = {
        "determinism_errors": not (a["errors"] or b["errors"] or c["errors"]),
        "determinism_time_frozen": a["timeFrozen"] and b["timeFrozen"],
        "determinism_same_seed": same["changedPct"] <= 0.2 and same["meanDiff"] <= 0.5,
        "determinism_diff_seed": diff["changedPct"] >= 2.0 or diff["meanDiff"] >= 0.5,
    }
    return {
        "timeA": a["time"], "timeFrozen": a["timeFrozen"],
        "sameSeed": same, "diffSeed": diff,
        "errors": a["errors"] + b["errors"] + c["errors"],
        "checks": checks,
        "ok": all(checks.values()),
    }


STRESS_JS = """
() => {
  const s = window.__salute;
  s.quality.frozen = true;
  const mem = () => ({
    geometries: s.renderer.info.memory.geometries,
    textures: s.renderer.info.memory.textures,
    programs: s.renderer.info.programs ? s.renderer.info.programs.length : 0,
    cursor: s.particles.cursor,
  });
  const before = mem();
  // 5 minutes of auto show (auto is on by default in the test context).
  if (!s.ui.btnAuto.classList.contains('on')) s.ui.btnAuto.click();
  for (let i = 0; i < 150; i++) s.advance(2);
  const autoOn = s.ui.btnAuto.classList.contains('on');
  if (autoOn) s.ui.btnAuto.click();
  const mid = mem();
  const finaleEnd = [];
  for (let k = 0; k < 3; k++) {
    s.finale();
    for (let i = 0; i < 48; i++) s.advance(0.5);
    finaleEnd.push(s.state().finale);
  }
  const after = mem();
  return {
    before, mid, after, finaleEnd,
    auto: s.state().auto,
    disposed: s.disposed,
    capacity: s.particles.capacity,
    frames: s.state().frames,
  };
}
"""


async def stress_check(browser, url, out_dir):
    """Stage 9: 5 min of auto show + 3 finales without leaks or errors."""
    ctx = await browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=1,
        user_agent=MOBILE_UA,
        is_mobile=True,
        has_touch=True,
    )
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    await page.goto(url)
    await wait_ready(page)
    res = await page.evaluate(STRESS_JS)
    await shot(page, out_dir, "m4_after_stress")
    await ctx.close()
    before, after = res["before"], res["after"]
    checks = {
        "stress_no_errors": not errors,
        "stress_finales_finished": all(x is False for x in res["finaleEnd"]),
        "stress_textures_stable": after["textures"] <= before["textures"] + 1,
        "stress_geometries_stable": after["geometries"] <= before["geometries"] + 1,
        "stress_programs_stable": after["programs"] <= before["programs"] + 1,
        "stress_alive": res["disposed"] is False and res["after"]["cursor"] >= 0,
    }
    return {"metrics": res, "errors": errors, "checks": checks, "ok": all(checks.values())}


async def main():
    parser = argparse.ArgumentParser(description="Визуальный QA-прогон «Салютницы»")
    parser.add_argument("--url", help="URL приложения; если не задан, поднимается локальный сервер")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="папка для скриншотов и metrics.json")
    parser.add_argument("--cases", help="через запятую: desktop,desktop_fhd,mobile,tablet,landscape")
    parser.add_argument("--no-gallery", action="store_true", help="не снимать галерею 12 залпов и «2027»")
    parser.add_argument("--gallery-only", action="store_true", help="только галерея 12 залпов и «2027»")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    httpd = None
    url = args.url
    if not url:
        httpd, url = serve_root()

    selected = set(args.cases.split(",")) if args.cases else None
    cases = [] if args.gallery_only else [c for c in CASES if selected is None or c[0] in selected]

    from playwright.async_api import async_playwright

    results = {"url": url, "cases": [], "interaction": None, "gallery": []}
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=CHROMIUM_ARGS)
        for label, vw, vh, dsf, mobile in cases:
            res = await run_case(browser, url, out_dir, label, vw, vh, dsf, mobile)
            results["cases"].append(res)
            c = res["shots"]
            print(
                f"{label:12s} ok={res['ok']} fov={res['layout']['fov']} "
                f"pr={res['layout']['pixelRatio']} "
                f"idle={c['idle']['meanLum']} bursts={c['bursts']['meanLum']} "
                f"clip={c['bursts']['clipPct']}% chroma={c['bursts']['meanChroma']} "
                f"calls={res['render']['calls']} tris={res['render']['triangles']} "
                f"peak={res['finale_peak_active']} sky={c['idle']['sky']} "
                f"m3={res['m3']} checks={res['checks']}"
            )
        results["gallery"] = []
        if args.gallery_only or not args.no_gallery:
            for label, vw, vh, dsf, mobile in [
                ("desktop", 1280, 800, 1, False),
                ("mobile", 390, 844, 2, True),
            ]:
                g = await gallery_case(browser, url, out_dir, label, vw, vh, dsf, mobile)
                results["gallery"].append(g)
                w = g["word2027"]
                print(
                    f"gallery {label:8s} ok={g['ok']} word2027 idle/lum={w['meanLum']} "
                    f"clip={w['clipPct']}% shells={ {k: v['active'] for k, v in g['shells'].items()} }"
                )
                print(f"gallery {label:8s} checks={g['checks']}")
        if not args.gallery_only:
            results["interaction"] = await interaction_check(browser, url)
            print("interaction ok=", results["interaction"]["ok"], results["interaction"]["checks"])
            results["m4_ui"] = await m4_ui_check(browser, url, out_dir)
            print("m4_ui ok=", results["m4_ui"]["ok"], results["m4_ui"]["checks"])
            results["determinism"] = await determinism_check(browser, url, out_dir)
            print("determinism ok=", results["determinism"]["ok"], results["determinism"]["checks"],
                  results["determinism"]["sameSeed"], results["determinism"]["diffSeed"])
            results["stress"] = await stress_check(browser, url, out_dir)
            print("stress ok=", results["stress"]["ok"], results["stress"]["checks"])
        await browser.close()

    if httpd:
        httpd.shutdown()
    ok = (
        all(r["ok"] for r in results["cases"])
        and (results["interaction"] is None or results["interaction"]["ok"])
        and all(g["ok"] for g in results["gallery"])
        and all(
            results.get(k) is None or results[k]["ok"]
            for k in ("m4_ui", "determinism", "stress")
        )
    )
    results["ok"] = ok
    (out_dir / "metrics.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("screenshots:", out_dir)
    print("PASS" if ok else "FAIL")
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    asyncio.run(main())
