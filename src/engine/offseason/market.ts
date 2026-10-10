// Contract asks, re-signing, and multi-day free agency with player preferences and AI bidding.
import { resignLean } from '../makeup';
import { CONFIG } from '../config/balance';
import { clamp, hashUniform, type Rng } from '../core/rng';
import { MEDIA, perceivedOverall, perceivedPotential } from '../perception';
import { marketValue, minSalary, posOverall } from '../ratings';
import type { FaOffer, League, Player, Pos, Team } from '../types';
import { computeStandings, pct } from '../season/standings';
import { fixDepth } from '../ai/depth';
import { positionNeed } from '../ai/outlook';
import { faAppeal } from '../staff/staff';
import { depthBonus, isControlled } from '../modes/mode';
import { addNews } from '../news';
import { fmtM } from '../format';
import { indexed, isSpecialist, rulesOf, sportOf } from '../sport';
import { callUp, canSendDown, farmPlayers, releasePlayer, retirePlayer, rosterChanged, sendDown, teamPlayers } from '../roster';
import { capHit, capSpace, makeContract } from '../cap';
import type { TeamId } from '../ids';

export function askingAav(league: League, p: Player): number {
  const e = perceivedOverall(league, MEDIA, p).mean;
  const M = CONFIG.market;
  const pot = p.age <= M.askUpsideMaxAge ? perceivedPotential(league, MEDIA, p).mean : e;
  const eff = e + Math.max(0, pot - e) * M.askUpside;
  let v = marketValue(league, eff, p.pos, p.age, p.experience);
  // Without a track record he can't command his rating's price (rules.proven).
  const P = rulesOf(league).proven;
  const min = minSalary(league, p.experience);
  v = min + (v - min) * (P.floor + (1 - P.floor) * Math.min(1, p.experience / P.years));
  if (p.morale < M.unhappyAskMorale) v *= M.unhappyAskMult;
  return Math.max(min, Math.round(v / M.askRound) * M.askRound);
}

export function askingYears(p: Player): number {
  for (const [age, years] of CONFIG.market.askYears) if (p.age <= age) return years;
  return CONFIG.market.askYearsOlder;
}

/** Will an expiring player negotiate an extension rather than test the market? */
export function willingToResign(league: League, p: Player): boolean {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  const lastWinPct = team?.history.at(-1) ? teamWinPct(league, team.id) : 0.5;
  const R = CONFIG.resign;
  const score =
    p.morale / 100 + lastWinPct * R.winWeight + p.prefs.role * R.roleWeight - p.prefs.money * R.moneyWeight + (p.traits.character - 50) / R.characterPer + resignLean(p);
  return score + hashUniform(league.seed, 'resign', p.id, league.season) * R.jitter > R.threshold;
}

export function teamWinPct(league: League, teamId: TeamId): number {
  const h = league.teams[teamId]!.history.at(-1);
  if (h && h.season >= league.season - 1) return pct(h.w, h.l, h.t);
  const st = computeStandings(league)[teamId]!;
  return st.w + st.l + st.t > 0 ? pct(st.w, st.l, st.t) : 0.5;
}

export function signPlayer(league: League, p: Player, teamId: TeamId, aav: number, years: number, opts: { tag?: boolean } = {}) {
  p.teamId = teamId;
  p.status = 'active';
  rosterChanged(league);
  p.contract = makeContract(sportOf(league), aav, years, league.season, { bonusShare: opts.tag ? 0 : undefined });
  if (opts.tag) p.contract.tagged = true;
  const team = league.teams[teamId]!;
  if (!team.depth[p.pos].includes(p.id)) team.depth[p.pos].push(p.id);
}

/** Role score (0–1): would this player start for team? */
function roleScore(league: League, team: Team, p: Player): number {
  const mine = perceivedOverall(league, team.id, p).mean;
  const others = teamPlayers(league, team.id)
    .filter((x) => x.pos === p.pos && x.id !== p.id)
    .map((x) => perceivedOverall(league, team.id, x).mean)
    .sort((a, b) => b - a);
  const slots = sportOf(league).starters[p.pos];
  const better = others.filter((o) => o > mine).length;
  const R = CONFIG.fa.role;
  return better < slots ? R.starter : better < slots + 1 ? R.next : R.depth;
}

