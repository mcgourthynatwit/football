// The sport a league plays (PLAN §16.3). Core code reads every sport fact through `sportOf(league)`; it never imports
// a sport. Sports register at startup (src/sports/index.ts, imported by the app, tests and tools).
//
// Key types: each sport augments `SportKeys` with its position and attribute unions, and `Pos`/`Attr` are the union
// across registered sports. With football alone they're football's own unions, so football code keeps its types;
// adding a sport widens them, and the compiler then flags core code that assumed one sport's keys.

import type { Archetype } from './archetypes';
import type { StaffSpec } from './staff/model';
import type { Rng } from './core/rng';
import type { Game, League, LiveGame, Player, Team } from './types';
import type { EventDef } from './events/events';
import type { CapModel } from './cap';
import type { GameId, PlayerId, TeamId } from './ids';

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
  rookieTop: number; // $K a year for the first pick's rookie deal (the scale decays from here to the minimum)
  rookieYears: number; // length of a rookie deal
  faPoolSize: number; // unsigned veterans at generation
  initialSlotMax: number; // latest draft slot a generated young player's rookie deal is priced at
  goalWins: { high: number; low: number };
  /** The market pays for a track record: a player with no big-league seasons asks `floor` of what his rating is worth
   * above the minimum, rising to all of it after `years` seasons. */
  proven: { years: number; floor: number }; // an owner's win targets for mid and weak clubs
  /** The farm system: prospects a club controls off the active roster, placed in levels by their club's read and
   * developed without the user managing games. Null: the sport has no farm. */
  farm: {
    max: number; // prospects a club keeps
    optionAge: number; // oldest a player may be sent down (stands in for option years)
    ready: number; // overall at which a prospect is ready for the majors (the ETA's target)
    levels: readonly { name: string; gap: number }[]; // lowest first: he plays at the highest level within `gap` points of ready
    priorityMax: number; // prospects a club may mark to play every day
    share: { normal: number; priority: number }; // share of a full minor-league season he plays
    rushGap: number; // a player on the active roster this far below ready before his peak is rushed...
    rushGrowth: number; // ...losing this much growth rate...
    rushPotential: number; // ...and up to this many points of ceiling a season
  } | null;
  /** Club control by service time (seasons on an active roster): an expiring player with fewer than `years` is the
   * club's to renew for one year (near the minimum before `arbFrom`, then `arbShare[k]` × his market value in
   * arbitration year k) or to let go. Null: every expiring contract goes to free agency. */
  control: { years: number; arbFrom: number; arbShare: readonly number[] } | null;
  /** The ballpark business in owner mode (PLAN §14): its size, the reference prices, and how many home games a season
   * spreads the gate over. Money is $K indexed to the cap unless noted. */
  venue: {
    capacity: readonly [number, number]; // seats, small to big market
    suites: readonly [number, number];
    quoteSeats: number; // the stadium size game-day and maintenance costs are quoted at
    homeGames: number; // regular-season home games (the takeover revenue baseline)
    ticket: number; // $ average ticket at market 1 where an average team about sells out
    parking: number; // $ reference parking
    demand: number; // fans wanting a seat per seat at the reference ticket, for an average team
    perCap: number; // $ concessions spend per fan at standard prices
    gamedayCost: number; // $K per home game at quoteSeats (crews, security, utilities)
    merchWeek: number; // $K merch per week at market 1, fans 50, .500
    playoffPayout: number; // $K the league pays per playoff game played
    winPrior: number; // games of .500 blended into the win% early on
    gameFans: number; // weight on one home game's fan-meter effects (many home games, each matters less)
  };
  /** Competitive-balance levers for small markets (PLAN §16.10). Each is 0 when off. */
  market: {
    revenueShare: number; // share of the gap to the median club's payroll budget that revenue sharing closes for those below it
    balancePicks: number; // the smallest markets each get an extra pick after rounds 1 and 2
    scoutingEdge: number; // scouting-department levels per market point below the median
    facilityMarketK: number; // facility levels per market point (big markets build more)
  };
}

/** What core needs from a running match: play it out, then read the result. */
export interface MatchSim {
  simToEnd(): void;
  result(): MatchResult;
}

