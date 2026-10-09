export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P'] as const;
export type Pos = (typeof POSITIONS)[number];

export const ATTRS = [
  'spd',
  'str',
  'agi',
  'awr',
  'thp',
  'sac',
  'mac',
  'dac',
  'elu',
  'btk',
  'bsc',
  'cth',
  'rte',
  'pbk',
  'rbk',
  'prs',
  'rds',
  'tkl',
  'mcv',
  'zcv',
  'kpw',
  'kac',
] as const;
export type Attr = (typeof ATTRS)[number];
export type Ratings = Record<Attr, number>;

export const ATTR_LABELS: Record<Attr, string> = {
  spd: 'Speed',
  str: 'Strength',
  agi: 'Agility',
  awr: 'Awareness',
  thp: 'Throw Power',
  sac: 'Short Accuracy',
  mac: 'Mid Accuracy',
  dac: 'Deep Accuracy',
  elu: 'Elusiveness',
  btk: 'Break Tackle',
  bsc: 'Ball Security',
  cth: 'Catching',
  rte: 'Route Running',
  pbk: 'Pass Block',
  rbk: 'Run Block',
  prs: 'Pass Rush',
  rds: 'Run Defense',
  tkl: 'Tackling',
  mcv: 'Man Coverage',
  zcv: 'Zone Coverage',
  kpw: 'Kick Power',
  kac: 'Kick Accuracy',
};

export const CORE_TRAITS = ['workEthic', 'injuryProne', 'consistency', 'clutch', 'coachability', 'character'] as const;
// Added later; generated on their own substream and backfilled into older saves (engine/makeup.ts).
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
  salary: number; // $K per year (base)
  proration: number; // $K per year of prorated signing bonus
  yearsLeft: number; // including current league year
  rookie: boolean;
  tagged?: boolean;
  baseCut?: number; // this league year's base converted to bonus by a restructure
  signedSeason: number;
}

