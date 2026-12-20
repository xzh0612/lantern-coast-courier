// Software 3D renderer on Canvas2D: painter's-algorithm polygons for the
// heightfield archipelago, airfields, towns, trees, lighthouses, boats,
// ring gates and the aircraft, under a gradient sky with sun, stars,
// clouds and rain. No library, no assets — every pixel is computed from
// the world functions, which keeps the game fully offline.

import { PALETTE, WORLD, clamp, hexRgb, lerp, rad, smoothstep } from './config.js';
import { AIRFIELDS, BOATS, LIGHTHOUSES, TOWNS, runwayFrame, terrainBand, terrainHeight, treeAt } from './world.js';
import { aircraftPolygons, localToWorld, navLights, orientationBasis } from './aircraft.js';
import { hash2 } from './random.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

class Camera {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.f = h * 1.05; // focal length in pixels (~51° vertical)
    this.pos = [0, 0, 0];
    this.right = [1, 0, 0]; this.up = [0, 1, 0]; this.fwd = [0, 0, -1];
  }
  project(p) {
    const d = sub(p, this.pos);
    const cz = dot(d, this.fwd);
    if (cz < 1.2) return null;
    const cx = dot(d, this.right), cy = dot(d, this.up);
    return {
      x: this.w / 2 + (cx / cz) * this.f,
      y: this.h / 2 - (cy / cz) * this.f,
      z: cz,
      scale: this.f / cz,
    };
  }
  // Project a direction (for sun / stars) as if at infinity.
  projectDir(dir) {
    const cz = dot(dir, this.fwd);
    if (cz < 0.05) return null;
    return {
      x: this.w / 2 + (dot(dir, this.right) / cz) * this.f,
      y: this.h / 2 - (dot(dir, this.up) / cz) * this.f,
    };
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camState = null; // smoothed chase-camera state
    this.particles = [];  // exhaust puffs, spray, dust
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W; this.canvas.height = H;
    }
    return { w: W, h: H };
  }

  // scene: { plane, sky, rings, nextRing, destination, time, dt, mode,
  //          wind, rain, menuOrbit }
  draw(scene) {
    const { w, h } = this.resize();
    const ctx = this.ctx;
    const { plane, sky, time } = scene;
    const cam = new Camera(w, h);
    this.placeCamera(cam, scene, w, h);

    this.drawSky(ctx, cam, sky, time, scene);
    const polys = [];
    const sprites = [];
    this.collectSea(polys, cam, sky, time);
    this.collectTerrain(polys, cam, sky);
    this.collectAirfields(polys, sprites, cam, sky, scene);
    this.collectTowns(polys, sprites, cam, sky);
    this.collectTrees(polys, cam, sky);
    this.collectLighthouses(polys, sprites, cam, sky, time);
    this.collectBoats(polys, cam, sky, time);
    this.collectClouds(sprites, cam, sky, time, scene);
    this.collectRings(polys, sprites, cam, sky, scene);
    if (scene.mode !== 'cockpit') {
      for (const poly of aircraftPolygons(plane, time)) {
        this.pushPoly(polys, cam, poly.pts, poly.color, sky, poly.shade, poly.alpha, poly.emissive);
      }
      for (const light of navLights(plane, time)) {
        if (light.on) sprites.push({ pos: light.pos, color: light.color, radius: 0.4, glow: true, maxR: 9 });
      }
    } else {
      this.collectCockpitNose(polys, cam, sky, scene);
    }
    this.updateParticles(scene);
    for (const p of this.particles) {
      sprites.push({ pos: [p.x, p.y, p.z], color: p.color, radius: p.size, alpha: p.alpha, soft: true });
    }

    polys.sort((a, b) => b.depth - a.depth);
    for (const poly of polys) {
      ctx.beginPath();
      ctx.moveTo(poly.pts[0].x, poly.pts[0].y);
      for (let i = 1; i < poly.pts.length; i++) ctx.lineTo(poly.pts[i].x, poly.pts[i].y);
      ctx.closePath();
      ctx.globalAlpha = poly.alpha;
      ctx.fillStyle = poly.fill;
      ctx.fill();
      if (poly.stroke) {
        ctx.strokeStyle = poly.stroke;
        ctx.lineWidth = poly.lineWidth ?? 2;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    sprites.sort((a, b) => (b.depth ?? 0) - (a.depth ?? 0));
    for (const s of sprites) this.drawSprite(ctx, cam, s);

    if (scene.rain) this.drawRain(ctx, w, h, time, plane);
    return cam;
  }

  placeCamera(cam, scene, w, h) {
    const { plane, mode, time } = scene;
    if (mode === 'menu') {
      // Slow orbit around the parked aircraft for the title screen.
      const a = 2.35 + time * 0.07;
      const cx = plane.x + Math.sin(a) * 40;
      const cz = plane.z + Math.cos(a) * 40;
      cam.pos = [cx, plane.y + 15 + Math.sin(time * 0.23) * 2.5, cz];
      const fwd = sub([plane.x, plane.y + 2, plane.z], cam.pos);
      const len = Math.hypot(...fwd);
      cam.fwd = fwd.map((v) => v / len);
      cam.right = [cam.fwd[2], 0, -cam.fwd[0]];
      const rl = Math.hypot(...cam.right) || 1;
      cam.right = cam.right.map((v) => v / rl);
      // up = right x fwd, negated to stay upright for this handedness
      cam.up = [
        cam.right[1] * cam.fwd[2] - cam.right[2] * cam.fwd[1],
        cam.right[2] * cam.fwd[0] - cam.right[0] * cam.fwd[2],
        cam.right[0] * cam.fwd[1] - cam.right[1] * cam.fwd[0],
      ];
      // Cross product above points down for a north-facing camera; flip
      // right instead so the image is not mirrored.
      if (cam.up[1] < 0) {
        cam.right = cam.right.map((v) => -v);
        cam.up = cam.up.map((v) => -v);
      }
      this.camState = null;
      return;
    }

    // Smoothed chase / cockpit orientation: the camera lags the aircraft
    // a little so rolls feel like flying, not like a rigid mount.
    if (!this.camState) {
      this.camState = { heading: plane.heading, pitch: plane.pitch, roll: plane.roll };
    }
    const cs = this.camState;
    const k = 1 - Math.exp(-scene.dt * (mode === 'cockpit' ? 14 : 4.2));
    let dh = plane.heading - cs.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    cs.heading += dh * k;
    cs.pitch = lerp(cs.pitch, plane.pitch, k);
    cs.roll = lerp(cs.roll, plane.roll * (mode === 'cockpit' ? 1 : 0.55), k);

    const shake = plane.buffet * 0.35;
    const shakeX = Math.sin(time * 47) * shake;
    const shakeY = Math.cos(time * 53) * shake;

    if (mode === 'cockpit') {
      const basis = orientationBasis(plane.heading, plane.pitch, plane.roll);
      const eye = localToWorld(plane, basis, [0, 0.95, -0.9]);
      cam.pos = [eye[0] + shakeX * 0.2, eye[1] + shakeY * 0.2, eye[2]];
      const b2 = orientationBasis(cs.heading, cs.pitch - rad(2), cs.roll);
      cam.fwd = b2.fwd; cam.right = b2.right; cam.up = b2.up;
    } else {
      const basis = orientationBasis(cs.heading, cs.pitch * 0.55, cs.roll);
      const back = 17.5, up = 5.2;
      cam.pos = [
        plane.x - basis.fwd[0] * back + basis.up[0] * up + shakeX,
        plane.y - basis.fwd[1] * back + basis.up[1] * up + shakeY,
        plane.z - basis.fwd[2] * back + basis.up[2] * up,
      ];
      // Look slightly above the aircraft so terrain and rings share frame.
      const lookBasis = orientationBasis(cs.heading, cs.pitch * 0.55 - rad(4.5), cs.roll);
      cam.fwd = lookBasis.fwd; cam.right = lookBasis.right; cam.up = lookBasis.up;
      // Keep the camera out of the hillside.
      const ground = Math.max(terrainHeight(cam.pos[0], cam.pos[2]), 0);
      if (cam.pos[1] < ground + 2.5) cam.pos[1] = ground + 2.5;
    }
  }

  fogFactor(depth, cam) {
    const far = WORLD.fogFar + Math.max(0, cam.pos[1]) * 1.6;
    return smoothstep(WORLD.fogNear, far, depth);
  }

  // Shade + fog a palette colour into a css rgb() string.
  colour(hex, sky, shadeFactor, depth, cam, emissive = false) {
    const [r, g, b] = hexRgb(hex);
    const light = emissive ? 1 : sky.ambient * shadeFactor;
    const fog = this.fogFactor(depth, cam) * (emissive ? 0.35 : 1);
    const [fr, fg, fb] = hexRgb(sky.fog);
    const mix = (c, f) => Math.round(clamp(lerp(c * light, f, fog), 0, 255));
    return `rgb(${mix(r, fr)},${mix(g, fg)},${mix(b, fb)})`;
  }

  pushPoly(polys, cam, worldPts, hex, sky, shadeFactor = 0.92, alpha = 1, emissive = false, stroke = null, force = false) {
    const pts = [];
    let depth = 0;
    for (const p of worldPts) {
      const s = cam.project(p);
      if (!s) return; // behind camera: drop whole polygon (near plane is close)
      pts.push(s);
      depth += s.z;
    }
    depth /= worldPts.length;
    if (!force && depth > WORLD.fogFar + Math.max(0, cam.pos[1]) * 1.8 + 600) return;
    const poly = {
      pts, depth, alpha,
      fill: this.colour(hex, sky, shadeFactor, depth, cam, emissive),
      stroke,
    };
    polys.push(poly);
    return poly;
  }

  drawSky(ctx, cam, sky, time, scene) {
    const { w, h } = cam;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, sky.skyTop);
    grad.addColorStop(0.52, sky.skyMid);
    grad.addColorStop(0.78, sky.skyLow);
    grad.addColorStop(1, sky.fog);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Stars on a fixed dome.
    if (sky.stars > 0) {
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 260; i++) {
        const az = hash2(i, 7, 900) * Math.PI * 2;
        const el = Math.asin(hash2(i, 8, 900) * 0.96 + 0.03);
        const dir = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
        const p = cam.projectDir(dir);
        if (!p || p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
        const tw = 0.5 + 0.5 * Math.sin(time * 2 + i);
        ctx.globalAlpha = sky.stars * (0.35 + 0.65 * tw) * hash2(i, 9, 900);
        const s = hash2(i, 10, 900) > 0.92 ? 2.2 : 1.2;
        ctx.fillRect(p.x, p.y, s, s);
      }
      ctx.globalAlpha = 1;
    }

    // Sun (or moon) disc with a soft halo.
    const az = rad(sky.sunAzimuth), el = rad(sky.sunElevation);
    const dir = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
    const p = cam.projectDir(dir);
    if (p) {
      const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, h * 0.42);
      halo.addColorStop(0, sky.sun);
      halo.addColorStop(0.12, sky.sun + '55');
      halo.addColorStop(1, sky.sun + '00');
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, h * 0.028, 0, Math.PI * 2);
      ctx.fillStyle = sky.sun;
      ctx.fill();
    }
    this.sunDir = dir;
  }

  collectSea(polys, cam, sky, time) {
    // The sea is a grid of large tiles around the camera (a single quad
    // would always have corners behind the near plane). Each tile keeps
    // the sea's own colour, lightly fogged, so islands sit in water.
    const tile = 2600;
    const gx = Math.floor(cam.pos[0] / tile), gz = Math.floor(cam.pos[2] / tile);
    for (let ix = gx - 3; ix <= gx + 3; ix++) {
      for (let iz = gz - 3; iz <= gz + 3; iz++) {
        const x0 = ix * tile, z0 = iz * tile;
        const sea = this.pushPoly(polys, cam,
          [[x0, 0, z0], [x0 + tile, 0, z0], [x0 + tile, 0, z0 + tile], [x0, 0, z0 + tile]],
          sky.seaTint, sky, 0.96, 1, false, null, true);
        if (sea) {
          const d = Math.hypot(x0 + tile / 2 - cam.pos[0], z0 + tile / 2 - cam.pos[2]);
          sea.fill = this.colour(sky.seaTint, sky, 0.98, Math.min(d, 1150), cam);
        }
      }
    }
    // Sun glitter / wave strokes on a hashed grid near the camera.
    const cell = 150;
    const wx = Math.floor(cam.pos[0] / cell), wz = Math.floor(cam.pos[2] / cell);
    for (let ix = wx - 10; ix <= wx + 10; ix++) {
      for (let iz = wz - 10; iz <= wz + 10; iz++) {
        const r = hash2(ix, iz, 777);
        if (r > 0.4) continue;
        const x = ix * cell + r * 90, z = iz * cell + hash2(ix, iz, 778) * 90;
        if (terrainHeight(x, z) > -3) continue;
        const len = 26 + r * 46;
        const wob = Math.sin(time * 1.3 + r * 20) * 4;
        this.pushPoly(polys, cam,
          [[x - len / 2, 0.4, z + wob], [x + len / 2, 0.4, z + wob], [x + len / 2, 0.4, z + wob + 3], [x - len / 2, 0.4, z + wob + 3]],
          PALETTE.seaLight, sky, 1.05, 0.5);
      }
    }
  }

  collectTerrain(polys, cam, sky) {
    const alt = Math.max(0, cam.pos[1]);
    const step = clamp(34 + alt * 0.05, 34, 120);
    const cells = WORLD.terrainCells;
    const originX = Math.floor((cam.pos[0] - (cells * step) / 2) / step) * step;
    const originZ = Math.floor((cam.pos[2] - (cells * step) / 2) / step) * step;
    const heights = new Float32Array((cells + 1) * (cells + 1));
    for (let iz = 0; iz <= cells; iz++) {
      for (let ix = 0; ix <= cells; ix++) {
        heights[iz * (cells + 1) + ix] = terrainHeight(originX + ix * step, originZ + iz * step);
      }
    }
    const sun = this.sunDir ?? [0.4, 0.8, -0.4];
    for (let iz = 0; iz < cells; iz++) {
      for (let ix = 0; ix < cells; ix++) {
        const i00 = iz * (cells + 1) + ix;
        const h00 = heights[i00], h10 = heights[i00 + 1];
        const h01 = heights[i00 + cells + 1], h11 = heights[i00 + cells + 2];
        const hAvg = (h00 + h10 + h01 + h11) / 4;
        if (hAvg < -2.5) continue; // open sea covers it
        const x0 = originX + ix * step, z0 = originZ + iz * step;
        const x1 = x0 + step, z1 = z0 + step;
        // Skip cells entirely behind the camera.
        const cxp = (x0 + x1) / 2 - cam.pos[0], czp = (z0 + z1) / 2 - cam.pos[2];
        if (cxp * cam.fwd[0] + czp * cam.fwd[2] < -step * 2.2) continue;
        const slope = Math.hypot(h10 - h00, h01 - h00) / step;
        const band = hAvg < 0.4 ? sky.seaTint : PALETTE[terrainBand(hAvg, slope)];
        // Flat shading from the cell normal against the sun.
        const nx = (h00 - h10) / step, nz = (h00 - h01) / step;
        const nl = Math.hypot(nx, 1, nz);
        const diffuse = clamp((nx * sun[0] + sun[1] + nz * sun[2]) / nl, 0, 1);
        let shadeFactor = 0.74 + diffuse * 0.5;
        // Checker of two greens so fields read at altitude.
        if ((band === PALETTE.grass || band === PALETTE.grassDark) && ((ix + iz) & 1) === 0) shadeFactor *= 0.97;
        // Slight per-cell variation breaks up the mesh.
        shadeFactor *= 0.985 + hash2(ix + originX / step, iz + originZ / step, 31) * 0.03;
        const y = (hh) => Math.max(hh, -2);
        this.pushPoly(polys, cam,
          [[x0, y(h00), z0], [x1, y(h10), z0], [x1, y(h11), z1], [x0, y(h01), z1]],
          band, sky, shadeFactor);
      }
    }
  }

  collectAirfields(polys, sprites, cam, sky, scene) {
    for (const field of AIRFIELDS) {
      const dx = field.x - cam.pos[0], dz = field.z - cam.pos[2];
      if (dx * dx + dz * dz > 5200 * 5200) continue;
      const hdg = rad(field.heading);
      const fx = Math.sin(hdg), fz = -Math.cos(hdg);
      const rx = Math.cos(hdg), rz = Math.sin(hdg);
      const pt = (along, across, y = field.elev + 0.35) => [
        field.x + fx * along + rx * across, y,
        field.z + fz * along + rz * across,
      ];
      const L = field.length / 2, W = field.width / 2;
      // Apron + strip.
      this.pushPoly(polys, cam, [pt(-L - 30, -W - 26), pt(L + 30, -W - 26), pt(L + 30, W + 26), pt(-L - 30, W + 26)],
        '#8a7a5f', sky, 0.9);
      this.pushPoly(polys, cam, [pt(-L, -W), pt(L, -W), pt(L, W), pt(-L, W)], '#3c4148', sky, 0.95);
      // Threshold piano keys both ends.
      for (const end of [-1, 1]) {
        for (let i = -2; i <= 2; i++) {
          const a0 = end * (L - 26), a1 = end * (L - 6);
          this.pushPoly(polys, cam,
            [pt(a0, i * 6 - 1.6, field.elev + 0.5), pt(a1, i * 6 - 1.6, field.elev + 0.5),
             pt(a1, i * 6 + 1.6, field.elev + 0.5), pt(a0, i * 6 + 1.6, field.elev + 0.5)],
            '#e8e2d2', sky, 1.0);
        }
      }
      // Centreline dashes.
      for (let a = -L + 50; a < L - 40; a += 46) {
        this.pushPoly(polys, cam,
          [pt(a, -0.9, field.elev + 0.5), pt(a + 24, -0.9, field.elev + 0.5),
           pt(a + 24, 0.9, field.elev + 0.5), pt(a, 0.9, field.elev + 0.5)],
          '#e8e2d2', sky, 0.98);
      }
      // Edge lights, lit by lampGlow; green threshold, red far end.
      const glow = sky.lampGlow;
      for (let a = -L; a <= L; a += 64) {
        for (const side of [-1, 1]) {
          sprites.push({ pos: pt(a, side * (W + 3), field.elev + 1.1), color: '#ffd9a0', radius: 0.8, glow: glow > 0.3, alpha: 0.35 + glow * 0.65, maxR: 7 });
        }
      }
      for (let i = -2; i <= 2; i++) {
        sprites.push({ pos: pt(-L - 2, i * 6, field.elev + 1.1), color: '#4dff88', radius: 0.9, glow: true, alpha: 0.4 + glow * 0.6, maxR: 8 });
        sprites.push({ pos: pt(L + 2, i * 6, field.elev + 1.1), color: '#ff5a3c', radius: 0.9, glow: true, alpha: 0.4 + glow * 0.6, maxR: 8 });
      }
      // Hangar + windsock + (at Homeport) a little tower.
      const hangar = pt(-L * 0.25, W + 44);
      this.collectBox(polys, cam, sky, hangar[0], field.elev, hangar[2], 44, 15, 30, field.heading, '#9a5a44', '#6e4030');
      const sockBase = pt(L * 0.4, -(W + 20));
      const wind = scene.wind ?? { windX: 2, windZ: 1 };
      const wl = Math.hypot(wind.windX, wind.windZ) || 1;
      const sockTip = [sockBase[0] + (wind.windX / wl) * 9, field.elev + 11.5, sockBase[2] + (wind.windZ / wl) * 9];
      this.pushPoly(polys, cam,
        [[sockBase[0], field.elev, sockBase[2]], [sockBase[0] + 0.7, field.elev, sockBase[2]],
         [sockBase[0] + 0.7, field.elev + 12, sockBase[2]], [sockBase[0], field.elev + 12, sockBase[2]]],
        '#d8d2c2', sky, 0.9);
      this.pushPoly(polys, cam,
        [[sockBase[0], field.elev + 12.6, sockBase[2]], [sockBase[0], field.elev + 10.6, sockBase[2]], sockTip],
        '#ff7a3c', sky, 1.0);
      if (field.id === 'home') {
        const tower = pt(L * 0.55, W + 40);
        this.collectBox(polys, cam, sky, tower[0], field.elev, tower[2], 12, 26, 12, field.heading, '#e3d3ae', '#8a6a4a');
        this.collectBox(polys, cam, sky, tower[0], field.elev + 26, tower[2], 15, 6, 15, field.heading, '#ffd9a0', '#5b4f45', true);
      }
      void runwayFrame;
    }
  }

  // Axis-aligned-ish box with a roof, rotated by heading degrees.
  collectBox(polys, cam, sky, cx, baseY, cz, sx, sy, sz, rotDeg, wall, roof, emissive = false) {
    const a = rad(rotDeg);
    const fx = Math.sin(a), fz = -Math.cos(a);
    const rx = Math.cos(a), rz = Math.sin(a);
    const corner = (lx, ly, lz) => [
      cx + rx * lx + fx * lz, baseY + ly, cz + rz * lx + fz * lz,
    ];
    const x = sx / 2, z = sz / 2;
    const faces = [
      { pts: [corner(-x, 0, -z), corner(x, 0, -z), corner(x, sy, -z), corner(-x, sy, -z)], c: wall, s: 0.95 },
      { pts: [corner(x, 0, z), corner(-x, 0, z), corner(-x, sy, z), corner(x, sy, z)], c: wall, s: 0.78 },
      { pts: [corner(-x, 0, z), corner(-x, 0, -z), corner(-x, sy, -z), corner(-x, sy, z)], c: wall, s: 0.85 },
      { pts: [corner(x, 0, -z), corner(x, 0, z), corner(x, sy, z), corner(x, sy, -z)], c: wall, s: 1.0 },
      // Pitched roof: two slabs meeting at a ridge.
      { pts: [corner(-x - 1, sy, -z - 1), corner(x + 1, sy, -z - 1), corner(x + 1, sy + sy * 0.42, 0), corner(-x - 1, sy + sy * 0.42, 0)], c: roof, s: 1.0 },
      { pts: [corner(x + 1, sy, z + 1), corner(-x - 1, sy, z + 1), corner(-x - 1, sy + sy * 0.42, 0), corner(x + 1, sy + sy * 0.42, 0)], c: roof, s: 0.82 },
    ];
    for (const f of faces) this.pushPoly(polys, cam, f.pts, f.c, sky, f.s, 1, emissive);
  }

  collectTowns(polys, sprites, cam, sky) {
    const wallTones = ['#e8dcc0', '#dfc9a8', '#d9b48f', '#cfe0da', '#e6cdb4'];
    const roofTones = ['#9a4a34', '#7a4a3a', '#5f6a72', '#8c5a3c'];
    for (const town of TOWNS) {
      const dx = town.x - cam.pos[0], dz = town.z - cam.pos[2];
      if (dx * dx + dz * dz > 3800 * 3800) continue;
      for (const house of town.houses) {
        const hx = house.x - cam.pos[0], hz = house.z - cam.pos[2];
        const dist2 = hx * hx + hz * hz;
        if (dist2 > 2400 * 2400) continue;
        const wall = wallTones[Math.floor(house.tone * wallTones.length) % wallTones.length];
        const roof = roofTones[Math.floor(house.tone * 7) % roofTones.length];
        this.collectBox(polys, cam, sky, house.x, house.y - 4, house.z,
          house.w, house.hgt, house.d, (house.rot * 180) / Math.PI, wall, roof);
        if (house.lit && sky.lampGlow > 0.35 && dist2 < 1900 * 1900) {
          sprites.push({
            pos: [house.x, house.y + house.hgt * 0.55, house.z],
            color: '#ffca7a', radius: 1.6, glow: true, alpha: sky.lampGlow * 0.85, maxR: 13,
          });
        }
      }
    }
  }

  collectTrees(polys, cam, sky) {
    const cell = 90;
    const gx = Math.floor(cam.pos[0] / cell), gz = Math.floor(cam.pos[2] / cell);
    const range = 17;
    for (let ix = gx - range; ix <= gx + range; ix++) {
      for (let iz = gz - range; iz <= gz + range; iz++) {
        const tree = treeAt(ix, iz);
        if (!tree) continue;
        const dx = tree.x - cam.pos[0], dz = tree.z - cam.pos[2];
        if (dx * dx + dz * dz > 1650 * 1650) continue;
        // Billboard pine facing the camera: trunk + three stacked skirts.
        const toCam = Math.atan2(cam.pos[0] - tree.x, cam.pos[2] - tree.z);
        const px = Math.cos(toCam), pz = -Math.sin(toCam);
        const s = tree.size;
        const green = tree.tone > 0.5 ? PALETTE.forest : PALETTE.grassDark;
        for (let tier = 0; tier < 3; tier++) {
          const yBase = tree.y + s * (0.18 + tier * 0.26);
          const halfW = s * (0.34 - tier * 0.085);
          const yTop = tree.y + s * (0.62 + tier * 0.24);
          this.pushPoly(polys, cam, [
            [tree.x - px * halfW, yBase, tree.z - pz * halfW],
            [tree.x + px * halfW, yBase, tree.z + pz * halfW],
            [tree.x, yTop, tree.z],
          ], green, sky, 0.82 + tier * 0.12);
        }
        this.pushPoly(polys, cam, [
          [tree.x - px * 0.5, tree.y, tree.z - pz * 0.5],
          [tree.x + px * 0.5, tree.y, tree.z + pz * 0.5],
          [tree.x + px * 0.4, tree.y + s * 0.24, tree.z + pz * 0.4],
          [tree.x - px * 0.4, tree.y + s * 0.24, tree.z - pz * 0.4],
        ], '#5b4632', sky, 0.8);
      }
    }
  }

  collectLighthouses(polys, sprites, cam, sky, time) {
    for (const light of LIGHTHOUSES) {
      const ground = Math.max(terrainHeight(light.x, light.z), 0);
      const dx = light.x - cam.pos[0], dz = light.z - cam.pos[2];
      if (dx * dx + dz * dz > 6000 * 6000) continue;
      const bands = 5;
      for (let i = 0; i < bands; i++) {
        const y0 = ground + (light.height * i) / bands;
        const y1 = ground + (light.height * (i + 1)) / bands;
        const r0 = 7.5 - i * 0.85, r1 = 7.5 - (i + 1) * 0.85;
        const color = i % 2 === 0 ? '#f0e6d2' : '#c8502e';
        for (let seg = 0; seg < 8; seg++) {
          const a0 = (seg / 8) * Math.PI * 2, a1 = ((seg + 1) / 8) * Math.PI * 2;
          this.pushPoly(polys, cam, [
            [light.x + Math.cos(a0) * r0, y0, light.z + Math.sin(a0) * r0],
            [light.x + Math.cos(a1) * r0, y0, light.z + Math.sin(a1) * r0],
            [light.x + Math.cos(a1) * r1, y1, light.z + Math.sin(a1) * r1],
            [light.x + Math.cos(a0) * r1, y1, light.z + Math.sin(a0) * r1],
          ], color, sky, 0.78 + 0.3 * Math.max(0, Math.cos(a0 + 0.6)));
        }
      }
      const lampY = ground + light.height + 3;
      this.collectBox(polys, cam, sky, light.x, ground + light.height, light.z, 7, 6, 7, 20, '#ffd9a0', '#2c343c', true);
      sprites.push({ pos: [light.x, lampY, light.z], color: '#ffe2a8', radius: 3.2, glow: true, alpha: 0.35 + sky.lampGlow * 0.65, maxR: 30 });
      // Rotating beam, strongest at dusk and night.
      if (sky.lampGlow > 0.45) {
        const beamA = time * 0.55 + light.x * 0.01;
        const reach = 620;
        const tipX = light.x + Math.sin(beamA) * reach;
        const tipZ = light.z - Math.cos(beamA) * reach;
        this.pushPoly(polys, cam, [
          [light.x, lampY + 2.5, light.z],
          [light.x, lampY - 2.5, light.z],
          [tipX, lampY - 26, tipZ],
          [tipX, lampY + 10, tipZ],
        ], '#ffe9b8', sky, 1, 0.10 * sky.lampGlow, true);
      }
    }
  }

  collectBoats(polys, cam, sky, time) {
    for (const boat of BOATS) {
      const dx = boat.x - cam.pos[0], dz = boat.z - cam.pos[2];
      if (dx * dx + dz * dz > 3200 * 3200) continue;
      const bob = Math.sin(time * 0.9 + boat.phase) * 0.5;
      const a = boat.rot;
      const fx = Math.sin(a), fz = -Math.cos(a);
      const rx = Math.cos(a), rz = Math.sin(a);
      const pt = (along, across, y) => [boat.x + fx * along + rx * across, y + bob, boat.z + fz * along + rz * across];
      const hull = boat.tone > 0.5 ? '#8c4a34' : '#3f6a72';
      this.pushPoly(polys, cam, [pt(-11, -3, 0.4), pt(9, -3, 0.4), pt(13, 0, 1.2), pt(9, 3, 0.4), pt(-11, 3, 0.4)], hull, sky, 0.85);
      this.pushPoly(polys, cam, [pt(-11, -3, 2.6), pt(9, -3, 2.6), pt(9, 3, 2.6), pt(-11, 3, 2.6)], '#e3d3ae', sky, 0.95);
      this.pushPoly(polys, cam, [pt(1, 0, 2.6), pt(1, 0, 17), pt(-8, 0, 3.4)], '#f4ead8', sky, 1.0, 0.96);
    }
  }

  collectClouds(sprites, cam, sky, time, scene) {
    const cell = 1500;
    const gx = Math.floor(cam.pos[0] / cell), gz = Math.floor(cam.pos[2] / cell);
    const drift = time * (scene.wind ? scene.wind.windX * 0.6 : 1);
    for (let ix = gx - 3; ix <= gx + 3; ix++) {
      for (let iz = gz - 3; iz <= gz + 3; iz++) {
        const r = hash2(ix, iz, 4242);
        if (r > 0.62) continue;
        const x = ix * cell + hash2(ix, iz, 4243) * 900 + drift % cell;
        const z = iz * cell + hash2(ix, iz, 4244) * 900;
        const y = 780 + hash2(ix, iz, 4245) * 520;
        const size = 190 + hash2(ix, iz, 4246) * 260;
        const tint = sky.ambient > 0.85 ? '#ffffff' : sky.skyLow;
        sprites.push({ pos: [x, y, z], color: tint, radius: size, alpha: 0.17, soft: true, flat: 0.4 });
        sprites.push({ pos: [x + size * 0.55, y - size * 0.08, z + 40], color: tint, radius: size * 0.68, alpha: 0.15, soft: true, flat: 0.4 });
        sprites.push({ pos: [x - size * 0.5, y - size * 0.05, z - 30], color: tint, radius: size * 0.6, alpha: 0.14, soft: true, flat: 0.4 });
      }
    }
  }

  collectRings(polys, sprites, cam, sky, scene) {
    const { rings, nextRing, time } = scene;
    rings.forEach((ringState, index) => {
      const { ring, done } = ringState;
      const isNext = index === nextRing && !done;
      const color = done ? PALETTE.ringDone : isNext ? PALETTE.ringNext : PALETTE.ringTodo;
      const pulse = isNext ? 1 + Math.sin(time * 4) * 0.035 : 1;
      const hdg = rad(ring.heading);
      const rx = Math.cos(hdg), rz = Math.sin(hdg); // ring plane right vector
      const segments = 36;
      const points = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        points.push([
          ring.x + rx * Math.cos(a) * ring.radius * pulse,
          ring.y + Math.sin(a) * ring.radius * pulse,
          ring.z + rz * Math.cos(a) * ring.radius * pulse,
        ]);
      }
      // Draw as a band of quads so it has body from every angle.
      const band = isNext ? 2.6 : 1.9;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const inner = (a, rr) => [ring.x + rx * Math.cos(a) * rr, ring.y + Math.sin(a) * rr, ring.z + rz * Math.cos(a) * rr];
        this.pushPoly(polys, cam, [
          inner(a0, ring.radius * pulse - band), inner(a1, ring.radius * pulse - band),
          inner(a1, ring.radius * pulse + band), inner(a0, ring.radius * pulse + band),
        ], color, sky, 1, done ? 0.35 : 0.95, true);
      }
      void points;
      // Chevrons on the next ring show the direction of travel.
      if (isNext) {
        const fx = Math.sin(hdg), fz = -Math.cos(hdg);
        for (const side of [-1, 1]) {
          const bx = ring.x + rx * side * ring.radius;
          const bz = ring.z + rz * side * ring.radius;
          this.pushPoly(polys, cam, [
            [bx - fx * 10, ring.y + 7, bz - fz * 10],
            [bx + fx * 12, ring.y, bz + fz * 12],
            [bx - fx * 10, ring.y - 7, bz - fz * 10],
          ], PALETTE.ringNext, sky, 1, 0.95, true);
        }
        // Light pillar so the gate can be found across the strait.
        const groundY = Math.max(terrainHeight(ring.x, ring.z), 0);
        this.pushPoly(polys, cam, [
          [ring.x - 3, groundY, ring.z], [ring.x + 3, groundY, ring.z],
          [ring.x + 3, ring.y + ring.radius, ring.z], [ring.x - 3, ring.y + ring.radius, ring.z],
        ], PALETTE.ringNext, sky, 1, 0.07 + 0.03 * Math.sin(time * 3), true);
        sprites.push({ pos: [ring.x, ring.y + ring.radius + 6, ring.z], color: PALETTE.ringNext, radius: 2.4, glow: true, alpha: 0.9 });
      }
    });
  }

  collectCockpitNose(polys, cam, sky, scene) {
    const { plane } = scene;
    const basis = orientationBasis(plane.heading, plane.pitch, plane.roll);
    const nose = [
      [-0.62, 0.28, -3.1], [0.62, 0.28, -3.1], [0.3, 0.1, -3.6], [-0.3, 0.1, -3.6],
    ].map((p) => localToWorld(plane, basis, p));
    this.pushPoly(polys, cam, nose, PALETTE.stripe, sky, 1.0);
    const cowl = [
      [-0.85, 0.55, -1.9], [0.85, 0.55, -1.9], [0.62, 0.28, -3.1], [-0.62, 0.28, -3.1],
    ].map((p) => localToWorld(plane, basis, p));
    this.pushPoly(polys, cam, cowl, PALETTE.fuselage, sky, 0.98);
  }

  updateParticles(scene) {
    const { plane, dt, time } = scene;
    // Exhaust puffs at high throttle, spray/dust near the surface.
    if (scene.mode !== 'menu' && plane.throttle > 0.55 && !plane.onGround) {
      const basis = orientationBasis(plane.heading, plane.pitch, plane.roll);
      const tail = localToWorld(plane, basis, [0.5, -0.3, -2.6]);
      this.particles.push({
        x: tail[0], y: tail[1], z: tail[2],
        vx: -basis.fwd[0] * 6, vy: 0.6, vz: -basis.fwd[2] * 6,
        size: 0.7, alpha: 0.22, color: '#e8e2d2', life: 0.9,
      });
    }
    if (plane.onGround && plane.speed > 12) {
      this.particles.push({
        x: plane.x, y: plane.y - 1.6, z: plane.z,
        vx: (Math.random() - 0.5) * 3, vy: 1.6, vz: (Math.random() - 0.5) * 3,
        size: 1.6, alpha: 0.3, color: '#d8c9a8', life: 1.1,
      });
    }
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += dt * 2.4;
      p.alpha -= dt * 0.24;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0 && p.alpha > 0.01).slice(-90);
    void time;
  }

  drawSprite(ctx, cam, s) {
    const p = cam.project(s.pos);
    if (!p) return;
    s.depth = p.z;
    const r = Math.min(Math.max(1.2, s.radius * p.scale), s.maxR ?? cam.h * 0.6);
    if (r > cam.h * 1.4) return;
    ctx.save();
    ctx.globalAlpha = s.alpha ?? 1;
    if (s.glow || s.soft) {
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * (s.soft ? 1 : 2.1));
      grad.addColorStop(0, s.color);
      grad.addColorStop(0.3, s.color + '55');
      grad.addColorStop(0.7, s.color + '1a');
      grad.addColorStop(1, s.color + '00');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * (s.soft ? 1 : 2.1), r * (s.soft ? (s.flat ?? 1) : 2.1), 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawRain(ctx, w, h, time, plane) {
    ctx.save();
    ctx.strokeStyle = 'rgba(210,228,235,0.5)';
    ctx.lineWidth = Math.max(1, h / 720);
    const count = 130;
    const slant = clamp(plane.speed * 0.14, 4, 15);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const speed = 620 + hash2(i, 3, 606) * 420;
      const x = ((hash2(i, 1, 606) * w + time * slant * 22) % w);
      const y = ((hash2(i, 2, 606) * h + time * speed) % h);
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant, y + 15 + hash2(i, 4, 606) * 12);
    }
    ctx.stroke();
    ctx.restore();
  }
}
