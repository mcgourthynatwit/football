// Hidden truth vs. perceived truth. Every team sees every player through its own noisy lens.
// Noise is a stable hash per (team, player, attribute) scaled by how much that team knows,
// plus a league-wide shared "tape illusion" for prospects that only NFL film dispels.
import { CONFIG } from './config/balance';
import { registerCache } from './core/cache';
import { clamp, hashNormal, hashUniform } from './core/rng';
import { biasShift, lookQuality, userBiasShift, weightedLooks } from './scouts';
import { sportOf, type Sport } from './sport';
import type { Attr, League, Player, Pos, Scout, TraitKey } from './types';
import { facilityAiScoutInfo } from './club/facilities';
import { intelOf } from './intel';
import type { PlayerId, TeamId } from './ids';

const P = CONFIG.perception;
const [LO, HI] = P.readRange;
export const MEDIA = -1 as TeamId; // the public consensus "team": a viewer, never a club

export function infoLevel(league: League, teamId: TeamId, p: Player): number {
  if (p.status === 'prospect') {
    let info = P.prospectBase;
    if (teamId === league.userTeamId) info += weightedLooks(league, p) * P.userScoutPerPoint + (intelOf(league, p.id).workout ? CONFIG.scouts.workout.info : 0);
    else if (teamId === MEDIA) info += P.mediaProspectInfo;
    else info += aiScoutInfo(league, teamId, p);
    return clamp(info, 0, P.prospectMaxInfo);
  }
  if (p.teamId === teamId && p.teamId !== null) {
    const base = P.ownBase + P.ownPerYear * p.yearsWithTeam + (teamId === league.userTeamId ? weightedLooks(league, p) * P.userOwnLooksK : 0);
    return clamp(base, 0, P.ownMaxInfo);
  }
  let info = P.otherBase + P.otherPerExp * p.experience;
  if (teamId === league.userTeamId) info += weightedLooks(league, p) * P.userOtherLooksK;
  return clamp(info, 0, P.otherMax + (teamId === league.userTeamId ? P.userOtherMaxBonus : 0));
}

function aiScoutInfo(league: League, teamId: TeamId, p: Player): number {
  return hashUniform(league.seed, 'aiscout', teamId, p.id) * P.aiScoutMax + facilityAiScoutInfo(league, teamId);
}

export function sdFromInfo(info: number): number {
  return P.minSd + (P.maxSd - P.minSd) * (1 - info / 100);
}

function illusionFactor(league: League, teamId: TeamId, p: Player): number {
  // A private workout lets our staff see past some of the college tape (PLAN §4.2: the only pre-draft crack in the shared misread).
  const seen = teamId === league.userTeamId && intelOf(league, p.id).workout ? 1 - CONFIG.scouts.workout.illusionCut : 1;
  if (p.status === 'prospect') return seen;
  let f = Math.max(0, 1 - p.experience / P.illusionFadeYears);
  if (p.teamId === teamId) f *= Math.max(0, 1 - P.ownIllusionFade * p.yearsWithTeam);
  return Math.min(f, seen);
}

export interface Estimate {
  mean: number;
  sd: number;
}

export function perceivedAttr(league: League, teamId: TeamId, p: Player, attr: Attr, info?: number): Estimate {
  const sp = sportOf(league);
  const sd = attrSd(sp, p, attr, sdFromInfo(info ?? infoLevel(league, teamId, p)));
  return { mean: attrMean(league, sp, teamId, p, attr, sd, illusionFactor(league, teamId, p)), sd };
}

/** An attribute's sd: the information level's, tightened by the combine for measured physical attributes. */
function attrSd(sp: Sport, p: Player, attr: Attr, base: number): number {
  return sp.physical.includes(attr) && p.measured ? Math.min(base, P.combineSd) : base;
}

/** An attribute's perceived mean, given its sd and the viewer's illusion factor for the player. */
function attrMean(league: League, sp: Sport, teamId: TeamId, p: Player, attr: Attr, sd: number, illF: number): number {
  const noise = sd * attrNoise(league.seed, sp, teamId, p.id, attr);
  const ill = sp.physical.includes(attr) && p.measured ? 0 : p.illusion * illF;
  const bias = teamId === league.userTeamId ? userBiasShift(league, p, attr) : 0;
  return clamp(p.ratings[attr] + noise + ill + bias, LO, HI);
}

// The stable per-(viewer, player, attribute) noise draw: a pure function of its keys, so it's memoized for good
// (bounded) instead of re-hashing a joined string on every read. Not a registered cache: no league state goes into
// it, so nothing can make it stale, and clearing it on every action would throw away the week-to-week reuse.
const NOISE_MAX_ROWS = 200_000;
let noiseSeed = '';
let noiseRows = 0;
let noise = new Map<number, Map<number, Float64Array>>(); // viewer → player id → noise by attribute index (NaN = not drawn yet)

