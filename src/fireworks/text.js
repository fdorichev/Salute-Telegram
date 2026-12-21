// Rasterise user text to a point cloud that the GPU turns into sparks.

const FONT = '900 160px "Arial Black", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';

export function sampleText(rawText, opt = {}) {
  const text = rawText
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 16);
  if (!text) return { points: [], width: 0, height: 0 };

  const maxWidth = opt.maxWidth || 46;
  const maxHeight = opt.maxHeight || 8.5;

  const pad = 40;
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = FONT;
  const textW = Math.ceil(probe.measureText(text).width);
  const textH = 200;

  const canvas = document.createElement('canvas');
  canvas.width = Math.min(4096, textW + pad * 2);
  canvas.height = textH + pad * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 6);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const step = canvas.width > 1500 ? 3 : 2;
  const raw = [];

  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      const a = img[(y * canvas.width + x) * 4 + 3];
      if (a > 140) raw.push([x, y]);
    }
  }

  const limit = 1300;
  const stride = Math.max(1, Math.ceil(raw.length / limit));
  const chosen = [];
  for (let i = 0; i < raw.length; i += stride) chosen.push(raw[i]);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of chosen) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min(maxWidth / bw, maxHeight / bh);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const points = chosen.map(([x, y]) => ({
    x: (x - cx) * scale,
    y: -(y - cy) * scale,
  }));

  return { points, width: bw * scale, height: bh * scale };
}
