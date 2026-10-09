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

type LegacyIntel = {
  userScout?: number;
  looks?: Record<number, number>;
  workout?: boolean;
  medical?: boolean;
  interviewed?: boolean;
  userRevealed?: Intel['revealed'];
  tag?: string;
};

/** Saves from before `League.user`: lift each player's intel fields onto the league. Removed with save compat in R4. */
export function upgradeIntel(l: League): void {
  if (l.user) return;
  l.user = { intel: {} };
  for (const id in l.players) {
    const p = l.players[id] as unknown as LegacyIntel;
    const it: Intel = { points: p.userScout ?? 0, revealed: p.userRevealed ?? {} };
    if (p.looks) it.looks = p.looks;
    if (p.workout) it.workout = p.workout;
    if (p.medical) it.medical = p.medical;
    if (p.interviewed) it.interviewed = p.interviewed;
    if (p.tag !== undefined) it.tag = p.tag;
    if (it.points || it.looks || it.workout || it.medical || it.interviewed || it.tag !== undefined || Object.keys(it.revealed).length) l.user.intel[Number(id)] = it;
    for (const k of ['userScout', 'looks', 'workout', 'medical', 'interviewed', 'userRevealed', 'tag'] as const) delete p[k];
  }
}
