// Football's player archetypes (PLAN §3): each position's playing styles, as tilts on its key attributes.
import type { Archetype } from '../../engine/archetypes';
import type { FootballPos } from './keys';

const PASS_PRO: Archetype = {
  id: 'pass-pro',
  name: 'Pass Protector',
  blurb: 'Light feet and balance in pass protection; less of a mauler in the run game.',
  tilt: { pbk: 1, agi: 0.6, rbk: -0.8, str: -0.4 },
};
const ROAD_GRADER: Archetype = {
  id: 'road-grader',
  name: 'Road Grader',
  blurb: 'Moves people off the ball in the run game; can be exposed by speed.',
  tilt: { rbk: 1, str: 0.8, pbk: -0.8, agi: -0.6 },
};
const BIG_LEG = (what: string): Archetype => ({ id: 'big-leg', name: 'Big Leg', blurb: `Rare leg strength; ${what} can come and go.`, tilt: { kpw: 1, kac: -0.8 } });

export const ARCHETYPES: Record<FootballPos, Archetype[]> = {
  QB: [
    {
      id: 'field-general',
      name: 'Field General',
      blurb: 'Wins with anticipation and ball placement rather than tools.',
      tilt: { awr: 1, sac: 0.6, mac: 0.4, thp: -0.4, spd: -0.6, elu: -0.4 },
    },
    { id: 'gunslinger', name: 'Gunslinger', blurb: 'Big arm that attacks every level; will force throws into tight windows.', tilt: { thp: 1, dac: 1, sac: -0.6, awr: -0.6 } },
    {
      id: 'dual-threat',
      name: 'Dual-Threat',
      blurb: 'Extends plays and punishes defenses with his legs; the passing can run hot and cold.',
      tilt: { spd: 1, agi: 0.8, elu: 0.8, mac: -0.4, dac: -0.4, awr: -0.6 },
    },
    {
      id: 'pocket-passer',
      name: 'Pocket Passer',
      blurb: 'Accurate rhythm thrower from a clean pocket; limited as a runner.',
      tilt: { sac: 0.8, mac: 0.8, dac: 0.4, spd: -0.8, agi: -0.6, elu: -0.6 },
    },
  ],
  RB: [
    { id: 'power', name: 'Power Back', blurb: 'Downhill runner who breaks tackles and wears a defense down.', tilt: { btk: 1, str: 1, bsc: 0.4, spd: -0.6, elu: -0.6, agi: -0.4 } },
    { id: 'speed', name: 'Speed Back', blurb: 'Home-run hitter; one crease and he is gone.', tilt: { spd: 1, agi: 0.6, btk: -0.6, str: -0.8 } },
    { id: 'elusive', name: 'Elusive Back', blurb: 'Makes the first man miss and creates yards on his own.', tilt: { elu: 1, agi: 0.8, str: -0.8, btk: -0.4 } },
    { id: 'receiving', name: 'Receiving Back', blurb: 'Third-down weapon out of the backfield with reliable hands.', tilt: { cth: 1, awr: 0.6, btk: -0.6, str: -0.6 } },
  ],
  WR: [
    { id: 'deep-threat', name: 'Deep Threat', blurb: 'Stretches the field vertically and pulls safeties deep.', tilt: { spd: 1, rte: -0.5, cth: -0.4, str: -0.3 } },
    { id: 'possession', name: 'Possession', blurb: 'Strong hands and body control; moves the chains in traffic.', tilt: { cth: 1, rte: 0.6, str: 0.6, spd: -0.8, elu: -0.4 } },
    { id: 'slot', name: 'Slot', blurb: 'Quick in and out of breaks; separates underneath.', tilt: { agi: 1, rte: 0.6, elu: 0.6, str: -0.8, spd: -0.4 } },
  ],
  TE: [
    { id: 'receiving', name: 'Receiving TE', blurb: 'A big receiver more than a blocker; creates matchup problems.', tilt: { cth: 1, rte: 0.8, spd: 0.6, rbk: -1, pbk: -0.6 } },
    { id: 'blocking', name: 'Blocking TE', blurb: 'An extra lineman in the run game; a limited target.', tilt: { rbk: 1, pbk: 0.8, str: 0.8, cth: -0.8, rte: -0.8, spd: -0.4 } },
  ],
  OT: [PASS_PRO, ROAD_GRADER],
  IOL: [PASS_PRO, ROAD_GRADER],
  EDGE: [
    { id: 'speed-rusher', name: 'Speed Rusher', blurb: 'Wins with get-off and bend around the edge.', tilt: { spd: 1, prs: 0.6, agi: 0.6, str: -0.8, rds: -0.6 } },
    { id: 'power-rusher', name: 'Power Rusher', blurb: 'Collapses the pocket with length and power.', tilt: { str: 1, prs: 0.6, spd: -0.8, agi: -0.4 } },
    { id: 'edge-setter', name: 'Edge Setter', blurb: 'Sets a hard edge against the run; the pass-rush plan is thin.', tilt: { rds: 1, tkl: 0.8, prs: -0.8, spd: -0.4 } },
  ],
  DT: [
    { id: 'run-stuffer', name: 'Run Stuffer', blurb: 'Eats double teams and clogs running lanes.', tilt: { rds: 1, str: 0.8, prs: -1 } },
    { id: 'interior-rusher', name: 'Interior Rusher', blurb: 'Quick first step; lives in the backfield.', tilt: { prs: 1, rds: -0.8, str: -0.4 } },
  ],
  LB: [
    { id: 'thumper', name: 'Thumper', blurb: 'Downhill run defender who arrives with bad intentions.', tilt: { tkl: 1, rds: 1, zcv: -0.8, mcv: -0.6, spd: -0.4 } },
    { id: 'coverage', name: 'Coverage LB', blurb: 'Rangy in space; can carry backs and tight ends.', tilt: { zcv: 1, mcv: 0.8, spd: 0.6, rds: -0.8, tkl: -0.6 } },
    { id: 'blitzer', name: 'Blitzer', blurb: 'Most dangerous going forward; a pressure specialist.', tilt: { prs: 1, spd: 0.6, zcv: -0.6, mcv: -0.6, awr: -0.4 } },
    { id: 'signal-caller', name: 'Signal Caller', blurb: 'Diagnoses fast and keeps the defense lined up.', tilt: { awr: 1, tkl: 0.4, spd: -0.6, prs: -0.4 } },
  ],
  CB: [
    { id: 'press-man', name: 'Press Man', blurb: 'Mirrors receivers in man coverage; wants to be on an island.', tilt: { mcv: 1, spd: 0.6, zcv: -0.8, tkl: -0.4, awr: -0.4 } },
    { id: 'zone', name: 'Zone Corner', blurb: 'Reads the quarterback and breaks on the ball in zone.', tilt: { zcv: 1, awr: 0.8, mcv: -0.8, spd: -0.6 } },
    { id: 'nickel', name: 'Nickel', blurb: 'Quick-twitch inside defender who tackles well.', tilt: { agi: 1, tkl: 0.6, spd: -0.6, mcv: -0.2 } },
  ],
  S: [
    { id: 'center-fielder', name: 'Center Fielder', blurb: 'Range from the deep middle; takes away the big play.', tilt: { zcv: 1, spd: 0.8, tkl: -0.8, rds: -0.6 } },
    { id: 'box', name: 'Box Safety', blurb: 'Plays like an extra linebacker near the line.', tilt: { tkl: 1, rds: 1, zcv: -0.8, spd: -0.6 } },
    { id: 'cover', name: 'Cover Safety', blurb: 'Can match slot receivers and tight ends in man.', tilt: { mcv: 1, spd: 0.4, rds: -0.6, tkl: -0.4 } },
  ],
  K: [BIG_LEG('accuracy'), { id: 'precision', name: 'Precision Kicker', blurb: 'Automatic inside 45 yards; distance is the limit.', tilt: { kac: 1, kpw: -0.8 } }],
  P: [BIG_LEG('placement'), { id: 'directional', name: 'Directional Punter', blurb: 'Pins returners to the sideline and inside the 20.', tilt: { kac: 1, kpw: -0.8 } }],
};
