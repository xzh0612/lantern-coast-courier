// Flight instruments and HUD: speed/altitude tapes, a compass strip, a
// lit six-pack gauge cluster (the same panel the cockpit view uses, larger),
// a chart-style minimap, objective card, and target markers. Drawn in
// screen space over the 3D view; everything is vector shapes and text.

import { PALETTE, clamp, deg, formatTime, lerp, rad } from './config.js';
import { AIRFIELDS, ISLANDS, terrainHeight } from './world.js';

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(16,26,36,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,196,0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function text(ctx, str, x, y, size, color = PALETTE.cream, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// One round gauge: face, ticks, needle, label, digital readout.
function gauge(ctx, cx, cy, r, { label, value, min, max, unit, ticks = 5, dangerFrom = null, format = (v) => String(Math.round(v)) }) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gaugeFace;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,196,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Warm backlight so the panel reads as lit in every screenshot.
  const glow = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  glow.addColorStop(0, 'rgba(255,190,110,0.20)');
  glow.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  const a0 = rad(135), a1 = rad(405);
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    const a = a0 + ((a1 - a0) * i) / ticks;
    const danger = dangerFrom !== null && v >= dangerFrom;
    ctx.strokeStyle = danger ? PALETTE.hudBad : 'rgba(255,233,196,0.75)';
    ctx.lineWidth = i % 1 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const frac = clamp((value - min) / (max - min), 0, 1);
  const na = a0 + (a1 - a0) * frac;
  ctx.strokeStyle = PALETTE.amber;
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * r * 0.18, cy - Math.sin(na) * r * 0.18);
  ctx.lineTo(cx + Math.cos(na) * r * 0.8, cy + Math.sin(na) * r * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.cream;
  ctx.fill();
  text(ctx, label, cx, cy + r * 0.52, r * 0.3, 'rgba(255,233,196,0.8)', 'center', 700);
  text(ctx, `${format(value)}${unit}`, cx, cy - r * 0.48, r * 0.34, PALETTE.cream, 'center', 700);
}

function attitude(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const pitchPx = clamp(deg(pitch), -40, 40) * (r / 34);
  ctx.fillStyle = '#3d7ea6';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.6, pitchPx);
  ctx.lineTo(r * 1.6, pitchPx);
  ctx.stroke();
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = PALETTE.amber;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.72, cy);
  ctx.lineTo(cx - r * 0.24, cy);
  ctx.lineTo(cx - r * 0.24, cy + r * 0.16);
  ctx.moveTo(cx + r * 0.72, cy);
  ctx.lineTo(cx + r * 0.24, cy);
  ctx.lineTo(cx + r * 0.24, cy + r * 0.16);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,233,196,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, 'ATT', cx, cy + r * 0.62, r * 0.3, 'rgba(255,233,196,0.85)', 'center', 700);
}

