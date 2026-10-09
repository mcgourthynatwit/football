// Game modes as plugins (PLAN §16.3): coach (the user runs a club's football operations and answers to an owner),
// owner (the user owns the club and runs the business too) and career (the user is one player). Core never checks
// which mode is on; it asks the generic questions below, runs the mode's tick handlers and lets the mode wrap the
// season step.
import type { Coach, FacilityId, Game, League, ModeId, Player } from '../types';
import type { PostseasonResult } from '../sport';
import type { AdvanceResult } from '../season/flow';
import type { Tick, TickHandler } from '../season/ticks';
import type { TeamId } from '../ids';


export interface Mode {
  id: ModeId;
  /** The player the user plays as (career): core leaves his contract talks, free agency and retirement to the user. */
  controlledPlayerId(l: League): number | null;
  /** Depth-chart score points for a player (career: how far his coaches trust him). */
  depthBonus(l: League, p: Player): number;
  /** Game-day form in rating points (career: his health and happiness). */
  gameForm(l: League, p: Player): number;
  /** Can this random event come up? (owner: nobody calls you as the owner) */
  allowsEvent(l: League, defId: string): boolean;
  /** The level of a facility the user builds himself (owner), or null for the club's hashed baseline. */
  ownedFacility(l: League, teamId: TeamId, id: FacilityId): number | null;
  /** Handlers this mode adds to the season's ticks, merged with core's by order (season/ticks.ts). */
  ticks: Partial<Record<Tick, readonly TickHandler[]>>;
  /** After the user's game is booked: the result's effect on the user's standing, and its news line. */
  onUserGame(l: League, g: Game): void;
  /** The user's season review after the final (sets the phase to 'seasonEnd' or 'fired'). */
  reviewSeason(l: League, res: PostseasonResult, wins: number, record: string): void;
  /** The week-1 news line. */
  seasonOpener(l: League): string;
  /** Take over another club after a firing (or a forced sale). */
  takeJob(l: League, teamId: TeamId): void;
  /** Stay on after a firing (or a forced sale), when the mode allows it. */
  stayOnJob(l: League): void;
  /** Wraps one season step: the career's week and offseason bookkeeping happen around it. */
  advance?(l: League, step: () => AdvanceResult): AdvanceResult;
}

// Registered at startup by modes/index.ts (imported with the sports from src/sports/index.ts), like the sports, so
// this module imports no plugin and core systems can ask it questions without an import cycle.
export type { ModeId };
const modes = new Map<ModeId, Mode>();

export function registerMode(m: Mode): void {
  modes.set(m.id, m);
}

/** The league's mode (fixed at the start of a game). */
export function modeOf(l: League): Mode {
  const m = modes.get(l.mode);
  if (!m) throw new Error('game modes are not registered: import src/sports (which registers them) first');
  return m;
}

/** The player the user controls, or null. */
export const controlledPlayerId = (l: League): number | null => modeOf(l).controlledPlayerId(l);
export const isControlled = (l: League, p: Player): boolean => controlledPlayerId(l) === p.id;
export const depthBonus = (l: League, p: Player): number => modeOf(l).depthBonus(l, p);
export const gameForm = (l: League, p: Player): number => modeOf(l).gameForm(l, p);
export const allowsEvent = (l: League, defId: string): boolean => modeOf(l).allowsEvent(l, defId);
/** After a firing (or a forced sale): take another club, or stay on where the mode allows it. */
export const takeJob = (l: League, teamId: TeamId): void => modeOf(l).takeJob(l, teamId);
export const stayOnJob = (l: League): void => modeOf(l).stayOnJob(l);

/** The user as head coach and GM (coach and owner modes): owner trust, fans, chemistry, record and the season's goal. */
export function coachOf(l: League): Coach {
  if (!l.coach) throw new Error(`no head coach in ${l.mode} mode`);
  return l.coach;
}
