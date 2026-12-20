// Lantern Coast Courier — shared constants and the dusk-archipelago palette.
// Everything in the game draws from this one palette so sky, sea, terrain,
// aircraft and instruments read as a single illustrated world.

export const WORLD = {
  seaLevel: 0,
  ceiling: 2600,          // soft ceiling in metres; the air thins and thrust fades
  terrainStep: 46,        // metres between heightfield vertices near the camera
  terrainCells: 56,       // grid is terrainCells x terrainCells cells
  fogNear: 900,
  fogFar: 3400,
};

export const PLANE = {
  stallSpeed: 24,         // m/s, clean
  stallSpeedFlaps: 19,    // m/s, full flap
  maxSpeed: 92,           // m/s in level flight at full throttle
  cruiseSpeed: 58,
  tankLitres: 140,
  burnAtFull: 0.55,       // litres per second at full throttle
  gearSpeedLimit: 62,     // above this the gear complains and drags hard
  flapSpeedLimit: 48,
};

export const PALETTE = {
  ink: '#14202e',
  paper: '#f4ead8',
  cream: '#ffe9c4',
  amber: '#ffb454',
  ember: '#ff7a4d',
  teal: '#2e7f86',
  deepSea: '#1d4e5e',
  sea: '#2a6b7a',
  seaLight: '#3f8b94',
  sand: '#e3c493',
  grass: '#7fae62',
  grassDark: '#5d8a4e',
  forest: '#3f6a45',
  rock: '#7a6a5e',
  rockDark: '#5b4f45',
  snow: '#f2ede2',
  fuselage: '#eed9b4',
  fuselageShade: '#d9c49c',
  stripe: '#c8502e',
  wing: '#e0c491',
  glass: '#9fd4dd',
  panel: '#1b2733',
  panelEdge: '#0e161f',
  gaugeFace: '#101c26',
  gaugeInk: '#ffe9c4',
  hud: '#b8f0d8',
  hudWarn: '#ffb454',
  hudBad: '#ff7a6b',
  ringNext: '#ffd166',
  ringTodo: '#7fd4c1',
  ringDone: '#5a7a72',
};

// Time-of-day presets. A sortie picks one; the renderer lerps nothing —
// each preset is a complete lighting mood (sky stops, sun, fog, ambient).
export const SKIES = {
  dawn: {
    name: 'Dawn',
    skyTop: '#3a5a8c', skyMid: '#c97e6a', skyLow: '#f7c489',
    sun: '#ffd9a0', sunAzimuth: 95, sunElevation: 9,
    fog: '#e8b48c', ambient: 0.96, seaTint: '#38697a', stars: 0,
    lampGlow: 0.7,
  },
  morning: {
    name: 'Morning',
    skyTop: '#4a90c4', skyMid: '#8fc3dd', skyLow: '#e8f0e2',
    sun: '#fff3d0', sunAzimuth: 130, sunElevation: 34,
    fog: '#cfe0dc', ambient: 1.0, seaTint: '#2f7285', stars: 0,
    lampGlow: 0.25,
  },
  noon: {
    name: 'Midday',
    skyTop: '#3d84c6', skyMid: '#7fb8dd', skyLow: '#dff0ea',
    sun: '#ffffff', sunAzimuth: 180, sunElevation: 58,
    fog: '#d4e6e2', ambient: 1.05, seaTint: '#2b7a8c', stars: 0,
    lampGlow: 0.15,
  },
  dusk: {
    name: 'Dusk',
    skyTop: '#2c3a66', skyMid: '#9a5a72', skyLow: '#f49a5c',
    sun: '#ffb37a', sunAzimuth: 262, sunElevation: 5,
    fog: '#c98a72', ambient: 0.84, seaTint: '#2a5568', stars: 0.35,
    lampGlow: 1.0,
  },
  night: {
    name: 'Night',
    skyTop: '#0a1428', skyMid: '#16263f', skyLow: '#2c4356',
    sun: '#dfe9f5', sunAzimuth: 40, sunElevation: 42, // the moon
    fog: '#1c2f42', ambient: 0.5, seaTint: '#16323f', stars: 1,
    lampGlow: 1.0,
  },
  storm: {
    name: 'Storm front',
    skyTop: '#33404f', skyMid: '#5a6a72', skyLow: '#93a094',
    sun: '#cfd8ce', sunAzimuth: 210, sunElevation: 26,
    fog: '#7d8b84', ambient: 0.68, seaTint: '#2c4f57', stars: 0,
    lampGlow: 0.8,
  },
};

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const deg = (rad) => (rad * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;

// Shortest signed difference between two headings, in radians.
export function angleDelta(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Hex colour helpers for flat shading and fog blending.
const rgbCache = new Map();
export function hexRgb(hex) {
  let c = rgbCache.get(hex);
  if (!c) {
    c = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    rgbCache.set(hex, c);
  }
  return c;
}
export function shade(hex, factor) {
  const [r, g, b] = hexRgb(hex);
  return `rgb(${clamp(r * factor, 0, 255) | 0},${clamp(g * factor, 0, 255) | 0},${clamp(b * factor, 0, 255) | 0})`;
}
export function mixHex(a, b, t) {
  const ca = hexRgb(a), cb = hexRgb(b);
  return `rgb(${lerp(ca[0], cb[0], t) | 0},${lerp(ca[1], cb[1], t) | 0},${lerp(ca[2], cb[2], t) | 0})`;
}