// The instrument cluster. `big` in cockpit view, compact in chase view.
export function drawInstruments(ctx, w, h, plane, big) {
  const scale = h / 720;
  const r = (big ? 58 : 40) * scale;
  const gap = r * 2.14;
  const cy = h - r - (big ? 66 : 64) * scale;
  const cx0 = w / 2 - gap * 2.5;
  if (big) {
    // Cockpit coaming + panel slab.
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h - 205 * scale);
    ctx.quadraticCurveTo(w / 2, h - 262 * scale, w, h - 205 * scale);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = PALETTE.panel;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,180,84,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Engine cowl and prop blur over the coaming, centre frame.
    const cowlY = h - 218 * scale;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 150 * scale, h - 168 * scale);
    ctx.quadraticCurveTo(w / 2, cowlY, w / 2 + 150 * scale, h - 168 * scale);
    ctx.lineTo(w / 2 + 118 * scale, h - 128 * scale);
    ctx.lineTo(w / 2 - 118 * scale, h - 128 * scale);
    ctx.closePath();
    ctx.fillStyle = PALETTE.fuselage;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,32,46,0.35)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(w / 2, cowlY + 16 * scale, 128 * scale, 30 * scale, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = 'rgba(240,230,210,0.28)';
    ctx.lineWidth = 7 * scale;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w / 2, cowlY + 18 * scale, 11 * scale, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.stripe;
    ctx.fill();
    // Windshield pillars.
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(30 * scale, 0); ctx.lineTo(84 * scale, h - 190 * scale); ctx.lineTo(0, h - 190 * scale);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w, 0); ctx.lineTo(w - 30 * scale, 0); ctx.lineTo(w - 84 * scale, h - 190 * scale); ctx.lineTo(w, h - 190 * scale);
    ctx.closePath(); ctx.fill();
  } else {
    panel(ctx, cx0 - r - 14 * scale, cy - r - 12 * scale, gap * 5 + r * 2 + 28 * scale, r * 2 + 58 * scale, 16 * scale);
  }

  const knots = plane.speed * 1.944;
  const feet = plane.y * 3.281;
  const fpm = plane.vy * 196.85;
  const headingDeg = ((deg(plane.heading) % 360) + 360) % 360;
  gauge(ctx, cx0, cy, r, { label: 'KNOTS', value: knots, min: 0, max: 200, unit: '', ticks: 10, dangerFrom: 165 });
  attitude(ctx, cx0 + gap, cy, r, plane.pitch, plane.roll);
  gauge(ctx, cx0 + gap * 2, cy, r, { label: 'ALT FT', value: feet, min: 0, max: 8000, unit: '', ticks: 8, format: (v) => String(Math.round(v / 10) * 10) });
  gauge(ctx, cx0 + gap * 3, cy, r, { label: 'HDG', value: headingDeg, min: 0, max: 360, unit: '°', ticks: 12 });
  gauge(ctx, cx0 + gap * 4, cy, r, { label: 'V/S', value: fpm, min: -2000, max: 2000, unit: '', ticks: 8, format: (v) => (v > 0 ? '+' : '') + Math.round(v / 50) * 50 });
  gauge(ctx, cx0 + gap * 5, cy, r, { label: 'FUEL', value: plane.fuel, min: 0, max: 140, unit: 'L', ticks: 7 });

  // Throttle quadrant + flap/gear telltales under the cluster.
  const qy = cy + r + (big ? 34 : 22) * scale;
  const qw = gap * 3.2;
  const qx = w / 2 - qw / 2;
  ctx.beginPath();
  ctx.roundRect(qx, qy, qw, 9 * scale, 5 * scale);
  ctx.fillStyle = 'rgba(255,233,196,0.18)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(qx, qy, qw * plane.throttle, 9 * scale, 5 * scale);
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
  text(ctx, `THR ${Math.round(plane.throttle * 100)}%`, qx - 10 * scale, qy + 4 * scale, 13 * scale, PALETTE.cream, 'right', 700);
  const flapLabel = ['FLAPS UP', 'FLAPS 1', 'FLAPS FULL'][plane.flaps];
  text(ctx, flapLabel, qx + qw + 12 * scale, qy + 4 * scale, 13 * scale, plane.flaps ? PALETTE.hudWarn : 'rgba(255,233,196,0.65)', 'left', 700);
  text(ctx, plane.gearDown ? 'GEAR ▼' : 'GEAR UP', qx + qw + 104 * scale, qy + 4 * scale, 13 * scale,
    plane.gearDown ? PALETTE.hud : 'rgba(255,233,196,0.65)', 'left', 700);
}

// Speed and altitude tapes hugging the screen edges.
function tape(ctx, x, y, w, h, value, step, format, label, warnBelow = null) {
  panel(ctx, x, y, w, h, 10);
  const midY = y + h / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.clip();
  const pxPerUnit = h / (step * 6);
  const first = Math.floor((value - step * 3.4) / step) * step;
  for (let v = first; v < value + step * 3.6; v += step) {
    const yy = midY - (v - value) * pxPerUnit;
    const warn = warnBelow !== null && v < warnBelow;
    ctx.strokeStyle = warn ? PALETTE.hudBad : 'rgba(184,240,216,0.7)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.62, yy);
    ctx.lineTo(x + w * 0.9, yy);
    ctx.stroke();
    text(ctx, format(v), x + w * 0.56, yy, h * 0.052, warn ? PALETTE.hudBad : PALETTE.hud, 'right', 600);
  }
  ctx.restore();
  // Current-value caret.
  ctx.beginPath();
  ctx.moveTo(x + w, midY);
  ctx.lineTo(x + w - 12, midY - 9);
  ctx.lineTo(x + w - 12, midY + 9);
  ctx.closePath();
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
  text(ctx, label, x + w / 2, y - 14, 13, PALETTE.cream, 'center', 700);
}

