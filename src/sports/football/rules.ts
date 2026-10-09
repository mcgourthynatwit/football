// Football's roster shape, age curves and position values. Separate value tables are kept as they were tuned;
// unifying them into one positional value is a behavior change for R4 (PLAN §16.6).
import type { FootballPos } from './keys';

type ByPos = Record<FootballPos, number>;

/** 32 clubs: two conferences of four four-team divisions, by index. */
export const STRUCTURE = { teams: 32, group: (i: number) => ({ conf: i < 16 ? 0 : 1, div: Math.floor(i / 4) % 4 }) };

/** Starting roster (53). */
export const ROSTER_TEMPLATE: ByPos = { QB: 3, RB: 4, WR: 6, TE: 3, OT: 4, IOL: 6, EDGE: 5, DT: 4, LB: 5, CB: 6, S: 5, K: 1, P: 1 };

/** Starters per position in the base (11 personnel / nickel) lineup. */
export const STARTERS: ByPos = { QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, EDGE: 2, DT: 2, LB: 2, CB: 3, S: 2, K: 1, P: 1 };

export const PEAK_AGE: ByPos = { QB: 29, RB: 25, WR: 27, TE: 27, OT: 28, IOL: 28, EDGE: 27, DT: 27, LB: 26, CB: 26, S: 27, K: 31, P: 31 };
export const RETIRE_AGE: ByPos = { QB: 37, RB: 31, WR: 33, TE: 33, OT: 34, IOL: 34, EDGE: 33, DT: 33, LB: 32, CB: 32, S: 33, K: 39, P: 39 };

/** $K a 99 overall commands at each position (the market curve's top). */
export const MAX_SALARY: ByPos = {
  QB: 62_000,
  RB: 21_000,
  WR: 39_000,
  TE: 21_000,
  OT: 33_000,
  IOL: 24_000,
  EDGE: 39_000,
  DT: 33_000,
  LB: 22_000,
  CB: 30_000,
  S: 22_000,
  K: 6_000,
  P: 4_500,
};

/** Trade value multiplier by position. */
export const TRADE_VALUE: ByPos = { QB: 1.6, RB: 0.55, WR: 1.0, TE: 0.7, OT: 0.95, IOL: 0.65, EDGE: 1.1, DT: 0.85, LB: 0.6, CB: 0.9, S: 0.65, K: 0.15, P: 0.1 };

/** Draft board points by position. */
export const DRAFT_VALUE: ByPos = { QB: 4, RB: -2, WR: 1, TE: -1, OT: 2, IOL: -1, EDGE: 2.5, DT: 0.5, LB: -1.5, CB: 1, S: -1.5, K: -12, P: -13 };

/** Each starter's weight in a team's strength. */
export const STRENGTH_WEIGHT: ByPos = { QB: 4, RB: 0.8, WR: 1, TE: 0.8, OT: 1, IOL: 0.8, EDGE: 1.1, DT: 0.9, LB: 0.7, CB: 1, S: 0.7, K: 0.3, P: 0.2 };

/** How much a weak position counts in a team's biggest needs. */
export const NEED_WEIGHT: ByPos = { QB: 1.6, RB: 0.7, WR: 1, TE: 0.8, OT: 1, IOL: 0.85, EDGE: 1.1, DT: 0.9, LB: 0.75, CB: 1, S: 0.8, K: 0.3, P: 0.25 };

/** Kickers and punters: one per roster, kept off trade blocks and late on draft boards. */
export const SPECIALISTS: readonly FootballPos[] = ['K', 'P'];

/** A contender doesn't shop its starting quarterback. */
export const PROTECTED_STARTERS: readonly FootballPos[] = ['QB'];

/** Positions a team won't trade itself below. */
export const MIN_ON_ROSTER: Partial<ByPos> = { QB: 2 };
