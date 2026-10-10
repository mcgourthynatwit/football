import type { GameId, Money, PickId, PlayerId, ScoutId, StaffId, TeamId } from './ids';
import type { Intel } from './intel';
import type { AwardKey, Attr, BoxScore, DecisionRecord, GamePlan, MomentRecord, Pos, Side, SportPlayerFields, SportStafferFields, StaffRole, StatLine, Weather } from './sport';

export type { GameId, Money, PickId, PlayerId, ScoutId, StaffId, TeamId } from './ids';
export type { Attr, AwardKey, BoxScore, DecisionRecord, GamePlan, MomentRecord, Pos, StatKey, StatLine, Weather } from './sport';
export type Ratings = Record<Attr, number>;

export const CORE_TRAITS = ['workEthic', 'injuryProne', 'consistency', 'clutch', 'coachability', 'character'] as const;
// Personality beyond the core six (engine/makeup.ts).
export const MAKEUP_TRAITS = ['leadership', 'ego', 'loyalty', 'toughness', 'competitiveness'] as const;
export const TRAITS = [...CORE_TRAITS, ...MAKEUP_TRAITS] as const;
export type TraitKey = (typeof TRAITS)[number];
export type CoreTraitKey = (typeof CORE_TRAITS)[number];
export type MakeupTraitKey = (typeof MAKEUP_TRAITS)[number];
export type Traits = Record<TraitKey, number>;

/** Hidden development curve (PLAN §2.2): where and how fast he peaks, how he ages. */
export interface DevCurve {
  peak: number; // years added to his position's peak age
  growth: number; // multiplier on the pre-peak growth rate
  decline: number; // multiplier on the post-peak decline
}

export interface Contract {
  salary: Money; // per year (base)
  proration: Money; // per year of prorated signing bonus
  yearsLeft: number; // including current league year
  rookie: boolean;
  tagged?: boolean;
  baseCut: Money; // this league year's base converted to bonus by a restructure (or retained in a trade)
  signedSeason: number;
}

export interface Injury {
  weeks: number;
  desc: string;
  fresh?: boolean; // sustained this week; don't tick down until next week
}

export interface MoodNote {
  season: number;
  week: number;
  delta: number;
  why: string;
}

/** A player. The sport adds its own fields (football: measurables, drills, learned positions). */
export type Player = PlayerBase & SportPlayerFields;

interface PlayerBase {
  id: PlayerId;
  first: string;
  last: string;
  pos: Pos;
  age: number;
  college: string;
  smallSchool: boolean;
  height: number; // inches
  weight: number;
  measured: boolean; // combine measurables are public
  ratings: Ratings;
  potential: number;
  traits: Traits;
  dev: DevCurve;
  prefs: { money: number; winning: number; role: number };
  illusion: number; // hidden league-wide misread (overall points) that fades with pro film
  teamId: TeamId | null;
  status: 'active' | 'farm' | 'fa' | 'prospect' | 'retired'; // farm: in a club's farm system (teamId set), off the active roster
  contract: Contract | null;
  injury: Injury | null;
  suspension: number;
  morale: number;
  moodLog: MoodNote[]; // recent morale-moving moments, newest first
  moodMemory: number; // lingering morale effect of recent events; fades weekly
  experience: number;
  yearsWithTeam: number;
  draft: { season: number; round: number; pick: number; teamId: TeamId } | null;
  stats: Record<number, StatLine & { teamId: TeamId }>; // by season
  minors: Record<number, { level: number; line: StatLine }>; // farm seasons: the level he played at and his line (sports with a farm)
  awards: string[];
  retiredSeason?: number;
}

export type DepthChart = Record<Pos, PlayerId[]>;

export interface Team {
  id: TeamId;
  city: string;
  name: string;
  abbrev: string;
  color1: string;
  color2: string;
  conf: number; // by index within the sport's structure (sport.structure.group)
  div: number;
  roof: 'open' | 'dome';
  climate: 'warm' | 'mild' | 'cold';
  depth: DepthChart;
  plan: GamePlan;
  farmPriority: PlayerId[]; // prospects the club wants playing every day (rules.farm.priorityMax)
  block: Record<number, string>; // trade block: PlayerId -> why the club is shopping him ('' = listed by the user)
  deadCap: Money;
  capBonus: Money; // cheat cap credit for the current league year
  taxYears: number; // consecutive league years over the luxury-tax line (luxury-tax sports)
  taxBill: Money; // luxury tax assessed at the last rollover
  mode: 'contend' | 'balanced' | 'rebuild';
  staff: Partial<Record<StaffRole, StaffId>>; // role -> staffer id; a missing role is a vacancy
  staffDead: Money; // buyouts charged to this league year's staff budget
  history: { season: number; w: number; l: number; t: number; result: string; pf: number; pa: number; seed?: number }[]; // seed: postseason seed, if it made it
}

