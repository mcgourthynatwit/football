// Cap math. All money is integer $K.
import { CONFIG } from './config/balance';
import { minSalary } from './ratings';
import type { Contract, League, Player, Team } from './types';

export function capHit(c: Contract | null): number {
  if (!c || c.yearsLeft <= 0) return 0;
  return c.salary - (c.baseCut ?? 0) + c.proration;
}

export function makeContract(aav: number, years: number, season: number, opts: { rookie?: boolean; bonusShare?: number } = {}): Contract {
  const share = opts.bonusShare ?? CONFIG.league.vetBonusShare;
  const y = Math.max(1, Math.round(years));
  // Bonus is prorated across min(years, 5) — with our flat model, proration per year is share * aav.
  const proration = Math.round(aav * share);
  return { salary: Math.round(aav) - proration, proration, yearsLeft: y, rookie: !!opts.rookie, signedSeason: season };
}

/**
 * Extend a player's deal: `years` new seasons are added after any still-running contract year, and the
 * new AAV (flat model) applies from this league year on. In the re-sign window the old deal has already
 * expired (yearsLeft 0), so this is just a fresh `years`-year contract.
 */
export function applyExtension(p: Player, aav: number, years: number, season: number): void {
  const running = Math.max(0, p.contract?.yearsLeft ?? 0);
  p.contract = makeContract(aav, running + years, season);
}

/** Remaining prorated bonus that accelerates when a player is cut or traded. */
export function deadMoneyIfReleased(c: Contract | null): number {
  if (!c) return 0;
  return c.proration * c.yearsLeft;
}

let rosterSnapshot: { league: League; byTeam: Map<number, Player[]> } | null = null;

/**
 * Run read-only code with `teamPlayers` answered from a per-team index built once, instead of a scan of
 * every player per call. Nothing inside `fn` may move a player between teams or change a status.
 */
export function withRosterSnapshot<T>(league: League, fn: () => T): T {
  if (rosterSnapshot) return fn();
  const byTeam = new Map<number, Player[]>();
  for (const id in league.players) {
    const p = league.players[id]!;
    if (p.teamId !== null && p.status === 'active') (byTeam.get(p.teamId) ?? byTeam.set(p.teamId, []).get(p.teamId)!).push(p);
  }
  rosterSnapshot = { league, byTeam };
  try {
    return fn();
  } finally {
    rosterSnapshot = null;
  }
}

export function teamPlayers(league: League, teamId: number): Player[] {
  if (rosterSnapshot?.league === league) return rosterSnapshot.byTeam.get(teamId)?.slice() ?? []; // a copy: callers sort in place
  const out: Player[] = [];
  for (const id in league.players) {
    const p = league.players[id]!;
    if (p.teamId === teamId && p.status === 'active') out.push(p);
  }
  return out;
}

export function payroll(league: League, teamId: number): number {
  let s = 0;
  for (const p of teamPlayers(league, teamId)) s += capHit(p.contract);
  return s;
}

export function capSpace(league: League, team: Team): number {
  return league.cap - payroll(league, team.id) - team.deadCap + (team.capBonus ?? 0);
}

/** Cheat: extra cap room for this league year only (cleared at the rollover with dead money). */
export function applyCapBonus(team: Team, amount: number) {
  team.capBonus = (team.capBonus ?? 0) + amount;
}

/** Cap room when the upcoming draft class signs: this league year's once it has rolled over, else next year's commitments. */
export function draftYearCapSpace(league: League, team: Team): number {
  if (league.season === league.draftClassSeason) return capSpace(league, team);
  let committed = 0;
  for (const p of teamPlayers(league, team.id)) {
    const c = p.contract;
    if (c && c.yearsLeft >= 2) committed += c.salary + c.proration; // base cuts reset at the rollover
  }
  return Math.round(league.cap * (1 + CONFIG.league.capGrowth)) - committed;
}

/** Release a player: remaining proration accelerates onto this year's cap. */
export function releasePlayer(league: League, p: Player): number {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  const dead = deadMoneyIfReleased(p.contract);
  if (team) team.deadCap += dead;
  p.teamId = null;
  p.status = 'fa';
  p.contract = null;
  p.yearsWithTeam = 0;
  p.onBlock = false;
  if (team) removeFromDepth(team, p.id);
  return dead;
}

/** Trade: the trading team eats remaining proration; the new team takes only the base salary. */
export function transferPlayer(league: League, p: Player, toTeam: number): void {
  const from = p.teamId === null ? null : league.teams[p.teamId];
  if (from && p.contract) {
    from.deadCap += deadMoneyIfReleased(p.contract);
    p.contract = { ...p.contract, proration: 0 };
  }
  if (from) removeFromDepth(from, p.id);
  p.teamId = toTeam;
  p.yearsWithTeam = 0;
  p.onBlock = false;
  const to = league.teams[toTeam]!;
  to.depth[p.pos].push(p.id);
}

/**
 * Restructure: convert X of this year's base salary into signing bonus prorated over the remaining
 * years (max 5). This year's hit drops by X - X/n; every remaining year carries X/n more proration.
 * Total cash is unchanged. Returns this year's cap savings.
 */
export function restructure(p: Player): number {
  const c = p.contract;
  if (!c || c.yearsLeft < 2 || c.rookie || c.tagged) return 0;
  const X = Math.max(0, c.salary - (c.baseCut ?? 0) - minSalary(p.experience));
  if (X <= 0) return 0;
  const n = Math.min(c.yearsLeft, CONFIG.league.maxProrationYears);
  const added = Math.round(X / n);
  c.baseCut = (c.baseCut ?? 0) + X;
  c.proration += added;
  return X - added;
}

export function removeFromDepth(team: Team, pid: number): void {
  for (const pos in team.depth) {
    const arr = team.depth[pos as keyof typeof team.depth];
    const i = arr.indexOf(pid);
    if (i >= 0) arr.splice(i, 1);
  }
}

/** Players out `irWeeks`+ are on IR and don't count against the in-season roster limit. */
export function onIr(p: Player): boolean {
  return (p.injury?.weeks ?? 0) >= CONFIG.league.irWeeks;
}

export function activeRosterCount(league: League, teamId: number): number {
  return teamPlayers(league, teamId).filter((p) => !onIr(p)).length;
}

export function rosterCount(league: League, teamId: number): number {
  return teamPlayers(league, teamId).length;
}
