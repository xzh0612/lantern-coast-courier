// Lantern Coast Courier — game orchestration: title and sortie select,
// briefings, the flight loop (physics + objectives + scoring), landing
// grades, crash reports, career progress in localStorage, and the
// deterministic ?shot= scenes used for the entry screenshots.

import { PALETTE, SKIES, clamp, formatTime, rad } from './config.js';
import { airfieldById, terrainHeight } from './world.js';
import { assessContact, gradeLanding, newAircraft, stepFlight } from './physics.js';
import { FREE_FLIGHT, SORTIES, startPose, windVector } from './missions.js';
import { Renderer } from './render.js';
import { drawHUD } from './hud.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const input = new Input(canvas);
const audio = new AudioEngine();

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');

const career = loadCareer();
function loadCareer() {
  try {
    return JSON.parse(localStorage.getItem('lantern-coast-career')) ?? { unlocked: 1, best: {} };
  } catch {
    return { unlocked: 1, best: {} };
  }
}
function saveCareer() {
  try { localStorage.setItem('lantern-coast-career', JSON.stringify(career)); } catch { /* private mode */ }
}

const game = {
  screen: 'title', // title | select | brief | flying | paused | report | help
  sortie: SORTIES[0],
  plane: null,
  rings: [],
  nextRing: 0,
  elapsed: 0,
  score: 0,
  mode: 'chase', // chase | cockpit
  message: '', subMessage: '', messageT: 0,
  hint: '', hintT: 0,
  report: null,
  buttons: [],
  landedAt: null,
  tookOff: false,
  smoothBonus: 0,
  maxG: 1,
  ringPrevSide: null,
  diverted: false,
  finished: false,
  time: 0,
};

function setupSortie(sortie) {
  game.sortie = sortie;
  const pose = startPose(sortie);
  game.plane = newAircraft(pose);
  game.plane.fuel = sortie.fuel;
  if (!pose.onGround) game.plane.gearDown = false;
  game.rings = sortie.rings.map((ring) => ({ ring, done: false }));
  game.nextRing = 0;
  game.elapsed = 0;
  game.score = 0;
  game.report = null;
  game.landedAt = null;
  game.tookOff = !pose.onGround;
  game.smoothBonus = 0;
  game.maxG = 1;
  game.ringPrevSide = null;
  game.diverted = false;
  game.finished = false;
  game.message = '';
  game.messageT = 0;
  game.hint = sortie.tip;
  game.hintT = 9;
  renderer.camState = null;
  renderer.particles = [];
}

setupSortie(SORTIES[0]);

function weather() {
  const w = windVector(game.sortie.wind);
  return { ...w, rain: Boolean(game.sortie.rain) };
}

function say(message, sub = '', seconds = 3.2) {
  game.message = message;
  game.subMessage = sub;
  game.messageT = seconds;
}

function currentTarget() {
  if (game.nextRing < game.rings.length) {
    const r = game.rings[game.nextRing].ring;
    return { x: r.x, y: r.y, z: r.z, label: `Gate ${game.nextRing + 1}/${game.rings.length}` };
  }
  if (game.sortie.destination) {
    const field = airfieldById(game.sortie.destination);
    return { x: field.x, y: field.elev + 30, z: field.z, label: field.name };
  }
  return null;
}

function objectiveLines() {
  const lines = [];
  const sortie = game.sortie;
  if (!game.tookOff) lines.push({ text: '① Throttle up (W) and take off', done: false });
  else lines.push({ text: 'Take off', done: true });
  if (game.rings.length) {
    const done = game.rings.filter((r) => r.done).length;
    lines.push({
      text: `${game.tookOff ? '②' : '·'} Fly the gates — ${done}/${game.rings.length}`,
      done: done === game.rings.length,
    });
  }
  if (sortie.destination) {
    const field = airfieldById(sortie.destination);
    lines.push({
      text: `Land at ${field.name} (${field.code})`,
      done: Boolean(game.landedAt && game.landedAt.field.id === field.id),
    });
    if (sortie.alternate) {
      const alt = airfieldById(sortie.alternate);
      lines.push({ text: `…or divert to ${alt.name} (half pay)`, done: game.diverted });
    }
  } else {
    lines.push({ text: 'Explore — land anywhere, Enter refuels', done: false });
  }
  lines.push({ text: `Cargo: ${sortie.cargo.length > 40 ? sortie.cargo.slice(0, 39) + '…' : sortie.cargo}`, done: false });
  return lines;
}