export interface Game {
  id: GameId;
  season: number;
  week: number; // regular-season weeks, then the postseason rounds
  day?: number; // matchday within the week, for a sport that plays more than once a week (absent: one matchday)
  home: TeamId;
  away: TeamId;
  played: boolean;
  score?: [number, number];
  ot?: boolean;
  box?: BoxScore;
  log?: string[];
  playoffRound?: number; // the sport's postseason round (sport.season.roundName)
  series?: { n: number; bestOf: number }; // game n of a best-of series (season/series.ts)
  neutral?: boolean;
  weather?: Weather;
  decisions?: DecisionRecord[]; // the user's coaching decisions, when they coached the game
  moments?: MomentRecord[]; // the career player's moments, when the user played the game (§13)
}

/** A coached game in progress, saved so it survives navigation and reloads (GameSim.snapshot). */
export interface LiveGame {
  gameId: GameId;
  v: number; // snapshot format version; a mismatch discards the snapshot and restarts the game
  rng: { seed: string; state: [number, number, number, number] };
  fields: Record<string, unknown>; // the sim's plain-data fields
}

export interface DraftPick {
  id: PickId;
  season: number; // draft year
  round: number;
  originalTeam: TeamId;
  owner: TeamId;
  overall?: number;
  balance?: true; // a competitive-balance pick (§16.10): awarded at the draft, never traded
}

/** An asset as it stood when traded. Snapshotted because retired players get pruned and used picks dropped. */
export type TradedAsset =
  | { kind: 'player'; id: PlayerId; name: string; pos: Pos; age: number; capHit: Money; yearsLeft: number; retained: Money }
  | { kind: 'pick'; id: PickId; season: number; round: number; originalTeam: TeamId; overall?: number; playerId?: PlayerId }; // overall/playerId stamped at the draft

export interface TradeRecord {
  season: number;
  phase: Phase;
  week: number;
  teams: [TeamId, TeamId];
  sent: [TradedAsset[], TradedAsset[]]; // sent[i] = what teams[i] gave up
}

export interface NewsItem {
  season: number;
  week: number;
  text: string;
  kind: 'game' | 'injury' | 'transaction' | 'event' | 'league' | 'award' | 'career';
  icon?: string;
}

export interface EventChoice {
  id: string;
  label: string;
  hint?: string;
}

export interface GameEvent {
  uid: number;
  defId: string;
  title: string;
  body: string;
  icon: string;
  choices: EventChoice[];
  ctx: Record<string, number | string>;
}

export interface Coach {
  name: string;
  age: number;
  trust: number; // owner confidence 0–100
  fans: number;
  chemistry: number;
  careerW: number;
  careerL: number;
  careerT: number;
  titles: number;
  playoffApps: number;
  seasons: number;
  teamsCoached: TeamId[];
  goal: { text: string; wins: number; kind: 'wins' | 'playoffs' | 'division' | 'conf' | 'title' };
  points: number; // coach mode: skill points earned and not yet spent
  pointLog: { season: number; text: string; points: number }[]; // how they were earned, newest first
}

export type { Side, StaffRole } from './sport';

/** A coach (engine/staff). The three skills are hidden truth; the UI shows reputation grades. */
export type Staffer = StafferBase & SportStafferFields;

interface StafferBase {
  id: StaffId;
  first: string;
  last: string;
  role: StaffRole;
  age: number;
  arch: string; // coach archetype id (engine/staff/defs.ts)
  scheme?: string; // OC: offensive scheme, DC: defensive scheme
  tactics: number; // game planning and play calling
  develop: number; // teaching
  lead: number; // leadership and discipline
  user?: boolean; // the user as head coach (coach mode): built from skill points, never fired, aged or poached
  schemes?: Record<Side, string>; // a head coach who installs his own systems (the user); overrides the coordinators'
  teamId: TeamId | null;
  salary: Money; // per league year
  yearsLeft: number; // including this league year (0 while unemployed)
  exp: number; // seasons coached in this league (sharpens his reputation)
  since: number; // season he joined his current team, or became a free agent
  record: { season: number; teamId: TeamId; role: StaffRole; w: number; l: number; t: number }[]; // newest first
  retired?: boolean;
}

export type Phase = 'regular' | 'playoffs' | 'seasonEnd' | 'fired' | 'resign' | 'freeAgency' | 'draft' | 'preseason';

export interface FaOffer {
  playerId: PlayerId;
  teamId: TeamId;
  aav: Money;
  years: number;
}

