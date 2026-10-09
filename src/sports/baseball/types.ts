// Baseball's data shapes: the stat line (batting, pitching, fielding), box score, game plan (the batting order and
// the manager's tendencies), decision records, and the player's own fields (handedness, showcase measurables).
// Core sees them through the SportKeys augmentation (keys.ts).
import type { BaseballPos } from './keys';
import type { PlayerId } from '../../engine/ids';
import type { Player, Pos } from '../../engine/types';
import type { BoxScore as CoreBoxScore, DecisionRecord as CoreDecisionRecord, GamePlan as CoreGamePlan, StatLine as CoreStatLine } from '../../engine/sport';

export interface StatLine {
  gp: number; // games played (every sport's)
  // Batting
  pa: number;
  ab: number;
  r: number;
  h: number;
  d2: number; // doubles
  d3: number; // triples
  hr: number;
  rbi: number;
  bb: number;
  so: number;
  hbp: number;
  sb: number;
  cs: number;
  // Pitching
  gs: number; // games started
  w: number;
  l: number;
  sv: number;
  hld: number;
  outs: number; // outs recorded (innings pitched × 3)
  ha: number; // hits allowed
  ra: number; // runs allowed
  er: number;
  bba: number; // walks allowed
  ka: number; // strikeouts
  hra: number; // home runs allowed
  bf: number; // batters faced
  pit: number; // pitches thrown
  // Fielding
  e: number;
}

export type Hand = 'L' | 'R';

/** Baseball's fields on a player: how he bats and throws, and his showcase numbers once measured. */
export interface BaseballPlayerFields {
  bats: Hand | 'S';
  throws: Hand;
  sixty: number; // 60-yard dash, seconds
  exitVelo: number; // max exit velocity, mph (hitters)
  velo: number; // fastball velocity, mph (pitchers; position players' arm off the mound)
}

/** The manager's game: the batting order (nine ids; the AI rebuilds it) and his tendencies. */
export interface GamePlan {
  order: PlayerId[];
  steal: number; // 0–1: how often he sends a runner who can run
  hook: number; // pitch count at which he starts looking to the bullpen
  bullpen: 'normal' | 'quick' | 'long'; // how readily he goes to it
}

export interface TeamBox {
  r: number;
  h: number;
  e: number;
  lob: number;
  hr: number;
  bb: number;
  so: number;
  sb: number;
  pit: number;
}

export interface BoxScore {
  teams: [TeamBox, TeamBox];
  innings: [number[], number[]]; // runs by inning, home and away
  players: Record<number, StatLine & { side: 0 | 1; name: string; pos: BaseballPos }>;
  order: [PlayerId[], PlayerId[]]; // who batted, in lineup order (substitutes after the man they replaced)
  pitchers: [PlayerId[], PlayerId[]]; // in order of appearance
  decisions: { w: PlayerId | null; l: PlayerId | null; sv: PlayerId | null };
  scoring: string[];
  injuries: string[];
}

export type DecisionKind = 'bullpen' | 'pinch' | 'steal' | 'walk';

/** A decision the user made as manager, with the odds shown and how it worked out. */
export interface DecisionRecord {
  kind: DecisionKind;
  when: string; // "T7, 2 out"
  situation: string;
  choice: string;
  staff: string;
  followedStaff: boolean;
  outcome?: string;
  success?: boolean | null;
}

export type Weather = 'clear' | 'dome' | 'windOut' | 'windIn';

export type BaseballAward = 'mvp' | 'cy' | 'roy';

// Core's shapes are unions over every registered sport. In a baseball league they're baseball's: these narrow them.
export type BaseballPlayer = Player & BaseballPlayerFields;
export const bbPlayer = (p: Player): BaseballPlayer => p as BaseballPlayer;
export const bbPos = (pos: Pos): BaseballPos => pos as BaseballPos;
export const bbPlan = (t: { plan: CoreGamePlan }): GamePlan => t.plan as GamePlan;
export const bbBox = (box: CoreBoxScore): BoxScore => box as BoxScore;
export const bbLine = (line: CoreStatLine): StatLine => line as unknown as StatLine;
export const bbDecision = (d: CoreDecisionRecord): DecisionRecord => d as DecisionRecord;