export function offerUtility(league: League, p: Player, o: FaOffer): number {
  const ask = askingAav(league, p);
  const F = CONFIG.fa;
  const money = o.aav / ask + (o.years >= askingYears(p) ? F.longDeal : -F.longDeal) * (p.age >= F.longDealMinAge ? 1 : 0);
  const team = league.teams[o.teamId]!;
  const win = teamWinPct(league, o.teamId);
  const role = roleScore(league, team, p);
  const loyalty = p.teamId === null && p.draft?.teamId === o.teamId ? F.loyalty : 0;
  const staff = faAppeal(league, p, o.teamId);
  return p.prefs.money * money + p.prefs.winning * (F.winBase + F.winK * win) + p.prefs.role * (F.roleBase + F.roleK * role) + loyalty + staff;
}

export function reservation(day: number): number {
  const F = CONFIG.fa;
  const t = clamp((day - 1) / (F.days - 1), 0, 1);
  return F.reservationStart + (F.reservationEnd - F.reservationStart) * t;
}

/** AI teams post offers to free agents they value and can afford. */
export function aiMakeOffers(league: League, rng: Rng, maxPerTeam: number = CONFIG.fa.aiOpeningOffers) {
  const F = CONFIG.fa;
  const fas = Object.values(league.players).filter((p) => p.status === 'fa');
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    let budget = capSpace(league, team) - indexed(league, F.aiReserve) - league.faOffers.filter((o) => o.teamId === team.id).reduce((s, o) => s + o.aav, 0);
    if (budget <= indexed(league, F.aiMinBudget)) continue;
    const rosterN = teamPlayers(league, team.id).length;
    const needs = new Map<Pos, number>();
    const needOf = (pos: Pos) => {
      let v = needs.get(pos);
      if (v === undefined) {
        v = positionNeed(league, team.id, pos);
        needs.set(pos, v);
      }
      return v;
    };
    // Keep room to fill the roster with minimum contracts.
    budget -= Math.max(0, rulesOf(league).rosterMax - rosterN) * minSalary(league, 0);
    if (budget <= indexed(league, F.aiMinBudget)) continue;
    const scored = fas
      .filter((p) => !league.faOffers.some((o) => o.playerId === p.id && o.teamId === team.id))
      .map((p) => {
        const e = perceivedOverall(league, team.id, p).mean;
        const need = needOf(p.pos);
        return { p, score: e + need * F.aiNeedK - Math.max(0, p.age - F.aiOldAge) * F.aiOldPenalty + rng.normal(0, F.aiNoise) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, F.aiShortlist);
    let made = 0;
    for (const { p } of scored) {
      if (made >= maxPerTeam || rosterN + made >= rulesOf(league).offseasonRosterMax) break;
      const need = needOf(p.pos);
      if (need < 1 && rng.chance(F.aiNoNeedSkip)) continue;
      const ask = askingAav(league, p);
      const aav = Math.round(ask * rng.float(1 - CONFIG.fa.aiOfferSpread, 1 + CONFIG.fa.aiOfferSpread));
      if (aav > budget) continue;
      league.faOffers.push({ playerId: p.id, teamId: team.id, aav, years: askingYears(p) });
      budget -= aav;
      made++;
    }
  }
}

/** Free agents weigh their offers; the best acceptable one signs. Returns signing descriptions. */
export function resolveOffers(league: League, day: number): string[] {
  const out: string[] = [];
  const byPlayer = new Map<number, FaOffer[]>();
  for (const o of league.faOffers) {
    const arr = byPlayer.get(o.playerId) ?? [];
    arr.push(o);
    byPlayer.set(o.playerId, arr);
  }
  const res = reservation(day);
  for (const [pid, offers] of byPlayer) {
    const p = league.players[pid];
    if (!p || p.status !== 'fa') continue;
    if (isControlled(league, p)) continue; // the user picks among his own offers (§13.2)
    const valid = offers.filter((o) => capSpace(league, league.teams[o.teamId]!) >= o.aav);
    if (!valid.length) continue;
    const ranked = valid.map((o) => ({ o, u: offerUtility(league, p, o) })).sort((a, b) => b.u - a.u);
    const best = ranked[0]!;
    if (best.u < res && ranked.length < 2) continue;
    if (best.u < res - CONFIG.fa.acceptSlack) continue;
    signPlayer(league, p, best.o.teamId, best.o.aav, best.o.years);
    const t = league.teams[best.o.teamId]!;
    out.push(`${p.pos} ${p.first} ${p.last} signs with ${t.city} ${t.name}: ${best.o.years} yr / ${fmtM(best.o.aav)} per year`);
    if (best.o.teamId === league.userTeamId) addNews(league, `Signed ${p.pos} ${p.first} ${p.last} (${best.o.years} yr, ${fmtM(best.o.aav)}/yr).`, 'transaction', 'sign');
    else if (offers.some((o) => o.teamId === league.userTeamId)) addNews(league, `${p.first} ${p.last} chose the ${t.name} over your offer.`, 'transaction', 'heart-crack');
  }
  league.faOffers = league.faOffers.filter((o) => league.players[o.playerId]?.status === 'fa');
  return out;
}

/** Fill thin rosters: the best of the club's own farm (a call-up) and minimum-salary free agents. */
export function aiFillRoster(league: League, team: Team, target: number) {
  const sp = sportOf(league);
  // Farm players come up only when they're close enough to ready that it won't stunt them (rules.farm.rushGap).
  const farm = rulesOf(league).farm;
  const callable = farm ? farmPlayers(league, team.id).filter((p) => posOverall(sp, p.ratings, p.pos) >= farm.ready - farm.rushGap) : [];
  const fas = [...callable, ...Object.values(league.players).filter((p) => p.status === 'fa')].sort((a, b) => posOverall(sp, b.ratings, b.pos) - posOverall(sp, a.ratings, a.pos));
  let n = teamPlayers(league, team.id).length;
  const counts = new Map<Pos, number>();
  for (const p of teamPlayers(league, team.id)) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  // First fill template holes, then anyone.
  for (const pass of [0, 1]) {
    for (const p of fas) {
      if (n >= target) break;
      if (p.status !== 'fa' && p.status !== 'farm') continue;
      if (pass === 0 && (counts.get(p.pos) ?? 0) >= sp.rosterTemplate[p.pos]) continue;
      if (pass === 1 && isSpecialist(sp, p.pos) && (counts.get(p.pos) ?? 0) >= 1) continue;
      if (p.status === 'farm') callUp(league, p);
      else {
        const aav = minSalary(league, p.experience);
        if (capSpace(league, team) < aav) break;
        signPlayer(league, p, team.id, aav, 1);
      }
      counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
      n++;
    }
  }
  fixDepth(league, team);
}

/** Cut to the roster max, dropping the lowest-value players with the least dead money. A player young enough for
 * the farm is optioned there instead of released, so his upside stays with the club and only his play now counts. */
export function aiTrimRoster(league: League, team: Team, max: number): Player[] {
  const cut: Player[] = [];
  const roster = teamPlayers(league, team.id);
  if (roster.length <= max) return cut;
  const counts = new Map<Pos, number>();
  for (const p of roster) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  const R = CONFIG.aiRoster;
  const sp = sportOf(league);
  const scored = roster
    .map((p) => {
      const e = perceivedOverall(league, team.id, p).mean;
      const pot = p.age <= R.trimPotMaxAge && !canSendDown(league, p) ? perceivedPotential(league, team.id, p).mean : e;
      const dead = p.contract ? p.contract.proration * p.contract.yearsLeft : 0;
      return {
        p,
        v: e * R.trimNow + pot * R.trimPot + dead / indexed(league, R.trimDeadPer) + depthBonus(league, p) - (p.injury && p.injury.weeks > R.trimInjuryWeeks ? R.trimInjury : 0),
      };
    })
    .sort((a, b) => a.v - b.v);
  let n = roster.length;
  const gone = new Set<Player>();
  // First keep a backup at every position; if that can't reach the max (a short roster), keep only the starters.
  for (const extra of [R.keepExtra, 0]) {
    for (const { p } of scored) {
      if (n <= max) break;
      if (gone.has(p)) continue;
      const c = counts.get(p.pos) ?? 0;
      const minKeep = Math.max(1, sp.starters[p.pos] + (isSpecialist(sp, p.pos) ? 0 : extra));
      if (c <= minKeep) continue;
      counts.set(p.pos, c - 1);
      gone.add(p);
      if (canSendDown(league, p)) sendDown(league, p);
      else {
        releasePlayer(league, p);
        cut.push(p);
      }
      n--;
    }
  }
  fixDepth(league, team);
  return cut;
}

/** Spring training: farm players the club reads as ready who now outplay the weakest active player at their position
 * come up to compete (the cut-down that follows options the losers back). */
export function aiPromoteFarm(league: League, team: Team): void {
  const read = (p: Player) => perceivedOverall(league, team.id, p).mean;
  const worst = new Map<Pos, number>();
  for (const p of teamPlayers(league, team.id)) worst.set(p.pos, Math.min(worst.get(p.pos) ?? Infinity, read(p)));
  const farm = rulesOf(league).farm!;
  // A prospect comes up through the top level; skipping it takes a read well beyond ready.
  const top = farm.levels.length - 1;
  const earned = (p: Player) => p.minors[league.season - 1]?.level === top || read(p) >= farm.ready + CONFIG.farm.aiSkipMargin;
  for (const p of farmPlayers(league, team.id)) if (read(p) >= farm.ready && earned(p) && read(p) > (worst.get(p.pos) ?? -Infinity)) callUp(league, p);
}

/** Keep the farm within its limit, releasing the prospects with the lowest ceilings. One whose ceiling is below
 * replacement level leaves the game rather than joining the free-agent pool. */
export function aiTrimFarm(league: League, team: Team): Player[] {
  const farm = farmPlayers(league, team.id);
  const over = farm.length - (rulesOf(league).farm?.max ?? 0);
  if (over <= 0) return [];
  const cut = farm
    .map((p) => ({ p, v: perceivedPotential(league, team.id, p).mean }))
    .sort((a, b) => a.v - b.v)
    .slice(0, over)
    .map(({ p }) => p);
  for (const p of cut) {
    if (perceivedPotential(league, team.id, p).mean < CONFIG.replacement.value) retirePlayer(league, p);
    else releasePlayer(league, p);
  }
  return cut;
}

/** Cut inefficient veteran contracts until the team can afford a full roster. */
export function aiCapCleanup(league: League, team: Team): Player[] {
  const roster = teamPlayers(league, team.id);
  const R = CONFIG.aiRoster;
  const reserve = Math.max(0, rulesOf(league).rosterMax - roster.length) * minSalary(league, 0) + indexed(league, R.cleanupReserve);
  const cut: Player[] = [];
  if (capSpace(league, team) >= reserve) return cut;
  const counts = new Map<Pos, number>();
  for (const p of roster) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  const cands = roster
    .filter((p) => p.contract && !p.contract.rookie)
    .map((p) => {
      const hit = capHit(p.contract);
      const dead = p.contract!.proration * p.contract!.yearsLeft;
      const v = perceivedOverall(league, team.id, p).mean;
      return { p, savings: hit - dead, eff: (v - CONFIG.replacement.value) / Math.max(1, hit / indexed(league, 1000)) };
    })
    .filter((x) => x.savings > indexed(league, R.cleanupMinSavings))
    .sort((a, b) => a.eff - b.eff);
  for (const { p } of cands) {
    if (capSpace(league, team) >= reserve) break;
    const c = counts.get(p.pos) ?? 0;
    if (c <= sportOf(league).starters[p.pos]) continue;
    counts.set(p.pos, c - 1);
    releasePlayer(league, p);
    cut.push(p);
  }
  fixDepth(league, team);
  return cut;
}