// --- flight update ---------------------------------------------------------

function updateFlight(dt) {
  const plane = game.plane;
  const controls = input.flightControls(canvas.width, canvas.height);
  const w = weather();

  for (const action of input.takeActions()) {
    if (action === 'KeyC') {
      game.mode = game.mode === 'chase' ? 'cockpit' : 'chase';
      say(game.mode === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.4);
    } else if (action === 'KeyF') {
      plane.flaps = (plane.flaps + 1) % 3;
      audio.click();
      say(['Flaps up', 'Flaps 1', 'Flaps full'][plane.flaps], '', 1.2);
    } else if (action === 'KeyG') {
      plane.gearDown = !plane.gearDown;
      audio.clunk();
      say(plane.gearDown ? 'Gear down' : 'Gear up', '', 1.2);
    } else if (action === 'KeyP' || action === 'Escape') {
      game.screen = 'paused';
    } else if (action === 'KeyR') {
      setupSortie(game.sortie);
      say('Sortie restarted', game.sortie.title, 1.6);
    } else if (action === 'KeyM') {
      audio.setMuted(!audio.muted);
      say(audio.muted ? 'Sound off' : 'Sound on', '', 1.2);
    } else if (action === 'Enter' && plane.onGround && plane.speed < 2) {
      plane.fuel = game.sortie.fuel;
      plane.damage = Math.max(0, plane.damage - 60);
      say('Refuelled & patched', 'The ground crew waves you off', 2.2);
      audio.clunk();
    }
  }

  const wasOnGround = plane.onGround;
  stepFlight(plane, {
    pitchInput: controls.pitchInput,
    rollInput: controls.rollInput,
    throttleDelta: controls.throttleRate * dt,
    brake: controls.brake,
  }, w, dt, game.time);

  game.elapsed += dt;
  game.maxG = Math.max(game.maxG, plane.gLoad);
  if (!plane.onGround && plane.buffet < 0.15 && Math.abs(plane.roll) < rad(40)) {
    game.smoothBonus += dt * 1.5;
  }
  if (plane.stalled && Math.floor(game.time * 2) !== Math.floor((game.time - dt) * 2)) audio.warning();

  // Liftoff / touchdown transitions.
  const ground = Math.max(terrainHeight(plane.x, plane.z), 0);
  if (plane.onGround) {
    plane.y = ground + 2.2;
    if (plane.speed > 30 && controls.pitchInput > 0.25) {
      plane.onGround = false;
      plane.pitch = rad(11);
      plane.y = ground + 3;
      if (!game.tookOff) {
        game.tookOff = true;
        say('Airborne', game.rings.length ? 'Follow the golden gate marker' : 'The coast is yours', 2.6);
      } else {
        say('Airborne again', '', 1.4);
      }
      game.landedAt = null;
    }
  } else if (plane.y <= ground + 2.2) {
    handleContact();
  }
  void wasOnGround;

  checkRings(dt);
  audio.update(plane, w, true);
}

function checkRings() {
  if (game.nextRing >= game.rings.length) return;
  const plane = game.plane;
  const { ring } = game.rings[game.nextRing];
  const hdg = rad(ring.heading);
  const fx = Math.sin(hdg), fz = -Math.cos(hdg);
  const dx = plane.x - ring.x, dy = plane.y - ring.y, dz = plane.z - ring.z;
  const along = dx * fx + dz * fz;
  const side = Math.sign(along);
  if (game.ringPrevSide !== null && side !== game.ringPrevSide && side > 0) {
    // Crossed the gate plane in the direction of travel: inside the hoop?
    const radial = Math.hypot(dx - fx * along, dy, dz - fz * along);
    if (radial < ring.radius) {
      game.rings[game.nextRing].done = true;
      game.nextRing += 1;
      const centreBonus = Math.round((1 - radial / ring.radius) * 150);
      game.score += 300 + centreBonus;
      audio.ring();
      if (game.nextRing >= game.rings.length) {
        const field = game.sortie.destination ? airfieldById(game.sortie.destination) : null;
        say('All gates clear', field ? `Now land at ${field.name}` : 'Free to roam', 3.4);
      } else {
        say(`Gate ${game.nextRing}/${game.rings.length}`, centreBonus > 100 ? 'Dead centre — beautiful' : `+${300 + centreBonus}`, 2.2);
      }
      game.ringPrevSide = null;
      return;
    } else if (radial < ring.radius * 2.4) {
      say('Missed the gate', 'Circle back and thread it cleanly', 2.4);
      audio.warning();
    }
  }
  game.ringPrevSide = side;
}

