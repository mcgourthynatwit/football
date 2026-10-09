// Baseball's player archetypes (PLAN §3): each position's playing styles, as tilts on its key attributes.
import type { Archetype } from '../../engine/archetypes';
import type { BaseballPos } from './keys';

const SLUGGER: Archetype = { id: 'slugger', name: 'Slugger', blurb: 'Lives for the long ball; the strikeouts come with it.', tilt: { pow: 1, con: -0.5, avk: -0.7 } };
const CONTACT: Archetype = {
  id: 'contact',
  name: 'Contact Hitter',
  blurb: 'Puts the bat on the ball and sprays line drives; not much loft.',
  tilt: { con: 1, avk: 0.8, pow: -0.7 },
};
const PATIENT: Archetype = { id: 'patient', name: 'Table Setter', blurb: 'Grinds at-bats, takes his walks and gets on base.', tilt: { eye: 1, avk: 0.4, pow: -0.6 } };
const SPEEDSTER: Archetype = {
  id: 'speedster',
  name: 'Speedster',
  blurb: 'Changes games with his legs, on the bases and in the field.',
  tilt: { spd: 1, bsr: 0.7, rng: 0.4, pow: -0.8 },
};
const GLOVE: Archetype = {
  id: 'glove-first',
  name: 'Glove First',
  blurb: 'Saves runs with his defense; the bat is a work in progress.',
  tilt: { fld: 1, rng: 0.8, con: -0.6, pow: -0.6 },
};
const CANNON: Archetype = { id: 'cannon', name: 'Cannon Arm', blurb: 'Nobody runs on him; the throws carry.', tilt: { arm: 1, fld: 0.3, con: -0.5 } };

export const ARCHETYPES: Record<BaseballPos, Archetype[]> = {
  C: [
    { id: 'game-caller', name: 'Game Caller', blurb: 'Frames, blocks and runs a staff; anything he hits is a bonus.', tilt: { frm: 1, blk: 0.8, con: -0.6, pow: -0.5 } },
    {
      id: 'bat-first-c',
      name: 'Bat-First Catcher',
      blurb: 'A hitter who catches; pitchers lose some strikes with him behind the plate.',
      tilt: { con: 0.8, pow: 0.8, frm: -0.8, blk: -0.6 },
    },
    CANNON,
  ],
  '1B': [SLUGGER, CONTACT, PATIENT],
  '2B': [CONTACT, SPEEDSTER, GLOVE],
  '3B': [SLUGGER, GLOVE, CANNON],
  SS: [
    GLOVE,
    SPEEDSTER,
    { id: 'offensive-ss', name: 'Offensive Shortstop', blurb: 'An impact bat at a premium spot; the glove is just adequate.', tilt: { con: 0.7, pow: 0.7, fld: -0.6, rng: -0.5 } },
  ],
  LF: [SLUGGER, CONTACT, PATIENT],
  CF: [
    SPEEDSTER,
    GLOVE,
    { id: 'power-speed', name: 'Power-Speed', blurb: 'Hits it out and steals bases; strikes out plenty doing both.', tilt: { pow: 0.7, spd: 0.7, avk: -0.8, eye: -0.4 } },
  ],
  RF: [SLUGGER, CANNON, CONTACT],
  DH: [SLUGGER, CONTACT, PATIENT],
  SP: [
    { id: 'power-pitcher', name: 'Power Pitcher', blurb: 'Overpowers hitters with velocity and a hammer; walks his share.', tilt: { vel: 1, stf: 0.7, ctl: -0.7, mov: -0.3 } },
    { id: 'finesse', name: 'Finesse', blurb: 'Lives on the corners and changes speeds; gets outs without the radar gun.', tilt: { ctl: 1, mov: 0.6, vel: -0.9 } },
    { id: 'groundballer', name: 'Groundballer', blurb: 'Sinks the ball, gets grounders and keeps it in the park.', tilt: { mov: 1, ctl: 0.4, stf: -0.7 } },
    { id: 'workhorse', name: 'Workhorse', blurb: 'Takes the ball every fifth day and goes deep; nothing flashy.', tilt: { sta: 1, ctl: 0.4, stf: -0.6, vel: -0.4 } },
  ],
  RP: [
    { id: 'flamethrower', name: 'Flamethrower', blurb: 'Triple digits out of the pen; the strike zone is optional.', tilt: { vel: 1, stf: 0.5, ctl: -0.9 } },
    { id: 'strikeout-artist', name: 'Strikeout Artist', blurb: 'A breaking ball nobody squares up.', tilt: { stf: 1, vel: 0.3, mov: -0.6 } },
    { id: 'pitch-to-contact', name: 'Contact Manager', blurb: 'Throws strikes and lets the defense work.', tilt: { ctl: 1, mov: 0.6, stf: -0.8 } },
  ],
};
