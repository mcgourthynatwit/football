// Baseball's coaching staff (PLAN §15, §16.6 R7): the manager, the hitting and pitching coaches (one per side of the
// game), and the bench and bullpen coaches. Archetypes by rarity tier, and hitting and pitching philosophies with
// their player-archetype fits. Magnitudes live in BB.staff; this file is names, blurbs and structure.
import { BB } from './balance';
import { defineStaff, type CoachArchetype, type Scheme, type StaffSpec } from '../../engine/staff/model';
import type { Pos } from '../../engine/types';
import { POSITIONS, STAFF_ROLES, type BaseballPos, type BaseballRole, type BaseballSide } from './keys';
import { isPitcher } from './ratings';

export const ROLE_LABEL: Record<BaseballRole, string> = { mgr: 'Manager', hit: 'Hitting coach', pit: 'Pitching coach', bench: 'Bench coach', pen: 'Bullpen coach' };
export const ROLE_SHORT: Record<BaseballRole, string> = { mgr: 'MGR', hit: 'HIT', pit: 'PIT', bench: 'BENCH', pen: 'PEN' };
const ROLE_NOUN: Record<BaseballRole, string> = { mgr: 'manager', hit: 'hitting coach', pit: 'pitching coach', bench: 'bench coach', pen: 'bullpen coach' };

export function sideOf(pos: Pos): BaseballSide {
  return isPitcher(pos) ? 'pitch' : 'bat';
}

/** Who teaches each position day to day: the bench coach the position players, the bullpen coach the relievers. */
const POS_COACH: Record<BaseballPos, BaseballRole | null> = {
  C: 'bench',
  '1B': 'bench',
  '2B': 'bench',
  '3B': 'bench',
  SS: 'bench',
  LF: 'bench',
  CF: 'bench',
  RF: 'bench',
  DH: 'bench',
  SP: null,
  RP: 'pen',
};

export const COACH_ARCHETYPES: readonly CoachArchetype[] = [
  {
    id: 'hitting-savant',
    name: 'Hitting Savant',
    tier: 'legendary',
    blurb: 'A generational hitting mind. Lineups grind out at-bats and his hitters keep getting better.',
    roles: ['mgr', 'hit'],
    tilt: { tactics: 1, develop: 0.4 },
    teaches: 'bat',
  },
  {
    id: 'pitching-savant',
    name: 'Pitching Savant',
    tier: 'legendary',
    blurb: 'Turns arms into aces. Sequencing, pitch design and a bullpen that never seems to blow up.',
    roles: ['mgr', 'pit'],
    tilt: { tactics: 1, develop: 0.4 },
    teaches: 'pitch',
  },
  {
    id: 'clubhouse-legend',
    name: 'Clubhouse Legend',
    tier: 'legendary',
    blurb: 'Players run through walls for him across a six-month season, and young players grow up fast.',
    roles: ['mgr'],
    tilt: { lead: 1, develop: 0.8 },
  },
  {
    id: 'pitching-whisperer',
    name: 'Pitching Whisperer',
    tier: 'elite',
    blurb: 'Fixes mechanics and adds a pitch. Arms take a leap under him.',
    roles: ['mgr', 'pit'],
    tilt: { develop: 1, tactics: 0.3 },
    teaches: ['SP', 'RP'],
  },
  {
    id: 'launch-guru',
    name: 'Swing Doctor',
    tier: 'elite',
    blurb: 'Rebuilds swings for damage. Hitters add loft and pull-side power.',
    roles: ['hit'],
    tilt: { develop: 0.6, tactics: 0.5 },
    teaches: 'bat',
  },
  {
    id: 'tactician',
    name: 'Tactician',
    tier: 'elite',
    blurb: 'Always a move ahead: matchups, the bullpen and the bench.',
    roles: ['mgr'],
    tilt: { tactics: 1 },
  },
  {
    id: 'player-developer',
    name: 'Player Developer',
    tier: 'elite',
    blurb: 'Young players come up ready under him.',
    roles: ['mgr', 'hit', 'pit'],
    tilt: { develop: 0.9 },
  },
  { id: 'players-manager', name: "Players' Manager", tier: 'pro', blurb: 'Keeps a long season loose; the room likes playing for him.', roles: ['mgr'], tilt: { lead: 0.6 } },
  { id: 'old-school', name: 'Old School', tier: 'pro', blurb: 'Plays the game the right way, his way. Not everyone loves it.', roles: ['mgr'], tilt: { lead: 0.5, tactics: -0.2 } },
  { id: 'analytics', name: 'Numbers Guy', tier: 'pro', blurb: 'Leans on the data for lineups, shifts and pitch mix.', roles: ['mgr', 'hit', 'pit'], tilt: { tactics: 0.5 } },
  { id: 'teacher', name: 'Teacher', tier: 'pro', blurb: 'Patient with young players; drills the fundamentals.', roles: ['mgr', 'hit', 'pit'], tilt: { develop: 0.4 } },
  { id: 'journeyman', name: 'Journeyman', tier: 'pro', blurb: 'Seen it all; does the job without much flair.', roles: ['mgr', 'hit', 'pit'], tilt: {} },
];

