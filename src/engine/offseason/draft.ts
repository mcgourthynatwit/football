// Draft: combine reveals measurables; AI teams draft from their own noisy boards plus need.
import { CONFIG } from '../config/balance';
import { perceivedStrength } from '../ai/depth';
import { positionNeed } from '../ai/outlook';
import { hashUniform } from '../core/rng';
import { MEDIA } from '../perception';
import { projectionScore } from '../prospect-report';
import { rookieSalary } from '../ratings';
import { computeStandings, rankTeams } from '../season/standings';
import type { DraftPick, League, Player, Pos } from '../types';
import { addNews } from '../news';
import { isSpecialist, rulesOf, sportOf } from '../sport';
import { rosterChanged } from '../roster';
import { makeContract } from '../cap';
import { asPickId, type PlayerId, type TeamId } from '../ids';
import { marketOf } from '../club/market';

export function prospects(league: League): Player[] {
  return Object.values(league.players).filter((p) => p.status === 'prospect');
}

/** Public consensus big board (media). */
export function consensusBoard(league: League): Player[] {
  return prospects(league)
    .map((p) => ({ p, v: prospectValue(league, MEDIA, p) }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.p);
}

export function prospectValue(league: League, teamId: TeamId, p: Player): number {
  return projectionScore(league, teamId, p) + CONFIG.draft.valuePts * Math.log(sportOf(league).value[p.pos]);
}

export function currentDraftSeason(league: League): number {
  return league.phase === 'resign' || league.phase === 'freeAgency' || league.phase === 'draft' ? league.season : league.season + 1;
}

/** Draft order: reverse of last season's final ranking (champion picks last). */
export function assignDraftOrder(league: League, season: number) {
  const ranking = league.lastStandings ?? league.teams.map((t) => t.id);
  const order = [...ranking].reverse();
  // Competitive-balance picks (§16.10): the smallest markets pick again after rounds 1 and 2, in record order.
  const n = rulesOf(league).market.balancePicks;
  const small = new Set(
    [...league.teams]
      .sort((a, b) => marketOf(league, a.id) - marketOf(league, b.id) || a.id - b.id)
      .slice(0, n)
      .map((t) => t.id),
  );
  let overall = 1;
  for (let round = 1; round <= rulesOf(league).draftRounds; round++) {
    for (const teamId of order) {
      const pick = league.picks.find((pk) => pk.season === season && pk.round === round && pk.originalTeam === teamId && !pk.balance);
      if (pick) pick.overall = overall++;
    }
    if (round > 2) continue;
    for (const teamId of order) {
      if (!small.has(teamId)) continue;
      let pick = league.picks.find((pk) => pk.season === season && pk.round === round && pk.originalTeam === teamId && pk.balance);
      if (!pick) league.picks.push((pick = { id: asPickId(league.nextPickId++), season, round, originalTeam: teamId, owner: teamId, balance: true }));
      pick.overall = overall++;
    }
  }
}

export type DraftOrderBasis = 'set' | 'final' | 'standings' | 'projection';

/** Team ids in expected pick order for the upcoming draft, worst team first. */
export function projectedDraftOrder(league: League): { order: TeamId[]; basis: DraftOrderBasis } {
  const ids = league.teams.map((t) => t.id);
  const ph = league.phase;
  if (ph === 'seasonEnd' || ph === 'fired' || ph === 'resign' || ph === 'freeAgency' || ph === 'draft')
    return { order: [...(league.lastStandings ?? ids)].reverse(), basis: league.draft ? 'set' : 'final' };
  if (!league.games.some((g) => g.played && !g.playoffRound)) {
    // Nothing played yet: the public preseason read of each roster, weakest first.
    const str = new Map(league.teams.map((t) => [t.id, perceivedStrength(league, t, MEDIA)]));
    return { order: [...ids].sort((a, b) => str.get(a)! - str.get(b)!), basis: 'projection' };
  }
  const st = computeStandings(league);
  const byRecord = rankTeams(league, ids, st).reverse();
  if (ph !== 'playoffs' || !league.playoffSeeds) return { order: byRecord, basis: 'standings' };
  // Mirrors endSeason: non-playoff teams by record, then playoff teams by how far they got.
  const inPlayoffs = new Set(league.playoffSeeds.flat());
  const outIn = new Map<TeamId, number>();
  for (const g of league.games) {
    if (!g.playoffRound || !g.played || !g.score || g.score[0] === g.score[1]) continue;
    outIn.set(g.score[0] > g.score[1] ? g.away : g.home, g.playoffRound);
  }
  const depth = (id: TeamId) => (!inPlayoffs.has(id) ? 0 : (outIn.get(id) ?? 99));
  return { order: [...byRecord].sort((a, b) => depth(a) - depth(b)), basis: 'standings' };
}

export interface ProjectedPick {
  pick: DraftPick;
  overall: number;
  best: number; // earliest plausible overall slot given the standings
  worst: number; // latest plausible overall slot
}

/** For each team, the range of order indexes it could still finish in. */
function slotRanges(league: League, order: TeamId[], basis: DraftOrderBasis): Map<TeamId, [number, number]> {
  const n = order.length;
  const out = new Map<TeamId, [number, number]>();
  if (basis === 'set' || basis === 'final') {
    order.forEach((id, i) => out.set(id, [i, i]));
    return out;
  }
  if (basis === 'projection') {
    const k = CONFIG.draftProjection.preseasonSlotSwing;
    order.forEach((id, i) => out.set(id, [Math.max(0, i - k), Math.min(n - 1, i + k)]));
    return out;
  }
  if (league.phase === 'playoffs') {
    // Records are final; only teams still alive can move, and only later.
    const alive = new Set(league.playoffSeeds?.flat());
    for (const g of league.games) if (g.playoffRound && g.played && g.score) alive.delete(g.score[0] > g.score[1] ? g.away : g.home);
    const firstAlive = order.findIndex((id) => alive.has(id));
    order.forEach((id, i) => out.set(id, alive.has(id) ? [firstAlive, n - 1] : [i, i]));
    return out;
  }
  const st = computeStandings(league);
  const left = new Map<number, number>(order.map((id) => [id, 0]));
  for (const g of league.games) {
    if (g.playoffRound || g.played) continue;
    left.set(g.home, left.get(g.home)! + 1);
    left.set(g.away, left.get(g.away)! + 1);
  }
  const wins = (id: number) => st[id]!.w + st[id]!.t / 2;
  order.forEach((id, i) => {
    let lo = i;
    let hi = i;
    order.forEach((other, j) => {
      const swing = CONFIG.draftProjection.swingGamesK * (Math.sqrt(left.get(id)!) + Math.sqrt(left.get(other)!));
      if (Math.abs(wins(other) - wins(id)) <= swing) [lo, hi] = [Math.min(lo, j), Math.max(hi, j)];
    });
    out.set(id, [lo, hi]);
  });
  return out;
}

/** A team's unused picks in the upcoming draft with their projected overall slot. */
export function projectedPicks(league: League, teamId: TeamId): ProjectedPick[] {
  const season = league.draftClassSeason;
  const d = league.draft?.season === season ? league.draft : null;
  const used = new Set(d?.log.map((x) => x.pickId));
  const own = league.picks.filter((pk) => pk.season === season && pk.owner === teamId && !used.has(pk.id));
  if (d)
    return own
      .filter((pk) => pk.overall !== undefined)
      .map((pick) => ({ pick, overall: pick.overall!, best: pick.overall!, worst: pick.overall! }))
      .sort((a, b) => a.overall - b.overall);
  const { order, basis } = projectedDraftOrder(league);
  const ranges = slotRanges(league, order, basis);
  const slot = new Map(order.map((id, i) => [id, i]));
  const n = order.length;
  return own
    .map((pick) => {
      const base = (pick.round - 1) * n + 1;
      const [lo, hi] = ranges.get(pick.originalTeam) ?? [0, n - 1];
      return { pick, overall: base + (slot.get(pick.originalTeam) ?? n - 1), best: base + lo, worst: base + hi };
    })
    .sort((a, b) => a.overall - b.overall);
}

export function setupDraft(league: League) {
  const season = league.season;
  assignDraftOrder(league, season);
  for (const p of prospects(league)) p.measured = true; // combine is public
  const order = league.picks
    .filter((pk) => pk.season === season && pk.overall !== undefined)
    .sort((a, b) => a.overall! - b.overall!)
    .map((pk) => pk.id);
  league.draft = { season, order, index: 0, log: [] };
  league.scoutPoints += CONFIG.league.scoutPointsPreDraft;
}

/** A pick already turned into a player in the draft under way (it stays owned, but is spent). */
export function pickUsed(league: League, pk: DraftPick): boolean {
  const d = league.draft;
  if (!d || d.season !== pk.season) return false;
  const i = d.order.indexOf(pk.id);
  return i >= 0 && i < d.index;
}

/** Makes the current pick with the on-the-clock team's own board, whoever owns it. */
export function simOnePick(league: League): void {
  const pick = currentPick(league);
  if (pick) makePick(league, aiSelect(league, pick.owner).id);
}

export function currentPick(league: League): DraftPick | null {
  const d = league.draft;
  if (!d || d.index >= d.order.length) return null;
  return league.picks.find((p) => p.id === d.order[d.index]) ?? null;
}

export function makePick(league: League, playerId: PlayerId): void {
  const d = league.draft!;
  const pick = currentPick(league)!;
  const p = league.players[playerId]!;
  const overall = pick.overall ?? d.index + 1;
  p.status = rulesOf(league).farmMax > 0 ? 'farm' : 'active'; // a sport with a farm starts its draftees there
  p.teamId = pick.owner;
  rosterChanged(league);
  p.draft = { season: d.season, round: pick.round, pick: overall, teamId: pick.owner };
  const M = CONFIG.market;
  const share = pick.round <= M.rookieBonusShare.earlyRounds ? M.rookieBonusShare.early : M.rookieBonusShare.late;
  p.contract = makeContract(sportOf(league), rookieSalary(league, overall), rulesOf(league).rookieYears, league.season, { rookie: true, bonusShare: share });
  p.yearsWithTeam = 0;
  p.experience = 0;
  const team = league.teams[pick.owner]!;
  if (p.status === 'active') team.depth[p.pos].push(p.id);
  d.log.push({ pickId: pick.id, playerId, teamId: pick.owner, overall });
  // Trade history shows who a traded pick became.
  for (const t of league.trades) for (const side of t.sent) for (const a of side) if (a.kind === 'pick' && a.id === pick.id) Object.assign(a, { overall, playerId });
  d.index++;
  if (pick.owner === league.userTeamId) addNews(league, `Drafted ${p.pos} ${p.first} ${p.last} (${p.college}) — Round ${pick.round}, #${overall}.`, 'transaction', 'graduation');
}

export function aiSelect(league: League, teamId: TeamId): Player {
  const pool = prospects(league);
  const d = league.draft!;
  const sp = sportOf(league);
  let best = pool[0]!;
  let bestV = -Infinity;
  // Personality: some GMs chase need, others take the best player available.
  const [needBase, needSpan] = CONFIG.draft.needWeight;
  const needWeight = needBase + hashUniform(league.seed, 'gm-need', teamId) * needSpan;
  const need = new Map<Pos, number>();
  for (const p of pool) {
    let nb = need.get(p.pos);
    if (nb === undefined) {
      nb = positionNeed(league, teamId, p.pos);
      need.set(p.pos, nb);
    }
    let v = prospectValue(league, teamId, p) + nb * needWeight;
    if (isSpecialist(sp, p.pos) && d.index < CONFIG.draft.specialistUntilPick) v -= CONFIG.draft.specialistPenalty;
    if (v > bestV) {
      bestV = v;
      best = p;
    }
  }
  return best;
}

/** Run AI picks until it's the user's turn or the draft ends. */
export function runDraftUntilUser(league: League, includeUser = false): void {
  for (let guard = 0; guard < 400; guard++) {
    const pick = currentPick(league);
    if (!pick) return;
    if (pick.owner === league.userTeamId && !includeUser) return;
    makePick(league, aiSelect(league, pick.owner).id);
  }
}

export function draftDone(league: League): boolean {
  return !currentPick(league);
}

/** Leftover prospects become undrafted free agents. */
export function finishDraft(league: League) {
  for (const p of prospects(league)) {
    p.status = 'fa';
    p.experience = 0;
  }
  rosterChanged(league);
  league.draft = null;
}