function handleContact() {
  const plane = game.plane;
  const contact = assessContact(plane);
  if (!contact) {
    plane.y = Math.max(terrainHeight(plane.x, plane.z), 0) + 2.2;
    return;
  }
  plane.y = contact.surfaceY + 2.2;

  if (contact.kind === 'crash') {
    plane.damage = 100;
    plane.speed = 0;
    plane.throttle = 0;
    audio.crash();
    finishSortie(false, contact);
    return;
  }

  // A landing. Gear-up on a runway is a belly scrape: survivable, costly.
  let belly = false;
  if (!plane.gearDown && !contact.overWater) {
    belly = true;
    plane.damage = Math.min(100, plane.damage + 38);
    audio.crash();
    say('Belly landing!', 'The prop is bent and the paint is gone', 3);
  } else if (contact.kind === 'hard') {
    plane.damage = Math.min(100, plane.damage + 16);
    audio.clunk();
    say('Firm arrival', contact.cause, 2.6);
  } else if (contact.kind === 'splash') {
    audio.splash();
    say('Splashdown', 'She floats. Throttle up and she will fly off the water', 3);
  } else {
    audio.clunk();
  }
  if (game.sortie.fragile && contact.sink > 2.6) {
    plane.damage = Math.min(100, plane.damage + 10);
    say('Cargo rattled', 'The ice is cracking — gentler next time', 2.8);
  }

  plane.onGround = true;
  plane.vy = 0;
  plane.pitch = 0;
  const grade = gradeLanding(contact);
  game.lastLanding = { contact, grade, belly };

  const atDestination = contact.runway && game.sortie.destination === contact.runway.field.id;
  const atAlternate = contact.runway && game.sortie.alternate === contact.runway.field.id;
  const gatesDone = game.nextRing >= game.rings.length;

  if (contact.runway) {
    game.landedAt = { field: contact.runway.field, grade };
    if ((atDestination || atAlternate) && gatesDone && game.tookOff) {
      game.diverted = atAlternate;
      // Wait for the rollout to finish before the report card.
      game.pendingFinish = true;
    } else if (atDestination && !gatesDone) {
      say(`Down at ${contact.runway.field.name}`, 'But gates remain — take off and finish the route', 3.4);
    } else {
      say(`Down at ${contact.runway.field.name}`, `Landing grade ${grade.grade} — ${grade.label}`, 3.2);
    }
  } else if (contact.kind === 'field') {
    say('Field landing', `Grade ${grade.grade}. Take off again when ready (W, then pull)`, 3.2);
  }
}

// When a finishing landing has rolled to a stop, show the report.
function checkPendingFinish() {
  if (game.pendingFinish && game.plane.onGround && game.plane.speed < 3) {
    game.pendingFinish = false;
    finishSortie(true, game.lastLanding?.contact);
  }
}

function finishSortie(success, contact) {
  const plane = game.plane;
  const sortie = game.sortie;
  let score = game.score;
  const rows = [];
  const gates = game.rings.filter((r) => r.done).length;
  rows.push({ label: `Gates threaded (${gates}/${game.rings.length})`, value: game.score });
  const smooth = Math.round(game.smoothBonus);
  if (smooth > 0) { rows.push({ label: 'Smooth flying', value: smooth }); score += smooth; }

  let grade = null;
  if (success && game.lastLanding) {
    grade = game.lastLanding.grade;
    const landingPoints = grade.points * 6;
    rows.push({ label: `Landing grade ${grade.grade} — ${grade.label}`, value: landingPoints });
    score += landingPoints;
    if (game.lastLanding.belly) { rows.push({ label: 'Belly landing repairs', value: -400 }); score -= 400; }
    const fuelBonus = Math.round(plane.fuel * 2);
    rows.push({ label: `Fuel remaining (${Math.round(plane.fuel)} L)`, value: fuelBonus });
    score += fuelBonus;
    if (sortie.parTime) {
      const timeBonus = Math.round(clamp((sortie.parTime - game.elapsed) * 2.2, -300, 600));
      rows.push({ label: `Time ${formatTime(game.elapsed)} (par ${formatTime(sortie.parTime)})`, value: timeBonus });
      score += timeBonus;
    }
    if (game.diverted) {
      const cut = -Math.round(score / 2);
      rows.push({ label: 'Diversion — half pay', value: cut });
      score += cut;
    }
  }
  if (plane.damage > 0) {
    const dmg = -Math.round(plane.damage * 6);
    rows.push({ label: `Airframe damage ${Math.round(plane.damage)}%`, value: dmg });
    score += dmg;
  }
  score = Math.max(0, Math.round(score));

  const stars = !success ? 0 : score >= 2400 ? 3 : score >= 1600 ? 2 : 1;
  game.report = {
    success,
    title: success ? (game.diverted ? 'Diverted — safely down' : 'Sortie complete') : 'Aircraft down',
    cause: success ? '' : (contact?.cause ?? 'The coast claimed another courier.'),
    rows, score, stars, grade,
    time: game.elapsed,
    maxG: game.maxG,
  };
  game.finished = true;
  game.screen = 'report';
  audio.update(plane, weather(), false);
  if (success) {
    audio.fanfare();
    const idx = SORTIES.indexOf(sortie);
    if (idx >= 0) {
      career.unlocked = Math.max(career.unlocked, Math.min(SORTIES.length, idx + 2));
      const prev = career.best[sortie.id];
      if (!prev || score > prev.score) career.best[sortie.id] = { score, stars };
      saveCareer();
    }
  }
}

