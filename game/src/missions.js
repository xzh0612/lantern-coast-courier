// Six sorties over the Lantern Coast, plus free flight. A sortie is a
// start (parked or airborne), a chain of ring gates, a destination strip,
// and the weather that makes it interesting. Rings sit on believable
// routes — harbour mouths, ridge saddles, lighthouse shoulders — so the
// flying itself tells you where you are.

import { airfieldById } from './world.js';

// Ring helper: position + the heading a pilot crosses it on (for the
// chevrons and the pass test) + radius.
const ring = (x, y, z, heading, radius = 34) => ({ x, y, z, heading, radius });

export const SORTIES = [
  {
    id: 'dawn-mail',
    title: 'Dawn Mail',
    subtitle: 'First light over Homeport',
    brief: 'The morning mail goes to Kite Town. Climb out of Homeport, thread the harbour rings, cross the strait and put her down on Kite Strip before the kettle boils.',
    sky: 'dawn',
    start: { field: 'home', airborne: false },
    destination: 'kite',
    wind: { from: 240, speed: 3, gust: 0.6, turbulence: 0.05 },
    parTime: 300,
    fuel: 140,
    rings: [
      ring(420, 190, -260, 55),
      ring(1180, 300, -820, 62),
      ring(1880, 360, -1300, 70),
      ring(2380, 300, -1560, 105, 38),
    ],
    cargo: 'Mail sacks and one birthday cake',
    tip: 'W/S throttle · arrows or mouse to fly · F flaps · G gear · C camera',
  },
  {
    id: 'medicine-run',
    title: 'Medicine Run',
    subtitle: 'Fragile cargo, Saltmarsh waiting',
    brief: 'Insulin for the Saltmarsh clinic, packed in ice that is already melting. Fast is good; smooth is mandatory. Every hard knock spoils the cargo and the score.',
    sky: 'morning',
    start: { field: 'home', airborne: false },
    destination: 'salt',
    wind: { from: 300, speed: 5, gust: 1.0, turbulence: 0.1 },
    parTime: 270,
    fuel: 120,
    fragile: true,
    rings: [
      ring(-760, 240, -420, 305),
      ring(-1560, 320, -900, 298),
      ring(-2180, 220, -1150, 285, 38),
    ],
    cargo: 'Insulin in melting ice — keep her smooth',
    tip: 'Fragile cargo: bank gently, land like the runway is made of eggshells.',
  },
  {
    id: 'lighthouse-keeper',
    title: 'The Lighthouse Keeper',
    subtitle: 'Low work in a crosswind',
    brief: 'The Lantern Rock keeper needs lamp oil and a newspaper. Fly the low rings around the rock, mind the crosswind off the water, then home to Homeport for tea.',
    sky: 'noon',
    start: { field: 'home', airborne: false },
    destination: 'home',
    wind: { from: 90, speed: 9, gust: 2.2, turbulence: 0.22 },
    parTime: 330,
    fuel: 140,
    rings: [
      ring(900, 200, 900, 135),
      ring(1560, 170, 1960, 140, 30),
      ring(2150, 150, 2560, 205, 30),
      ring(1500, 210, 2900, 268, 34),
      ring(700, 260, 1500, 322),
    ],
    cargo: 'Lamp oil, newspaper, strong opinions about weather',
    tip: 'Crosswind landing: crab into wind, straighten with rudder (A/D) late.',
  },
  {
    id: 'storm-front',
    title: 'Storm Front',
    subtitle: 'The Anvil, or divert — your call',
    brief: 'A front is sitting on the Anvil Shelf and the mining camp wants its payroll. The shelf strip is short, high and gusty. Saltmarsh is long and calm, but a diversion pays half. Decide like a captain.',
    sky: 'storm',
    start: { field: 'kite', airborne: false },
    destination: 'anvil',
    alternate: 'salt',
    wind: { from: 200, speed: 13, gust: 4.5, turbulence: 0.55 },
    parTime: 360,
    fuel: 130,
    rain: true,
    rings: [
      ring(1900, 520, -2600, 325),
      ring(1250, 640, -3400, 318),
      ring(880, 560, -3780, 342, 36),
    ],
    cargo: 'Payroll in a tin box. The camp is watching the sky',
    tip: 'Turbulence steals speed in the climb. Keep a margin above the stall.',
  },
  {
    id: 'night-lanterns',
    title: 'Night Lanterns',
    subtitle: 'Southmere by lamplight',
    brief: 'Festival night at Southmere and the lanterns must arrive lit — which they will not, so arrive anyway. Follow the glowing gates down the coast and land by runway lights and nerve.',
    sky: 'night',
    start: { field: 'home', airborne: false },
    destination: 'south',
    wind: { from: 160, speed: 4, gust: 0.8, turbulence: 0.08 },
    parTime: 330,
    fuel: 140,
    rings: [
      ring(500, 320, 1250, 168),
      ring(180, 380, 2400, 185),
      ring(-260, 300, 3450, 196, 38),
    ],
    cargo: 'Paper lanterns, unlit, plus matches (separate box)',
    tip: 'At night the horizon lies. Trust the attitude indicator (bottom centre).',
  },
  {
    id: 'typhoon-eve',
    title: 'Typhoon Eve',
    subtitle: 'Last flight before the blow',
    brief: 'Typhoon No. 9 makes landfall at midnight. One last circuit: warn the Skerries, drop supplies at Gullroost light, and get home on whatever fuel the gauge is honest about. The wind will not be.',
    sky: 'dusk',
    start: { field: 'home', airborne: true, altitude: 420, speed: 56 },
    destination: 'home',
    wind: { from: 130, speed: 16, gust: 6, turbulence: 0.7 },
    parTime: 540,
    fuel: 95,
    rain: true,
    rings: [
      ring(1700, 380, 500, 95),
      ring(3400, 340, 700, 88, 36),
      ring(4300, 300, 250, 300, 32),
      ring(2200, 460, -900, 285),
      ring(-400, 520, -500, 262),
      ring(-2600, 380, 700, 240, 34),
      ring(-1900, 420, 1900, 110),
      ring(-500, 380, 1200, 60, 38),
    ],
    cargo: 'Storm warnings, batteries, and everyone\'s last letters home',
    tip: 'Fuel is the mission. Throttle back in the descent; every litre is range.',
  },
];

