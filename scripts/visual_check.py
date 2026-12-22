#!/usr/bin/env python3
"""Базовый визуальный QA-прогон «Салютницы» (M1).

Playwright не входит в npm-зависимости проекта. Если он уже есть в окружении
(например, в отдельном venv), скрипт можно запустить так:

    ~/.local/share/scrapling/venv/bin/python scripts/visual_check.py

По умолчанию скрипт сам поднимает локальный HTTP-сервер на корень репозитория,
обходит матрицу экранов и состояний (покой, три залпа, слово, финал), сохраняет
скриншоты и metrics.json в .cache/visual_check/ и печатает сводку проверок.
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
  return {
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


async def shot(page, out_dir, name):
    # Wait for two rendered frames so the screenshot reflects the new state.
    await page.evaluate(
        "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    )
    png = await page.screenshot()
    (out_dir / f"{name}.png").write_bytes(png)
    data_url = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    return await page.evaluate(STATS_JS, data_url)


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

    shots = {}
    shots["idle"] = await shot(page, out_dir, f"{label}_01_idle")
    await page.evaluate("__salute.ui.hideHint()")

    await page.evaluate(
        "__salute.launchSky('peony', -0.55, 0.48);"
        "__salute.launchSky('heart', 0.55, 0.5);"
        "__salute.launchSky('snowflake', 0.0, 0.84);"
        "__salute.advance(2.35);"
    )
    shots["bursts"] = await shot(page, out_dir, f"{label}_02_bursts")

    await page.evaluate("__salute.word('С НОВЫМ ГОДОМ'); __salute.advance(2.0);")
    shots["word"] = await shot(page, out_dir, f"{label}_03_word")

    await page.evaluate("__salute.finale()")
    # Step in small increments so timed finale events fire in order.
    steps = [("finale_5s", 56), ("finale_10s", 50), ("finale_16s", 65), ("after_finale", 60)]
    for name, count in steps:
        await page.evaluate(f"for (let i = 0; i < {count}; i++) __salute.advance(0.1);")
        if name != "after_finale":
            shots[name] = await shot(page, out_dir, f"{label}_{name}")

    final = await page.evaluate("__salute.state()")
    errors = [l for l in logs if l.startswith("PAGEERROR") or l.startswith("error:")]
    clip_limit = 5.0 if layout["lowPower"] else 3.0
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
    }
    await ctx.close()
    return {
        "label": label,
        "viewport": [vw, vh],
        "layout": layout,
        "render": render,
        "shots": shots,
        "finale_cursor": final["cursor"],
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
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    httpd = None
    url = args.url
    if not url:
        httpd, url = serve_root()

    selected = set(args.cases.split(",")) if args.cases else None
    cases = [c for c in CASES if selected is None or c[0] in selected]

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
                f"checks={res['checks']}"
            )
        results["interaction"] = await interaction_check(browser, url)
        print("interaction ok=", results["interaction"]["ok"], results["interaction"]["checks"])
        await browser.close()

    if httpd:
        httpd.shutdown()
    ok = all(r["ok"] for r in results["cases"]) and results["interaction"]["ok"]
    results["ok"] = ok
    (out_dir / "metrics.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("screenshots:", out_dir)
    print("PASS" if ok else "FAIL")
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    asyncio.run(main())
