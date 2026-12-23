// Shared RNG for fireworks, text and auto mode. Production starts from a
// random seed; tests call setSeed(n) to make every burst reproducible.
let state = ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0) || 1;
let seedValue = null;

export function rand() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function setSeed(n) {
  const v = (Number(n) >>> 0) || 1;
  seedValue = v;
  state = v;
  return v;
}

export function currentSeed() {
  return seedValue;
}
