// The shape every sport's coaching staff takes (PLAN §15, §16.3): a head coach, one coordinator per side of the
// game, and position coaches. Roles, archetypes and schemes are the sport's (`sport.staff`); the mechanics in
// staff.ts and carousel.ts read them from there.
import type { Rng } from '../core/rng';
import type { Pos, Side, StaffRole } from '../sport';
import type { Staffer } from '../types';

export type CoachTier = 'legendary' | 'elite' | 'pro';
export type RoleGroup = 'head' | 'coord' | 'assistant';
export type Fit = 1 | 0 | -1;

export interface CoachArchetype {
  id: string;
  name: string;
  tier: CoachTier;
  blurb: string;
  roles: readonly StaffRole[]; // where it's drawn at generation (head coach and coordinators)
  tilt: { tactics?: number; develop?: number; lead?: number }; // -1..1, times CONFIG.staff.archTilt
  teaches?: Side | readonly Pos[]; // where its development bonus applies (whole team when absent)
}

/** An archetype's flat effects: development edge where it teaches, morale target points, plus sport-specific keys. */
export interface ArchEffects {
  dev?: number;
  morale?: number;
  [key: string]: number | undefined;
}

export interface Scheme {
  id: string;
  side: Side;
  name: string;
  blurb: string;
  // Player archetype ids by position that thrive or struggle in it. Well-Rounded is always neutral.
  fits: Partial<Record<Pos, readonly string[]>>;
  misfits: Partial<Record<Pos, readonly string[]>>;
}

/** Position coaches have no archetype; this is what they carry. */
export const ASSISTANT_ARCH = 'assistant';

export interface StaffSpec {
  /** Every chair, in the order staffs are generated, listed and iterated. */
  roles: readonly StaffRole[];
  head: StaffRole;
  /** The game's two sides (football: offense, defense) and each side's coordinator. */
  sides: readonly Side[];
  coordinator: Readonly<Record<Side, StaffRole>>;
  /** Which side a position plays on, and the position coach who teaches it (null: only the head coach). */
  sideOf: Readonly<Record<Pos, Side | null>>;
  posCoach: Readonly<Record<Pos, StaffRole | null>>;
  label: Readonly<Record<StaffRole, string>>; // "Head coach"
  short: Readonly<Record<StaffRole, string>>; // "HC"
  noun: Readonly<Record<StaffRole, string>>; // in a sentence: "head coach", "QB coach"
  sideNoun: Readonly<Record<Side, string>>; // "offense"
  sideAdjective: Readonly<Record<Side, string>>; // "offensive"
  archetypes: readonly CoachArchetype[];
  /** The archetype a coach who masters tactics earns, by the side he coaches (or a coin flip for a head coach). */
  savant: Readonly<Record<Side, string>>;
  /** The archetype a head coach or coordinator gets when his tier has none for his chair. */
  fallbackArchetype: string;
  /** Every archetype's effects (missing: none), and the names of the sport-specific ones ("Pass rush"). */
  effects: Readonly<Record<string, ArchEffects>>;
  effectLabels: Readonly<Record<string, string>>;
  schemes: readonly Scheme[];
  /** Role-keyed tables: base salary ($K at pivot skill), free agents kept in the pool, each chair's weight in a staff's overall. */
  salary: Readonly<Record<StaffRole, number>>;
  poolTarget: Readonly<Record<StaffRole, number>>;
  chairWeights: Readonly<Record<StaffRole, number>>;
  /** Sport extras for a new coach, drawn right after his scheme (football: a head coach's fourth-down philosophy). */
  onCreate?(s: Staffer, rng: Rng): void;
  /** One-line notes on a coach's card from the sport's own fields (football: a head coach's fourth-down philosophy). */
  notes?(s: Staffer): string[];
  /** Extras for the user's own head coach. */
  userCoach?: Partial<Staffer>;
}

export function roleGroup(st: StaffSpec, role: StaffRole): RoleGroup {
  return role === st.head ? 'head' : st.sides.some((sd) => st.coordinator[sd] === role) ? 'coord' : 'assistant';
}

/** The side a coordinator runs, or null for the head coach and position coaches. */
export function sideOfRole(st: StaffSpec, role: StaffRole): Side | null {
  return st.sides.find((sd) => st.coordinator[sd] === role) ?? null;
}

export function coordinators(st: StaffSpec): StaffRole[] {
  return st.sides.map((sd) => st.coordinator[sd]);
}

const byId = new WeakMap<StaffSpec, { arch: Map<string, CoachArchetype>; scheme: Map<string, Scheme> }>();
const index = (st: StaffSpec) => byId.get(st) ?? byId.set(st, { arch: new Map(st.archetypes.map((a) => [a.id, a])), scheme: new Map(st.schemes.map((s) => [s.id, s])) }).get(st)!;

export function coachArchetype(st: StaffSpec, id: string): CoachArchetype | null {
  return index(st).arch.get(id) ?? null;
}

export function schemeById(st: StaffSpec, id: string | undefined): Scheme | null {
  return id ? (index(st).scheme.get(id) ?? null) : null;
}

export function schemesFor(st: StaffSpec, side: Side): Scheme[] {
  return st.schemes.filter((s) => s.side === side);
}

/** How a player archetype sits in a scheme: 1 thrives, -1 struggles, 0 neutral. */
export function schemeFit(scheme: Scheme | null, pos: Pos, archId: string): Fit {
  if (!scheme) return 0;
  if (scheme.fits[pos]?.includes(archId)) return 1;
  if (scheme.misfits[pos]?.includes(archId)) return -1;
  return 0;
}

export const FIT_LABEL: Record<Fit, string> = { 1: 'Scheme fit', 0: 'Neutral', [-1]: 'Poor fit' };
