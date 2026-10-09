// The sport a league plays (PLAN §16.3). Core code reads every sport fact through `sportOf(league)`; it never imports
// a sport. Sports register at startup (src/sports/index.ts, imported by the app, tests and tools).
//
// Key types: each sport augments `SportKeys` with its position and attribute unions, and `Pos`/`Attr` are the union
// across registered sports. With football alone they're football's own unions, so football code keeps its types;
// adding a sport widens them, and the compiler then flags core code that assumed one sport's keys.

import type { Archetype } from './archetypes';
import type { Rng } from './core/rng';
import type { GamePlan, League, Player, Team } from './types';

export interface NewPlayerOptions {
  potential?: number;
  experience?: number;
  status?: Player['status'];
  teamId?: number | null;
}

/** Augmented by each sport: `declare module '…/engine/sport' { interface SportKeys { football: { pos: …; attr: … } } }`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SportKeys {}
type Keys = SportKeys[keyof SportKeys];
export type Pos = Keys extends { pos: infer P extends string } ? P : never;
export type Attr = Keys extends { attr: infer A extends string } ? A : never;

export interface Sport {
  id: string;
  positions: readonly Pos[];
  attrs: readonly Attr[];
  attrLabels: Readonly<Record<Attr, string>>;
  /** Measurable athletic attributes: the combine pins them down, and they decline first. */
  physical: readonly Attr[];
  /** Position overall = weighted average of these attributes (PLAN §2.2: one universal vector, weighted per position). */
  overallWeights: Readonly<Record<Pos, Readonly<Partial<Record<Attr, number>>>>>;
  /** Roster shape: the roster a club carries by position, and how many of each start. */
  rosterTemplate: PosTable;
  starters: PosTable;
  /** Age curves: the age a position peaks at, and the age players there typically retire. */
  peakAge: PosTable;
  retireAge: PosTable;
  /** $K a 99 overall commands (the top of the market curve). */
  maxSalary: PosTable;
  /** Position multipliers on trade value, draft board points, team strength and roster needs. */
  tradeValue: PosTable;
  draftValue: PosTable;
  strengthWeight: PosTable;
  needWeight: PosTable;
  /** One-per-roster specialists (no depth kept, kept off trade blocks, late on draft boards). */
  specialists: readonly Pos[];
  /** Positions whose starter a club only shops when rebuilding. */
  protectedStarters: readonly Pos[];
  /** Positions a club won't trade itself below. */
  minOnRoster: Readonly<Partial<Record<Pos, number>>>;
  /** Scouting-report phrases for an attribute that stands out high or low. */
  attrNotes: Readonly<Record<Attr, { strong: string; weak: string }>>;
  /** Height (inches) and weight (lbs) norms by position: [height mean, sd, weight mean, sd]. */
  bodyNorms: Readonly<Record<Pos, readonly [number, number, number, number]>>;
  /** A 0–10 athletic score from measured testing, or undefined when not enough is measured (or the position isn't tested). */
  athleticScore(l: League, p: Player): number | undefined;
  /** Each position's playing styles (rating tilts); well-rounded is implied. */
  archetypes: Readonly<Record<Pos, readonly Archetype[]>>;
  /** Player generation. `target` is the overall to build around; prospects come from `draftClass`. */
  gen: {
    createPlayer(sport: Sport, rng: Rng, id: number, pos: Pos, target: number, age: number, opts?: NewPlayerOptions): Player;
    draftClass(sport: Sport, rng: Rng, startId: number, strength: number): Player[];
  };
  /** Game plans: a new team's, and an AI staff's plan for its personnel. */
  plans: {
    initial(): GamePlan;
    ai(l: League, team: Team): GamePlan;
  };
  /** Derived by defineSport: each position's weighted attributes, in weight-table order. */
  keyAttrs: Readonly<Record<Pos, readonly Attr[]>>;
  /** Derived by defineSport: an attribute's index in `attrs`. */
  attrIndex: Readonly<Record<Attr, number>>;
}

/** What a sport declares; `defineSport` derives the rest. */
export type SportSpec = Omit<Sport, 'keyAttrs' | 'attrIndex'>;

export function defineSport(spec: SportSpec): Sport {
  const keyAttrs = {} as Record<Pos, readonly Attr[]>;
  for (const pos of spec.positions) keyAttrs[pos] = Object.keys(spec.overallWeights[pos]) as Attr[];
  const attrIndex = {} as Record<Attr, number>;
  spec.attrs.forEach((a, i) => (attrIndex[a] = i));
  return { ...spec, keyAttrs, attrIndex };
}

type PosTable = Readonly<Record<Pos, number>>;

/** Is `pos` one of the sport's one-per-roster specialists? */
export const isSpecialist = (sport: Sport, pos: Pos): boolean => sport.specialists.includes(pos);

const registry = new Map<string, Sport>();

export function registerSport(s: Sport): void {
  registry.set(s.id, s);
}

/** The league's sport. A league from before multi-sport has no `sport` and plays the first registered one. */
export function sportOf(l: { sport?: string }): Sport {
  const s = l.sport !== undefined ? registry.get(l.sport) : registry.values().next().value;
  if (!s) throw new Error(l.sport === undefined ? 'No sport registered: import src/sports first.' : `Unknown sport "${l.sport}".`);
  return s;
}

export function registeredSports(): Sport[] {
  return [...registry.values()];
}
