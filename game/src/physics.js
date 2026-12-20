// Arcade flight model with honest trade-offs: throttle buys speed or
// height, bank buys turn rate at the cost of lift, flaps and gear buy
// slow flight at the cost of drag, and the wind is always somebody's
// problem on final. No tables, no lookup — a handful of coupled rates
// integrated per frame, tuned so a keyboard pilot feels weight.

import { PLANE, WORLD, clamp, lerp, rad, smoothstep } from './config.js';
import { terrainHeight, runwayAt } from './world.js';

export function newAircraft(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: rad(start.heading), // radians, 0 = north, clockwise
    pitch: 0, roll: 0,
    speed: start.speed ?? 0,     // m/s along the flight path
    vy: 0,                        // vertical speed, m/s (derived, for HUD)
    throttle: start.throttle ?? 0,
    flaps: 0,                     // 0, 1, 2
    gearDown: true,
    fuel: PLANE.tankLitres,
    damage: 0,                    // 0..100
    onGround: start.onGround ?? false,
    stalled: false,
    buffet: 0,                    // 0..1 stall/turbulence shake
    gLoad: 1,
    propAngle: 0,
    groundSpeed: 0,
    airTime: 0,
  };
}

// controls: { pitchInput -1..1 (positive = nose up), rollInput -1..1,
//             throttleDelta, brake bool }
// weather:  { windX, windZ (m/s the air moves toward), gust, turbulence }
export function stepFlight(plane, controls, weather, dt, time) {
  const stallSpeed = plane.flaps === 2 ? PLANE.stallSpeedFlaps
    : plane.flaps === 1 ? (PLANE.stallSpeed + PLANE.stallSpeedFlaps) / 2
    : PLANE.stallSpeed;
  const speedRatio = plane.speed / stallSpeed;
  plane.stalled = !plane.onGround && speedRatio < 1.02 && plane.speed > 1;

  // --- attitude -----------------------------------------------------------
  // Control authority fades at low speed; a stalled wing drops its nose.
  const authority = clamp(plane.speed / 42, 0.25, 1.15);
  const targetRoll = controls.rollInput * rad(58) * authority;
  plane.roll = lerp(plane.roll, targetRoll, 1 - Math.exp(-dt * 3.2));
  if (plane.onGround) plane.roll = lerp(plane.roll, 0, 1 - Math.exp(-dt * 6));

  const pitchRate = controls.pitchInput * rad(17) * authority;
  plane.pitch = clamp(plane.pitch + pitchRate * dt, rad(-36), rad(27));
  if (plane.stalled) plane.pitch = lerp(plane.pitch, rad(-14), 1 - Math.exp(-dt * 1.6));
  if (plane.onGround) plane.pitch = lerp(plane.pitch, plane.speed > stallSpeed * 1.05 ? rad(9) : 0, 1 - Math.exp(-dt * 2.4));

  // Coordinated turn: heading rate from bank, the way real wings do it.
  if (!plane.onGround && plane.speed > 6) {
    const turnRate = (9.81 * Math.tan(clamp(plane.roll, rad(-62), rad(62)))) / Math.max(plane.speed, 18);
    plane.heading += turnRate * dt * (plane.stalled ? 0.45 : 1);
  } else if (plane.onGround && plane.speed > 3) {
    // Nosewheel steering at taxi speed, rudder as speed builds.
    plane.heading += controls.rollInput * rad(16) * dt * clamp(plane.speed / 22, 0.15, 0.8);
  }
  plane.gLoad = plane.onGround ? 1 : 1 / Math.max(0.45, Math.cos(plane.roll));

  // --- energy -------------------------------------------------------------
  plane.throttle = clamp(plane.throttle + controls.throttleDelta, 0, 1);
  const engineAlive = plane.fuel > 0 && plane.damage < 92;
  const altitudeFactor = 1 - smoothstep(1400, WORLD.ceiling, plane.y) * 0.45;
  const thrust = engineAlive ? plane.throttle * 9.6 * altitudeFactor : 0;

  const dragClean = 0.0019 * plane.speed * plane.speed;
  const dragFlaps = plane.flaps * 0.35 * smoothstep(20, 55, plane.speed);
  const dragGear = plane.gearDown ? 0.5 * smoothstep(25, 70, plane.speed) : 0;
  const dragTurn = Math.max(0, plane.gLoad - 1) * 1.5;
  const gravityAlongPath = -9.81 * Math.sin(plane.pitch) * (plane.onGround ? 0.25 : 1);

  let accel = thrust - dragClean - dragFlaps - dragGear - dragTurn + gravityAlongPath;
  if (plane.onGround) {
    accel -= 0.55;                                   // rolling resistance
    if (controls.brake) accel -= 6.5;
    if (plane.speed < 0.4 && plane.throttle < 0.08) accel = Math.min(accel, 0);
  }
  plane.speed = clamp(plane.speed + accel * dt, 0, 118);

  // Fuel burn follows the throttle lever, with an idle sip.
  if (engineAlive) plane.fuel = Math.max(0, plane.fuel - (0.03 + plane.throttle * PLANE.burnAtFull) * dt);

  // --- motion -------------------------------------------------------------
  const fx = Math.sin(plane.heading), fz = -Math.cos(plane.heading);
  const climbAngle = plane.onGround ? 0 : plane.pitch * clamp(speedRatio, 0.35, 1);
  const horizontal = plane.speed * Math.cos(climbAngle);
  // Sink when slow: below best-glide the wing stops paying rent.
  const sink = plane.onGround ? 0 : Math.max(0, (1.12 - speedRatio)) * 14 + (plane.flaps === 2 ? 0.6 : 0);
  plane.vy = plane.onGround ? 0 : plane.speed * Math.sin(climbAngle) - sink;

  // Gusts: layered sines, stronger with weather.turbulence, plus a
  // mechanical bump when skimming rough ground in a blow.
  const gustPhase = time * 1.7 + plane.x * 0.004 + plane.z * 0.003;
  const gust = (Math.sin(gustPhase) + Math.sin(gustPhase * 2.63) * 0.6) * weather.gust;
  const bump = weather.turbulence * clamp(1 - (plane.y - terrainHeight(plane.x, plane.z)) / 220, 0, 1);

  plane.x += (fx * horizontal + weather.windX + gust * 0.4) * dt;
  plane.z += (fz * horizontal + weather.windZ + gust * 0.3) * dt;
  plane.y += plane.vy * dt + (weather.turbulence * Math.sin(time * 3.1 + plane.x * 0.01) * 2.2 + bump * Math.sin(time * 5.3) * 1.6) * dt;
  plane.groundSpeed = Math.hypot(fx * horizontal + weather.windX, fz * horizontal + weather.windZ);
  plane.propAngle += dt * (4 + plane.throttle * 46) * (engineAlive ? 1 : 0.12);
  if (!plane.onGround) plane.airTime += dt;

  // Stall buffet + turbulence shake, for camera and sound.
  plane.buffet = clamp(
    (plane.stalled ? 0.75 : smoothstep(1.18, 1.02, speedRatio) * 0.4) + weather.turbulence * 0.35 + bump * 0.3,
    0, 1,
  );

  // Overspeeding with gear or flaps out worries the airframe.
  if (plane.gearDown && plane.speed > PLANE.gearSpeedLimit + 14) plane.damage = Math.min(100, plane.damage + dt * 1.2);
  if (plane.flaps > 0 && plane.speed > PLANE.flapSpeedLimit + 16) plane.damage = Math.min(100, plane.damage + dt * 1.6);

  return { stallSpeed, engineAlive };
}

