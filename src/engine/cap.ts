// Contract accounting and the cap model (PLAN §16.3, "contracts as a strategy"). A deal is base salary plus a
// prorated signing bonus, the same in every sport; what a club may spend, what a release or trade leaves behind
// and how the league year turns over are the sport's CapModel. Football's is `hardCap`. All money is integer $K.
import { minSalary } from './ratings';
import { teamPlayers } from './roster';
import { rulesOf, sportOf, type Sport } from './sport';
import type { Contract, League, Player, Team } from './types';
import type { TeamId } from './ids';

export interface CapModel {
  id: string;
  /** Spending room this league year (negative: over). */
  room(l: League, team: Team): number;
  /** Room when the upcoming draft class signs: this league year's once it has rolled over, else next year's. */
  draftYearRoom(l: League, team: Team): number;
  /** What a release leaves on this league year's books. */
  deadOnRelease(c: Contract | null): number;
  /** A traded deal: what the sending club keeps on its books, and the contract the new club takes on. */
  onTrade(c: Contract): { dead: number; contract: Contract };
  /** The league year turns over: the cap moves, this year's dead money and credits clear. */
  rollover(l: League): void;
  /** Lower this year's charge by turning base salary into bonus. Returns the saving (0 when not allowed). */
  restructure(l: League, p: Player): number;
}

export const capModel = (l: League): CapModel => sportOf(l).cap;

/** This league year's charge for a deal. */
export function capHit(c: Contract | null): number {
  if (!c || c.yearsLeft <= 0) return 0;
  return c.salary - (c.baseCut ?? 0) + c.proration;
}

export function makeContract(sport: Sport, aav: number, years: number, season: number, opts: { rookie?: boolean; bonusShare?: number } = {}): Contract {
  const share = opts.bonusShare ?? sport.rules.vetBonusShare;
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
export function applyExtension(l: League, p: Player, aav: number, years: number): void {
  const running = Math.max(0, p.contract?.yearsLeft ?? 0);
  p.contract = makeContract(sportOf(l), aav, running + years, l.season);
}

export function payroll(league: League, teamId: TeamId): number {
  let s = 0;
  for (const p of teamPlayers(league, teamId)) s += capHit(p.contract);
  return s;
}

export const capSpace = (league: League, team: Team): number => capModel(league).room(league, team);
export const draftYearCapSpace = (league: League, team: Team): number => capModel(league).draftYearRoom(league, team);
export const deadMoneyIfReleased = (league: League, c: Contract | null): number => capModel(league).deadOnRelease(c);
export const restructure = (league: League, p: Player): number => capModel(league).restructure(league, p);

/** Cheat: extra cap room for this league year only (cleared at the rollover with dead money). */
export function applyCapBonus(team: Team, amount: number) {
  team.capBonus = (team.capBonus ?? 0) + amount;
}

/** A hard cap with flat proration: remaining bonus accelerates on a release or trade, and restructures push it out. */
export const hardCap: CapModel = {
  id: 'hardCap',
  room: (l, team) => l.cap - payroll(l, team.id) - team.deadCap + (team.capBonus ?? 0),
  draftYearRoom(l, team) {
    if (l.season === l.draftClassSeason) return this.room(l, team);
    let committed = 0;
    for (const p of teamPlayers(l, team.id)) {
      const c = p.contract;
      if (c && c.yearsLeft >= 2) committed += c.salary + c.proration; // base cuts reset at the rollover
    }
    return Math.round(l.cap * (1 + rulesOf(l).capGrowth)) - committed;
  },
  deadOnRelease: (c) => (c ? c.proration * c.yearsLeft : 0),
  onTrade: (c) => ({ dead: c.proration * c.yearsLeft, contract: { ...c, proration: 0 } }),
  rollover(l) {
    for (const t of l.teams) {
      t.deadCap = 0;
      t.capBonus = 0;
    }
    l.cap = Math.round(l.cap * (1 + rulesOf(l).capGrowth));
  },
  /**
   * Convert X of this year's base salary into signing bonus prorated over the remaining years (max 5). This
   * year's hit drops by X - X/n; every remaining year carries X/n more proration. Total cash is unchanged.
   */
  restructure(l, p) {
    const c = p.contract;
    if (!c || c.yearsLeft < 2 || c.rookie || c.tagged) return 0;
    const X = Math.max(0, c.salary - (c.baseCut ?? 0) - minSalary(sportOf(l), p.experience));
    if (X <= 0) return 0;
    const n = Math.min(c.yearsLeft, rulesOf(l).maxProrationYears);
    const added = Math.round(X / n);
    c.baseCut = (c.baseCut ?? 0) + X;
    c.proration += added;
    return X - added;
  },
};
