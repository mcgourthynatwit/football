// Makeup beyond the six core traits (leadership, ego, loyalty, toughness, competitiveness) and the
// hidden development curve (PLAN §2.2). The effects live here so progression, morale, re-signing and
// injuries share one definition; the reads (development outlook, personas) come only from perception.
import { CONFIG } from './config/balance';
import { clamp, hashNormal, Rng } from './core/rng';
import { infoLevel, perceivedTrait } from './perception';
import { sportOf, type Sport } from './sport';
import { MAKEUP_TRAITS, TRAITS, type CoreTraitKey, type DevCurve, type League, type MakeupTraitKey, type Player, type TraitKey } from './types';
import type { TeamId } from './ids';

const K = CONFIG.makeup;

/** Older saves predate makeup traits and development curves: fill them in deterministically. Returns true if anything changed. */
export function ensureMakeup(l: League): boolean {
  let changed = false;
  for (const id in l.players) {
    const p = l.players[id]!;
    if (MAKEUP_TRAITS.some((k) => p.traits[k] === undefined)) {
      p.traits = { ...randomMakeup(new Rng(l.seed).fork('makeup', p.id)), ...p.traits };
      changed = true;
    }
    if (!p.dev) {
      p.dev = randomDevCurve(new Rng(l.seed).fork('devcurve', p.id));
      changed = true;
    }
  }
  return changed;
}

/** The six core hidden traits for a new player. */
export function randomTraits(rng: Rng): Record<CoreTraitKey, number> {
  const C = K.coreTraits;
  const draw = (mean: number) => Math.round(clamp(rng.normal(mean, C.sd), C.range[0], C.range[1]));
  return {
    workEthic: draw(C.mean),
    injuryProne: draw(C.injuryProne),
    consistency: draw(C.mean),
    clutch: draw(C.mean),
    coachability: draw(C.mean),
    character: draw(C.character),
  };
}

/** The later makeup traits (engine/makeup.ts); drawn from their own substream. */
export function randomMakeup(rng: Rng): Record<MakeupTraitKey, number> {
  const out = {} as Record<MakeupTraitKey, number>;
  for (const k of MAKEUP_TRAITS) out[k] = Math.round(clamp(rng.normal(K.traitMean[k], K.traitSd), 1, 99));
  return out;
}

export function randomDevCurve(rng: Rng): DevCurve {
  return {
    peak: Math.round(clamp(rng.normal(0, K.peakSd), -K.peakMax, K.peakMax)),
    growth: +clamp(rng.normal(1, K.growthSd), K.growthRange[0], K.growthRange[1]).toFixed(2),
    decline: +clamp(rng.normal(1, K.declineSd), K.declineRange[0], K.declineRange[1]).toFixed(2),
  };
}

const from50 = (v: number) => v - 50;

/** Peak age for this player: his position's, moved by his curve. */
export function peakAgeOf(sport: Sport, p: Player): number {
  return sport.peakAge[p.pos] + p.dev.peak;
}

/** Late bloomers hang on a little longer; early bloomers leave a little sooner. */
export function retireAgeOf(sport: Sport, p: Player): number {
  return sport.retireAge[p.pos] + p.dev.peak * K.retireAgePerPeak;
}

/** Tough players come back sooner from multi-week injuries. */
export function injuryWeeksFor(p: Player, weeks: number): number {
  if (weeks < K.toughnessMinWeeks) return weeks;
  return Math.max(1, Math.round(weeks * (1 - from50(p.traits.toughness) * K.toughnessInjury)));
}

/** Multipliers on mood drivers: ego amplifies role and pay grievances, loyalty tenure, competitiveness winning. */
export function egoMult(p: Player): number {
  return Math.max(0.2, 1 + from50(p.traits.ego) * K.egoMood);
}
export function loyaltyMult(p: Player): number {
  return Math.max(0.2, 1 + from50(p.traits.loyalty) * K.loyaltyTenure);
}
export function competeMult(p: Player): number {
  return Math.max(0.2, 1 + from50(p.traits.competitiveness) * K.competeWinning);
}