/** The user's game in progress (coached or played), kept as a snapshot between steps so it survives reloads. */
export interface LiveMatch extends MatchSim {
  snapshot(gameId: GameId): LiveGame;
  restore(snap: LiveGame): boolean;
  isOver(): boolean;
  score: [number, number]; // home, away
  /** Where the game stands on the sport's clock ("Q3 4:12"). */
  clockLabel(): string;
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
/** A stat-table column: the stat and its short header. */
export interface StatColumn<K extends string = StatKey> {
  key: K;
  label: string;
}
/** A league-leader board. `featured` ones also lead the dashboard. */
export interface StatLeader<K extends string = StatKey> {
  key: K;
  label: string;
  short: string;
  featured?: boolean;
}
/** A measured test (football: the combine's drills), shown as a public fact once measured. */
export interface Measurable {
  key: string;
  label: string;
  short: string;
  lowerBetter: boolean;
  athletic: boolean; // counts toward the athletic score (size measurements don't)
  headline?: boolean; // shown where there's only room for a few (compare tray, board columns); the first leads
}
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
export type BoxScore = Keys extends { box: infer B } ? B : never;
/** The player lines of any sport's box score, as core books them. */
export const boxLines = (box: BoxScore): MatchBox['players'] => (box as unknown as MatchBox).players;
/** The sport's own fields on players and coaches (football: measurables, drills, learned positions; a 4th-down philosophy). */
export type SportPlayerFields = Keys extends { player: infer F } ? F : never;
export type SportStafferFields = Keys extends { staffer: infer F } ? F : never;
/** Coaching chairs and the two sides of the game (football: offense, defense). */
export type StaffRole = Keys extends { role: infer R extends string } ? R : never;
export type Side = Keys extends { side: infer S extends string } ? S : never;

/** One sport's key types: its member of SportKeys. */
export interface KeySet {
  pos: string;
  attr: string;
  role: string;
  side: string;
  stat: string;
  plan: unknown;
}

/**
 * What a sport declares, checked against its own keys `K` (its SportKeys member). `defineSport` derives the rest and
 * erases the keys to `Sport`, whose tables are keyed by every registered sport's union, which core reads.
 */
export interface SportSpec<K extends KeySet = Keys> {
  id: string;
  name: string; // shown on the start screen ("Baseball")
  positions: readonly K['pos'][];
  attrs: readonly K['attr'][];
  attrLabels: Readonly<Record<K['attr'], string>>;
  /** Measurable athletic attributes: the combine pins them down, and they decline first. */
  physical: readonly K['attr'][];
  /** Position overall = weighted average of these attributes (PLAN §2.2: one universal vector, weighted per position). */
  overallWeights: Readonly<Record<K['pos'], Readonly<Partial<Record<K['attr'], number>>>>>;
  /** League shape: how many clubs, and each club's conference and division by its index. */
  structure: {
    teams: number;
    group(index: number): { conf: number; div: number };
  };
  /** Roster shape: the roster a club carries by position, and how many of each start. */
  rosterTemplate: PosTable<K>;
  starters: PosTable<K>;
  /** Age curves: the age a position peaks at, and the age players there typically retire. */
  peakAge: PosTable<K>;
  retireAge: PosTable<K>;
  /**
   * THE positional value table (1 = a typical starting position): what a starter there is worth. It multiplies
   * trade value and the top of the salary market (`rules.topSalary`), weights team strength and roster needs, and
   * moves draft boards (`CONFIG.draft.valuePts` × ln value).
   */
  value: PosTable<K>;
  /**
   * What a starter does on the field: margin points per rating point of one starter at each position, measured on
   * simulated games. Team strength weighs starters by it (it predicts results; `value` prices players).
   */
  impact: PosTable<K>;
  /** One-per-roster specialists (no depth kept, kept off trade blocks, late on draft boards). */
  specialists: readonly K['pos'][];
  /** Positions whose starter a club only shops when rebuilding. */
  protectedStarters: readonly K['pos'][];
  /** Positions a club won't trade itself below. */
  minOnRoster: Readonly<Partial<Record<K['pos'], number>>>;
  /** Scouting-report phrases for an attribute that stands out high or low. */
  attrNotes: Readonly<Record<K['attr'], { strong: string; weak: string }>>;
  /** The sport's own random events, drawn alongside core's common pack. */
  events: readonly EventDef[];
  /** Height (inches) and weight (lbs) norms by position: [height mean, sd, weight mean, sd]. */
  bodyNorms: Readonly<Record<K['pos'], readonly [number, number, number, number]>>;
  /** A 0–10 athletic score from measured testing, or undefined when not enough is measured (or the position isn't tested). */
  athleticScore(l: League, p: Player): number | undefined;
  /** Each position's playing styles (rating tilts); well-rounded is implied. */
  archetypes: Readonly<Record<K['pos'], readonly Archetype[]>>;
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
  /** The match engine: a game played in the background, and the user's own game, built for the league's mode and settings. */
  match: {
    create(l: League, g: Game, opts: { recordLog: boolean }): MatchSim;
    live(l: League, g: Game): LiveMatch;
  };
  /** Stat lines: a blank one, the player card's columns by position, leader boards, and a one-line season summary. */
  stats: {
    empty(): Record<K['stat'], number>;
    columns(pos: K['pos']): readonly StatColumn<K['stat']>[];
    leaders: readonly StatLeader<K['stat']>[];
    line(pos: K['pos'], s: Record<K['stat'], number>): string;
    /** Share of a full season's playing time a line represents (0–1): feeds development. */
    playingShare(pos: K['pos'], s: Record<K['stat'], number>): number;
  };
  /** A farm season for a prospect at a level (index into rules.farm.levels), playing `share` of the time: his stat
   * line, from a statistical model rather than simulated games. Sports with a farm only. */
  farmSeason?(l: League, p: Player, level: number, share: number, rng: Rng): Record<K['stat'], number>;
  /** The sport's words for the calendar and a contest (football: "Week", "game"; soccer: "Matchday", "match"). */
  terms: { week: string; game: string; coach: string; semifinal: string }; // coach: the bench boss's title; semifinal: the round before the final
  /** Position names ("Quarterback") and the groups positions are listed in (offense, defense, special teams). */
  posNames: Readonly<Record<K['pos'], string>>;
  positionGroups: readonly { id: string; label: string; positions: readonly K['pos'][] }[];
  /** Measured tests: each one's value for a player (undefined until measured) and percentile among those measured at his position. */
  measurables: {
    tests: readonly Measurable[];
    value(p: Player, key: string): number | undefined;
    percentile(l: League, p: Player, key: string): number | undefined;
    /** As shown: "4.52", "36.5\"", "9'10\"". */
    format(key: string, v: number): string;
  };
  /** Game plans: a new team's, an AI staff's plan for its personnel, and dropping players who left the roster. */
  plans: {
    initial(): K['plan'];
    ai(l: League, team: Team): K['plan'];
    keepOnly(plan: K['plan'], roster: ReadonlySet<PlayerId>): void;
  };
  /** Scout specialties: the groups, each position's group (null: no specialists), and their names. */
  scoutGroups: {
    groups: readonly string[];
    of: Readonly<Record<K['pos'], string | null>>;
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
    /** Real clubs' nicknames in the sport: never generated (hard rule 9). */
    realNicknames: readonly string[];
  };
  /** Player career mode (§13): what each training session works, by position where it depends on one. */
  career: {
    /** Is a player career playable in this sport yet? */
    available: boolean;
    /** The start screen's pitch for a player career. */
    blurb: string;
    drills: { attrs: Readonly<Partial<Record<K['pos'], readonly K['attr'][]>>>; detail: string };
    weights: { attrs: Readonly<Partial<Record<K['pos'], readonly K['attr'][]>>>; detail: string };
    speed: readonly K['attr'][];
    /** Film study and time with the coaches (football: awareness). */
    mind: readonly K['attr'][];
    /** His game graded 0–100 from his box-score line, or null without enough volume. */
    grade(p: Player, line: StatLine | undefined): number | null;
    /** His line in a few words ("18/27, 241 yds, 2 TD, 0 INT"). */
    summary(p: Player, line: StatLine | undefined): string;
    /** Did he get on the field? */
    played(line: StatLine): boolean;
    /** How well he reads the game (0–1) from his mind rating, film study on the opponent (0–2) and seasons played. */
    readQuality(mind: number, filmLevel: number, experience: number): number;
  };
}

/** A registered sport, as core reads it: its declaration plus what `defineSport` derives. */
export interface Sport extends SportSpec {
  /** Each position's weighted attributes, in weight-table order. */
  keyAttrs: Readonly<Record<Pos, readonly Attr[]>>;
  /** An attribute's index in `attrs`. */
  attrIndex: Readonly<Record<Attr, number>>;
}

/** A sport, from its declaration checked against its own keys (`defineSport<SportKeys['football']>({...})`). */
export function defineSport<K extends KeySet>(spec: SportSpec<K>): Sport {
  const keyAttrs = {} as Record<string, readonly string[]>;
  for (const pos of spec.positions) keyAttrs[pos] = Object.keys(spec.overallWeights[pos as K['pos']]);
  const attrIndex = {} as Record<string, number>;
  spec.attrs.forEach((a, i) => (attrIndex[a] = i));
  // The keys are erased here: from now on the sport's tables are read through every registered sport's union.
  return { ...spec, keyAttrs, attrIndex } as unknown as Sport;
}

type PosTable<K extends KeySet = Keys> = Readonly<Record<K['pos'], number>>;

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