// Touchdown / terrain contact assessment. Called when the aircraft reaches
// the surface; returns an event the game turns into a landing grade, a
// splash, or a crash report. `surfaceY` is terrain or sea level.
export function assessContact(plane) {
  const ground = terrainHeight(plane.x, plane.z);
  const overWater = ground < 0;
  const surfaceY = overWater ? 0 : ground;
  if (plane.y > surfaceY + 2.2) return null; // still flying (gear height)

  const runway = overWater ? null : runwayAt(plane.x, plane.z);
  const sink = -plane.vy;
  const bank = Math.abs(plane.roll);
  const result = {
    surfaceY, overWater, runway,
    sink, bankDeg: (bank * 180) / Math.PI,
    speed: plane.speed,
    centreOffset: runway ? Math.abs(runway.across) : null,
    along: runway ? runway.along : null,
  };

  if (plane.speed > 78) return { ...result, kind: 'crash', cause: 'Touched down far too fast for the airframe.' };
  if (sink > 7.5) return { ...result, kind: 'crash', cause: 'The descent was never arrested — a hard, flat arrival.' };
  if (bank > rad(24)) return { ...result, kind: 'crash', cause: 'A wingtip dug in first and cartwheeled the aircraft.' };
  if (!overWater && !runway && plane.speed > 34) {
    return { ...result, kind: 'crash', cause: 'Rough ground at speed: the gear folded and the nose went over.' };
  }
  if (overWater && plane.gearDown && plane.speed > 46) {
    return { ...result, kind: 'crash', cause: 'Wheels-down on water at speed — the sea grabbed and flipped her.' };
  }
  if (sink > 4.2) return { ...result, kind: 'hard', cause: 'A firm arrival; the gear took the argument.' };
  return { ...result, kind: overWater ? 'splash' : runway ? 'runway' : 'field', cause: '' };
}

// Landing grade from a contact assessment: S is a greaser on the centreline.
export function gradeLanding(contact) {
  if (!contact || contact.kind === 'crash') return { grade: '—', points: 0, label: 'No landing' };
  let points = 100;
  points -= clamp((contact.sink - 0.6) * 13, 0, 55);
  if (contact.centreOffset !== null) points -= clamp(contact.centreOffset * 1.5, 0, 30);
  else points -= 18; // off-runway arrival
  points -= clamp((contact.speed - 30) * 0.9, 0, 25);
  points -= clamp(contact.bankDeg - 3, 0, 20);
  points = Math.round(clamp(points, 0, 100));
  const grade = points >= 90 ? 'S' : points >= 78 ? 'A' : points >= 62 ? 'B' : points >= 45 ? 'C' : 'D';
  const label = {
    S: 'Greaser — the passengers applauded',
    A: 'Smooth and centred',
    B: 'Safe, with a bounce of character',
    C: 'Firm. The cargo felt that one',
    D: 'Walked away from it. Barely a landing',
  }[grade];
  return { grade, points, label };
}