function attrNoise(seed: string, sp: Sport, teamId: TeamId, pid: PlayerId, attr: Attr): number {
  if (seed !== noiseSeed || noiseRows > NOISE_MAX_ROWS) {
    noise = new Map();
    noiseSeed = seed;
    noiseRows = 0;
  }
  let byPlayer = noise.get(teamId);
  if (!byPlayer) noise.set(teamId, (byPlayer = new Map()));
  let row = byPlayer.get(pid);
  if (!row) {
    byPlayer.set(pid, (row = new Float64Array(sp.attrs.length).fill(NaN)));
    noiseRows++;
  }
  const i = sp.attrIndex[attr];
  let v = row[i]!;
  if (Number.isNaN(v)) row[i] = v = hashNormal(seed, teamId, pid, attr);
  return v;
}

// Perceived overalls for the current step, per league → viewer → player. An entry is reused only while the inputs
// the cache isn't invalidated for (position, info level, status, measured) match; callers clear it whenever ratings
// or rosters change.
interface OvrEntry {
  pos: Pos;
  info: number;
  status: Player['status'];
  measured: boolean;
  est: Estimate;
}
let ovrCache = new WeakMap<League, Map<number, Map<number, OvrEntry[]>>>();
export function clearPerceptionCache() {
  ovrCache = new WeakMap();
}
registerCache('perception', clearPerceptionCache);

export function perceivedOverall(league: League, teamId: TeamId, p: Player, pos: Pos = p.pos): Estimate {
  const info = infoLevel(league, teamId, p);
  let byViewer = ovrCache.get(league);
  if (!byViewer) ovrCache.set(league, (byViewer = new Map()));
  let byPlayer = byViewer.get(teamId);
  if (!byPlayer) byViewer.set(teamId, (byPlayer = new Map()));
  let entries = byPlayer.get(p.id);
  if (!entries) byPlayer.set(p.id, (entries = []));
  for (const e of entries) if (e.pos === pos && e.info === info && e.status === p.status && e.measured === p.measured) return e.est;
  const est = perceivedOverallUncached(league, teamId, p, pos, info);
  entries.push({ pos, info, status: p.status, measured: p.measured, est });
  return est;
}

function perceivedOverallUncached(league: League, teamId: TeamId, p: Player, pos: Pos, info: number): Estimate {
  return perceivedOverallWith(league, teamId, p, pos, {}, info);
}

/** Perceived overall at `pos` if the player's ratings shifted by `delta` (a known change, like a position move). */
export function perceivedOverallWith(league: League, teamId: TeamId, p: Player, pos: Pos, delta: Partial<Record<Attr, number>>, info?: number): Estimate {
  const sp = sportOf(league);
  const base = sdFromInfo(info ?? infoLevel(league, teamId, p));
  const illF = illusionFactor(league, teamId, p);
  const w = sp.overallWeights[pos];
  let s = 0;
  let t = 0;
  let sdAcc = 0;
  for (const k in w) {
    const wt = w[k as Attr] ?? 0;
    const sd = attrSd(sp, p, k as Attr, base);
    s += clamp(attrMean(league, sp, teamId, p, k as Attr, sd, illF) + (delta[k as Attr] ?? 0), LO, HI) * wt;
    sdAcc += sd * wt;
    t += wt;
  }
  // Errors are partly independent across attributes, so the overall is tighter than each attribute.
  return { mean: s / t, sd: (sdAcc / t) * P.ovrSdShare };
}

export function perceivedPotential(league: League, teamId: TeamId, p: Player): Estimate {
  const info = infoLevel(league, teamId, p);
  const ovr = perceivedOverall(league, teamId, p);
  const ageFactor = clamp((P.potAgeFull - p.age) / P.potAgeSpan, 0, 1);
  const sd = sdFromInfo(info) * P.potSdMult * (P.potSdFloor + P.potSdAge * ageFactor);
  const noise = sd * hashNormal(league.seed, teamId, p.id, 'pot');
  const ill = p.illusion * illusionFactor(league, teamId, p) * P.potIllusionMult;
  const bias = teamId === league.userTeamId ? userBiasShift(league, p, 'pot') : 0;
  const mean = Math.max(ovr.mean, clamp(p.potential + noise + ill + bias, LO, HI));
  return { mean, sd: Math.max(ovr.sd, sd) };
}

export function perceivedTrait(league: League, teamId: TeamId, p: Player, trait: TraitKey): number | null {
  const info = infoLevel(league, teamId, p);
  const revealed = teamId === league.userTeamId && intelOf(league, p.id).revealed[trait];
  if (!revealed && info < P.traitRevealInfo) return null;
  const sd = revealed ? P.traitSd.revealed : P.traitSd.read;
  return clamp(p.traits[trait] + sd * hashNormal(league.seed, teamId, p.id, trait), LO, HI);
}