function compassStrip(ctx, w, plane) {
  const cw = Math.min(w * 0.44, 560);
  const x = w / 2 - cw / 2, y = 16, h = 40;
  panel(ctx, x, y, cw, h, 10);
  const headingDeg = ((deg(plane.heading) % 360) + 360) % 360;
  const pxPerDeg = cw / 110;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, cw, h, 10);
  ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const hd = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const xx = w / 2 + (hd - headingDeg + (Math.abs(hd - headingDeg) > 180 ? (hd > headingDeg ? -360 : 360) : 0)) * pxPerDeg;
    if (xx < x + 6 || xx > x + cw - 6) continue;
    const major = hd % 45 === 0;
    ctx.strokeStyle = major ? PALETTE.amber : 'rgba(184,240,216,0.6)';
    ctx.lineWidth = major ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(xx, y + h - 6);
    ctx.lineTo(xx, y + h - (major ? 16 : 11));
    ctx.stroke();
    if (major) text(ctx, names[hd], xx, y + 13, 15, PALETTE.cream, 'center', 800);
    else if (hd % 30 === 0) text(ctx, String(hd / 10).padStart(2, '0'), xx, y + 12, 11, PALETTE.hud, 'center', 600);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(w / 2, y + h + 2);
  ctx.lineTo(w / 2 - 8, y + h + 12);
  ctx.lineTo(w / 2 + 8, y + h + 12);
  ctx.closePath();
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
  text(ctx, `${String(Math.round(headingDeg)).padStart(3, '0')}°`, w / 2, y + h + 26, 15, PALETTE.cream, 'center', 800);
}