// --- screens ---------------------------------------------------------------

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
function drawText(ctx, str, x, y, size, color = PALETTE.cream, align = 'center', weight = 650) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function wrapText(ctx, str, x, y, maxWidth, lineHeight, size, color, align = 'center') {
  ctx.font = `550 ${size}px ${FONT}`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => drawText(ctx, l, x, y + i * lineHeight, size, color, align, 550));
  return lines.length * lineHeight;
}

function button(ctx, id, x, y, w, h, label, opts = {}) {
  const hover = input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h * 0.28);
  ctx.fillStyle = opts.disabled ? 'rgba(40,52,64,0.75)'
    : hover ? 'rgba(255,180,84,0.92)' : 'rgba(20,34,46,0.82)';
  ctx.fill();
  ctx.strokeStyle = hover && !opts.disabled ? '#ffe9c4' : 'rgba(255,233,196,0.45)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  drawText(ctx, label, x + w / 2, y + h / 2, opts.size ?? h * 0.4,
    opts.disabled ? 'rgba(244,234,216,0.4)' : hover ? '#22303e' : PALETTE.cream, 'center', 750);
  if (!opts.disabled) game.buttons.push({ id, x, y, w, h });
}

function dim(ctx, w, h, alpha = 0.42) {
  ctx.fillStyle = `rgba(10,18,28,${alpha})`;
  ctx.fillRect(0, 0, w, h);
}

function drawTitle(ctx, w, h) {
  const s = h / 720;
  dim(ctx, w, h, 0.3);
  drawText(ctx, 'LANTERN COAST', w / 2, h * 0.17, 64 * s, PALETTE.cream, 'center', 850);
  drawText(ctx, 'C O U R I E R', w / 2, h * 0.17 + 58 * s, 34 * s, PALETTE.amber, 'center', 800);
  drawText(ctx, 'Mail, medicine and lamp oil for nine islands — flown by hand, judged by the landing.',
    w / 2, h * 0.17 + 104 * s, 17 * s, 'rgba(244,234,216,0.92)');
  const bw = 320 * s, bh = 54 * s;
  button(ctx, 'fly', w / 2 - bw / 2, h * 0.58, bw, bh, '✈  Fly the sorties', { size: 21 * s });
  button(ctx, 'free', w / 2 - bw / 2, h * 0.58 + bh + 14 * s, bw, bh, 'Free flight', { size: 20 * s });
  button(ctx, 'help', w / 2 - bw / 2, h * 0.58 + (bh + 14 * s) * 2, bw, bh, 'How to fly', { size: 20 * s });
  const done = Object.keys(career.best).length;
  drawText(ctx, done ? `Career: ${done}/${SORTIES.length} sorties flown · ${Object.values(career.best).reduce((a, b) => a + b.stars, 0)} ★`
    : 'Six sorties · crosswinds, storm fronts and one very patient lighthouse keeper',
    w / 2, h - 34 * s, 15 * s, 'rgba(244,234,216,0.8)');
}

