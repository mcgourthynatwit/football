// Scouts (PLAN §4.5): the user club's scouting staff and the market for them. Every scouting point is a
// look by one scout. Better scouts learn more per look, specialists more in their position group. A
// biased scout's reads run consistently high (or low) on what his bias touches, and more looks by the same
// man don't fix it; a second scout's looks dilute it. Skill and bias are hidden: the user sees a noisy
// reputation, disagreements between scouts' reports, and each scout's track record.
// AI clubs keep the hashed scouting model in perception.ts (plus their scouting facility).
import { CONFIG } from './config/balance';
import { clamp, hashNormal, Rng } from './core/rng';
import { randomName } from './gen/names';
import type { Attr, League, Player, Pos, Scout, ScoutBias, ScoutGroup } from './types';
import { sportOf, type Sport } from './sport';

const S = CONFIG.scouts;

/** Departed scouts stay in `l.scouts` (their past looks still shape our reads and records) under this team id. */
export const SCOUT_GONE = -1;

const GROUP: Record<Pos, ScoutGroup | null> = {
  QB: 'QB',
  RB: 'skill',
  WR: 'skill',
  TE: 'skill',
  OT: 'OL',
  IOL: 'OL',
  EDGE: 'DL',
  DT: 'DL',
  LB: 'LB',
  CB: 'DB',
  S: 'DB',
  K: null,
  P: null,
};
export const scoutGroup = (pos: Pos): ScoutGroup | null => GROUP[pos];

export const SCOUT_GROUP_LABEL: Record<ScoutGroup, string> = {
  QB: 'Quarterbacks',
  skill: 'Skill positions',
  OL: 'Offensive line',
  DL: 'Defensive line',
  LB: 'Linebackers',
  DB: 'Secondary',
};
const GROUPS: ScoutGroup[] = ['QB', 'skill', 'OL', 'DL', 'LB', 'DB'];
const BIASES: ScoutBias[] = ['athletes', 'polish', 'upside', 'smallSchool', 'harsh'];

export function scoutById(l: League, id: number): Scout | undefined {
  return l.scouts?.find((s) => s.id === id);
}

export function teamScouts(l: League, teamId = l.userTeamId): Scout[] {
  return (l.scouts ?? []).filter((s) => s.teamId === teamId);
}

export function scoutMarket(l: League): Scout[] {
  return (l.scouts ?? []).filter((s) => s.teamId === null);
}

/** What the league thinks of a scout: his skill through a stable veil of noise. */
export function scoutReputation(l: League, s: Scout): number {
  return clamp(s.skill + hashNormal(l.seed, 'scout-rep', s.id) * S.repSd, 0, 100);
}

/** A scout's reputation on the letter-grade scale used for players and coaches (an average scout is a C+). */
export function scoutRepValue(l: League, s: Scout): number {
  return S.repGrade[0] + S.repGrade[1] * (scoutReputation(l, s) - S.skill[0]);
}

/** $K a scout asks per league year, from his reputation. */
export function scoutAsk(l: League, s: Scout): number {
  const [lo, hi] = S.salary;
  const t = clamp((scoutReputation(l, s) - S.skill[0]) / (S.skill[1] - S.skill[0]), 0, 1);
  return Math.round(((lo + (hi - lo) * t) * (l.cap / CONFIG.league.cap)) / 10) * 10;
}

/** Info per point this scout's look is worth on this player, relative to a plain look. */
export function lookQuality(s: Scout, p: Player): number {
  const [lo, hi] = S.infoMult;
  const t = clamp((s.skill - S.skill[0]) / (S.skill[1] - S.skill[0]), 0, 1);
  return (lo + (hi - lo) * t) * (s.specialty && s.specialty === scoutGroup(p.pos) ? S.specialtyMult : 1);
}

/** Scouting points on a player, weighted by who looked. Points with no scout attached (events, older saves) count as plain looks. */
export function weightedLooks(l: League, p: Player): number {
  let total = 0;
  let attached = 0;
  if (p.looks)
    for (const id in p.looks) {
      const n = p.looks[id]!;
      const s = scoutById(l, Number(id));
      attached += n;
      total += n * (s ? lookQuality(s, p) : 1);
    }
  return total + Math.max(0, p.userScout - attached);
}