/** Re-sign willingness from makeup: loyal players want to stay, big egos want to be courted. */
export function resignLean(p: Player): number {
  return from50(p.traits.loyalty) * K.resignLoyalty - Math.max(0, from50(p.traits.ego)) * K.resignEgo;
}

/** Plateau and decline: competitors hold on longer (overall points a year). */
export function competeDev(p: Player): number {
  return from50(p.traits.competitiveness) * K.competeVet;
}

function mentorStrength(v: Player): number {
  return clamp((v.traits.leadership - K.mentorMinLeadership) / (100 - K.mentorMinLeadership), 0, 1);
}

/** Extra growth rate a young player gets from the best veteran leader at his position on his team. */
export function mentorGrowth(l: League, p: Player): number {
  if (p.teamId === null || p.age > K.mentorAgeMax) return 0;
  const t = l.teams[p.teamId];
  if (!t) return 0;
  let best = 0;
  for (const id of t.depth[p.pos]) {
    const v = l.players[id];
    if (!v || v.id === p.id || v.age < K.mentorMinAge) continue;
    best = Math.max(best, mentorStrength(v));
  }
  return best * K.mentorGrowth;
}

/** A team's two most respected starters, in depth-chart scan order (the first of equals wins). */
export interface TeamLeaders {
  best: Player | null;
  second: Player | null; // the best excluding `best`
}

export function teamLeaders(l: League, teamId: TeamId): TeamLeaders {
  const t = l.teams[teamId];
  if (!t) return { best: null, second: null };
  const sp = sportOf(l);
  const top = (skip: Player | null) => {
    let leader: Player | null = null;
    for (const pos in t.depth)
      for (const id of t.depth[pos as keyof typeof t.depth].slice(0, sp.starters[pos as keyof typeof sp.starters])) {
        const v = l.players[id];
        if (v && v.id !== skip?.id && (!leader || v.traits.leadership > leader.traits.leadership)) leader = v;
      }
    return leader;
  };
  const best = top(null);
  return { best, second: best ? top(best) : null };
}

/** The team's most respected leader (not `p`), and the mood lift he gives the room. `leaders` is a precomputed `teamLeaders`. */
export function leaderLift(l: League, p: Player, leaders?: TeamLeaders): { leader: Player | null; delta: number } {
  if (p.teamId === null || !l.teams[p.teamId]) return { leader: null, delta: 0 };
  const { best, second } = leaders ?? teamLeaders(l, p.teamId);
  const leader = best && best.id !== p.id ? best : second;
  if (!leader) return { leader: null, delta: 0 };
  return { leader, delta: Math.min(K.leaderMoodMax, Math.max(0, leader.traits.leadership - K.mentorMinLeadership) * K.leaderMood) };
}

// ---------------------------------------------------------------------------------------------
// Reads (perception only).

export interface DevRead {
  peakAge: [number, number]; // likely peak window
  growth: 'fast' | 'normal' | 'slow';
  aging: 'durable' | 'normal' | 'early';
  notes: { text: string; good: boolean | null }[];
}

/** How a team reads a player's development curve, or null without enough information. */
export function perceivedDev(l: League, teamId: TeamId, p: Player): DevRead | null {
  const info = infoLevel(l, teamId, p);
  if (info < K.devRevealInfo) return null;
  const blur = 1 + K.devBlur * (1 - info / 100);
  const peak = p.dev.peak + K.devSd.peak * blur * hashNormal(l.seed, teamId, p.id, 'dev-peak');
  const growth = p.dev.growth + K.devSd.growth * blur * hashNormal(l.seed, teamId, p.id, 'dev-growth');
  const decline = p.dev.decline + K.devSd.decline * blur * hashNormal(l.seed, teamId, p.id, 'dev-decline');
  const mid = sportOf(l).peakAge[p.pos] + peak;
  const half = Math.max(1, Math.round(blur));
  const notes: DevRead['notes'] = [];
  const R = K.devRead;
  const g = growth >= R.fast ? 'fast' : growth <= R.slow ? 'slow' : 'normal';
  const a = decline <= R.durable ? 'durable' : decline >= R.early ? 'early' : 'normal';
  const young = p.age < mid;
  if (young && g === 'fast') notes.push({ text: 'Quick study; develops fast', good: true });
  if (young && g === 'slow') notes.push({ text: 'Slow to develop; needs time', good: false });
  if (young && peak >= R.bloomer) notes.push({ text: 'Late bloomer; best years still ahead', good: null });
  if (young && peak <= -R.bloomer) notes.push({ text: 'Early bloomer; close to his peak', good: null });
  if (a === 'durable') notes.push({ text: 'Built to last; should age well', good: true });
  if (a === 'early') notes.push({ text: 'Game may not age well', good: false });
  return { peakAge: [Math.round(mid) - half, Math.round(mid) + half], growth: g, aging: a, notes };
}