function drawSelect(ctx, w, h) {
  const s = h / 720;
  dim(ctx, w, h, 0.55);
  drawText(ctx, 'CHOOSE YOUR SORTIE', w / 2, 62 * s, 34 * s, PALETTE.cream, 'center', 850);
  const cardW = Math.min(w * 0.86, 880 * s);
  const cardH = 74 * s;
  SORTIES.forEach((sortie, i) => {
    const x = w / 2 - cardW / 2;
    const y = 104 * s + i * (cardH + 12 * s);
    const locked = i + 1 > career.unlocked;
    const best = career.best[sortie.id];
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 14 * s);
    ctx.fillStyle = locked ? 'rgba(24,34,44,0.72)' : 'rgba(20,34,46,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,233,196,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    drawText(ctx, `${i + 1}`, x + 34 * s, y + cardH / 2, 30 * s, locked ? 'rgba(244,234,216,0.35)' : PALETTE.amber, 'center', 850);
    drawText(ctx, locked ? '??? — finish the previous sortie' : sortie.title, x + 72 * s, y + 26 * s, 21 * s,
      locked ? 'rgba(244,234,216,0.45)' : PALETTE.cream, 'left', 800);
    if (!locked) {
      drawText(ctx, `${sortie.subtitle} · wind ${sortie.wind.from}°/${sortie.wind.speed} m/s · par ${formatTime(sortie.parTime)}`,
        x + 72 * s, y + 52 * s, 14.5 * s, 'rgba(184,240,216,0.85)', 'left', 600);
      if (best) {
        drawText(ctx, `${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)}  ${best.score}`,
          x + cardW - 24 * s, y + cardH / 2, 19 * s, PALETTE.amber, 'right', 800);
      }
    }
    if (!locked) game.buttons.push({ id: `sortie:${i}`, x, y, w: cardW, h: cardH });
  });
  button(ctx, 'back', w / 2 - 110 * s, h - 66 * s, 220 * s, 46 * s, '← Title', { size: 18 * s });
}

function drawBrief(ctx, w, h) {
  const s = h / 720;
  const sortie = game.sortie;
  dim(ctx, w, h, 0.5);
  const cardW = Math.min(w * 0.8, 760 * s);
  const x = w / 2 - cardW / 2, y = h * 0.14;
  ctx.beginPath();
  ctx.roundRect(x, y, cardW, 400 * s, 20 * s);
  ctx.fillStyle = 'rgba(18,30,42,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,180,84,0.55)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  drawText(ctx, sortie.title.toUpperCase(), w / 2, y + 48 * s, 36 * s, PALETTE.cream, 'center', 850);
  drawText(ctx, sortie.subtitle, w / 2, y + 86 * s, 18 * s, PALETTE.amber, 'center', 700);
  wrapText(ctx, sortie.brief, w / 2, y + 132 * s, cardW - 90 * s, 26 * s, 17 * s, 'rgba(244,234,216,0.95)');
  const dest = sortie.destination ? airfieldById(sortie.destination) : null;
  const facts = [
    `Gates: ${sortie.rings.length || '—'}`,
    dest ? `Land: ${dest.name} (${dest.code})` : 'Land: anywhere',
    `Wind: ${sortie.wind.from}° at ${sortie.wind.speed} m/s${sortie.rain ? ' · rain' : ''}`,
    `Fuel: ${sortie.fuel} L`,
    sortie.parTime ? `Par: ${formatTime(sortie.parTime)}` : 'No clock',
  ].join('    ·    ');
  drawText(ctx, facts, w / 2, y + 268 * s, 15.5 * s, PALETTE.hud, 'center', 700);
  drawText(ctx, `Cargo: ${sortie.cargo}`, w / 2, y + 300 * s, 15.5 * s, 'rgba(244,234,216,0.85)');
  drawText(ctx, sortie.tip, w / 2, y + 334 * s, 14.5 * s, 'rgba(255,180,84,0.9)');
  const bw = 300 * s, bh = 56 * s;
  button(ctx, 'takeoff', w / 2 - bw - 12 * s, y + 428 * s, bw, bh, '✈  Start engines', { size: 21 * s });
  button(ctx, 'back', w / 2 + 12 * s, y + 428 * s, bw, bh, '← Sorties', { size: 20 * s });
}

