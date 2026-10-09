// What the user's front office knows about a player (PLAN §16.3, data model v2): scouting points and who spent them,
// workouts, medicals, interviews, traits it has seen for itself, and its board tag. It belongs to the user, not to the
// player, so it lives on `League.user.intel`; players nobody has looked at have no entry.
import type { League, TraitKey } from './types';
import type { PlayerId } from './ids';

export interface Intel {
  points: number; // scouting points invested
  looks?: Record<number, number>; // those points by scout id (points from events have no scout)
  workout?: boolean; // private workout (prospects)
  medical?: boolean; // the club's doctors examined him (prospects)
  interviewed?: boolean;
  revealed: Partial<Record<TraitKey, true>>; // traits the club has seen for itself
  tag?: string; // board tag
}

const NONE: Readonly<Intel> = Object.freeze({ points: 0, revealed: Object.freeze({}) });

/** The user's intel on a player, for reading (a shared empty record when there is none). */
export const intelOf = (l: League, playerId: PlayerId): Readonly<Intel> => l.user.intel[playerId] ?? NONE;

/** The user's intel on a player, for writing (created on first use). */
export const intelFor = (l: League, playerId: PlayerId): Intel => (l.user.intel[playerId] ??= { points: 0, revealed: {} });
