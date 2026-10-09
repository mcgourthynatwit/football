// Player-career moments (§13.3): the pure pieces — how well the player reads the field, how a read is
// shown, how long he has to decide, and how a choice is graded against the truth. GameSim owns the flow.
import { FB } from '../balance';
import { clamp, type Rng } from '../../../engine/core/rng';
import type { PlayerId } from '../../../engine/ids';

const M = FB.moments;

export type MomentLevel = 'key' | 'more' | 'all';

/** What GameSim needs to pause for the user's player. `read` is 0–1 read quality. */
export interface Focus {
  playerId: PlayerId;
  read: number;
  level: MomentLevel;
  side: 0 | 1; // his team's side in this game
}

/** Read quality from awareness, film study on this opponent (0–2 levels) and seasons played. */
export function readQuality(awareness: number, filmLevel: number, experience: number): number {
  const base = clamp((awareness - 50) / 45, 0, 1) * 0.75;
  return clamp(base + Math.min(2, filmLevel) * M.filmRead + Math.min(8, experience) * M.expRead, 0, 1);
}

/** Decision clock in seconds for a moment of this kind. */
export function timerSeconds(read: number, kind: keyof typeof M.timerMult): number {
  return Math.round((M.timer.min + (M.timer.max - M.timer.min) * read) * M.timerMult[kind] * 10) / 10;
}

/** Noise on what the player sees, in logit units (openness, lane quality). */
export function openNoiseSd(read: number, hurried: boolean): number {
  return M.readSdMax - (M.readSdMax - M.readSdMin) * read + (hurried ? M.hurrySd : 0);
}
export function laneNoiseSd(read: number): number {
  return M.laneSdMax - (M.laneSdMax - M.laneSdMin) * read;
}

/** Chance the pre-snap look is the defense's real call. Disguise grows with defensive awareness. */
export function lookAccuracy(read: number, defAwareness: number): number {
  const disguise = M.disguise * clamp((defAwareness - 60) / 30, 0, 1);
  return clamp(M.lookBase + M.lookRead * read - disguise, 0.2, 0.97);
}

/** How sure the player feels about the look: from his own read quality, not from whether it's right. */
export function lookConfidence(read: number): string {
  const p = M.lookBase + M.lookRead * read;
  return p >= 0.85 ? 'clear look' : p >= 0.7 ? 'probably' : 'hard to tell';
}

export function openLabel(open: number): string {
  return open >= 1.2 ? 'Wide open' : open >= 0.3 ? 'Open' : open >= -0.6 ? 'Tight window' : 'Covered';
}

export function laneLabel(q: number): string {
  return q >= 1.2 ? 'Open' : q >= 0 ? 'Crease' : q >= -1 ? 'Muddy' : 'Stacked';
}

/** A call-matrix edge in words, as the QB would judge a play against a look. */
export function edgeWord(e: number): string {
  return e >= 0.15 ? 'Favored' : e <= -0.15 ? 'Risky' : 'Even';
}

export function riskLabel(p: number): string {
  return p >= 0.06 ? 'High' : p >= 0.025 ? 'Some' : 'Low';
}

/** A draw from the standard logistic distribution (lane quality, see §13.3). */
export function logistic(rng: Rng): number {
  const u = clamp(rng.next(), 1e-9, 1 - 1e-9);
  return Math.log(u / (1 - u));
}

/** Read grade from expected values: good near the best option, bad well below it, null in between. */
export function gradeChoice(chosen: number, best: number, tol: number = M.goodTol, bad: number = M.badGap): boolean | null {
  const gap = best - chosen;
  return gap <= tol ? true : gap >= bad ? false : null;
}

/** Index of the largest value (first on ties). */
export function argmax(xs: readonly number[]): number {
  let b = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i]! > xs[b]!) b = i;
  return b;
}
