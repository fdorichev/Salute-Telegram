// Rasterise user text to a point cloud that the GPU turns into sparks.
import { LOW_POWER } from '../config.js';
import { rand } from '../rng.js';

const FONT_SIZE = 160;
const FONT_FAMILY = '"Arial Black", "Inter Black", "Inter", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif';
const FONT = `900 ${FONT_SIZE}px ${FONT_FAMILY}`;
const TRACKING = 10;
const LINE_HEIGHT = FONT_SIZE * 1.08;
const PAD = 40;
const ALPHA_CUTOFF = 120;
const MAX_CHARS = 16;

function sampleArray(arr, k, out, edge) {
  const n = arr.length;
  if (!n || k <= 0) return;
  const take = Math.min(k, n);
  const step = n / take;
  for (let i = 0; i < take; i++) {
    const idx = Math.min(n - 1, Math.floor((i + rand()) * step));
    const p = arr[idx];
    out.push({ x: p[0], y: p[1], edge });
  }
}

export function sampleText(rawText, opt = {}) {
  const rawLines = String(rawText)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 2);
  let budget = MAX_CHARS;
  const lines = [];
  for (const line of rawLines) {
    if (budget <= 0) break;
    const clipped = line.toUpperCase().slice(0, budget);
    budget -= clipped.length;
    lines.push(clipped);
  }
  if (!lines.length) return { points: [], width: 0, height: 0 };

  const maxWidth = opt.maxWidth || 46;
  const maxHeight = opt.maxHeight || 8.5;
  const maxPoints = opt.maxPoints || (LOW_POWER ? 1000 : 1700);

  const probe = document.createElement('canvas').getContext('2d');
  probe.font = FONT;
  const lineWidths = [];
  const glyphWidths = [];
  let totalW = 0;
  for (const line of lines) {
    const widths = [];
    let w = 0;
    for (let i = 0; i < line.length; i++) {
      const cw = probe.measureText(line[i]).width;
      widths.push(cw);
      w += cw;
    }
    w += TRACKING * Math.max(0, line.length - 1);
    lineWidths.push(w);
    glyphWidths.push(widths);
    if (w > totalW) totalW = w;
  }

  const blockH = LINE_HEIGHT * lines.length;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(4096, Math.ceil(totalW) + PAD * 2);
  canvas.height = Math.ceil(blockH) + PAD * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';

  const blockTop = PAD;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const widths = glyphWidths[li];
    let cursor = (canvas.width - lineWidths[li]) / 2;
    const cy = blockTop + LINE_HEIGHT * (li + 0.5) + 6;
    for (let i = 0; i < line.length; i++) {
      if (line[i] !== ' ') {
        ctx.fillText(line[i], cursor, cy);
        ctx.strokeText(line[i], cursor, cy);
      }
      cursor += widths[i] + TRACKING;
    }
  }

  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    mask[i] = img[i * 4 + 3] > ALPHA_CUTOFF ? 1 : 0;
  }

  const edgePixels = [];
  const fillPixels = [];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      const left = x === 0 || !mask[row + x - 1];
      const right = x === w - 1 || !mask[row + x + 1];
      const up = y === 0 || !mask[row - w + x];
      const down = y === h - 1 || !mask[row + w + x];
      if (left || right || up || down) edgePixels.push([x, y]);
      else fillPixels.push([x, y]);
    }
  }

  const chosen = [];
  const edgeTarget = Math.floor(maxPoints * 0.36);
  sampleArray(edgePixels, edgeTarget, chosen, true);
  sampleArray(fillPixels, maxPoints - chosen.length, chosen, false);
  if (chosen.length < maxPoints) {
    sampleArray(edgePixels, maxPoints - chosen.length, chosen, true);
  }
  if (!chosen.length) return { points: [], width: 0, height: 0 };

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of chosen) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min(maxWidth / bw, maxHeight / bh);
  const cx = (minX + maxX) / 2;
  const cyPx = (minY + maxY) / 2;
  const jitter = 0.11;

  const points = chosen.map((p) => ({
    x: (p.x - cx) * scale + (rand() - 0.5) * jitter,
    y: -(p.y - cyPx) * scale + (rand() - 0.5) * jitter,
    edge: p.edge,
  }));

  return { points, width: bw * scale, height: bh * scale, lines: lines.length };
}
