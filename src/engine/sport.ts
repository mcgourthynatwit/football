// The sport a league plays (PLAN §16.3). Core code reads every sport fact through `sportOf(league)`; it never imports
// a sport. Sports register at startup (src/sports/index.ts, imported by the app, tests and tools).
//
// Key types: each sport augments `SportKeys` with its position and attribute unions, and `Pos`/`Attr` are the union
// across registered sports. With football alone they're football's own unions, so football code keeps its types;
// adding a sport widens them, and the compiler then flags core code that assumed one sport's keys.

import type { Archetype } from './archetypes';
import type { StaffSpec } from './staff/model';
import type { Rng } from './core/rng';
import type { Game, League, Player, Team } from './types';
import type { EventDef } from './events/events';
import type { CapModel } from './cap';
import type { PlayerId, TeamId } from './ids';

/** How far a team went in the postseason: the label history shows, the deepest round played (0 = missed), the title. */
export interface PostseasonResult {
  label: string;
  depth: number;
  champion: boolean;
}

export interface AwardResult {
  id: string; // the SeasonHistory key
  label: string;
  playerId: PlayerId | undefined;
}

/** What a finished match hands core to book (season/flow.ts applyGame). */
export interface MatchResult {
  score: [number, number];
  ot: boolean;
  box: BoxScore;
  log: string[]; // play-by-play, when the sim recorded it
  decisions: DecisionRecord[]; // the user's coaching decisions, when he coached it
  injuries: readonly { pid: PlayerId; weeks: number; desc: string }[];
}

/** League rules (PLAN §16.3): the calendar, roster limits, the cap's numbers, the minimum salary and the draft. */
export interface LeagueRules {
  regularWeeks: number; // regular-season weeks; the postseason rounds follow
  tradeDeadlineWeek: number; // trades allowed through this week
  seasonEndingWeeks: number; // an injury at least this long reads "out for the season"
  rosterMax: number; // active roster limit from the regular season on
  offseasonRosterMax: number; // ...and until the final cuts
  rosterMin: number;
  irWeeks: number; // players out at least this long don't count against the active roster
  cap: number; // $K in the first league year
  capGrowth: number; // per league year
  vetBonusShare: number; // share of a veteran deal's AAV paid as prorated signing bonus
  maxProrationYears: number;
  minSalary: number; // $K for a rookie...
  minSalaryPerExp: number; // ...plus this per accrued season...
  minSalaryCap: number; // ...up to this
  topSalary: number; // $K a 99 overall commands at a position of value 1 (the market curve's top is this × value)
  draftRounds: number;
}

/** What core needs from a running match: play it out, then read the result. */
export interface MatchSim {
  simToEnd(): void;
  result(): MatchResult;
}

export interface NewPlayerOptions {
  potential?: number;
  experience?: number;
  status?: Player['status'];
  teamId?: TeamId | null;
}

/** Augmented by each sport: `declare module '…/engine/sport' { interface SportKeys { football: { pos: …; attr: … } } }`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SportKeys {}
type Keys = SportKeys[keyof SportKeys];
export type Pos = Keys extends { pos: infer P extends string } ? P : never;
export type Attr = Keys extends { attr: infer A extends string } ? A : never;
/** Box-score stat keys; a stat line is a number per key. */
export type StatKey = Keys extends { stat: infer S extends string } ? S : never;
export type StatLine = Record<StatKey, number>;
/** Season award ids, as SeasonHistory keys them. */
export type AwardKey = Keys extends { award: infer A extends string } ? A : never;
/** The sport's shapes core stores but never looks inside: a team's game plan, a decision or moment record, the weather. */
export type GamePlan = Keys extends { plan: infer P } ? P : never;
export type DecisionRecord = Keys extends { decision: infer D } ? D : never;
export type MomentRecord = Keys extends { moment: infer M } ? M : never;
export type Weather = Keys extends { weather: infer W } ? W : never;
/** A box score: core books each player's line into his season stats. */
export interface MatchBox {
  players: Record<number, StatLine>;
}
export type BoxScore = Keys extends { box: infer B extends MatchBox } ? B : never;
/** The sport's own fields on players and coaches (football: measurables, drills, learned positions; a 4th-down philosophy). */
export type SportPlayerFields = Keys extends { player: infer F } ? F : never;
export type SportStafferFields = Keys extends { staffer: infer F } ? F : never;
/** Coaching chairs and the two sides of the game (football: offense, defense). */
export type StaffRole = Keys extends { role: infer R extends string } ? R : never;
export type Side = Keys extends { side: infer S extends string } ? S : never;

