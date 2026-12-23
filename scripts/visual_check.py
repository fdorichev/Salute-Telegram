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
    render = await page.evaluate(RENDER_JS)
    render["frame"] = await page.evaluate("__salute.frameStats()")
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
        "draw_calls_budget": avg_calls <= 40.0,
    }
    await ctx.close()
    return {
        "label": label,
        "viewport": [vw, vh],
        "layout": layout,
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

    results = {"url": url, "cases": [], "interaction": None}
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
        await browser.close()

    if httpd:
        httpd.shutdown()
    ok = (
        all(r["ok"] for r in results["cases"])
        and (results["interaction"] is None or results["interaction"]["ok"])
        and all(g["ok"] for g in results["gallery"])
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