export interface DraftState {
  season: number;
  order: PickId[]; // in order
  index: number;
  log: { pickId: PickId; playerId: PlayerId; teamId: TeamId; overall: number }[];
}

/** One finished season. Award winners are keyed by the sport's award ids. */
export type SeasonHistory = SeasonHistoryBase & Partial<Record<AwardKey, PlayerId>>;

interface SeasonHistoryBase {
  season: number;
  champion: TeamId;
  runnerUp: TeamId;
  userTeam: TeamId; // NO_USER for seasons played before the user took a job
  userRecord: string;
  userResult: string;
  playoffs: PlayoffResult[];
}

export interface PlayoffResult {
  round: number; // the sport's postseason round (sport.season.roundName)
  home: TeamId;
  away: TeamId;
  score: [number, number];
  ot?: boolean;
}

/** `League.userTeamId` before the user has picked a franchise (the generated prior season). */
export const NO_USER = -2 as TeamId; // distinct from perception.MEDIA (-1)

export type AutoScoutFocus = 'range' | 'needs' | 'top';

export interface AutoScoutSettings {
  enabled: boolean;
  focus: AutoScoutFocus; // range = prospects near our projected picks
  reserve: number; // points the staff leaves unspent for manual use
  interviews: boolean;
}

export interface Settings {
  coachMoments: boolean;
  watchSpeed: number;
  playCalls: boolean; // call plays on key downs when coaching
  autoScout: AutoScoutSettings;
  draftStrength: number; // overall points added to every draft prospect
}

/** Player career (§13): the one player the user controls. */
export interface Career {
  playerId: PlayerId;
  startSeason: number;
  energy: number; // actions left this week (or offseason step)
  trust: number; // head coach's confidence 0–100 (moves the depth chart)
  chem: number; // teammates 0–100
  fame: number; // 0–100
  health: number; // body 0–100 (wear; feeds game form)
  cash: Money; // personal savings
  film: { teamId: TeamId; level: number } | null; // film study on this week's opponent
  trained: Partial<Record<Attr, number>>; // rating points gained from training this season (drives the seasonal cap)
  trend: Partial<Record<Attr, number>>; // season-to-date training direction, for trend arrows (+ only)
  owned: string[]; // lifestyle purchase ids
  counts: Record<string, number>; // activities done this week (rng keys + per-week limits)
  log: CareerLogEntry[]; // newest first
  recent: string[]; // recent career event ids, so the same one doesn't repeat right away
  ceilingGain: number; // ceiling points added so far (capped per career)
  programYear?: number; // offseason (by the season it leads into) the elite program was last done
  grades: { season: number; week: number; gameId: GameId; read: number | null; perf: number | null }[]; // read = % good reads when played
  heldOut?: boolean; // held out for more this re-sign period
  retired?: boolean;
  level: 'key' | 'more' | 'all'; // which snaps pause for a moment
  timer: boolean; // decision clock on moments
}

/** Owner mode (§14): the franchise as a business. Money is $K; ticket and parking prices are whole dollars. */
export type PriceLevel = 'value' | 'standard' | 'premium' | 'gouge';
export type FoodSupplier = 'local' | 'contract' | 'budget';
export type MerchSupplier = 'domestic' | 'overseas' | 'discount';
export type Staffing = 'full' | 'standard' | 'lean';
export type BudgetKey = 'marketing';
export type ProjectId = 'seats' | 'suites' | 'board' | 'renovate';
/** Club facilities, levels 0–5 (2 = league average). Every club has them; only the owner can build. */
export type FacilityId = 'training' | 'medical' | 'players' | 'scouting';
export type RevLine = 'media' | 'tickets' | 'suites' | 'concessions' | 'parking' | 'merch' | 'sponsors' | 'sharing' | 'league' | 'other';
export type CostLine = 'players' | 'tax' | 'staff' | 'gameday' | 'goods' | 'levy' | 'budgets' | 'facilities' | 'stadium' | 'interest' | 'capex' | 'other';

export interface Sponsor {
  id: number;
  name: string;
  kind: 'naming' | 'patch' | 'pouring';
  annual: Money; // per season
  yearsLeft: number; // including this league year
}

export interface GateReport {
  gameId: GameId;
  week: number;
  opp: TeamId;
  attendance: number;
  capacity: number;
  demand: number; // fans who wanted a seat at this price
  ticket: number; // $ average price charged
  revenue: Money; // game-day revenue (tickets, concessions, parking)
  cost: Money; // game-day cost (crews, goods, levy)
}

export interface OwnerSeason {
  season: number;
  rev: Partial<Record<RevLine, number>>;
  cost: Partial<Record<CostLine, number>>;
  profit: number;
  value: number; // franchise value at season's end
  attendance: number; // average home attendance
  fans: number;
}

