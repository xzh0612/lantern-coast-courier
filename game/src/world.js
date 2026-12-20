// The Lantern Coast: a hand-placed archipelago of nine islands, five
// airfields, two lighthouse rocks and a scatter of harbour towns.
// Terrain height is a pure function of (x, z) — island gaussians shaped by
// fractal noise, flattened around each runway — so physics, rendering and
// the minimap all agree without storing a heightmap.

import { clamp, lerp, smoothstep } from './config.js';
import { fbm, hash2, mulberry32 } from './random.js';

// North is -z, east is +x. Distances in metres. The whole chart spans
// roughly 14 km; a cruise crossing takes about three minutes.
export const ISLANDS = [
  { name: 'Homeport Isle', x: 0, z: 0, radius: 1500, peak: 210, seed: 11 },
  { name: 'Kite Island', x: 2600, z: -1900, radius: 1050, peak: 300, seed: 23 },
  { name: 'Saltmarsh', x: -2400, z: -1500, radius: 900, peak: 90, seed: 37 },
  { name: 'The Anvil', x: 900, z: -4200, radius: 1300, peak: 520, seed: 41 },
  { name: 'Gullroost', x: -3300, z: 1400, radius: 820, peak: 170, seed: 53 },
  { name: 'Lantern Rock', x: 1900, z: 2300, radius: 520, peak: 150, seed: 67 },
  { name: 'Far Skerries', x: 4300, z: 600, radius: 980, peak: 240, seed: 71 },
  { name: 'Mistral Isle', x: -1200, z: -5600, radius: 1150, peak: 380, seed: 83 },
  { name: 'Southmere', x: -600, z: 4200, radius: 1250, peak: 190, seed: 97 },
];

// Airfields: centre, runway heading (degrees, direction of travel on the
// numbered end), length, and the elevation the terrain is graded to.
export const AIRFIELDS = [
  { id: 'home', name: 'Homeport Field', code: 'LCH', x: -180, z: 420, heading: 18, length: 640, width: 34, elev: 26 },
  { id: 'kite', name: 'Kite Strip', code: 'KIT', x: 2480, z: -1760, heading: 112, length: 520, width: 30, elev: 64 },
  { id: 'salt', name: 'Saltmarsh Flats', code: 'SAL', x: -2350, z: -1380, heading: 74, length: 700, width: 36, elev: 14 },
  { id: 'anvil', name: 'Anvil Shelf', code: 'ANV', x: 760, z: -3980, heading: 342, length: 480, width: 28, elev: 238 },
  { id: 'south', name: 'Southmere Field', code: 'SMR', x: -520, z: 3980, heading: 196, length: 600, width: 32, elev: 34 },
];

export const LIGHTHOUSES = [
  { name: 'Lantern Rock Light', x: 1900, z: 2300, height: 46 },
  { name: 'Gullroost Light', x: -3560, z: 1180, height: 38 },
  { name: 'North Skerries Light', x: 4520, z: 180, height: 42 },
];

export function islandHeight(island, x, z) {
  const dx = x - island.x, dz = z - island.z;
  const d = Math.hypot(dx, dz) / island.radius;
  if (d > 1.6) return -60;
  // Ridged profile: a smooth dome cut by noise so coasts look bitten.
  const dome = Math.max(0, 1 - d * d);
  const bite = fbm(x, z, 620, island.seed) * 0.85 + fbm(x, z, 210, island.seed + 3) * 0.3;
  const shaped = Math.pow(dome, 1.35) * (0.45 + bite);
  return shaped * island.peak - 26 * smoothstep(0.85, 1.6, d);
}

function rawTerrainHeight(x, z) {
  let h = -46; // seabed
  for (const island of ISLANDS) {
    const ih = islandHeight(island, x, z);
    if (ih > h) h = ih;
  }
  return h;
}

// Distance from a point to an airfield's runway rectangle, and the
// along/across coordinates in runway space.
export function runwayFrame(field, x, z) {
  const hdg = (field.heading * Math.PI) / 180;
  const fx = Math.sin(hdg), fz = -Math.cos(hdg);   // along-runway unit vector
  const rx = Math.cos(hdg), rz = Math.sin(hdg);    // right-of-runway unit vector
  const dx = x - field.x, dz = z - field.z;
  const along = dx * fx + dz * fz;
  const across = dx * rx + dz * rz;
  const overAlong = Math.max(0, Math.abs(along) - field.length / 2);
  const overAcross = Math.max(0, Math.abs(across) - field.width / 2);
  return { along, across, outside: Math.hypot(overAlong, overAcross), fx, fz, rx, rz };
}

// Memoised: the renderer asks for the same grid vertices every frame, and
// the height function is the most expensive thing in the game.
const heightCache = new Map();
export function terrainHeight(x, z) {
  const key = `${Math.round(x * 2)}|${Math.round(z * 2)}`;
  const cached = heightCache.get(key);
  if (cached !== undefined) return cached;
  const h = computeTerrainHeight(x, z);
  if (heightCache.size > 40000) heightCache.clear();
  heightCache.set(key, h);
  return h;
}

