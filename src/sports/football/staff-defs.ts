// Football's coaching staff (PLAN §15): eight chairs, offense and defense, coach archetypes by rarity tier, and
// schemes with their player-archetype fits. Magnitudes live in CONFIG.staff; this file is names, blurbs and structure.
import { FB } from './balance';
import type { Rng } from '../../engine/core/rng';
import { coachArchetype as archetypeIn, defineStaff, schemeById as schemeIn, type CoachArchetype, type Scheme, type StaffSpec } from '../../engine/staff/model';
import { fbStaffer } from './types';
import type { Pos, Staffer } from '../../engine/types';
import { POSITIONS, STAFF_ROLES, type FootballPos, type FootballRole, type FootballSide } from './keys';

export const ROLE_LABEL: Record<FootballRole, string> = {
  hc: 'Head coach',
  oc: 'Offensive coordinator',
  dc: 'Defensive coordinator',
  qb: 'Quarterbacks coach',
  skill: 'Skill positions coach',
  ol: 'Offensive line coach',
  dl: 'Front seven coach',
  db: 'Secondary coach',
};
export const ROLE_SHORT: Record<FootballRole, string> = { hc: 'HC', oc: 'OC', dc: 'DC', qb: 'QB', skill: 'Skill', ol: 'OL', dl: 'Front 7', db: 'DB' };
/** In a sentence: "Fired QB coach Sam Rivers." */
const ROLE_NOUN: Record<FootballRole, string> = {
  hc: 'head coach',
  oc: 'offensive coordinator',
  dc: 'defensive coordinator',
  qb: 'QB coach',
  skill: 'skill positions coach',
  ol: 'O-line coach',
  dl: 'front seven coach',
  db: 'secondary coach',
};

export const ASSISTANT_ROLES = ['qb', 'skill', 'ol', 'dl', 'db'] as const satisfies readonly FootballRole[];

/** The position coach who teaches each position (kickers and punters have none). */
export const POS_COACH: Record<FootballPos, FootballRole | null> = {
  QB: 'qb',
  RB: 'skill',
  WR: 'skill',
  TE: 'skill',
  OT: 'ol',
  IOL: 'ol',
  EDGE: 'dl',
  DT: 'dl',
  LB: 'dl',
  CB: 'db',
  S: 'db',
  K: null,
  P: null,
};

export function sideOf(pos: Pos): FootballSide | null {
  if (pos === 'K' || pos === 'P') return null;
  return pos === 'QB' || pos === 'RB' || pos === 'WR' || pos === 'TE' || pos === 'OT' || pos === 'IOL' ? 'off' : 'def';
}

