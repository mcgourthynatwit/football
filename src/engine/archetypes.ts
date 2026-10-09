// Player archetypes (PLAN §3): a position's playing styles, defined as tilts on its key attributes (each sport's
// table is `sport.archetypes`).
// Generation picks one and tilts the ratings (overall unchanged); classification reads it back from
// any rating profile, true or perceived, so the UI can show a team's read of a player's style.
import { CONFIG } from './config/balance';
import type { Rng } from './core/rng';
import { keyAttrs } from './ratings';
import type { Sport } from './sport';
import type { Attr, Pos, Ratings } from './types';

export interface Archetype {
  id: string;
  name: string;
  blurb: string;
  tilt: Partial<Record<Attr, number>>; // direction per key attribute, roughly -1..1
}

export const WELL_ROUNDED: Archetype = {
  id: 'well-rounded',
  name: 'Well-Rounded',
  blurb: 'No glaring weakness and no single trait that defines his game.',
  tilt: {},
};

/** Draw a style for a new player (well-rounded included). */
export function pickArchetype(sport: Sport, rng: Rng, pos: Pos): Archetype {
  const opts = [...sport.archetypes[pos], WELL_ROUNDED];
  return rng.weighted(
    opts,
    opts.map((a) => (a === WELL_ROUNDED ? CONFIG.archetypes.wellRoundedWeight : 1)),
  );
}

/** Tilt ratings toward an archetype before the generator re-centres the overall on its target. */
export function applyArchetypeTilt(r: Ratings, a: Archetype): void {
  for (const k in a.tilt) r[k as Attr] += (a.tilt[k as Attr] ?? 0) * CONFIG.archetypes.tilt;
}

// Each archetype's tilt as [attribute, direction] pairs in declaration order, for the classifier's hot loop.
const tilts = new WeakMap<Archetype, [Attr, number][]>();
const tiltOf = (a: Archetype) => tilts.get(a) ?? tilts.set(a, Object.entries(a.tilt) as [Attr, number][]).get(a)!;

/** The archetype a rating profile reads as: the best-matching tilt, or well-rounded if none stands out. */
export function classifyArchetype(sport: Sport, pos: Pos, value: (a: Attr) => number): Archetype {
  const keys = keyAttrs(sport, pos);
  let mean = 0;
  for (const k of keys) mean += value(k);
  mean /= keys.length;
  let best = WELL_ROUNDED;
  let bestScore = CONFIG.archetypes.minSignal;
  for (const a of sport.archetypes[pos]) {
    let s = 0;
    let norm = 0;
    for (const [k, t] of tiltOf(a)) {
      s += t * (value(k) - mean);
      norm += Math.abs(t);
    }
    if (norm > 0 && s / norm > bestScore) {
      bestScore = s / norm;
      best = a;
    }
  }
  return best;
}

export function archetypeOf(sport: Sport, r: Ratings, pos: Pos): Archetype {
  return classifyArchetype(sport, pos, (a) => r[a]);
}
