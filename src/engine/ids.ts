// Branded ids and money (CLAUDE.md hard rules 7 and 8). A PlayerId can't be passed where a TeamId is wanted; plain
// numbers become ids only where an id is minted (the league's counters, generation) or read back from a key.
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type PlayerId = Brand<number, 'PlayerId'>;
export type TeamId = Brand<number, 'TeamId'>;
export type GameId = Brand<number, 'GameId'>;
export type PickId = Brand<number, 'PickId'>;
export type StaffId = Brand<number, 'StaffId'>;
export type ScoutId = Brand<number, 'ScoutId'>;

/**
 * Integer thousands of dollars. An alias rather than a brand: TypeScript's arithmetic drops brands, so a branded
 * Money would need a cast on every sum. Integer totals are held by the cap property tests (test/cap.test.ts).
 */
export type Money = number;

export const asPlayerId = (n: number) => n as PlayerId;
export const asTeamId = (n: number) => n as TeamId;
export const asGameId = (n: number) => n as GameId;
export const asPickId = (n: number) => n as PickId;
export const asStaffId = (n: number) => n as StaffId;
export const asScoutId = (n: number) => n as ScoutId;

/** A season stat line's team for a player who had none when it was opened. */
export const NO_TEAM = asTeamId(-1);