/** Rating points a scout's bias moves his read of one attribute (or 'pot' for the ceiling). */
export function biasShift(sport: Sport, s: Scout, p: Player, attr: Attr | 'pot'): number {
  if (!s.bias) return 0;
  switch (s.bias) {
    case 'athletes':
      return attr !== 'pot' && sport.physical.includes(attr) ? S.bias * (p.measured ? S.measuredBiasMult : 1) : 0;
    case 'polish':
      return attr !== 'pot' && !sport.physical.includes(attr) ? S.bias : 0;
    case 'upside':
      return attr === 'pot' ? S.bias * 1.5 : 0;
    case 'smallSchool':
      return p.smallSchool ? S.bias : 0;
    case 'harsh':
      return -S.bias;
  }
}

/** Our combined read's bias on a prospect: each scout's bias, weighted by his share of the looks. */
export function userBiasShift(l: League, p: Player, attr: Attr | 'pot'): number {
  if (!p.looks || p.status !== 'prospect') return 0;
  const sp = sportOf(l);
  let n = 0;
  let shift = 0;
  for (const id in p.looks) {
    const k = p.looks[id]!;
    n += k;
    const s = scoutById(l, Number(id));
    if (s) shift += k * biasShift(sp, s, p, attr);
  }
  return n ? shift / Math.max(n, p.userScout) : 0;
}

/** Who takes the next look: a specialist for his group if we have one, else whoever has looked least (a cross-check). */
export function pickScout(l: League, p: Player): Scout | null {
  const staff = teamScouts(l);
  if (!staff.length) return null;
  const g = scoutGroup(p.pos);
  const looks = (s: Scout) => p.looks?.[s.id] ?? 0;
  return [...staff].sort((a, b) => Number(b.specialty === g) - Number(a.specialty === g) || looks(a) - looks(b) || a.id - b.id)[0]!;
}

function newScout(l: League, rng: Rng, teamId: number | null): Scout {
  const { first, last } = randomName(rng);
  const s: Scout = {
    id: l.nextScoutId!++,
    first,
    last,
    age: rng.int(S.ages[0], S.ages[1]),
    skill: Math.round(clamp(rng.normal((S.skill[0] + S.skill[1]) / 2, (S.skill[1] - S.skill[0]) / 4), S.skill[0], S.skill[1])),
    specialty: rng.chance(S.specialtyChance) ? rng.pick(GROUPS) : null,
    bias: rng.chance(S.biasChance) ? rng.pick(BIASES) : null,
    salary: 0,
    years: rng.int(S.years[0], S.years[1]),
    teamId,
  };
  s.salary = scoutAsk(l, s);
  return s;
}

/** A club you take over comes with the previous regime's scouts. */
export function applyStaffClubScouts(l: League, teamId: number): void {
  if (teamId < 0 || teamScouts(l, teamId).length) return;
  const rng = new Rng(l.seed).fork('scouts-club', teamId, l.season);
  for (let i = 0; i < S.start; i++) l.scouts!.push(newScout(l, rng.fork(i), teamId));
}

/** New league year (or first load): unsigned scouts leave the market and a fresh group arrives. */
export function applyRefreshScoutMarket(l: League): void {
  l.scouts = (l.scouts ?? []).filter((s) => s.teamId !== null);
  const rng = new Rng(l.seed).fork('scout-market', l.season);
  for (let i = 0; i < S.pool; i++) l.scouts.push(newScout(l, rng.fork(i), null));
}

/** Older saves and new leagues: give the user's club its scouts and open the market. */
export function ensureScouts(l: League): void {
  if (l.scouts && l.nextScoutId) return;
  l.scouts = [];
  l.nextScoutId = 1;
  l.scoutRecords ??= [];
  applyStaffClubScouts(l, l.userTeamId);
  applyRefreshScoutMarket(l);
}

/** $K the user club pays its scouts this league year. */
export function scoutPayroll(l: League, teamId: number): number {
  return teamScouts(l, teamId).reduce((s, x) => s + x.salary, 0);
}

/** New league year: deals run down; expiring scouts leave. Returns their names for the news. */
export function applyScoutYear(l: League): string[] {
  if (!l.scouts) return [];
  const left: string[] = [];
  for (const s of l.scouts) {
    if (s.teamId === null || s.teamId === SCOUT_GONE) continue;
    s.age++;
    if (--s.years <= 0) {
      s.teamId = SCOUT_GONE;
      left.push(`${s.first} ${s.last}`);
    }
  }
  applyRefreshScoutMarket(l);
  return left;
}
