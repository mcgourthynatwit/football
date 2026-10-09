// Owner mode (§14) hooks called from core systems (morale, perception, staff, events, season flow).
// Dependency-free on purpose, like career/hooks.ts: morale and events import it without a cycle.
// Club facilities live here too: every club has them (AI levels are a stable hash), only the owner builds.
import { CONFIG } from '../config/balance';
import { registerCache } from '../core/cache';
import { clamp, hashNormal, Rng } from '../core/rng';
import type { BudgetKey, FacilityId, League, OwnerState, Player } from '../types';

const O = CONFIG.ownerMode;
const F = CONFIG.facilities;

export const isOwnerMode = (l: League): boolean => l.mode === 'owner' && !!l.owner && l.owner.teamId === l.userTeamId;

export function ownerOf(l: League): OwnerState | null {
  return isOwnerMode(l) ? l.owner! : null;
}

export function budgetLevel(o: OwnerState, key: BudgetKey): number {
  return clamp(o.budgets[key], 0, 3);
}

/** Coach-mode events that have the owner on the other end of the phone. They make no sense when you are the owner. */
export const OWNER_VOICE_EVENTS: ReadonlySet<string> = new Set(['owner_meddle', 'ultimatum']);

// ---------- market and facilities ----------

/** A franchise's market size, stable for the league (a hash of seed and team). */
export function marketOf(l: League, teamId: number): number {
  const [lo, hi] = O.marketRange;
  return Math.round(clamp(1 + hashNormal(l.seed, 'market', teamId) * O.marketSd, lo, hi) * 100) / 100;
}

export const FACILITY_IDS: FacilityId[] = ['training', 'medical', 'players', 'scouting'];

// Baselines are pure functions of the seed, but perception asks for them per prospect read, so they're memoized.
const baselineCache = new Map<string, number>();
registerCache('facilities', () => baselineCache.clear());

/** What a club's facility sits at without an owner building it: a stable hash, higher in big markets. */
export function facilityBaseline(l: League, teamId: number, id: FacilityId): number {
  const key = `${l.seed}|${teamId}|${id}`;
  let v = baselineCache.get(key);
  if (v === undefined) {
    const x = F.neutral + hashNormal(l.seed, 'facility', teamId, id) * F.baseSd + F.marketK * (marketOf(l, teamId) - 1);
    baselineCache.set(key, (v = clamp(Math.round(x), 0, F.maxLevel)));
  }
  return v;
}

export function facilityLevel(l: League, teamId: number | null, id: FacilityId): number {
  if (teamId === null || teamId < 0) return F.neutral;
  const o = ownerOf(l);
  if (o && o.teamId === teamId) return o.facilities[id];
  return facilityBaseline(l, teamId, id);
}

const at = (arr: readonly number[], lvl: number) => arr[clamp(lvl, 0, arr.length - 1)]!;

/** Growth-rate points from the training center, for players short of their peak. */
export const facilityGrowth = (l: League, teamId: number | null) => at(F.training.growth, facilityLevel(l, teamId, 'training'));
/** Development edge from the training center (staff edge units). */
export const facilityDevEdge = (l: League, teamId: number | null) => at(F.training.dev, facilityLevel(l, teamId, 'training'));
/** Free-agent offer utility from the player facilities. */
export const facilityFaAppeal = (l: League, teamId: number) => at(F.players.fa, facilityLevel(l, teamId, 'players'));
/** Extra weekly scouting points for the user's club. */
export const facilityScoutPoints = (l: League) => at(F.scouting.points, facilityLevel(l, l.userTeamId, 'scouting'));
/** Info points an AI club's scouting department adds to its read on a prospect. */
export const facilityAiScoutInfo = (l: League, teamId: number) => at(F.scouting.aiInfo, facilityLevel(l, teamId, 'scouting'));

/** Morale target points from the player facilities. */
export function facilitiesMorale(l: League, p: Player): number {
  if (p.teamId === null) return 0;
  return at(F.players.morale, facilityLevel(l, p.teamId, 'players'));
}

/** Sports medicine, every club, once a week: injured players get back a week sooner (or, starved, later). */
export function applyFacilityMedical(l: League): void {
  const rng = new Rng(l.seed).fork('medical', l.season, l.week);
  const heal = new Map<number, number>();
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.teamId === null || p.teamId < 0 || !p.injury || p.injury.fresh || p.injury.weeks <= 0) continue;
    let h = heal.get(p.teamId);
    if (h === undefined) heal.set(p.teamId, (h = at(F.medical.heal, facilityLevel(l, p.teamId, 'medical'))));
    if (!h || !rng.fork(p.id).chance(Math.abs(h))) continue;
    p.injury.weeks += h > 0 ? -1 : 1;
    if (p.injury.weeks <= 0) p.injury = null;
  }
}
