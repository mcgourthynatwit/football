// Football's roster shape, age curves and positional value.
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

/**
 * Positional value (PLAN §16.4: one table): a starter's worth relative to a wide receiver. It sets trade value, the
 * top of the salary market, draft board points, team strength weights and roster-need weights. Set from the market
 * (top salaries by position) and the trade values it replaced, which agreed within about 10%.
 */
export const VALUE: ByPos = { QB: 1.6, RB: 0.55, WR: 1, TE: 0.62, OT: 0.9, IOL: 0.64, EDGE: 1.05, DT: 0.85, LB: 0.58, CB: 0.84, S: 0.6, K: 0.15, P: 0.11 };

/** Kickers and punters: one per roster, kept off trade blocks and late on draft boards. */
export const SPECIALISTS: readonly FootballPos[] = ['K', 'P'];

/** A contender doesn't shop its starting quarterback. */
export const PROTECTED_STARTERS: readonly FootballPos[] = ['QB'];

/** Positions a team won't trade itself below. */
export const MIN_ON_ROSTER: Partial<ByPos> = { QB: 2 };