export const FREE_FLIGHT = {
  id: 'free',
  title: 'Free Flight',
  subtitle: 'The whole coast, no timetable',
  brief: 'No cargo, no clock. Take off from Homeport, visit any strip, splash down in a harbour if the mood takes you. The coast is yours until the fuel runs out.',
  sky: 'dusk',
  start: { field: 'home', airborne: false },
  destination: null,
  wind: { from: 220, speed: 4, gust: 1.0, turbulence: 0.1 },
  parTime: 0,
  fuel: 140,
  rings: [],
  cargo: 'Nothing but sandwiches',
  tip: 'Press Enter on the ground to refuel and repair at any strip.',
};

// Where an aircraft starts for a sortie: parked at the threshold facing
// down the runway, or already flying on a sensible heading.
export function startPose(sortie) {
  const field = airfieldById(sortie.start.field);
  const hdg = (field.heading * Math.PI) / 180;
  const fx = Math.sin(hdg), fz = -Math.cos(hdg);
  if (sortie.start.airborne) {
    return {
      x: field.x + fx * 900,
      y: field.elev + (sortie.start.altitude ?? 400),
      z: field.z + fz * 900,
      heading: field.heading,
      speed: sortie.start.speed ?? 54,
      throttle: 0.62,
      onGround: false,
    };
  }
  const back = field.length / 2 - 46;
  return {
    x: field.x - fx * back,
    y: field.elev + 2.2,
    z: field.z - fz * back,
    heading: field.heading,
    speed: 0,
    throttle: 0,
    onGround: true,
  };
}

// Wind vector the air moves TOWARD, from a meteorological FROM direction.
export function windVector(wind) {
  const toward = ((wind.from + 180) % 360) * (Math.PI / 180);
  return {
    windX: Math.sin(toward) * wind.speed,
    windZ: -Math.cos(toward) * wind.speed,
    gust: wind.gust,
    turbulence: wind.turbulence,
  };
}
