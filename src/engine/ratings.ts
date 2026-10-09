import { CONFIG } from './config/balance';
import { indexed, rulesOf, sportOf, type Sport } from './sport';
import type { Attr, League, Player, Pos, Ratings } from './types';

export function keyAttrs(sport: Sport, pos: Pos): readonly Attr[] {
  return sport.keyAttrs[pos];
}

export function posOverall(sport: Sport, r: Ratings, pos: Pos): number {
  const w = sport.overallWeights[pos];
  let s = 0;
  let t = 0;
  for (const k in w) {
    const wt = w[k as Attr] ?? 0;
    s += r[k as Attr] * wt;
    t += wt;
  }
  return s / t;
}

export function overall(sport: Sport, p: Player): number {
  return posOverall(sport, p.ratings, p.pos);
}

/** $K minimum salary for a player with `experience` accrued seasons (indexed to the cap). */
export function minSalary(l: League, experience: number): number {
  const L = rulesOf(l);
  return indexed(l, Math.min(L.minSalaryCap, L.minSalary + experience * L.minSalaryPerExp));
}

/** Fair annual value ($K, indexed to the cap) of a player with a given (perceived) overall. */
export function marketValue(l: League, ovr: number, pos: Pos, age: number, experience = 4): number {
  const M = CONFIG.market;
  const sport = sportOf(l);
  let v = sport.rules.topSalary * sport.value[pos] * Math.pow(Math.min(1, Math.max(0, ovr - M.floor) / (CONFIG.dev.ratingMax - M.floor)), M.exp);
  const peak = sport.peakAge[pos];
  if (age > peak + M.agingFrom) v *= Math.max(M.agingFloor, 1 - (age - peak - M.agingFrom) * M.agingPerYear);
  return minSalary(l, experience) + indexed(l, v);
}

/** $K a year for the rookie scale's `overallPick` (indexed to the cap). */
export function rookieSalary(l: League, overallPick: number): number {
  const M = CONFIG.market;
  const min = rulesOf(l).minSalary;
  return indexed(l, min + (rulesOf(l).rookieTop - min) * Math.exp(-M.rookieDecay * (overallPick - 1)));
}

export function tagValue(l: League, pos: Pos): number {
  return marketValue(l, CONFIG.market.tagOvr, pos, CONFIG.market.tagAge);
}

export function letterGrade(v: number): string {
  const G = CONFIG.grades.letter;
  return (G.find((g) => v >= g.min) ?? G[G.length - 1]!).letter;
}

export type PlayerGrade = (typeof CONFIG.grades.player)[number];

/** Player overall/potential grade, A++ (superstar) down to F. Staff and other scales use `letterGrade`. */
export function playerGradeOf(v: number): PlayerGrade {
  const G = CONFIG.grades.player;
  return G.find((g) => v >= g.min) ?? G[G.length - 1]!;
}
export function playerGrade(v: number): string {
  return playerGradeOf(v).letter;
}