function drawHelp(ctx, w, h) {
  const s = h / 720;
  dim(ctx, w, h, 0.62);
  const cardW = Math.min(w * 0.84, 820 * s);
  const x = w / 2 - cardW / 2, y = h * 0.09;
  ctx.beginPath();
  ctx.roundRect(x, y, cardW, 540 * s, 20 * s);
  ctx.fillStyle = 'rgba(18,30,42,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,180,84,0.5)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  drawText(ctx, 'HOW TO FLY', w / 2, y + 44 * s, 32 * s, PALETTE.cream, 'center', 850);
  const rows = [
    ['W / S or mouse wheel', 'Throttle up / down'],
    ['← → or A / D', 'Bank left / right (bank is how you turn)'],
    ['↑ / ↓', 'Push / pull the stick — ↓ climbs, ↑ descends'],
    ['Hold mouse + move', 'Fly with the mouse as a stick'],
    ['F', 'Flaps (slower, steeper approaches)'],
    ['G', 'Landing gear up / down'],
    ['Space / B', 'Wheel brakes on the ground'],
    ['C', 'Chase ⇄ cockpit camera'],
    ['Enter (stopped)', 'Refuel & repair at a strip'],
    ['P / Esc · R · M', 'Pause · restart sortie · mute'],
  ];
  rows.forEach(([key, what], i) => {
    const yy = y + (96 + i * 36) * s;
    drawText(ctx, key, x + cardW * 0.42, yy, 16.5 * s, PALETTE.amber, 'right', 750);
    drawText(ctx, what, x + cardW * 0.46, yy, 16.5 * s, PALETTE.cream, 'left', 600);
  });
  wrapText(ctx, 'Take off: full throttle (W), at ~65 knots pull (↓). Land: gear down (G), flaps (F), '
    + 'aim for the threshold, flare gently and let her settle. Too slow and the wing stalls — '
    + 'nose down, power on. The golden marker always points at your next gate or strip.',
    w / 2, y + 472 * s, cardW - 90 * s, 24 * s, 15.5 * s, 'rgba(184,240,216,0.92)');
  button(ctx, 'back', w / 2 - 130 * s, y + 548 * s, 260 * s, 50 * s, '← Back', { size: 19 * s });
}

function drawPaused(ctx, w, h) {
  const s = h / 720;
  dim(ctx, w, h, 0.5);
  drawText(ctx, 'PAUSED', w / 2, h * 0.3, 44 * s, PALETTE.cream, 'center', 850);
  drawText(ctx, `${game.sortie.title} · ${formatTime(game.elapsed)} · score ${game.score}`, w / 2, h * 0.3 + 48 * s, 18 * s, PALETTE.hud);
  const bw = 300 * s, bh = 54 * s;
  button(ctx, 'resume', w / 2 - bw / 2, h * 0.46, bw, bh, 'Resume flight', { size: 20 * s });
  button(ctx, 'restart', w / 2 - bw / 2, h * 0.46 + bh + 14 * s, bw, bh, 'Restart sortie', { size: 20 * s });
  button(ctx, 'quit', w / 2 - bw / 2, h * 0.46 + (bh + 14 * s) * 2, bw, bh, 'Abandon to title', { size: 20 * s });
}

function drawReport(ctx, w, h) {
  const s = h / 720;
  const report = game.report;
  if (!report) return;
  dim(ctx, w, h, 0.52);
  const cardW = Math.min(w * 0.8, 720 * s);
  const x = w / 2 - cardW / 2, y = h * 0.1;
  const cardH = (300 + report.rows.length * 32) * s;
  ctx.beginPath();
  ctx.roundRect(x, y, cardW, cardH, 20 * s);
  ctx.fillStyle = 'rgba(18,30,42,0.94)';
  ctx.fill();
  ctx.strokeStyle = report.success ? 'rgba(255,209,102,0.65)' : 'rgba(255,122,107,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  drawText(ctx, report.title.toUpperCase(), w / 2, y + 46 * s, 34 * s,
    report.success ? PALETTE.cream : PALETTE.hudBad, 'center', 850);
  if (report.cause) wrapText(ctx, report.cause, w / 2, y + 86 * s, cardW - 100 * s, 24 * s, 16 * s, 'rgba(244,234,216,0.9)');
  if (report.success) {
    drawText(ctx, `${'★'.repeat(report.stars)}${'☆'.repeat(3 - report.stars)}`, w / 2, y + 92 * s, 38 * s, PALETTE.amber, 'center', 850);
  }
  let yy = y + 138 * s;
  for (const row of report.rows) {
    drawText(ctx, row.label, x + 44 * s, yy, 16 * s, 'rgba(244,234,216,0.92)', 'left', 600);
    drawText(ctx, `${row.value >= 0 ? '+' : ''}${row.value}`, x + cardW - 44 * s, yy, 16 * s,
      row.value >= 0 ? PALETTE.hud : PALETTE.hudBad, 'right', 750);
    yy += 32 * s;
  }
  ctx.strokeStyle = 'rgba(255,233,196,0.35)';
  ctx.beginPath();
  ctx.moveTo(x + 40 * s, yy - 8 * s);
  ctx.lineTo(x + cardW - 40 * s, yy - 8 * s);
  ctx.stroke();
  drawText(ctx, 'TOTAL', x + 44 * s, yy + 22 * s, 20 * s, PALETTE.cream, 'left', 850);
  drawText(ctx, String(report.score), x + cardW - 44 * s, yy + 22 * s, 26 * s, PALETTE.amber, 'right', 850);
  drawText(ctx, `Flight time ${formatTime(report.time)} · max ${report.maxG.toFixed(1)} g · fuel left ${Math.round(game.plane.fuel)} L`,
    w / 2, yy + 58 * s, 14.5 * s, 'rgba(184,240,216,0.85)');
  const bw = 250 * s, bh = 54 * s;
  const idx = SORTIES.indexOf(game.sortie);
  const hasNext = report.success && idx >= 0 && idx + 1 < SORTIES.length;
  button(ctx, 'again', w / 2 - bw - 10 * s, y + cardH + 22 * s, bw, bh, 'Fly it again', { size: 20 * s });
  if (hasNext) button(ctx, 'next', w / 2 + 10 * s, y + cardH + 22 * s, bw, bh, `Next: ${SORTIES[idx + 1].title} →`, { size: 19 * s });
  else button(ctx, 'select', w / 2 + 10 * s, y + cardH + 22 * s, bw, bh, 'Sortie list', { size: 20 * s });
}