const SIGNALS: Record<TraitKey, [string, string]> = {
  workEthic: ['Film-room junkie; first in, last out', 'Coaches question his work habits'],
  injuryProne: ['Durability concerns', 'Iron man; rarely misses time'],
  consistency: ['Steady, week-to-week reliable', 'Boom-or-bust performer'],
  clutch: ['Rises in big moments', 'Has shrunk in big games'],
  coachability: ['Sponge for coaching', 'Resistant to coaching'],
  character: ['Model citizen off the field', 'Off-field red flags'],
  leadership: ['Natural leader; teammates follow him', 'Not a vocal leader'],
  ego: ['Big ego; wants the ball and the spotlight', 'Team-first; no ego'],
  loyalty: ['Loyal; values staying put', 'Will chase the best offer'],
  toughness: ['Plays through pain', 'Slow to come back from injuries'],
  competitiveness: ['Fierce competitor; hates to lose', 'Motor runs hot and cold'],
};

// Traits where a high reading is the bad news (the first signal text is the concern).
const HIGH_IS_BAD = new Set<TraitKey>(['injuryProne', 'ego']);

export function traitSignals(league: League, teamId: TeamId, p: Player): { trait: TraitKey; text: string; good: boolean }[] {
  const out: { trait: TraitKey; text: string; good: boolean }[] = [];
  for (const t of Object.keys(SIGNALS) as TraitKey[]) {
    const v = perceivedTrait(league, teamId, p, t);
    if (v === null) continue;
    const [hi, lo] = SIGNALS[t];
    if (t === 'injuryProne') {
      if (v >= P.injuryProneSignal.high) out.push({ trait: t, text: hi, good: false });
      else if (v <= P.injuryProneSignal.low) out.push({ trait: t, text: lo, good: true });
    } else if (v >= CONFIG.makeup.signalHigh) out.push({ trait: t, text: hi, good: !HIGH_IS_BAD.has(t) });
    else if (v <= CONFIG.makeup.signalLow) out.push({ trait: t, text: lo, good: HIGH_IS_BAD.has(t) });
  }
  return out;
}

/** 1–5 confidence dots from sd. */
export function confidenceDots(sd: number): number {
  const i = P.dots.findIndex((max) => sd <= max);
  if (i >= 0) return 5 - i;
  return 1;
}

export function range80(e: Estimate): [number, number] {
  return [Math.round(clamp(e.mean - P.rangeZ * e.sd, LO, HI)), Math.round(clamp(e.mean + P.rangeZ * e.sd, LO, HI))];
}

// ---------- one scout's read (PLAN §4.5) ----------

/** One scout's own report on a prospect: only his looks, his noise and his full bias (plus the tape everyone sees). */
export function scoutRead(league: League, s: Scout, p: Player): { ovr: Estimate; pot: Estimate } {
  const sp = sportOf(league);
  const it = intelOf(league, p.id);
  const info = clamp(P.prospectBase + (it.looks?.[s.id] ?? 0) * lookQuality(sp, s, p) * P.userScoutPerPoint + (it.workout ? CONFIG.scouts.workout.info : 0), 0, P.prospectMaxInfo);
  const base = sdFromInfo(info);
  const ill = p.illusion * (it.workout ? 1 - CONFIG.scouts.workout.illusionCut : 1);
  const w = sp.overallWeights[p.pos];
  let sum = 0;
  let tw = 0;
  let sdAcc = 0;
  for (const k in w) {
    const a = k as Attr;
    const wt = w[a] ?? 0;
    const physical = sp.physical.includes(a);
    const sd = physical && p.measured ? Math.min(base, P.combineSd) : base;
    const mean = p.ratings[a] + sd * hashNormal(league.seed, 'scout', s.id, p.id, a) + (physical && p.measured ? 0 : ill) + biasShift(sp, s, p, a);
    sum += clamp(mean, LO, HI) * wt;
    sdAcc += sd * wt;
    tw += wt;
  }
  const ovr = { mean: sum / tw, sd: (sdAcc / tw) * P.ovrSdShare };
  const potSd = base * P.potSdMult * (P.potSdFloor + P.potSdAge * clamp((P.potAgeFull - p.age) / P.potAgeSpan, 0, 1));
  const potMean = clamp(p.potential + potSd * hashNormal(league.seed, 'scout', s.id, p.id, 'pot') + ill * P.potIllusionMult + biasShift(sp, s, p, 'pot'), LO, HI);
  return { ovr, pot: { mean: Math.max(ovr.mean, potMean), sd: Math.max(ovr.sd, potSd) } };
}
