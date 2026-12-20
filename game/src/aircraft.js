// The courier aircraft: a high-wing bush plane built from flat-shaded
// polygons in local space (x right, y up, z toward the tail), transformed
// by the flight state each frame. Cream fuselage, ember stripe, lit cabin
// windows, spinning prop, blinking nav lights — readable at a glance in
// chase view, which is where screenshots live.

import { PALETTE, clamp } from './config.js';

// Orthonormal basis for heading/pitch/roll (radians). Heading 0 = north.
export function orientationBasis(heading, pitch, roll) {
  const sh = Math.sin(heading), ch = Math.cos(heading);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const fwd = [sh * cp, sp, -ch * cp];
  const right0 = [ch, 0, sh];
  // up0 = right0 x fwd
  const up0 = [
    right0[1] * fwd[2] - right0[2] * fwd[1],
    right0[2] * fwd[0] - right0[0] * fwd[2],
    right0[0] * fwd[1] - right0[1] * fwd[0],
  ];
  const sr = Math.sin(roll), cr = Math.cos(roll);
  const right = [
    right0[0] * cr - up0[0] * sr,
    right0[1] * cr - up0[1] * sr,
    right0[2] * cr - up0[2] * sr,
  ];
  const up = [
    right0[0] * sr + up0[0] * cr,
    right0[1] * sr + up0[1] * cr,
    right0[2] * sr + up0[2] * cr,
  ];
  return { fwd, right, up };
}

export function localToWorld(plane, basis, [lx, ly, lz]) {
  // lz points toward the tail, so forward contribution is -lz.
  return [
    plane.x + basis.right[0] * lx + basis.up[0] * ly - basis.fwd[0] * lz,
    plane.y + basis.right[1] * lx + basis.up[1] * ly - basis.fwd[1] * lz,
    plane.z + basis.right[2] * lx + basis.up[2] * ly - basis.fwd[2] * lz,
  ];
}

// A tapered tube section ring: 8 points around the fuselage axis.
function ringPoints(z, radius, yOff = 0, squash = 0.92) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius * squash + yOff, z]);
  }
  return pts;
}

function boxPolys(cx, cy, cz, sx, sy, sz, color, taper = 1) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  const tx0 = cx - (sx / 2) * taper, tx1 = cx + (sx / 2) * taper;
  return [
    { pts: [[x0, y1, z0], [x1, y1, z0], [tx1, y1, z1], [tx0, y1, z1]], color },              // top
    { pts: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], color, shade: 0.72 }, // bottom
    { pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], color, shade: 0.9 },  // front
    { pts: [[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], color, shade: 0.8 },  // back
    { pts: [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], color, shade: 0.84 }, // left
    { pts: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], color, shade: 0.96 }, // right
  ];
}

