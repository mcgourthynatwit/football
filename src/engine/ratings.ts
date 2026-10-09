import { CONFIG } from './config/balance';
import { POSITIONS, type Attr, type Player, type Pos, type Ratings } from './types';

// Position overall = weighted average of the attributes that matter at that position.
export const POS_WEIGHTS: Record<Pos, Partial<Record<Attr, number>>> = {
  QB: { thp: 0.14, sac: 0.2, mac: 0.18, dac: 0.12, awr: 0.24, spd: 0.04, agi: 0.04, elu: 0.04 },
  RB: { spd: 0.2, agi: 0.14, elu: 0.18, btk: 0.16, bsc: 0.1, cth: 0.08, str: 0.06, awr: 0.08 },
  WR: { spd: 0.22, rte: 0.26, cth: 0.24, agi: 0.1, elu: 0.06, awr: 0.08, str: 0.04 },
  TE: { cth: 0.22, rte: 0.16, rbk: 0.18, pbk: 0.08, spd: 0.1, str: 0.12, awr: 0.08, btk: 0.06 },
  OT: { pbk: 0.4, rbk: 0.26, str: 0.14, agi: 0.1, awr: 0.1 },
  IOL: { rbk: 0.36, pbk: 0.32, str: 0.18, awr: 0.1, agi: 0.04 },
  EDGE: { prs: 0.38, rds: 0.18, spd: 0.14, str: 0.12, tkl: 0.1, agi: 0.08 },
  DT: { rds: 0.32, prs: 0.26, str: 0.24, tkl: 0.1, awr: 0.08 },
  LB: { tkl: 0.24, rds: 0.2, zcv: 0.16, awr: 0.18, spd: 0.14, prs: 0.04, mcv: 0.04 },
  CB: { mcv: 0.3, zcv: 0.24, spd: 0.24, agi: 0.1, awr: 0.06, tkl: 0.06 },
  S: { zcv: 0.28, mcv: 0.12, tkl: 0.18, spd: 0.18, awr: 0.18, rds: 0.06 },
  K: { kpw: 0.45, kac: 0.55 },
  P: { kpw: 0.55, kac: 0.45 },
};

export const PHYSICAL: Attr[] = ['spd', 'str', 'agi'];

const KEY_ATTRS = {} as Record<Pos, readonly Attr[]>;
for (const pos of POSITIONS) KEY_ATTRS[pos] = Object.keys(POS_WEIGHTS[pos]) as Attr[];

export function keyAttrs(pos: Pos): readonly Attr[] {
  return KEY_ATTRS[pos];
}

export function posOverall(r: Ratings, pos: Pos): number {
  const w = POS_WEIGHTS[pos];
  let s = 0;
  let t = 0;
  for (const k in w) {
    const wt = w[k as Attr] ?? 0;
    s += r[k as Attr] * wt;
    t += wt;
  }
  return s / t;
}

export function overall(p: Player): number {
  return posOverall(p.ratings, p.pos);
}

export function minSalary(experience: number): number {
  const L = CONFIG.league;
  return Math.min(L.minSalaryCap, L.minSalary + experience * L.minSalaryPerExp);
}

/** Fair annual value ($K) of a player with a given (perceived) overall. */
export function marketValue(ovr: number, pos: Pos, age: number, experience = 4): number {
  const M = CONFIG.market;
  let v = M.maxSalary[pos] * Math.pow(Math.min(1, Math.max(0, ovr - M.floor) / (99 - M.floor)), M.exp);
  const peak = CONFIG.peakAge[pos];
  if (age > peak + 1) v *= Math.max(0.35, 1 - (age - peak - 1) * 0.1);
  return Math.round(Math.max(minSalary(experience), minSalary(experience) + v));
}

export function rookieSalary(overallPick: number): number {
  const M = CONFIG.market;
  return Math.round(CONFIG.league.minSalary + (M.rookieTop - CONFIG.league.minSalary) * Math.exp(-M.rookieDecay * (overallPick - 1)));
}

export function tagValue(pos: Pos): number {
  return marketValue(CONFIG.market.tagOvr, pos, 27);
}

export function letterGrade(v: number): string {
  if (v >= 93) return 'A+';
  if (v >= 88) return 'A';
  if (v >= 84) return 'A-';
  if (v >= 80) return 'B+';
  if (v >= 76) return 'B';
  if (v >= 72) return 'B-';
  if (v >= 68) return 'C+';
  if (v >= 64) return 'C';
  if (v >= 60) return 'C-';
  if (v >= 55) return 'D+';
  if (v >= 50) return 'D';
  return 'F';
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

export const POS_GROUP: Record<Pos, 'O' | 'D' | 'ST'> = {
  QB: 'O', RB: 'O', WR: 'O', TE: 'O', OT: 'O', IOL: 'O',
  EDGE: 'D', DT: 'D', LB: 'D', CB: 'D', S: 'D',
  K: 'ST', P: 'ST',
};