export interface Persona {
  id: string;
  label: string;
  why: string;
  good: boolean | null;
}

type Reads = Partial<Record<TraitKey, number>>;

// Text for each persona; thresholds are in CONFIG.makeup.personas. Order is priority.
const PERSONAS: { id: keyof typeof K.personas & string; label: string; why: string; good: boolean | null; group?: string }[] = [
  { id: 'mentor', label: 'Mentor', why: 'A respected veteran who brings young players along.', good: true, group: 'lead' },
  { id: 'captain', label: 'Captain material', why: 'Teammates already follow him.', good: true, group: 'lead' },
  { id: 'diva', label: 'Diva', why: 'Wants the ball, the spotlight and the money, and says so.', good: false, group: 'ego' },
  { id: 'teamFirst', label: 'Team-first', why: 'No ego; takes whatever role helps.', good: true, group: 'ego' },
  { id: 'gymRat', label: 'Gym rat', why: 'Lives in the building and hates to lose.', good: true },
  { id: 'ironman', label: 'Ironman', why: 'Stays on the field and plays through pain.', good: true, group: 'body' },
  { id: 'fragile', label: 'Fragile', why: 'Gets hurt and is slow to come back.', good: false, group: 'body' },
  { id: 'bigGame', label: 'Big-game player', why: 'His best games come when they matter most.', good: true },
  { id: 'streaky', label: 'Streaky', why: 'Can take over a game or disappear from it.', good: null },
  { id: 'loyal', label: 'Loyal soldier', why: 'Values staying put over the last dollar.', good: true, group: 'loyal' },
  { id: 'mercenary', label: 'Mercenary', why: 'Goes where the money is.', good: false, group: 'loyal' },
  { id: 'looseCannon', label: 'Loose cannon', why: 'Off-field risk with a big personality.', good: false },
  { id: 'pro', label: 'Consummate pro', why: 'Prepared, coachable and steady week to week.', good: true },
];

function matches(r: Reads, p: Player, id: string): boolean {
  const rule = K.personas[id];
  if (!rule) return false;
  if (rule.minAge !== undefined && p.age < rule.minAge) return false;
  for (const [k, v] of Object.entries(rule.hi ?? {})) if ((r[k as TraitKey] ?? -1) < v) return false;
  for (const [k, v] of Object.entries(rule.lo ?? {})) {
    const x = r[k as TraitKey];
    if (x === undefined || x > v) return false;
  }
  return true;
}

/** Up to `max` personas from what `teamId` believes about the player's makeup. */
export function personas(l: League, teamId: TeamId, p: Player, max = 3): Persona[] {
  const r: Reads = {};
  for (const k of TRAITS) {
    const v = perceivedTrait(l, teamId, p, k);
    if (v !== null) r[k] = v;
  }
  const out: Persona[] = [];
  const taken = new Set<string>();
  for (const x of PERSONAS) {
    if (out.length >= max) break;
    const g = x.group ?? x.id;
    if (taken.has(g) || !matches(r, p, x.id)) continue;
    taken.add(g);
    out.push({ id: x.id, label: x.label, why: x.why, good: x.good });
  }
  return out;
}