function handleButtons() {
  const click = input.takeClick();
  if (!click) return;
  audio.ensure();
  for (const b of game.buttons) {
    if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
      audio.click();
      activate(b.id);
      return;
    }
  }
}

function activate(id) {
  if (id === 'fly') game.screen = 'select';
  else if (id === 'free') { setupSortie(FREE_FLIGHT); game.screen = 'brief'; }
  else if (id === 'help') game.screen = 'help';
  else if (id === 'back') game.screen = game.screen === 'brief' ? 'select' : 'title';
  else if (id.startsWith('sortie:')) {
    setupSortie(SORTIES[Number(id.split(':')[1])]);
    game.screen = 'brief';
  } else if (id === 'takeoff') {
    setupSortie(game.sortie);
    game.screen = 'flying';
    game.mode = 'chase';
  } else if (id === 'resume') game.screen = 'flying';
  else if (id === 'restart' || id === 'again') { setupSortie(game.sortie); game.screen = 'flying'; }
  else if (id === 'quit') { setupSortie(SORTIES[0]); game.screen = 'title'; }
  else if (id === 'select') game.screen = 'select';
  else if (id === 'next') {
    const idx = SORTIES.indexOf(game.sortie);
    setupSortie(SORTIES[idx + 1]);
    game.screen = 'brief';
  }
}

// --- screenshot scenes -----------------------------------------------------
// ?shot=cover|gates|night|landing — deterministic poses so the entry
// screenshots show real gameplay: chase view, lit instruments, terrain,
// gates and strips. The scene still renders through the normal pipeline.
function applyShot(name) {
  const scenes = {
    cover: () => {
      setupSortie(SORTIES[0]);
      const p = game.plane;
      Object.assign(p, { x: 1620, y: 352, z: -1140, heading: rad(64), pitch: rad(3), roll: rad(-14), speed: 57, throttle: 0.72, gearDown: false, onGround: false, fuel: 118 });
      game.tookOff = true;
      game.rings[0].done = true; game.rings[1].done = true; game.nextRing = 2;
      game.elapsed = 96; game.score = 780;
      say('Gate 2/4', 'Dead centre — beautiful', 99);
    },
    gates: () => {
      setupSortie(SORTIES[2]);
      const p = game.plane;
      Object.assign(p, { x: 1280, y: 205, z: 1620, heading: rad(138), pitch: rad(-2), roll: rad(18), speed: 52, throttle: 0.66, gearDown: false, onGround: false, fuel: 104 });
      game.tookOff = true;
      game.rings[0].done = true; game.nextRing = 1;
      game.elapsed = 121; game.score = 460;
      say('Gate 1/5', '+460', 99);
    },
    night: () => {
      setupSortie(SORTIES[4]);
      const p = game.plane;
      Object.assign(p, { x: -330, y: 250, z: 3260, heading: rad(194), pitch: rad(-3), roll: rad(6), speed: 55, throttle: 0.6, gearDown: false, onGround: false, fuel: 96 });
      game.tookOff = true;
      game.rings.forEach((r) => { r.done = true; }); game.nextRing = game.rings.length;
      game.elapsed = 178; game.score = 910;
      game.mode = 'cockpit';
      say('All gates clear', 'Now land at Southmere Field', 99);
    },
    landing: () => {
      setupSortie(SORTIES[0]);
      const field = airfieldById('kite');
      const hdg = rad(field.heading);
      const p = game.plane;
      Object.assign(p, {
        x: field.x - Math.sin(hdg) * 390, y: field.elev + 66, z: field.z + Math.cos(hdg) * 390,
        heading: hdg, pitch: rad(-4), roll: rad(4), speed: 34, throttle: 0.34,
        gearDown: true, flaps: 2, onGround: false, fuel: 88,
      });
      game.tookOff = true;
      game.rings.forEach((r) => { r.done = true; });
      game.nextRing = game.rings.length;
      game.elapsed = 264; game.score = 1490;
      say('Final approach', 'Kite Strip — gear down, flaps full', 99);
    },
  };
  (scenes[name] ?? scenes.cover)();
  game.screen = 'flying';
  game.hintT = 0;
  game.shotFrozen = true;
}