export interface Sport {
  id: string;
  positions: readonly Pos[];
  attrs: readonly Attr[];
  attrLabels: Readonly<Record<Attr, string>>;
  /** Measurable athletic attributes: the combine pins them down, and they decline first. */
  physical: readonly Attr[];
  /** Position overall = weighted average of these attributes (PLAN §2.2: one universal vector, weighted per position). */
  overallWeights: Readonly<Record<Pos, Readonly<Partial<Record<Attr, number>>>>>;
  /** League shape: how many clubs, and each club's conference and division by its index. */
  structure: {
    teams: number;
    group(index: number): { conf: number; div: number };
  };
  /** Roster shape: the roster a club carries by position, and how many of each start. */
  rosterTemplate: PosTable;
  starters: PosTable;
  /** Age curves: the age a position peaks at, and the age players there typically retire. */
  peakAge: PosTable;
  retireAge: PosTable;
  /**
   * THE positional value table (1 = a typical starting position): what a starter there is worth. It multiplies
   * trade value and the top of the salary market (`rules.topSalary`), weights team strength and roster needs, and
   * moves draft boards (`CONFIG.draft.valuePts` × ln value).
   */
  value: PosTable;
  /**
   * What a starter does on the field: margin points per rating point of one starter at each position, measured on
   * simulated games. Team strength weighs starters by it (it predicts results; `value` prices players).
   */
  impact: PosTable;
  /** One-per-roster specialists (no depth kept, kept off trade blocks, late on draft boards). */
  specialists: readonly Pos[];
  /** Positions whose starter a club only shops when rebuilding. */
  protectedStarters: readonly Pos[];
  /** Positions a club won't trade itself below. */
  minOnRoster: Readonly<Partial<Record<Pos, number>>>;
  /** Scouting-report phrases for an attribute that stands out high or low. */
  attrNotes: Readonly<Record<Attr, { strong: string; weak: string }>>;
  /** The sport's own random events, drawn alongside core's common pack. */
  events: readonly EventDef[];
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
  /** The season's shape: the schedule, the postseason (started after the regular season, advanced weekly), and awards. */
  season: {
    schedule(l: League, rng: Rng): Game[];
    /** Postseason rounds; the last is the final. */
    postseasonRounds: number;
    startPostseason(l: League): void;
    /** Schedules the next round once this one is played; true when the final is done. */
    advancePostseason(l: League): boolean;
    postseasonResult(l: League, teamId: TeamId): PostseasonResult;
    roundName(l: League, round: number): string;
    awards(l: League): AwardResult[];
  };
  /** The match engine for a scheduled game played in the background (the user's watched games are the sport UI's). */
  match: {
    create(l: League, g: Game, opts: { recordLog: boolean }): MatchSim;
  };
  /** A blank player stat line (the shape the match engine's box score uses). */
  stats: { empty(): StatLine };
  /** Game plans: a new team's, an AI staff's plan for its personnel, and dropping players who left the roster. */
  plans: {
    initial(): GamePlan;
    ai(l: League, team: Team): GamePlan;
    keepOnly(plan: GamePlan, roster: ReadonlySet<PlayerId>): void;
  };
  /** Scout specialties: the groups, each position's group (null: no specialists), and their names. */
  scoutGroups: {
    groups: readonly string[];
    of: Readonly<Record<Pos, string | null>>;
    label: Readonly<Record<string, string>>;
  };
  /** League rules: the calendar, roster limits, the cap's numbers and the draft. */
  rules: LeagueRules;
  /** Spending limits, dead money, trades and the league-year rollover (engine/cap.ts). */
  cap: CapModel;
  /** The coaching staff: roles, sides, archetypes, schemes and role tables (staff/model.ts). */
  staff: StaffSpec;
  /** Generated league names, and words core text uses for the sport. */
  vocab: {
    leagueAdjectives: readonly string[];
    leagueNoun: string; // "Football League"
    champNames: readonly string[];
    opener: string; // when a season's first game starts ("kickoff")
  };
  /** Player career mode (§13): what each training session works, by position where it depends on one. */
  career: {
    drills: { attrs: Readonly<Partial<Record<Pos, readonly Attr[]>>>; detail: string };
    weights: { attrs: Readonly<Partial<Record<Pos, readonly Attr[]>>>; detail: string };
    speed: readonly Attr[];
    /** Film study and time with the coaches (football: awareness). */
    mind: readonly Attr[];
    /** His game graded 0–100 from his box-score line, or null without enough volume. */
    grade(p: Player, line: StatLine | undefined): number | null;
    /** His line in a few words ("18/27, 241 yds, 2 TD, 0 INT"). */
    summary(p: Player, line: StatLine | undefined): string;
    /** Did he get on the field? */
    played(line: StatLine): boolean;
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

/** The league's rules (sport.rules). */
export const rulesOf = (l: { sport?: string }): LeagueRules => sportOf(l).rules;

/** How far the cap has grown since the first league year. Every $K amount quoted at the starting cap scales by it. */
export const capIndex = (l: { cap: number; sport: string }): number => l.cap / rulesOf(l).cap;

/** A $K amount quoted at the first league year's cap, in this league year's money. */
export const indexed = (l: { cap: number; sport: string }, k: number): number => Math.round(k * capIndex(l));

/** Is `pos` one of the sport's one-per-roster specialists? */
export const isSpecialist = (sport: Sport, pos: Pos): boolean => sport.specialists.includes(pos);

const registry = new Map<string, Sport>();

export function registerSport(s: Sport): void {
  registry.set(s.id, s);
}

/** The league's sport (or, for new-league options without one, the first registered). */
export function sportOf(l: { sport?: string }): Sport {
  const s = l.sport !== undefined ? registry.get(l.sport) : registry.values().next().value;
  if (!s) throw new Error(l.sport === undefined ? 'No sport registered: import src/sports first.' : `Unknown sport "${l.sport}".`);
  return s;
}

export function registeredSports(): Sport[] {
  return [...registry.values()];
}