export interface StatLine {
  gp: number;
  pa: number;
  pc: number;
  py: number;
  ptd: number;
  pint: number;
  sk: number;
  ra: number;
  ry: number;
  rtd: number;
  fum: number;
  tg: number;
  rec: number;
  recy: number;
  rectd: number;
  tkl: number;
  sacks: number;
  dint: number;
  pd: number;
  ff: number;
  fgm: number;
  fga: number;
  xpm: number;
  xpa: number;
  pun: number;
  puny: number;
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

/** Combine drills beyond the 40, bench and vertical. */
export interface Drills {
  arm: number; // inches
  hand: number; // inches
  tenSplit: number; // seconds
  broad: number; // inches
  cone: number; // 3-cone, seconds
  shuttle: number; // 20-yard shuttle, seconds
}

export interface Player {
  id: number;
  first: string;
  last: string;
  pos: Pos;
  age: number;
  college: string;
  smallSchool: boolean;
  height: number; // inches
  weight: number;
  forty: number;
  bench: number;
  vertical: number;
  measured: boolean; // combine measurables are public
  drills?: Drills; // absent in older saves
  ratings: Ratings;
  potential: number;
  traits: Traits;
  dev: DevCurve;
  prefs: { money: number; winning: number; role: number };
  illusion: number; // hidden league-wide misread (overall points) that fades with NFL film
  teamId: number | null;
  status: 'active' | 'fa' | 'prospect' | 'retired';
  contract: Contract | null;
  injury: Injury | null;
  suspension: number;
  morale: number;
  moodLog?: MoodNote[]; // recent morale-moving moments, newest first (absent in older saves)
  moodMemory?: number; // lingering morale effect of recent events; fades weekly
  experience: number;
  yearsWithTeam: number;
  draft: { season: number; round: number; pick: number; teamId: number } | null;
  stats: Record<number, StatLine & { teamId: number }>;
  awards: string[];
  // user organization knowledge extras
  userScout: number; // scouting points invested by the user
  looks?: Record<number, number>; // the user's scouting points on him, by scout id (absent before scouts, or for points spent by events)
  workout?: boolean; // the user ran a private workout (prospects)
  medical?: boolean; // the user's doctors examined him (prospects)
  userRevealed: Partial<Record<TraitKey, true>>;
  interviewed?: boolean;
  onBlock?: boolean;
  blockReason?: string; // why an AI team is shopping him
  tag?: string; // user board tag
  retiredSeason?: number;
  learned?: Pos[]; // other positions he has played (no learning cost to move back); absent in older saves
  posPenalty?: number; // contact-skill points docked for being undersized at his current position (restored if he moves)
}

export interface GamePlan {
  passRate: number; // neutral-situation pass tendency 0.35–0.75
  aggressiveness: number; // 0–1: deep shots, 4th downs, 2-pt
  tempo: 'slow' | 'normal' | 'hurry';
  fourthDown: 'conservative' | 'normal' | 'aggressive';
  blitzRate: number; // 0–0.6
  manRate: number; // 0–1 share of man coverage
  focus: 'none' | 'doubleWR1' | 'stopRun' | 'spyQB';
  concepts: { quick: number; medium: number; deep: number; screen: number; playAction: number };
  runMix: { inside: number; outside: number };
  featured?: number[]; // focal-point skill players (WR/TE/RB); absent in older saves
}

export type DepthChart = Record<Pos, number[]>;

export interface Team {
  id: number;
  city: string;
  name: string;
  abbrev: string;
  color1: string;
  color2: string;
  conf: 0 | 1;
  div: 0 | 1 | 2 | 3;
  roof: 'open' | 'dome';
  climate: 'warm' | 'mild' | 'cold';
  depth: DepthChart;
  plan: GamePlan;
  deadCap: number;
  capBonus?: number; // $K of cheat cap credit for the current league year; absent in older saves
  mode: 'contend' | 'balanced' | 'rebuild';
  staff?: Partial<Record<StaffRole, number>>; // role -> staffer id; a missing role is a vacancy (absent in older saves)
  staffDead?: number; // $K of buyouts charged to this league year's staff budget
  history: { season: number; w: number; l: number; t: number; result: string; pf?: number; pa?: number; seed?: number }[]; // pf/pa/seed absent in older saves
}

export interface TeamBox {
  plays: number;
  yards: number;
  passYds: number;
  rushYds: number;
  firstDowns: number;
  turnovers: number;
  penalties: number;
  penYds: number;
  top: number;
  thirdAtt: number;
  thirdConv: number;
  fourthAtt: number;
  fourthConv: number;
  sacked: number;
  passAtt: number;
  passCmp: number;
  rushAtt: number;
  ints: number;
  fumLost: number;
  rzAtt: number;
  rzTd: number;
  fga: number;
  fgm: number;
  punts: number;
  xpa: number;
  xpm: number;
  twoAtt: number;
  twoConv: number;
}

export interface DriveSummary {
  team: number; // 0 home, 1 away
  q: number;
  start: string;
  plays: number;
  yards: number;
  result: string;
}

export interface BoxScore {
  teams: [TeamBox, TeamBox];
  quarters: [number[], number[]];
  players: Record<number, StatLine & { side: 0 | 1; name: string; pos: Pos }>;
  drives: DriveSummary[];
  scoring: string[];
  injuries: string[];
}

export interface Game {
  id: number;
  season: number;
  week: number; // 1–18 regular; 19–22 playoffs
  home: number;
  away: number;
  played: boolean;
  score?: [number, number];
  ot?: boolean;
  box?: BoxScore;
  log?: string[];
  playoffRound?: number; // 1 WC, 2 DIV, 3 CONF, 4 FINAL
  neutral?: boolean;
  weather?: Weather;
  decisions?: DecisionRecord[]; // the user's coaching decisions, when they coached the game
  moments?: MomentRecord[]; // the career player's moments, when the user played the game (§13)
}

/** A coached game in progress, saved so it survives navigation and reloads (GameSim.snapshot). */
export interface LiveGame {
  gameId: number;
  v: number; // snapshot format version; a mismatch discards the snapshot and restarts the game
  rng: { seed: string; state: [number, number, number, number] };
  fields: Record<string, unknown>; // the sim's plain-data fields
}

export type DecisionKind = 'fourth' | 'twoPoint' | 'halftimeOff' | 'halftimeDef' | 'offCall' | 'defCall' | MomentKind;

/** Player-career moments (§13.3): decisions made as the player, mid-snap. */
export type MomentKind = 'qbAudible' | 'qbPocket' | 'qbRead' | 'rbHole' | 'rbContact';

/** One player moment: what you saw, what the film showed, and whether the read was right. */
export interface MomentRecord {
  kind: MomentKind;
  when: string; // "Q3 8:12"
  situation: string; // "3rd & 7 at KC 34"
  choice: string;
  saw: string; // what the player perceived about the chosen option
  truth: string; // what the film shows about it
  best: string; // the best option by the truth
  good: boolean | null; // read grade: null when it was close either way
  timedOut?: boolean;
  outcome?: string;
}

/** One coaching decision: what was picked, what the staff proposed, the odds shown, and what happened. */
export interface DecisionRecord {
  kind: DecisionKind;
  when: string; // "Q3 8:12"
  situation: string;
  choice: string;
  staff: string; // the staff's recommendation
  followedStaff: boolean;
  best: boolean; // the choice had the best odds on the board
  stats: { label: string; value: string }[]; // odds shown for the choice
  staffStats: { label: string; value: string }[];
  p?: number; // estimated success probability of the choice
  ran?: string; // for play calls: "Quick pass vs. blitz"
  outcome?: string;
  note?: string;
  success?: boolean | null; // null when there's no pass/fail (a punt, "no change")
}

export type Weather = 'clear' | 'rain' | 'snow' | 'wind' | 'dome' | 'heat';

export interface DraftPick {
  id: number;
  season: number; // draft year
  round: number;
  originalTeam: number;
  owner: number;
  overall?: number;
}

/** An asset as it stood when traded. Snapshotted because retired players get pruned and used picks dropped. */
export type TradedAsset =
  | { kind: 'player'; id: number; name: string; pos: Pos; age: number; capHit: number; yearsLeft: number; retained: number }
  | { kind: 'pick'; id: number; season: number; round: number; originalTeam: number; overall?: number; playerId?: number }; // overall/playerId stamped at the draft

export interface TradeRecord {
  season: number;
  phase: Phase;
  week: number;
  teams: [number, number];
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
  teamsCoached: number[];
  goal: { text: string; wins: number; kind: 'wins' | 'playoffs' | 'division' | 'conf' | 'title' };
}

export const STAFF_ROLES = ['hc', 'oc', 'dc', 'qb', 'skill', 'ol', 'dl', 'db'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** A coach (engine/staff). The three skills are hidden truth; the UI shows reputation grades. */
export interface Staffer {
  id: number;
  first: string;
  last: string;
  role: StaffRole;
  age: number;
  arch: string; // coach archetype id (engine/staff/defs.ts)
  scheme?: string; // OC: offensive scheme, DC: defensive scheme
  tactics: number; // game planning and play calling
  develop: number; // teaching
  lead: number; // leadership and discipline
  fourth?: 'conservative' | 'normal' | 'aggressive'; // head coach's 4th-down philosophy
  user?: boolean; // the user as head coach (coach mode): built from skill points, never fired, aged or poached
  schemes?: { off: string; def: string }; // a head coach who installs his own systems (the user); overrides the coordinators'
  teamId: number | null;
  salary: number; // $K per league year
  yearsLeft: number; // including this league year (0 while unemployed)
  exp: number; // seasons coached in this league (sharpens his reputation)
  since: number; // season he joined his current team, or became a free agent
  record: { season: number; teamId: number; role: StaffRole; w: number; l: number; t: number }[]; // newest first
  retired?: boolean;
}

export type Phase = 'regular' | 'playoffs' | 'seasonEnd' | 'fired' | 'resign' | 'freeAgency' | 'draft' | 'preseason';

export interface FaOffer {
  playerId: number;
  teamId: number;
  aav: number;
  years: number;
}

export interface DraftState {
  season: number;
  order: number[]; // pick ids in order
  index: number;
  log: { pickId: number; playerId: number; teamId: number; overall: number }[];
}

export interface SeasonHistory {
  season: number;
  champion: number;
  runnerUp: number;
  mvp?: number;
  opoy?: number;
  dpoy?: number;
  oroy?: number;
  droy?: number;
  userTeam: number; // NO_USER for seasons played before the user took a job
  userRecord: string;
  userResult: string;
  playoffs?: PlayoffResult[]; // absent in older saves
}

export interface PlayoffResult {
  round: number; // 1 WC, 2 DIV, 3 CONF, 4 FINAL
  home: number;
  away: number;
  score: [number, number];
  ot?: boolean;
}

/** `League.userTeamId` before the user has picked a franchise (the generated prior season). */
export const NO_USER = -2; // distinct from perception.MEDIA (-1)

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
  playCalls?: boolean; // call plays on key downs when coaching; absent in older saves (= on)
  autoScout?: AutoScoutSettings; // absent in older saves; read via autoScoutSettings()
  draftStrength?: number; // overall points added to every draft prospect; absent in older saves (= 0)
}

/** Player career (§13): the one player the user controls. */
export interface Career {
  playerId: number;
  startSeason: number;
  energy: number; // actions left this week (or offseason step)
  trust: number; // head coach's confidence 0–100 (moves the depth chart)
  chem: number; // teammates 0–100
  fame: number; // 0–100
  health: number; // body 0–100 (wear; feeds game form)
  cash: number; // $K personal savings
  film: { teamId: number; level: number } | null; // film study on this week's opponent
  trained: Partial<Record<Attr, number>>; // rating points gained from training this season (drives the seasonal cap)
  trend: Partial<Record<Attr, number>>; // season-to-date training direction, for trend arrows (+ only)
  owned: string[]; // lifestyle purchase ids
  counts: Record<string, number>; // activities done this week (rng keys + per-week limits)
  log: CareerLogEntry[]; // newest first
  recent?: string[]; // recent career event ids, so the same one doesn't repeat right away
  ceilingGain?: number; // ceiling points added so far (capped per career)
  programYear?: number; // offseason (by the season it leads into) the elite program was last done
  grades: { season: number; week: number; gameId: number; read: number | null; perf: number | null }[]; // read = % good reads when played
  heldOut?: boolean; // held out for more this re-sign period
  retired?: boolean;
  level?: 'key' | 'more' | 'all'; // which snaps pause for a moment
  timer?: boolean; // decision clock on moments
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
export type RevLine = 'media' | 'tickets' | 'suites' | 'concessions' | 'parking' | 'merch' | 'sponsors' | 'league' | 'other';
export type CostLine = 'players' | 'staff' | 'gameday' | 'goods' | 'levy' | 'budgets' | 'facilities' | 'stadium' | 'interest' | 'capex' | 'other';

export interface Sponsor {
  id: number;
  name: string;
  kind: 'naming' | 'patch' | 'pouring';
  annual: number; // $K per season
  yearsLeft: number; // including this league year
}

export interface GateReport {
  gameId: number;
  week: number;
  opp: number;
  attendance: number;
  capacity: number;
  demand: number; // fans who wanted a seat at this price
  ticket: number; // $ average price charged
  revenue: number; // $K game-day revenue (tickets, concessions, parking)
  cost: number; // $K game-day cost (crews, goods, levy)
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
  teamId: number;
  cash: number; // $K operating account (negative = overdraft)
  debt: number; // $K borrowed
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
  recent?: string[]; // recent random owner event ids, newest first
  pending?: string[]; // owner event ids queued this week (incidents at the gate), built by owner/events.ts
}

export interface CareerLogEntry {
  season: number;
  week: number;
  phase: Phase;
  text: string;
  icon: string;
  tone?: 'good' | 'bad';
}

export interface League {
  version: number;
  id: string;
  name: string;
  champName: string;
  seed: string;
  season: number;
  phase: Phase;
  week: number;
  cap: number;
  teams: Team[];
  players: Record<number, Player>;
  nextPlayerId: number;
  nextGameId: number;
  nextPickId: number;
  nextEventId: number;
  userTeamId: number;
  coach: Coach;
  staff?: Record<number, Staffer>; // every coach, employed or not (absent in older saves until backfilled)
  nextStaffId?: number;
  games: Game[]; // current season (regular + playoffs)
  live?: LiveGame | null; // the user's game in progress; most actions are blocked while set
  picks: DraftPick[];
  draftClassSeason: number;
  draft: DraftState | null;
  faDay: number;
  faOffers: FaOffer[];
  news: NewsItem[];
  trades?: TradeRecord[]; // every executed trade, oldest first; absent in saves from before trade history
  events: GameEvent[];
  scoutPoints: number;
  history: SeasonHistory[];
  settings: Settings;
  weekBoosts: Record<number, number>; // teamId -> one-game rating boost from events
  playoffSeeds?: number[][];
  lastStandings?: number[]; // team ids final order of last season (for draft & same-place scheduling)
  mode?: 'coach' | 'player' | 'owner'; // absent in older saves (= coach)
  career?: Career; // player mode only
  owner?: OwnerState; // owner mode only (§14)
  scouts?: Scout[]; // the user club's scouts and the market (PLAN §4.5); absent in older saves until backfilled
  nextScoutId?: number;
  scoutRecords?: ScoutRecord[]; // each scout's read on the prospects we drafted, for his track record
}

/** Scout position groups (specialties). */
export type ScoutGroup = 'QB' | 'skill' | 'OL' | 'DL' | 'LB' | 'DB';
/** Hidden ways a scout's reads run wrong: overrates athletes, polish (technique), upside, small-school players, or is harsh on everyone. */
export type ScoutBias = 'athletes' | 'polish' | 'upside' | 'smallSchool' | 'harsh';

export interface Scout {
  id: number;
  first: string;
  last: string;
  age: number;
  skill: number; // hidden 0–100
  specialty: ScoutGroup | null;
  bias: ScoutBias | null; // hidden
  salary: number; // $K per league year
  years: number; // left on his deal, including this league year
  teamId: number | null; // null = on the market
}

export interface ScoutRecord {
  scoutId: number;
  playerId: number;
  season: number; // draft year
  looks: number;
  ovr: number; // his read of the overall on draft day
  pot: number; // ...and of the ceiling
}
