// Combine results as public facts: per-drill percentiles against everyone measured at the position,
// and a 0-10 athletic score (the mean athletic-drill percentile). Reads only measured values, never ratings.
import { FB } from './balance';
import { registerCache } from '../../engine/core/cache';
import type { League, Player, Pos } from '../../engine/types';
import { fbPlayer } from './types';

export type DrillKey = 'forty' | 'tenSplit' | 'vertical' | 'broad' | 'bench' | 'cone' | 'shuttle' | 'arm' | 'hand';

export interface DrillDef {
  key: DrillKey;
  label: string;
  short: string;
  lowerBetter: boolean;
  athletic: boolean; // counts toward the athletic score (arm and hand are size, not movement)
  headline?: boolean; // shown where there's only room for a few
}

export const DRILLS: DrillDef[] = [
  { key: 'forty', label: '40-yard dash', short: '40', lowerBetter: true, athletic: true, headline: true },
  { key: 'tenSplit', label: '10-yard split', short: '10 yd', lowerBetter: true, athletic: true },
  { key: 'vertical', label: 'Vertical jump', short: 'Vert', lowerBetter: false, athletic: true, headline: true },
  { key: 'broad', label: 'Broad jump', short: 'Broad', lowerBetter: false, athletic: true },
  { key: 'bench', label: 'Bench reps', short: 'Bench', lowerBetter: false, athletic: true, headline: true },
  { key: 'cone', label: '3-cone', short: '3-cone', lowerBetter: true, athletic: true },
  { key: 'shuttle', label: '20-yard shuttle', short: 'Shuttle', lowerBetter: true, athletic: true },
  { key: 'arm', label: 'Arm length', short: 'Arm', lowerBetter: false, athletic: false },
  { key: 'hand', label: 'Hand size', short: 'Hand', lowerBetter: false, athletic: false },
];

/** The measured value, or undefined before the combine. */
export function drillValue(p: Player, key: DrillKey): number | undefined {
  if (!p.measured) return undefined;
  const f = fbPlayer(p);
  switch (key) {
    case 'forty':
      return f.forty;
    case 'vertical':
      return f.vertical;
    case 'bench':
      return f.bench;
    default:
      return f.drills[key];
  }
}

// Sorted measured values per position and drill; rebuilt after any league change.
let refCache = new Map<string, number[]>();
registerCache('combine', () => (refCache = new Map()));

function reference(l: League, pos: Pos, key: DrillKey): number[] {
  const k = `${pos}|${key}`;
  let ref = refCache.get(k);
  if (!ref) {
    ref = [];
    for (const id in l.players) {
      const p = l.players[id]!;
      if (p.pos !== pos || p.status === 'retired') continue;
      const v = drillValue(p, key);
      if (v !== undefined) ref.push(v);
    }
    ref.sort((a, b) => a - b);
    refCache.set(k, ref);
  }
  return ref;
}

/** Share (0-1) of measured players at his position he beats on this drill, ties counting half. */
export function drillPercentile(l: League, p: Player, key: DrillKey): number | undefined {
  const v = drillValue(p, key);
  if (v === undefined) return undefined;
  const ref = reference(l, p.pos, key);
  if (ref.length < 2) return undefined;
  let below = 0;
  let equal = 0;
  for (const x of ref) {
    if (x < v) below++;
    else if (x === v) equal++;
  }
  const lower = (below + equal / 2) / ref.length;
  return DRILLS.find((d) => d.key === key)!.lowerBetter ? 1 - lower : lower;
}

/** 0-10 athletic score against his position, or undefined without enough measured drills (and for specialists). */
export function athleticScore(l: League, p: Player): number | undefined {
  if (p.pos === 'K' || p.pos === 'P') return undefined;
  let sum = 0;
  let n = 0;
  for (const d of DRILLS) {
    if (!d.athletic) continue;
    const pct = drillPercentile(l, p, d.key);
    if (pct === undefined) continue;
    sum += pct;
    n++;
  }
  return n >= FB.gen.athleticMinDrills ? Math.round((sum / n) * 100) / 10 : undefined;
}

const ht = (inches: number) => `${Math.floor(inches / 12)}'${inches % 12}"`;
const EIGHTHS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];
const eighths = (x: number) => `${Math.floor(x)}${EIGHTHS[Math.round((x % 1) * 8) % 8]}"`;

/** A measured value as shown: seconds, inches, feet and inches, reps, eighths of an inch. */
export function drillText(key: DrillKey, v: number): string {
  switch (key) {
    case 'forty':
    case 'tenSplit':
    case 'cone':
    case 'shuttle':
      return v.toFixed(2);
    case 'vertical':
      return `${v}"`;
    case 'broad':
      return ht(v);
    case 'bench':
      return String(v);
    case 'arm':
    case 'hand':
      return eighths(v);
  }
}