// Chart-style minimap: islands as inked blobs, strips, gates, destination.
function minimap(ctx, w, h, state) {
  const { plane, rings, nextRing, destination } = state;
  const scale = h / 720;
  const R = 80 * scale;
  const cx = w - R - 22 * scale, cy = R + 22 * scale;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(18,42,56,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,196,0.4)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const mapScale = R / 6800; // whole chart
  const mx = (x) => cx + x * mapScale;
  const mz = (z) => cy + z * mapScale;
  for (const island of ISLANDS) {
    ctx.beginPath();
    ctx.ellipse(mx(island.x), mz(island.z), island.radius * mapScale * 0.92, island.radius * mapScale * 0.8, island.seed, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(111,158,90,0.75)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(227,196,147,0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  for (const field of AIRFIELDS) {
    const isDest = destination && field.id === destination;
    ctx.fillStyle = isDest ? PALETTE.amber : '#e8e2d2';
    ctx.save();
    ctx.translate(mx(field.x), mz(field.z));
    ctx.rotate(rad(field.heading));
    ctx.fillRect(-2.2 * scale, -9 * scale, 4.4 * scale, 18 * scale);
    ctx.restore();
    text(ctx, field.code, mx(field.x) + 10 * scale, mz(field.z), 10.5 * scale, isDest ? PALETTE.amber : 'rgba(244,234,216,0.85)', 'left', 700);
  }
  rings.forEach((ringState, i) => {
    if (ringState.done) return;
    ctx.beginPath();
    ctx.arc(mx(ringState.ring.x), mz(ringState.ring.z), (i === nextRing ? 6 : 4) * scale, 0, Math.PI * 2);
    ctx.strokeStyle = i === nextRing ? PALETTE.ringNext : PALETTE.ringTodo;
    ctx.lineWidth = 2.2 * scale;
    ctx.stroke();
  });
  // Aircraft arrow.
  ctx.save();
  ctx.translate(mx(plane.x), mz(plane.z));
  ctx.rotate(plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -9 * scale);
  ctx.lineTo(6 * scale, 7 * scale);
  ctx.lineTo(0, 3.4 * scale);
  ctx.lineTo(-6 * scale, 7 * scale);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N', cx, cy - R - 12 * scale, 13 * scale, PALETTE.cream, 'center', 800);
}

function objectiveCard(ctx, w, h, state) {
  const scale = h / 720;
  const x = 20 * scale, y = 20 * scale, cw = 336 * scale;
  const lines = state.objectiveLines;
  const ch = (64 + lines.length * 24) * scale;
  panel(ctx, x, y, cw, ch, 14 * scale);
  text(ctx, state.sortieTitle.toUpperCase(), x + 16 * scale, y + 24 * scale, 17 * scale, PALETTE.amber, 'left', 800);
  lines.forEach((line, i) => {
    text(ctx, line.text, x + 16 * scale, y + (52 + i * 24) * scale, 13.8 * scale,
      line.done ? 'rgba(184,240,216,0.55)' : PALETTE.cream, 'left', line.done ? 500 : 650);
    if (line.done) {
      ctx.strokeStyle = 'rgba(184,240,216,0.55)';
      ctx.lineWidth = 1.4;
      const tw = ctx.measureText(line.text).width;
      ctx.beginPath();
      ctx.moveTo(x + 14 * scale, y + (52 + i * 24) * scale);
      ctx.lineTo(x + 18 * scale + tw, y + (52 + i * 24) * scale);
      ctx.stroke();
    }
  });
  // Clock + score under the card.
  text(ctx, `⏱ ${formatTime(state.elapsed)}${state.parTime ? `  /  par ${formatTime(state.parTime)}` : ''}`,
    x + 4 * scale, y + ch + 20 * scale, 15 * scale, PALETTE.cream, 'left', 700);
  text(ctx, `SCORE ${state.score}`, x + cw - 4 * scale, y + ch + 20 * scale, 15 * scale, PALETTE.amber, 'right', 800);
  void w;
}

// Marker for the current target: diamond + distance, clamped to screen.
export function drawTargetMarker(ctx, cam, w, h, target, plane) {
  if (!target) return;
  const p = cam.project([target.x, target.y, target.z]);
  const dist = Math.hypot(target.x - plane.x, target.y - plane.y, target.z - plane.z);
  const scale = h / 720;
  let x, y, offscreen = false;
  if (p && p.x > 30 && p.x < w - 30 && p.y > 30 && p.y < h - 30) {
    x = p.x; y = p.y;
  } else {
    offscreen = true;
    // Point toward it from screen centre using heading difference.
    const bearing = Math.atan2(target.x - plane.x, -(target.z - plane.z));
    let diff = bearing - plane.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const elev = clamp(Math.atan2(target.y - plane.y, Math.max(dist, 1)), -0.6, 0.6);
    x = clamp(w / 2 + Math.sin(diff) * w * 0.42, 54 * scale, w - 54 * scale);
    y = clamp(h / 2 - elev * h * 0.7 - Math.cos(diff) * 0, 90 * scale, h - 190 * scale);
    if (Math.abs(diff) > Math.PI * 0.72) y = h - 210 * scale; // behind you
  }
  const s = (offscreen ? 13 : 16) * scale;
  ctx.save();
  ctx.strokeStyle = PALETTE.ringNext;
  ctx.lineWidth = 2.6 * scale;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.lineTo(x + s, y);
  ctx.lineTo(x, y + s);
  ctx.lineTo(x - s, y);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 2.6 * scale, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.ringNext;
  ctx.fill();
  const label = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
  text(ctx, `${target.label} · ${label}`, x, y + s + 15 * scale, 14 * scale, PALETTE.ringNext, 'center', 750);
  ctx.restore();
}

export function drawHUD(ctx, w, h, state, cam) {
  const { plane } = state;
  const scale = h / 720;
  compassStrip(ctx, w, plane);
  const tapeH = Math.min(h * 0.36, 262 * scale);
  const tapeY = h * 0.315;
  const tapeInset = state.mode === 'cockpit' ? 76 * scale : 22 * scale;
  tape(ctx, tapeInset, tapeY, 86 * scale, tapeH, plane.speed * 1.944, 10,
    (v) => String(Math.round(v)), 'KNOTS', 47);
  tape(ctx, w - tapeInset - 86 * scale, tapeY, 86 * scale, tapeH, plane.y * 3.281, 200,
    (v) => String(Math.round(v)), 'FEET');
  // Radar altitude under the altimeter tape: height above the ground below.
  const agl = Math.max(0, plane.y - Math.max(terrainHeight(plane.x, plane.z), 0));
  text(ctx, `AGL ${Math.round(agl * 3.281)} ft`, w - tapeInset - 43 * scale, tapeY + tapeH + 20 * scale, 13.5 * scale,
    agl < 60 && !plane.onGround ? PALETTE.hudWarn : PALETTE.hud, 'center', 700);
  const vs = plane.vy * 196.85;
  text(ctx, `${vs >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(vs))} fpm`, tapeInset + 43 * scale, tapeY + tapeH + 20 * scale, 13.5 * scale, PALETTE.hud, 'center', 700);

  drawInstruments(ctx, w, h, plane, state.mode === 'cockpit');
  objectiveCard(ctx, w, h, state);
  minimap(ctx, w, h, state);
  drawTargetMarker(ctx, cam, w, h, state.target, plane);

  // Flight-path marker at screen centre.
  ctx.strokeStyle = 'rgba(184,240,216,0.85)';
  ctx.lineWidth = 2 * scale;
  const cx = w / 2, cy = h / 2 - 26 * scale, s = 15 * scale;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.42, 0, Math.PI * 2);
  ctx.moveTo(cx - s, cy); ctx.lineTo(cx - s * 0.5, cy);
  ctx.moveTo(cx + s * 0.5, cy); ctx.lineTo(cx + s, cy);
  ctx.moveTo(cx, cy - s); ctx.lineTo(cx, cy - s * 0.5);
  ctx.stroke();

  // Warning banners.
  const warnings = [];
  if (plane.stalled) warnings.push({ text: '⚠ STALL — nose down, add power', color: PALETTE.hudBad });
  else if (!plane.onGround && plane.speed < 30 && plane.speed > 2) warnings.push({ text: 'Slow — watch the stall', color: PALETTE.hudWarn });
  if (plane.fuel <= 0) warnings.push({ text: '⛽ ENGINE STARVED — glide to a strip or the sea', color: PALETTE.hudBad });
  else if (plane.fuel < 22) warnings.push({ text: `⛽ Fuel low — ${Math.round(plane.fuel)} L`, color: PALETTE.hudWarn });
  if (plane.damage > 55) warnings.push({ text: `Airframe damage ${Math.round(plane.damage)}%`, color: PALETTE.hudBad });
  if (state.gearWarning) warnings.push({ text: '⚠ GEAR UP — belly landing ahead', color: PALETTE.hudBad });
  warnings.forEach((warning, i) => {
    const y = h * 0.285 + i * 34 * scale;
    ctx.font = `800 ${19 * scale}px ${FONT}`;
    const tw = ctx.measureText(warning.text).width;
    panel(ctx, w / 2 - tw / 2 - 16 * scale, y - 17 * scale, tw + 32 * scale, 34 * scale, 10 * scale);
    text(ctx, warning.text, w / 2, y, 19 * scale, warning.color, 'center', 800);
  });

  // Transient centre message (ring cleared, objective updates).
  if (state.message && state.messageT > 0) {
    const alpha = clamp(state.messageT, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    text(ctx, state.message, w / 2, h * 0.185, 30 * scale, PALETTE.cream, 'center', 800);
    if (state.subMessage) text(ctx, state.subMessage, w / 2, h * 0.185 + 34 * scale, 17 * scale, PALETTE.hud, 'center', 650);
    ctx.restore();
  }

  // Stall vignette.
  if (plane.buffet > 0.45 && !plane.onGround) {
    const grad = ctx.createRadialGradient(w / 2, h / 2, h * 0.32, w / 2, h / 2, h * 0.78);
    grad.addColorStop(0, 'rgba(200,50,30,0)');
    grad.addColorStop(1, `rgba(200,50,30,${(plane.buffet - 0.45) * 0.5})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // Controls hint, fading after the first seconds of a sortie.
  if (state.hintT > 0) {
    ctx.save();
    ctx.globalAlpha = clamp(state.hintT, 0, 1) * 0.92;
    text(ctx, state.hint, w / 2, h - 18 * scale, 14.5 * scale, 'rgba(244,234,216,0.9)', 'center', 600);
    ctx.restore();
  }
  void lerp;
}