export const COACH_ARCHETYPES: readonly CoachArchetype[] = [
  {
    id: 'off-savant',
    name: 'Offensive Savant',
    tier: 'legendary',
    blurb: 'A generational offensive mind. His game plans stress every defense and his players grow in the system.',
    roles: ['hc', 'oc'],
    tilt: { tactics: 1, develop: 0.4 },
    teaches: 'off',
  },
  {
    id: 'def-savant',
    name: 'Defensive Savant',
    tier: 'legendary',
    blurb: 'A generational defensive mind. Takes away what an offense does best, every week.',
    roles: ['hc', 'dc'],
    tilt: { tactics: 1, develop: 0.4 },
    teaches: 'def',
  },
  {
    id: 'program-builder',
    name: 'Program Builder',
    tier: 'legendary',
    blurb: 'Builds a culture that outlasts any roster: disciplined, bought in, and always improving.',
    roles: ['hc'],
    tilt: { lead: 1, develop: 0.8 },
  },
  {
    id: 'qb-whisperer',
    name: 'QB Whisperer',
    tier: 'elite',
    blurb: 'Quarterbacks take a leap under him. Mechanics, reads and confidence.',
    roles: ['hc', 'oc'],
    tilt: { develop: 1, tactics: 0.3 },
    teaches: ['QB'],
  },
  {
    id: 'play-designer',
    name: 'Play Designer',
    tier: 'elite',
    blurb: 'Schemes players open. The call sheet is a step ahead of the defense.',
    roles: ['oc'],
    tilt: { tactics: 1 },
  },
  {
    id: 'run-architect',
    name: 'Run Game Architect',
    tier: 'elite',
    blurb: 'Builds a physical run game and the protection that comes with it.',
    roles: ['oc'],
    tilt: { tactics: 0.6, develop: 0.5 },
    teaches: ['RB', 'OT', 'IOL', 'TE'],
  },
  {
    id: 'pressure-specialist',
    name: 'Pressure Specialist',
    tier: 'elite',
    blurb: 'Creative fronts and blitz packages; quarterbacks never get comfortable.',
    roles: ['dc'],
    tilt: { tactics: 0.8, develop: 0.3 },
    teaches: ['EDGE', 'DT', 'LB'],
  },
  {
    id: 'coverage-guru',
    name: 'Coverage Guru',
    tier: 'elite',
    blurb: 'Disguises coverages and teaches the back end to see the throw before it happens.',
    roles: ['dc'],
    tilt: { tactics: 0.8, develop: 0.3 },
    teaches: ['CB', 'S'],
  },
  {
    id: 'culture-builder',
    name: 'Culture Builder',
    tier: 'elite',
    blurb: 'Players believe in him. A tight, accountable locker room.',
    roles: ['hc'],
    tilt: { lead: 1 },
  },
  {
    id: 'master-tactician',
    name: 'Master Tactician',
    tier: 'elite',
    blurb: 'Wins the chess match on both sides of the ball.',
    roles: ['hc'],
    tilt: { tactics: 1 },
  },
  {
    id: 'talent-developer',
    name: 'Talent Developer',
    tier: 'elite',
    blurb: 'Young players get better every year under him.',
    roles: ['hc', 'oc', 'dc'],
    tilt: { develop: 1 },
  },
  {
    id: 'disciplinarian',
    name: 'Disciplinarian',
    tier: 'pro',
    blurb: 'Few penalties and no excuses. Not everyone enjoys it.',
    roles: ['hc', 'dc'],
    tilt: { lead: 0.6, develop: -0.2 },
  },
  {
    id: 'players-coach',
    name: "Player's Coach",
    tier: 'pro',
    blurb: 'Players love playing for him; the details can get loose.',
    roles: ['hc'],
    tilt: { lead: 0.6, tactics: -0.3 },
  },
  {
    id: 'teacher',
    name: 'Teacher',
    tier: 'pro',
    blurb: 'A classroom coach. Better at teaching than at calling a game.',
    roles: ['oc', 'dc'],
    tilt: { develop: 0.8, tactics: -0.5 },
  },
  {
    id: 'film-grinder',
    name: 'Film Grinder',
    tier: 'pro',
    blurb: 'Lives in the film room. Prepared, if not inspiring.',
    roles: ['hc', 'oc', 'dc'],
    tilt: { tactics: 0.5, lead: -0.4 },
  },
  { id: 'journeyman', name: 'Journeyman', tier: 'pro', blurb: 'Has seen it all. No real calling card either way.', roles: ['hc', 'oc', 'dc'], tilt: {} },
];

export const OFF_SCHEMES: readonly Scheme[] = [
  {
    id: 'west-coast',
    side: 'off',
    name: 'West Coast',
    blurb: 'Timing, rhythm and yards after the catch. Horizontal passing sets up everything else.',
    fits: { QB: ['field-general', 'pocket-passer'], RB: ['receiving'], WR: ['slot', 'possession'], TE: ['receiving'], OT: ['pass-pro'], IOL: ['pass-pro'] },
    misfits: { QB: ['gunslinger'], WR: ['deep-threat'], TE: ['blocking'] },
  },
  {
    id: 'air-raid',
    side: 'off',
    name: 'Air Raid',
    blurb: 'Four verticals and spread formations. Throw it, then throw it again.',
    fits: { QB: ['gunslinger', 'pocket-passer'], RB: ['receiving'], WR: ['deep-threat', 'slot'], TE: ['receiving'], OT: ['pass-pro'], IOL: ['pass-pro'] },
    misfits: { QB: ['dual-threat'], RB: ['power'], TE: ['blocking'], OT: ['road-grader'], IOL: ['road-grader'] },
  },
  {
    id: 'power-run',
    side: 'off',
    name: 'Power Run',
    blurb: 'Gap schemes, pulling guards and heavy formations. Play-action off a punishing ground game.',
    fits: { QB: ['field-general'], RB: ['power'], WR: ['possession'], TE: ['blocking'], OT: ['road-grader'], IOL: ['road-grader'] },
    misfits: { RB: ['speed', 'receiving'], WR: ['slot'], TE: ['receiving'], OT: ['pass-pro'], IOL: ['pass-pro'] },
  },
  {
    id: 'spread-option',
    side: 'off',
    name: 'Spread Option',
    blurb: 'Read-option and RPOs from the gun. The quarterback is a runner too.',
    fits: { QB: ['dual-threat'], RB: ['speed', 'elusive'], WR: ['slot', 'deep-threat'], TE: ['receiving'] },
    misfits: { QB: ['pocket-passer'], RB: ['power'], TE: ['blocking'] },
  },
  {
    id: 'wide-zone',
    side: 'off',
    name: 'Wide Zone',
    blurb: 'Outside zone, bootlegs and play-action shots. Athletic linemen and one-cut backs.',
    fits: { QB: ['field-general', 'dual-threat'], RB: ['elusive', 'speed'], WR: ['possession'], TE: ['blocking'], OT: ['pass-pro'], IOL: ['pass-pro'] },
    misfits: { QB: ['pocket-passer'], RB: ['power'], OT: ['road-grader'], IOL: ['road-grader'] },
  },
];

