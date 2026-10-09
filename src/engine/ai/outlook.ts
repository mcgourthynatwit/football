// Position-by-position roster outlook, computed entirely from a team's PERCEPTION (never truth):
// starter quality vs the league, depth, age, expiring deals, cap spend and a next-season projection.
import { CONFIG } from '../config/balance';
import { perceivedOverall, perceivedPotential, type Estimate } from '../perception';
import type { League, Player, Pos } from '../types';
import { isSpecialist, sportOf } from '../sport';
import { teamPlayers } from '../roster';
import { capHit } from '../cap';
import type { TeamId } from '../ids';

export type Tier = 'strength' | 'solid' | 'weak' | 'critical';

export interface PosOutlook {
  pos: Pos;
  starters: Player[];
  starterGrade: Estimate;
  rank: number; // 1 = best in the league (by the viewer's read)
  count: number;
  want: number;
  bestBackup: Estimate | null;
  avgAge: number;
  expiring: number; // starters whose deals end after this season
  cap: number; // $K spent at the position this year
  nextGrade: number; // projected starter average next season
  delta: number;
  tier: Tier;
  risks: string[];
}

/** Expected overall next season from the viewer's estimates and typical aging (no randomness). */
export function projectedNext(l: League, viewer: TeamId, p: Player): number {
  const est = perceivedOverall(l, viewer, p).mean;
  const peak = sportOf(l).peakAge[p.pos];
  const D = CONFIG.dev;
  if (p.age < peak) return est + Math.max(0, perceivedPotential(l, viewer, p).mean - est) * D.growthRate;
  if (p.age <= peak + D.plateauYears) return est + D.plateauDrift;
  return est - (D.declineBase + D.declinePerYear * (p.age - peak - 2));
}

function bestN(l: League, viewer: TeamId, players: Player[], n: number) {
  return players
    .map((p) => ({ p, e: perceivedOverall(l, viewer, p) }))
    .sort((a, b) => b.e.mean - a.e.mean)
    .slice(0, n);
}

function avgEstimate(xs: Estimate[], n: number): Estimate {
  const filled = [...xs.map((x) => x.mean), ...Array(Math.max(0, n - xs.length)).fill(CONFIG.replacement.slot)];
  const mean = filled.reduce((s, v) => s + v, 0) / Math.max(1, filled.length);
  const sd = xs.length ? xs.reduce((s, x) => s + x.sd, 0) / xs.length : 8;
  return { mean, sd };
}

/**
 * How badly `teamId` needs a player at `pos`, by its own read (free agency and the draft): bodies short of the roster
 * template, plus how far its weakest starter falls below the bar (an empty slot plays at replacement level).
 */
export function positionNeed(l: League, teamId: TeamId, pos: Pos): number {
  const sp = sportOf(l);
  const group = teamPlayers(l, teamId).filter((p) => p.pos === pos);
  const n = sp.starters[pos];
  const top = group
    .map((p) => perceivedOverall(l, teamId, p).mean)
    .sort((a, b) => b - a)
    .slice(0, n);
  const N = CONFIG.need;
  const weakest = top.length < n ? CONFIG.replacement.slot : top[top.length - 1]!;
  return Math.max(0, sp.rosterTemplate[pos] - group.length) * N.perMissing + Math.max(0, N.bar - weakest) / N.pointsPerNeed;
}

export function teamOutlook(l: League, teamId: TeamId, viewer = teamId): PosOutlook[] {
  // League-wide starter averages for ranking, all through the viewer's eyes.
  const byTeamPos = new Map<number, Map<Pos, Player[]>>();
  for (const t of l.teams) byTeamPos.set(t.id, new Map());
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' || p.teamId === null) continue;
    const m = byTeamPos.get(p.teamId)!;
    m.set(p.pos, [...(m.get(p.pos) ?? []), p]);
  }
  const sp = sportOf(l);
  const O = CONFIG.outlook;
  const leagueAvg = (tid: TeamId, pos: Pos) => {
    const n = sp.starters[pos];
    return avgEstimate(
      bestN(l, viewer, byTeamPos.get(tid)!.get(pos) ?? [], n).map((x) => x.e),
      n,
    ).mean;
  };

  const mine = teamPlayers(l, teamId);
  return sp.positions.map((pos) => {
    const n = sp.starters[pos];
    const group = mine.filter((p) => p.pos === pos);
    const ranked = bestN(l, viewer, group, group.length);
    const starters = ranked.slice(0, n);
    const starterGrade = avgEstimate(
      starters.map((s) => s.e),
      n,
    );
    const others = l.teams.map((t) => leagueAvg(t.id, pos));
    const rank = 1 + others.filter((v) => v > starterGrade.mean + 1e-9).length;
    const backup = ranked[n];
    const avgAge = starters.length ? starters.reduce((s, x) => s + x.p.age, 0) / starters.length : 0;
    const expiring = starters.filter((s) => (s.p.contract?.yearsLeft ?? 0) <= 1).length;
    const cap = group.reduce((s, p) => s + capHit(p.contract), 0);

    // Next season: only players still under contract, a year older.
    const staying = group.filter((p) => (p.contract?.yearsLeft ?? 0) >= 2);
    const nextVals = staying
      .map((p) => projectedNext(l, viewer, p))
      .sort((a, b) => b - a)
      .slice(0, n);
    while (nextVals.length < n) nextVals.push(CONFIG.replacement.slot);
    const nextGrade = nextVals.reduce((s, v) => s + v, 0) / n;
    const delta = nextGrade - starterGrade.mean;

    const tier: Tier = rank <= O.tiers.strength ? 'strength' : rank <= O.tiers.solid ? 'solid' : rank <= O.tiers.weak ? 'weak' : 'critical';
    const risks: string[] = [];
    if (expiring) risks.push(`${expiring} starter${expiring > 1 ? 's' : ''} expiring`);
    if (starters.length && avgAge >= sp.peakAge[pos] + CONFIG.dev.plateauYears) risks.push(`Aging (avg ${avgAge.toFixed(1)})`);
    if (delta <= -O.dropAlert) risks.push(`Projected drop of ${Math.round(-delta)}`);
    const want = sp.rosterTemplate[pos];
    if (group.length < n) risks.push(`Missing starter${n - group.length > 1 ? 's' : ''}`);
    else if (group.length < want - 1) risks.push(`Thin depth (${group.length}/${want})`);
    if (group.length >= n && !isSpecialist(sp, pos) && (!backup || backup.e.mean < starterGrade.mean - O.backupGap)) risks.push('No reliable backup');

    return {
      pos,
      starters: starters.map((s) => s.p),
      starterGrade,
      rank,
      count: group.length,
      want,
      bestBackup: backup ? backup.e : null,
      avgAge,
      expiring,
      cap,
      nextGrade,
      delta,
      tier,
      risks,
    };
  });
}

/** Positions ranked by need (worst league rank, weighted by positional value). */
export function biggestNeeds(l: League, o: PosOutlook[], horizon: 'now' | 'next', k = 3): PosOutlook[] {
  const weight = sportOf(l).value;
  const n = l.teams.length;
  const O = CONFIG.outlook;
  const score = (x: PosOutlook) => (horizon === 'now' ? (x.rank / n) * weight[x.pos] : (-x.delta / O.nextDeltaPer + x.rank / n + x.expiring * O.nextExpiring) * weight[x.pos]);
  return [...o]
    .filter((x) => (horizon === 'now' ? x.rank > O.needRank : x.delta < O.nextDelta || x.expiring > 0))
    .sort((a, b) => score(b) - score(a))
    .slice(0, k);
}
