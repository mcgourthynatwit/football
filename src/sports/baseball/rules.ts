// Baseball's league shape, roster, age curves and positional value.
import type { BaseballPos } from './keys';

type ByPos = Record<BaseballPos, number>;

/** 30 clubs: two leagues of three five-team divisions, by index. */
export const STRUCTURE = { teams: 30, group: (i: number) => ({ conf: i < 15 ? 0 : 1, div: Math.floor((i % 15) / 5) }) };

/** The 26-man active roster: thirteen position players and thirteen pitchers. */
export const ROSTER_TEMPLATE: ByPos = { C: 2, '1B': 2, '2B': 2, '3B': 1, SS: 1, LF: 1, CF: 2, RF: 1, DH: 1, SP: 5, RP: 8 };

/** Everyday starters, the five-man rotation, and the bullpen's high-leverage arms. */
export const STARTERS: ByPos = { C: 1, '1B': 1, '2B': 1, '3B': 1, SS: 1, LF: 1, CF: 1, RF: 1, DH: 1, SP: 5, RP: 4 };

export const PEAK_AGE: ByPos = { C: 27, '1B': 28, '2B': 27, '3B': 27, SS: 27, LF: 28, CF: 27, RF: 28, DH: 29, SP: 28, RP: 28 };
export const RETIRE_AGE: ByPos = { C: 35, '1B': 36, '2B': 35, '3B': 35, SS: 34, LF: 35, CF: 34, RF: 35, DH: 37, SP: 36, RP: 36 };

/**
 * Positional value (PLAN §16.4: one table): a starter's worth relative to a typical everyday player. It sets trade
 * value, the top of the salary market (`rules.topSalary` × value), draft board points and roster-need weights. Up
 * the middle (shortstop, centre field, catcher) and front-line starting pitchers are worth the most; a reliever
 * pitches an inning.
 */
export const VALUE: ByPos = { C: 1, '1B': 0.9, '2B': 1, '3B': 1.02, SS: 1.15, LF: 0.92, CF: 1.12, RF: 0.97, DH: 0.82, SP: 1.25, RP: 0.45 };

/** Nobody is a one-per-roster specialist. */
export const SPECIALISTS: readonly BaseballPos[] = [];

/** No position whose starter a club refuses to shop. */
export const PROTECTED_STARTERS: readonly BaseballPos[] = [];

/** Positions a club won't trade itself below: two catchers and a full rotation. */
export const MIN_ON_ROSTER: Partial<ByPos> = { C: 2, SP: 5 };