export const DEF_SCHEMES: readonly Scheme[] = [
  {
    id: 'attack-43',
    side: 'def',
    name: '4-3 Attack',
    blurb: 'One-gap penetration up front and fast linebackers flowing to the ball.',
    fits: { EDGE: ['speed-rusher'], DT: ['interior-rusher'], LB: ['signal-caller', 'blitzer'], S: ['center-fielder'] },
    misfits: { EDGE: ['edge-setter'], DT: ['run-stuffer'] },
  },
  {
    id: 'two-gap-34',
    side: 'def',
    name: '3-4 Two-Gap',
    blurb: 'Big bodies control two gaps so the linebackers run free.',
    fits: { DT: ['run-stuffer'], EDGE: ['power-rusher', 'edge-setter'], LB: ['thumper', 'blitzer'], S: ['box'] },
    misfits: { DT: ['interior-rusher'], EDGE: ['speed-rusher'], LB: ['coverage'] },
  },
  {
    id: 'tampa-2',
    side: 'def',
    name: 'Tampa 2',
    blurb: 'Two-deep zone with a middle linebacker who carries the seam. Keep everything in front.',
    fits: { CB: ['zone'], S: ['center-fielder'], LB: ['coverage'], EDGE: ['speed-rusher'], DT: ['interior-rusher'] },
    misfits: { CB: ['press-man'], S: ['box'], LB: ['thumper'] },
  },
  {
    id: 'press-man',
    side: 'def',
    name: 'Cover 1 Press',
    blurb: 'Corners on an island, a single-high safety, and pressure from everywhere.',
    fits: { CB: ['press-man', 'nickel'], S: ['cover'], LB: ['blitzer'], EDGE: ['power-rusher'] },
    misfits: { CB: ['zone'], S: ['center-fielder'], LB: ['coverage'] },
  },
  {
    id: 'multiple',
    side: 'def',
    name: 'Multiple',
    blurb: 'A bit of everything, weekly game plans. Rewards smart players more than any one type.',
    fits: { LB: ['signal-caller'], S: ['cover'], CB: ['nickel'] },
    misfits: {},
  },
];

/** Football's staff as the sport describes it (engine/staff/model.ts). */
export const STAFF: StaffSpec = defineStaff<{ pos: FootballPos; role: FootballRole; side: FootballSide }>({
  roles: STAFF_ROLES,
  head: 'hc',
  sides: ['off', 'def'],
  coordinator: { off: 'oc', def: 'dc' },
  sideOf: Object.fromEntries(POSITIONS.map((p) => [p, sideOf(p)])) as Record<FootballPos, FootballSide | null>,
  posCoach: POS_COACH,
  label: ROLE_LABEL,
  short: ROLE_SHORT,
  noun: ROLE_NOUN,
  sideNoun: { off: 'offense', def: 'defense' },
  sideAdjective: { off: 'offensive', def: 'defensive' },
  archetypes: COACH_ARCHETYPES,
  savant: { off: 'off-savant', def: 'def-savant' },
  fallbackArchetype: 'journeyman',
  effects: FB.staff.effects,
  notes: (s) => (fbStaffer(s).fourth && s.role === 'hc' ? [`Fourth downs: ${fbStaffer(s).fourth}.`] : []),
  effectLabels: {
    pass: 'Passing game',
    run: 'Run game',
    protect: 'Protection',
    passD: 'Pass defense',
    runD: 'Run defense',
    rush: 'Pass rush',
    morale: 'Morale',
    discipline: 'Discipline',
  },
  schemes: [...OFF_SCHEMES, ...DEF_SCHEMES],
  salary: FB.staff.salary,
  poolTarget: FB.staff.poolTarget,
  chairWeights: FB.staff.chairWeights,
  onCreate(s: Staffer, rng: Rng) {
    if (s.role === 'hc') fbStaffer(s).fourth = rng.weighted(['conservative', 'normal', 'aggressive'] as const, FB.staff.fourthDownWeights);
  },
  userCoach: { fourth: 'normal' } as Partial<Staffer>,
});

/** Football's archetype and scheme lookups, for football code and UI that has no league at hand. */
export const coachArchetype = (id: string): CoachArchetype | null => archetypeIn(STAFF, id);
export const schemeById = (id: string | undefined): Scheme | null => schemeIn(STAFF, id);
