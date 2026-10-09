// Football's data shapes: the stat line, box score, game plan, combine drills, weather and the decision and moment
// records of a coached or played game. Core sees them through the SportKeys augmentation (keys.ts).
import type { FootballPos } from './keys';
import type { PlayerId } from '../../engine/ids';
import type { Player, Pos, Staffer } from '../../engine/types';
import type { BoxScore as CoreBoxScore, DecisionRecord as CoreDecisionRecord, GamePlan as CoreGamePlan, MomentRecord as CoreMomentRecord } from '../../engine/sport';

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

/** Combine drills beyond the 40, bench and vertical. */
export interface Drills {
  arm: number; // inches
  hand: number; // inches
  tenSplit: number; // seconds
  broad: number; // inches
  cone: number; // 3-cone, seconds
  shuttle: number; // 20-yard shuttle, seconds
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
  featured: PlayerId[]; // focal-point skill players (WR/TE/RB)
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
  players: Record<number, StatLine & { side: 0 | 1; name: string; pos: FootballPos }>;
  drives: DriveSummary[];
  scoring: string[];
  injuries: string[];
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

/** Football's fields on a player: combine measurables and drills, and the positions he has learned (position-change.ts). */
export interface FootballPlayerFields {
  forty: number;
  bench: number;
  vertical: number;
  drills: Drills;
  learned: FootballPos[]; // other positions he has played (no learning cost to move back)
  posPenalty?: number; // contact-skill points docked for being undersized at his current position (restored if he moves)
}

/** Football's fields on a coach. */
export interface FootballStafferFields {
  fourth?: 'conservative' | 'normal' | 'aggressive'; // head coach's 4th-down philosophy
}

/** Season awards, keyed as SeasonHistory stores them. */
export type FootballAward = 'mvp' | 'opoy' | 'dpoy' | 'oroy' | 'droy';

// Core's shapes are unions over every registered sport. In a football league they're football's: these narrow them.
export type FootballPlayer = Player & FootballPlayerFields;
export type FootballStaffer = Staffer & FootballStafferFields;
/** A football league's player, with his combine numbers, drills and learned positions. */
export const fbPlayer = (p: Player): FootballPlayer => p as FootballPlayer;
/** A football position (a football league's player's). */
export const fbPos = (pos: Pos): FootballPos => pos as FootballPos;
export const fbStaffer = (s: Staffer): FootballStaffer => s as FootballStaffer;
/** A football team's game plan. */
export const fbPlan = (t: { plan: CoreGamePlan }): GamePlan => t.plan as GamePlan;
export const fbBox = (box: CoreBoxScore): BoxScore => box as BoxScore;
export const fbDecision = (d: CoreDecisionRecord): DecisionRecord => d as DecisionRecord;
export const fbMoment = (m: CoreMomentRecord): MomentRecord => m as MomentRecord;
