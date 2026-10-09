// Coaching staff definitions: roles, coach archetypes (by rarity tier) and schemes with their player-archetype fits.
// Magnitudes live in CONFIG.staff; this file is names, blurbs and structure.
import type { Pos, StaffRole } from '../types';

export type CoachTier = 'legendary' | 'elite' | 'pro';
export type Side = 'off' | 'def';

export const ROLE_LABEL: Record<StaffRole, string> = {
  hc: 'Head coach',
  oc: 'Offensive coordinator',
  dc: 'Defensive coordinator',
  qb: 'Quarterbacks coach',
  skill: 'Skill positions coach',
  ol: 'Offensive line coach',
  dl: 'Front seven coach',
  db: 'Secondary coach',
};
export const ROLE_SHORT: Record<StaffRole, string> = { hc: 'HC', oc: 'OC', dc: 'DC', qb: 'QB', skill: 'Skill', ol: 'OL', dl: 'Front 7', db: 'DB' };

export const COORD_ROLES = ['oc', 'dc'] as const satisfies readonly StaffRole[];
export const ASSISTANT_ROLES = ['qb', 'skill', 'ol', 'dl', 'db'] as const satisfies readonly StaffRole[];

/** The position coach who teaches each position (kickers and punters have none). */
export const POS_COACH: Record<Pos, StaffRole | null> = {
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

export function sideOf(pos: Pos): Side | null {
  if (pos === 'K' || pos === 'P') return null;
  return pos === 'QB' || pos === 'RB' || pos === 'WR' || pos === 'TE' || pos === 'OT' || pos === 'IOL' ? 'off' : 'def';
}

export type RoleGroup = 'hc' | 'coord' | 'assistant';
export const roleGroup = (r: StaffRole): RoleGroup => (r === 'hc' ? 'hc' : r === 'oc' || r === 'dc' ? 'coord' : 'assistant');

export interface CoachArchetype {
  id: string;
  name: string;
  tier: CoachTier;
  blurb: string;
  roles: readonly ('hc' | 'oc' | 'dc')[]; // where it's drawn at generation
  tilt: { tactics?: number; develop?: number; lead?: number }; // -1..1, times CONFIG.staff.archTilt
  teaches?: Side | readonly Pos[]; // where its development bonus applies (whole team when absent)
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

/** Position coaches have no archetype; this is what they carry. */
export const ASSISTANT_ARCH = 'assistant';

const BY_ID = new Map(COACH_ARCHETYPES.map((a) => [a.id, a]));
export function coachArchetype(id: string): CoachArchetype | null {
  return BY_ID.get(id) ?? null;
}

export interface Scheme {
  id: string;
  side: Side;
  name: string;
  blurb: string;
  // Player archetype ids (engine/archetypes.ts) by position that thrive or struggle in it. Well-Rounded is always neutral.
  fits: Partial<Record<Pos, readonly string[]>>;
  misfits: Partial<Record<Pos, readonly string[]>>;
}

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

const SCHEMES = new Map([...OFF_SCHEMES, ...DEF_SCHEMES].map((s) => [s.id, s]));
export function schemeById(id: string | undefined): Scheme | null {
  return id ? (SCHEMES.get(id) ?? null) : null;
}

export type Fit = 1 | 0 | -1;
/** How a player archetype sits in a scheme: 1 thrives, -1 struggles, 0 neutral. */
export function schemeFit(scheme: Scheme | null, pos: Pos, archId: string): Fit {
  if (!scheme) return 0;
  if (scheme.fits[pos]?.includes(archId)) return 1;
  if (scheme.misfits[pos]?.includes(archId)) return -1;
  return 0;
}

export const FIT_LABEL: Record<Fit, string> = { 1: 'Scheme fit', 0: 'Neutral', [-1]: 'Poor fit' };
