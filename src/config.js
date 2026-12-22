// Global tunables and device tiering.

const ua = navigator.userAgent || '';

export const IS_MOBILE =
  /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
  (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches);

export const LOW_POWER =
  IS_MOBILE ||
  (navigator.hardwareConcurrency || 8) <= 4 ||
  (navigator.deviceMemory || 8) <= 3;

export const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const DPR_CAP = LOW_POWER ? 1.25 : 1.5;

// Instances in the fireworks ring buffer. Peak live count is ~5-8k including
// the finale, so 20k (11k on low-power) leaves several seconds of headroom.
export const PARTICLE_CAPACITY = LOW_POWER ? 11000 : 20000;

// Dynamic lights fed to the scene and to custom shaders.
export const LIGHT_COUNT = LOW_POWER ? 3 : 4;

// Particle-count multiplier for every shell.
export const BURST_SCALE = LOW_POWER ? 0.72 : 1.0;

export const SNOW_COUNT = LOW_POWER ? 2600 : 5200;

export const CITY_SEED = 20261225;

export const PALETTES = [
  { name: 'Золото', colors: ['#ffd27a', '#ff9d3d', '#fff3c4'] },
  { name: 'Лёд', colors: ['#8fe6ff', '#5aa8ff', '#e8fbff'] },
  { name: 'Малина', colors: ['#ff6f9c', '#ff3d6e', '#ffd1dc'] },
  { name: 'Изумруд', colors: ['#7dffb2', '#2fe08a', '#e0fff0'] },
  { name: 'Сияние', colors: ['#7dffd4', '#6fa8ff', '#c9a7ff'] },
  { name: 'Пурпур', colors: ['#c08bff', '#ff7ae0', '#f0e0ff'] },
];