// All aircraft polygons in world space, with per-face shade factors the
// renderer combines with sun direction and fog.
export function aircraftPolygons(plane, time) {
  const basis = orientationBasis(plane.heading, plane.pitch, plane.roll);
  const local = [];

  // Fuselage tube: nose -> cabin -> waist -> tail cone.
  const sections = [
    { z: -3.55, r: 0.30, y: 0.05 },
    { z: -3.05, r: 0.62, y: 0.08 },
    { z: -1.85, r: 0.84, y: 0.16 },
    { z: -0.45, r: 0.88, y: 0.18 },
    { z: 1.15, r: 0.72, y: 0.22 },
    { z: 2.55, r: 0.46, y: 0.34 },
    { z: 3.75, r: 0.20, y: 0.48 },
  ];
  for (let s = 0; s < sections.length - 1; s++) {
    const a = ringPoints(sections[s].z, sections[s].r, sections[s].y);
    const b = ringPoints(sections[s + 1].z, sections[s + 1].r, sections[s + 1].y);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const midY = (a[i][1] + a[j][1]) / 2;
      // Ember cheatline along the lower flank, cream elsewhere.
      const color = midY < -0.18 && midY > -0.62 ? PALETTE.stripe : PALETTE.fuselage;
      local.push({
        pts: [a[i], a[j], b[j], b[i]],
        color,
        shade: 0.78 + 0.3 * Math.max(0, (a[i][1] + a[j][1]) / 2 + 0.4),
      });
    }
  }
  // Nose cap + spinner.
  const nose = ringPoints(sections[0].z, sections[0].r, sections[0].y);
  local.push({ pts: nose, color: PALETTE.stripe, shade: 0.95 });

  // Cabin glass: windshield pair and side windows, warmly lit from inside.
  const glass = '#ffd9a0';
  local.push({ pts: [[-0.62, 0.52, -1.95], [0, 0.78, -2.1], [0, 0.42, -1.55], [-0.66, 0.3, -1.5]], color: glass, shade: 1.05, emissive: true });
  local.push({ pts: [[0, 0.78, -2.1], [0.62, 0.52, -1.95], [0.66, 0.3, -1.5], [0, 0.42, -1.55]], color: glass, shade: 1.0, emissive: true });
  for (const side of [-1, 1]) {
    local.push({
      pts: [[side * 0.86, 0.62, -1.35], [side * 0.88, 0.62, -0.35], [side * 0.88, 0.28, -0.35], [side * 0.86, 0.28, -1.35]],
      color: glass, shade: 0.98, emissive: true,
    });
    local.push({
      pts: [[side * 0.84, 0.58, -0.15], [side * 0.78, 0.58, 0.55], [side * 0.78, 0.3, 0.55], [side * 0.84, 0.3, -0.15]],
      color: '#bfe0e8', shade: 0.95, emissive: true,
    });
  }

  // Main wing (high, slight dihedral via two panels) + ember tips.
  for (const side of [-1, 1]) {
    const rootX = side * 0.35, tipX = side * 4.7;
    const rootY = 1.02, tipY = 1.34;
    const zF = -1.55, zB = 0.15, thick = 0.15;
    const flapDrop = plane.flaps * 0.16;
    local.push({ // top surface
      pts: [[rootX, rootY, zF], [tipX, tipY, zF + 0.35], [tipX, tipY, zB - 0.25], [rootX, rootY, zB]],
      color: PALETTE.wing, shade: 1.02,
    });
    local.push({ // underside
      pts: [[rootX, rootY - thick, zB], [tipX, tipY - thick, zB - 0.25], [tipX, tipY - thick, zF + 0.35], [rootX, rootY - thick, zF]],
      color: PALETTE.fuselageShade, shade: 0.66,
    });
    local.push({ // leading edge
      pts: [[rootX, rootY - thick, zF], [tipX, tipY - thick, zF + 0.35], [tipX, tipY, zF + 0.35], [rootX, rootY, zF]],
      color: PALETTE.stripe, shade: 0.92,
    });
    // Flap / aileron strip at the trailing edge, droops with flap setting.
    local.push({
      pts: [[side * 0.7, rootY - 0.04, zB], [side * 4.15, tipY - 0.16, zB - 0.22],
            [side * 4.15, tipY - 0.16 - flapDrop, zB + 0.42], [side * 0.7, rootY - 0.04 - flapDrop, zB + 0.45]],
      color: PALETTE.wing, shade: 0.88,
    });
    // Wing strut down to the lower fuselage.
    local.push({
      pts: [[side * 0.55, -0.55, -0.7], [side * 0.68, -0.55, -0.45], [side * 2.7, tipY - 0.42, -0.55], [side * 2.7, tipY - 0.42, -0.8]],
      color: PALETTE.fuselageShade, shade: 0.8,
    });
  }

  // Tail: fin with ember flash, tailplane, rudder.
  for (const side of [-1, 1]) {
    const fx = side * 0.09;
    local.push({
      pts: [[fx, 0.55, 2.7], [fx, 1.95, 3.35], [fx, 1.95, 3.95], [fx, 0.6, 3.95]],
      color: side < 0 ? '#a83e22' : PALETTE.stripe, shade: side < 0 ? 0.9 : 0.98,
    });
  }
  local.push({
    pts: [[-0.09, 1.95, 3.35], [0.09, 1.95, 3.35], [0.09, 1.95, 3.95], [-0.09, 1.95, 3.95]],
    color: PALETTE.stripe, shade: 1.05,
  });
  for (const side of [-1, 1]) {
    local.push({
      pts: [[0, 0.62, 3.15], [side * 1.95, 0.72, 3.4], [side * 1.95, 0.72, 4.05], [0, 0.62, 4.05]],
      color: PALETTE.wing, shade: 1.0,
    });
    local.push({
      pts: [[0, 0.5, 4.05], [side * 1.95, 0.6, 4.05], [side * 1.95, 0.72, 3.4], [0, 0.62, 3.15]],
      color: PALETTE.fuselageShade, shade: 0.7,
    });
  }

  // Fixed gear with spats, or tucked away.
  if (plane.gearDown) {
    for (const side of [-1, 1]) {
      local.push(...boxPolys(side * 1.05, -1.35, -0.75, 0.34, 0.85, 1.15, PALETTE.stripe));
      local.push({
        pts: [[side * 0.45, -0.5, -0.95], [side * 0.6, -0.5, -0.6], [side * 1.05, -1.05, -0.6], [side * 1.05, -1.05, -0.95]],
        color: PALETTE.fuselageShade, shade: 0.8,
      });
    }
    local.push(...boxPolys(0, -1.15, 2.9, 0.22, 0.5, 0.5, PALETTE.panel));
  }

  // Propeller: two blades at the current angle + a translucent disc.
  const propZ = -3.72, propY = 0.05;
  const a = plane.propAngle;
  for (const dir of [0, Math.PI]) {
    const dx = Math.cos(a + dir), dy = Math.sin(a + dir);
    const px = -dy * 0.14, py = dx * 0.14;
    local.push({
      pts: [
        [px, propY + py, propZ],
        [dx * 1.55 + px * 0.4, propY + dy * 1.55 + py * 0.4, propZ],
        [dx * 1.55 - px * 0.4, propY + dy * 1.55 - py * 0.4, propZ],
        [-px, propY - py, propZ],
      ],
      color: '#2b2118', shade: 1,
    });
  }
  const disc = [];
  for (let i = 0; i < 20; i++) {
    const t = (i / 20) * Math.PI * 2;
    disc.push([Math.cos(t) * 1.58, propY + Math.sin(t) * 1.58, propZ + 0.03]);
  }
  local.push({ pts: disc, color: '#e8ddc8', alpha: 0.13 + clamp(plane.throttle, 0, 1) * 0.1, shade: 1 });

  return local.map((poly) => ({
    pts: poly.pts.map((p) => localToWorld(plane, basis, p)),
    color: poly.color,
    shade: poly.shade ?? 0.9,
    alpha: poly.alpha ?? 1,
    emissive: poly.emissive ?? false,
  }));
}

// Nav-light positions in world space (red port, green starboard, white tail).
export function navLights(plane, time) {
  const basis = orientationBasis(plane.heading, plane.pitch, plane.roll);
  const blink = (time % 1.4) < 0.12;
  return [
    { pos: localToWorld(plane, basis, [-4.7, 1.34, -0.6]), color: '#ff4d4d', on: true },
    { pos: localToWorld(plane, basis, [4.7, 1.34, -0.6]), color: '#4dff88', on: true },
    { pos: localToWorld(plane, basis, [0, 0.62, 4.05]), color: '#ffffff', on: blink },
    { pos: localToWorld(plane, basis, [0, 2.0, 3.65]), color: '#ff5a3c', on: blink },
  ];
}
