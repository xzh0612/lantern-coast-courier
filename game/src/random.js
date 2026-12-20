// Deterministic randomness: the archipelago is the same for every pilot,
// every run, with no assets and no network. A tiny mulberry32 PRNG plus
// value-noise helpers built on an integer hash of world coordinates.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash a pair of integers to [0, 1). Stable across sessions and platforms.
export function hash2(x, z, salt = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(salt | 0, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth value noise at world scale `scale` (metres per lattice cell).
export function valueNoise(x, z, scale, salt = 0) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, salt), b = hash2(ix + 1, iz, salt);
  const c = hash2(ix, iz + 1, salt), d = hash2(ix + 1, iz + 1, salt);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

// Fractal noise, 3 octaves, output roughly [0, 1).
export function fbm(x, z, scale, salt = 0) {
  return (
    valueNoise(x, z, scale, salt) * 0.55 +
    valueNoise(x, z, scale / 2.7, salt + 7) * 0.3 +
    valueNoise(x, z, scale / 7.3, salt + 13) * 0.15
  );
}