export interface OwnerState {
  teamId: TeamId;
  cash: Money; // operating account (negative = overdraft)
  debt: Money; // borrowed
  market: number; // market-size multiplier, fixed per franchise
  stadium: { capacity: number; suites: number; condition: number; amenities: number };
  facilities: Record<FacilityId, number>; // levels 0–5
  prices: { ticket: number; parking: number; concessions: PriceLevel; merch: PriceLevel };
  suppliers: { food: FoodSupplier; merch: MerchSupplier; staffing: Staffing };
  budgets: Record<BudgetKey, number>; // levels 0–3 (1 = standard)
  relocateSeason?: number; // season of the last relocation threat
  sponsors: Sponsor[];
  offers: Sponsor[]; // sponsor offers open this offseason
  nextSponsorId: number;
  projects: { id: ProjectId | FacilityId; ready: number }[]; // stadium projects and facility upgrades; ready = the season it opens
  rev: Partial<Record<RevLine, number>>; // this league year so far
  cost: Partial<Record<CostLine, number>>;
  gates: GateReport[]; // this season's home games
  history: OwnerSeason[];
  log: { season: number; week: number; text: string; icon: string; tone?: 'good' | 'bad' }[]; // newest first
  forced?: 'insolvent'; // the league forced a sale (phase 'fired')
  titleSeason?: number; // last season we won it all (merch boost)
  recent: string[]; // recent random owner event ids, newest first
  pending: string[]; // owner event ids queued this week (incidents at the gate), built by owner/events.ts
}

export interface CareerLogEntry {
  season: number;
  week: number;
  phase: Phase;
  text: string;
  icon: string;
  tone?: 'good' | 'bad';
}

/** The game mode (engine/modes), fixed when the game starts. */
export type ModeId = 'coach' | 'owner' | 'career';

export interface League {
  version: number; // SAVE_VERSION (engine/schema.ts)
  id: string;
  sport: string; // the registered sport's id (engine/sport.ts)
  name: string;
  champName: string;
  seed: string;
  season: number;
  phase: Phase;
  week: number;
  cap: Money;
  teams: Team[];
  players: Record<number, Player>;
  nextPlayerId: number;
  nextGameId: number;
  nextPickId: number;
  nextEventId: number;
  userTeamId: TeamId;
  coach?: Coach; // coach and owner modes (engine/modes: coachOf)
  user: { intel: Record<number, Intel> }; // what the user's front office knows (engine/intel.ts)
  staff: Record<number, Staffer>; // by StaffId: every coach, employed or not
  nextStaffId: number;
  games: Game[]; // current season (regular + playoffs)
  live?: LiveGame | null; // the user's game in progress; most actions are blocked while set
  picks: DraftPick[];
  draftClassSeason: number;
  draft: DraftState | null;
  faDay: number;
  faOffers: FaOffer[];
  news: NewsItem[];
  trades: TradeRecord[]; // every executed trade, oldest first
  events: GameEvent[];
  scoutPoints: number;
  history: SeasonHistory[];
  settings: Settings;
  weekBoosts: Record<number, number>; // by TeamId: a one-game rating boost from events
  playoffSeeds?: TeamId[][];
  lastStandings?: TeamId[]; // final order of last season (for draft & same-place scheduling)
  mode: ModeId;
  career?: Career; // player mode only
  owner?: OwnerState; // owner mode only (§14)
  scouts: Scout[]; // the user club's scouts and the market (PLAN §4.5)
  nextScoutId: number;
  scoutRecords: ScoutRecord[]; // each scout's read on the prospects we drafted, for his track record
}

/** Scout position groups (specialties). */
/** A scout specialty: one of the sport's scouting groups (sport.scoutGroups). */
export type ScoutGroup = string;
/** Hidden ways a scout's reads run wrong: overrates athletes, polish (technique), upside, small-school players, or is harsh on everyone. */
export type ScoutBias = 'athletes' | 'polish' | 'upside' | 'smallSchool' | 'harsh';

export interface Scout {
  id: ScoutId;
  first: string;
  last: string;
  age: number;
  skill: number; // hidden 0–100
  specialty: ScoutGroup | null;
  bias: ScoutBias | null; // hidden
  salary: Money; // per league year
  years: number; // left on his deal, including this league year
  teamId: TeamId | null; // null = on the market
}

export interface ScoutRecord {
  scoutId: ScoutId;
  playerId: PlayerId;
  season: number; // draft year
  looks: number;
  ovr: number; // his read of the overall on draft day
  pot: number; // ...and of the ceiling
}