function computeTerrainHeight(x, z) {
  let h = rawTerrainHeight(x, z);
  for (const field of AIRFIELDS) {
    const dx = x - field.x, dz = z - field.z;
    if (dx * dx + dz * dz > 900 * 900) continue;
    const frame = runwayFrame(field, x, z);
    // Grade a flat apron around the strip, feathering back to the island.
    const t = smoothstep(260, 40, frame.outside);
    if (t > 0) h = lerp(h, field.elev, t);
    // Carve an approach corridor along the extended centreline so final
    // approach is a glidepath, not a cliff — rising gently away from the
    // threshold, feathered sideways into the island.
    if (frame.along < 200 && frame.along > -1700 && Math.abs(frame.across) < 300) {
      const corridorY = field.elev + Math.max(0, (-frame.along - 320)) * 0.045;
      const side = smoothstep(300, 70, Math.abs(frame.across));
      const alongT = smoothstep(-1700, -1150, frame.along);
      const blend = side * alongT;
      if (blend > 0 && h > corridorY) h = lerp(h, corridorY, blend);
    }
  }
  return h;
}

// Surface colour for a terrain cell, by height and slope. Returns a palette
// key; the renderer shades and fogs it.
export function terrainBand(height, slope) {
  if (height < 2.5) return 'sand';
  if (slope > 0.85) return height > 300 ? 'snow' : 'rockDark';
  if (height > 340) return 'snow';
  if (height > 230) return 'rock';
  if (height > 130) return 'forest';
  if (height > 55) return 'grassDark';
  return 'grass';
}

// Harbour towns: clusters of houses near each airfield and a few anchorages.
// Positions are generated once, deterministically, and kept off runways.
export const TOWNS = (() => {
  const towns = [];
  const anchors = [
    { x: 240, z: 700, name: 'Homeport' },
    { x: 2760, z: -1560, name: 'Kite Town' },
    { x: -2080, z: -1180, name: 'Saltmarsh Village' },
    { x: -300, z: 4380, name: 'Southmere' },
    { x: -3180, z: 1620, name: 'Gullroost' },
    { x: 4180, z: 880, name: 'Skerries' },
    { x: 1120, z: -3720, name: 'Anvil Camp' },
  ];
  for (const anchor of anchors) {
    const rng = mulberry32(Math.floor(anchor.x * 3 + anchor.z * 7) & 0xffff);
    const houses = [];
    for (let i = 0; i < 46; i++) {
      const a = rng() * Math.PI * 2;
      const r = 40 + Math.pow(rng(), 1.6) * 340;
      const x = anchor.x + Math.cos(a) * r;
      const z = anchor.z + Math.sin(a) * r;
      const h = terrainHeight(x, z);
      if (h < 4 || h > 150) continue;
      let onRunway = false;
      for (const f of AIRFIELDS) {
        const frame = runwayFrame(f, x, z);
        if (frame.outside < 80) onRunway = true;
        if (frame.along < 250 && frame.along > -1500 && Math.abs(frame.across) < 170) onRunway = true;
      }
      if (onRunway) continue;
      houses.push({
        x, z, y: h,
        w: 14 + rng() * 16, d: 12 + rng() * 14, hgt: 9 + rng() * 14,
        rot: rng() * Math.PI,
        tone: rng(),
        lit: rng() > 0.35,
      });
    }
    towns.push({ ...anchor, houses });
  }
  return towns;
})();

// Trees are not stored: the renderer asks, per grid cell, whether a tree
// stands there. Hashing keeps it deterministic and free.
export function treeAt(cellX, cellZ) {
  const r = hash2(cellX, cellZ, 501);
  if (r > 0.42) return null;
  const x = cellX * 90 + hash2(cellX, cellZ, 502) * 70;
  const z = cellZ * 90 + hash2(cellX, cellZ, 503) * 70;
  const h = terrainHeight(x, z);
  if (h < 6 || h > 240) return null;
  for (const f of AIRFIELDS) {
    const dx = x - f.x, dz = z - f.z;
    if (dx * dx + dz * dz < 420 * 420 && runwayFrame(f, x, z).outside < 90) return null;
  }
  return { x, z, y: h, size: 13 + hash2(cellX, cellZ, 504) * 15, tone: hash2(cellX, cellZ, 505) };
}

// Moored boats bobbing in the harbours; purely scenic, but they sell scale.
export const BOATS = (() => {
  const rng = mulberry32(20261219);
  const boats = [];
  const harbours = [[520, 980], [3050, -1250], [-1850, -950], [150, 4700], [-2900, 1950], [4550, 1150]];
  for (const [hx, hz] of harbours) {
    for (let i = 0; i < 7; i++) {
      const x = hx + (rng() - 0.5) * 520;
      const z = hz + (rng() - 0.5) * 520;
      if (terrainHeight(x, z) > -4) continue;
      boats.push({ x, z, rot: rng() * Math.PI * 2, tone: rng(), phase: rng() * 9 });
    }
  }
  return boats;
})();

export function airfieldById(id) {
  return AIRFIELDS.find((f) => f.id === id) ?? AIRFIELDS[0];
}

// Is (x, z) over a runway surface? Used by landing grading.
export function runwayAt(x, z) {
  for (const field of AIRFIELDS) {
    const frame = runwayFrame(field, x, z);
    if (frame.outside === 0) return { field, ...frame };
  }
  return null;
}

export { clamp };