if (shotMode) applyShot(shotMode);

// --- main loop -------------------------------------------------------------

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  game.time += dt;
  const w = canvas.width, h = canvas.height;
  const ctx = renderer.ctx;
  game.buttons = [];

  const flying = game.screen === 'flying';
  if (flying && !game.shotFrozen) {
    updateFlight(dt);
    checkPendingFinish();
  } else {
    input.takeActions();
    audio.update(game.plane, weather(), false);
  }
  if (game.messageT > 0 && !game.shotFrozen) game.messageT -= dt;
  if (game.hintT > 0) game.hintT -= dt;

  const sky = (game.screen === 'title' || game.screen === 'select' || game.screen === 'help') ? SKIES.dusk : SKIES[game.sortie.sky];
  const mode = game.screen === 'title' || game.screen === 'select' || game.screen === 'help'
    ? 'menu' : game.mode;
  if (mode === 'menu') {
    Object.assign(game.plane, {
      x: 620, y: 310, z: 760, heading: rad(148), pitch: rad(2), roll: rad(-10),
      speed: 56, throttle: 0.68, gearDown: false, onGround: false,
    });
    game.plane.propAngle += dt * 34;
  }
  const cam = renderer.draw({
    plane: game.plane,
    sky,
    rings: game.rings,
    nextRing: game.nextRing,
    time: game.time,
    dt,
    mode,
    wind: weather(),
    rain: Boolean(game.sortie.rain) && flying,
  });

  if (flying || game.screen === 'paused' || game.screen === 'report') {
    const plane = game.plane;
    const destField = game.sortie.destination ? airfieldById(game.sortie.destination) : null;
    const agl = plane.y - Math.max(terrainHeight(plane.x, plane.z), 0);
    drawHUD(ctx, w, h, {
      plane,
      mode: game.mode,
      sortieTitle: game.sortie.title,
      objectiveLines: objectiveLines(),
      elapsed: game.elapsed,
      parTime: game.sortie.parTime,
      score: game.score,
      rings: game.rings,
      nextRing: game.nextRing,
      destination: game.sortie.destination,
      target: currentTarget(),
      message: game.message,
      subMessage: game.subMessage,
      messageT: game.messageT,
      hint: game.hint,
      hintT: game.hintT,
      gearWarning: Boolean(destField && !plane.gearDown && !plane.onGround && agl < 130
        && Math.hypot(plane.x - destField.x, plane.z - destField.z) < 1400),
    }, cam);
  }

  if (game.screen === 'title') drawTitle(ctx, w, h);
  else if (game.screen === 'select') drawSelect(ctx, w, h);
  else if (game.screen === 'brief') drawBrief(ctx, w, h);
  else if (game.screen === 'help') drawHelp(ctx, w, h);
  else if (game.screen === 'paused') drawPaused(ctx, w, h);
  else if (game.screen === 'report') drawReport(ctx, w, h);

  handleButtons();
}
requestAnimationFrame(frame);

// First gesture unlocks audio.
window.addEventListener('pointerdown', () => audio.ensure(), { once: true });
window.addEventListener('keydown', () => audio.ensure(), { once: true });