const BAT_SCHEMES: readonly Scheme[] = [
  {
    id: 'small-ball',
    side: 'bat',
    name: 'Small Ball',
    blurb: 'Put it in play, run, move runners over. Every run is earned.',
    fits: { '2B': ['contact', 'speedster'], SS: ['speedster'], CF: ['speedster'], LF: ['contact'], C: ['game-caller'] },
    misfits: { '1B': ['slugger'], DH: ['slugger'], LF: ['slugger'], RF: ['slugger'] },
  },
  {
    id: 'launch-angle',
    side: 'bat',
    name: 'Launch Angle',
    blurb: 'Lift the ball and do damage. Strikeouts are the price of extra-base hits.',
    fits: { '1B': ['slugger'], '3B': ['slugger'], LF: ['slugger'], RF: ['slugger'], DH: ['slugger'], CF: ['power-speed'], C: ['bat-first-c'] },
    misfits: { '2B': ['contact'], LF: ['contact'], CF: ['speedster'] },
  },
  {
    id: 'grind',
    side: 'bat',
    name: 'Grind It Out',
    blurb: 'Long at-bats, deep counts, walks. Wear the starter down by the fifth.',
    fits: { '1B': ['patient', 'contact'], LF: ['patient'], DH: ['patient', 'contact'], '2B': ['contact'] },
    misfits: { CF: ['power-speed'], SS: ['offensive-ss'] },
  },
];

const PITCH_SCHEMES: readonly Scheme[] = [
  {
    id: 'power-arms',
    side: 'pitch',
    name: 'Power Arms',
    blurb: 'Velocity and spin; miss bats and rack up strikeouts.',
    fits: { SP: ['power-pitcher'], RP: ['flamethrower', 'strikeout-artist'] },
    misfits: { SP: ['finesse'], RP: ['pitch-to-contact'] },
  },
  {
    id: 'pound-the-zone',
    side: 'pitch',
    name: 'Pound the Zone',
    blurb: 'Strike one, quick outs, no free passes. Deep starts.',
    fits: { SP: ['finesse', 'workhorse'], RP: ['pitch-to-contact'], C: ['game-caller'] },
    misfits: { SP: ['power-pitcher'], RP: ['flamethrower'] },
  },
  {
    id: 'sink-and-defend',
    side: 'pitch',
    name: 'Sink and Defend',
    blurb: 'Ground balls and a run-saving infield behind them.',
    fits: { SP: ['groundballer', 'workhorse'], SS: ['glove-first'], '2B': ['glove-first'], '3B': ['glove-first'] },
    misfits: { RP: ['strikeout-artist'], SS: ['offensive-ss'] },
  },
];

export const STAFF: StaffSpec = defineStaff<{ pos: BaseballPos; role: BaseballRole; side: BaseballSide }>({
  roles: STAFF_ROLES,
  head: 'mgr',
  sides: ['bat', 'pitch'],
  coordinator: { bat: 'hit', pitch: 'pit' },
  sideOf: Object.fromEntries(POSITIONS.map((p) => [p, sideOf(p)])) as Record<BaseballPos, BaseballSide>,
  posCoach: POS_COACH,
  label: ROLE_LABEL,
  short: ROLE_SHORT,
  noun: ROLE_NOUN,
  sideNoun: { bat: 'lineup', pitch: 'pitching staff' },
  sideAdjective: { bat: 'hitting', pitch: 'pitching' },
  archetypes: COACH_ARCHETYPES,
  savant: { bat: 'hitting-savant', pitch: 'pitching-savant' },
  fallbackArchetype: 'journeyman',
  effects: BB.staff.effects,
  effectLabels: { bat: 'Hitting', pitch: 'Run prevention', morale: 'Morale' },
  schemes: [...BAT_SCHEMES, ...PITCH_SCHEMES],
  salary: BB.staff.salary,
  poolTarget: BB.staff.poolTarget,
  chairWeights: BB.staff.chairWeights,
});
