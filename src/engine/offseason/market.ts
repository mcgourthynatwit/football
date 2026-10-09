// Contract asks, re-signing, and multi-day free agency with player preferences and AI bidding.
import { resignLean } from '../makeup';
import { CONFIG } from '../config/balance';
import { clamp, hashUniform, type Rng } from '../core/rng';
import { capHit, capSpace, makeContract, rosterChanged, teamPlayers } from '../contracts';
import { MEDIA, perceivedOverall, perceivedPotential } from '../perception';
import { marketValue, minSalary, posOverall } from '../ratings';
import type { FaOffer, League, Player, Pos, Team } from '../types';
import { computeStandings, pct } from '../season/standings';
import { fixDepth } from '../ai/depth';
import { faAppeal } from '../staff/staff';
import { careerDepthBonus, isCareerPlayer } from '../career/hooks';

export function askingAav(league: League, p: Player): number {
  const e = perceivedOverall(league, MEDIA, p).mean;
  const pot = p.age <= 25 ? perceivedPotential(league, MEDIA, p).mean : e;
  const eff = e + Math.max(0, pot - e) * 0.25;
  let v = marketValue(eff, p.pos, p.age, p.experience);
  if (p.morale < 40) v *= 1.1;
  return Math.max(minSalary(p.experience), Math.round(v / 5) * 5);
}

export function askingYears(p: Player): number {
  if (p.age <= 26) return 4;
  if (p.age <= 29) return 3;
  if (p.age <= 31) return 2;
  return 1;
}

/** Will an expiring player negotiate an extension rather than test the market? */
export function willingToResign(league: League, p: Player): boolean {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  const lastWinPct = team?.history.at(-1) ? teamWinPct(league, team.id) : 0.5;
  const score = p.morale / 100 + lastWinPct * 0.3 + p.prefs.role * 0.2 - p.prefs.money * 0.25 + (p.traits.character - 50) / 300 + resignLean(p);
  return score + hashUniform(league.seed, 'resign', p.id, league.season) * 0.3 > 0.55;
}

export function teamWinPct(league: League, teamId: number): number {
  const h = league.teams[teamId]!.history.at(-1);
  if (h && h.season >= league.season - 1) return pct(h.w, h.l, h.t);
  const st = computeStandings(league)[teamId]!;
  return st.w + st.l + st.t > 0 ? pct(st.w, st.l, st.t) : 0.5;
}

export function signPlayer(league: League, p: Player, teamId: number, aav: number, years: number, opts: { tag?: boolean } = {}) {
  p.teamId = teamId;
  p.status = 'active';
  rosterChanged(league);
  p.contract = makeContract(aav, years, league.season, { bonusShare: opts.tag ? 0 : undefined });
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
  const slots = CONFIG.starters[p.pos];
  const better = others.filter((o) => o > mine).length;
  return better < slots ? 1 : better < slots + 1 ? 0.45 : 0.1;
}

export function offerUtility(league: League, p: Player, o: FaOffer): number {
  const ask = askingAav(league, p);
  const money = o.aav / ask + (o.years >= askingYears(p) ? 0.03 : -0.03) * (p.age >= 29 ? 1 : 0);
  const team = league.teams[o.teamId]!;
  const win = teamWinPct(league, o.teamId);
  const role = roleScore(league, team, p);
  const loyalty = p.teamId === null && p.draft?.teamId === o.teamId ? 0.03 : 0;
  const staff = league.staff ? faAppeal(league, p, o.teamId) : 0;
  return p.prefs.money * money + p.prefs.winning * (0.7 + 0.6 * win) + p.prefs.role * (0.7 + 0.6 * role) + loyalty + staff;
}

export function reservation(day: number): number {
  const F = CONFIG.fa;
  const t = clamp((day - 1) / (F.days - 1), 0, 1);
  return F.reservationStart + (F.reservationEnd - F.reservationStart) * t;
}

function positionNeed(league: League, team: Team, pos: Pos): number {
  const players = teamPlayers(league, team.id).filter((p) => p.pos === pos);
  const want = CONFIG.rosterTemplate[pos];
  const countNeed = Math.max(0, want - players.length);
  const starterQuality = players
    .map((p) => perceivedOverall(league, team.id, p).mean)
    .sort((a, b) => b - a)
    .slice(0, CONFIG.starters[pos]);
  const weakest = starterQuality.length < CONFIG.starters[pos] ? 45 : starterQuality[starterQuality.length - 1]!;
  return countNeed * 3 + Math.max(0, 74 - weakest) / 3;
}

/** AI teams post offers to free agents they value and can afford. */
export function aiMakeOffers(league: League, rng: Rng, maxPerTeam = 3) {
  const fas = Object.values(league.players).filter((p) => p.status === 'fa');
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    let budget = capSpace(league, team) - 6000 - league.faOffers.filter((o) => o.teamId === team.id).reduce((s, o) => s + o.aav, 0);
    if (budget <= 1000) continue;
    const rosterN = teamPlayers(league, team.id).length;
    const needs = new Map<Pos, number>();
    const needOf = (pos: Pos) => {
      let v = needs.get(pos);
      if (v === undefined) {
        v = positionNeed(league, team, pos);
        needs.set(pos, v);
      }
      return v;
    };
    // Keep room to fill the roster with minimum contracts.
    budget -= Math.max(0, CONFIG.league.rosterMax - rosterN) * CONFIG.league.minSalary;
    if (budget <= 1000) continue;
    const scored = fas
      .filter((p) => !league.faOffers.some((o) => o.playerId === p.id && o.teamId === team.id))
      .map((p) => {
        const e = perceivedOverall(league, team.id, p).mean;
        const need = needOf(p.pos);
        return { p, score: e + need * 1.5 - Math.max(0, p.age - 30) * 1.5 + rng.normal(0, 2) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);
    let made = 0;
    for (const { p } of scored) {
      if (made >= maxPerTeam || rosterN + made >= CONFIG.league.offseasonRosterMax) break;
      const need = needOf(p.pos);
      if (need < 1 && rng.chance(0.7)) continue;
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
    if (isCareerPlayer(league, p)) continue; // the user picks among his own offers (§13.2)
    const valid = offers.filter((o) => capSpace(league, league.teams[o.teamId]!) >= o.aav);
    if (!valid.length) continue;
    const ranked = valid.map((o) => ({ o, u: offerUtility(league, p, o) })).sort((a, b) => b.u - a.u);
    const best = ranked[0]!;
    if (best.u < res && ranked.length < 2) continue;
    if (best.u < res - 0.08) continue;
    signPlayer(league, p, best.o.teamId, best.o.aav, best.o.years);
    const t = league.teams[best.o.teamId]!;
    out.push(`${p.pos} ${p.first} ${p.last} signs with ${t.city} ${t.name}: ${best.o.years} yr / $${(best.o.aav / 1000).toFixed(1)}M per year`);
    if (best.o.teamId === league.userTeamId) league.news.unshift({ season: league.season, week: 0, kind: 'transaction', icon: 'sign', text: `Signed ${p.pos} ${p.first} ${p.last} (${best.o.years} yr, $${(best.o.aav / 1000).toFixed(1)}M/yr).` });
    else if (offers.some((o) => o.teamId === league.userTeamId))
      league.news.unshift({ season: league.season, week: 0, kind: 'transaction', icon: 'heart-crack', text: `${p.first} ${p.last} chose the ${t.name} over your offer.` });
  }
  league.faOffers = league.faOffers.filter((o) => league.players[o.playerId]?.status === 'fa');
  return out;
}

/** Fill thin rosters with minimum-salary free agents. */
export function aiFillRoster(league: League, team: Team, target: number) {
  const fas = Object.values(league.players)
    .filter((p) => p.status === 'fa')
    .sort((a, b) => posOverall(b.ratings, b.pos) - posOverall(a.ratings, a.pos));
  let n = teamPlayers(league, team.id).length;
  const counts = new Map<Pos, number>();
  for (const p of teamPlayers(league, team.id)) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  // First fill template holes, then anyone.
  for (const pass of [0, 1]) {
    for (const p of fas) {
      if (n >= target) break;
      if (p.status !== 'fa') continue;
      if (pass === 0 && (counts.get(p.pos) ?? 0) >= CONFIG.rosterTemplate[p.pos]) continue;
      if (pass === 1 && (p.pos === 'K' || p.pos === 'P') && (counts.get(p.pos) ?? 0) >= 1) continue;
      const aav = minSalary(p.experience);
      if (capSpace(league, team) < aav) break;
      signPlayer(league, p, team.id, aav, 1);
      counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
      n++;
    }
  }
  fixDepth(league, team);
}

/** Cut to the roster max, dropping the lowest-value players with the least dead money. */
export function aiTrimRoster(league: League, team: Team, max: number): Player[] {
  const cut: Player[] = [];
  const roster = teamPlayers(league, team.id);
  if (roster.length <= max) return cut;
  const counts = new Map<Pos, number>();
  for (const p of roster) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  const scored = roster
    .map((p) => {
      const e = perceivedOverall(league, team.id, p).mean;
      const pot = p.age <= 24 ? perceivedPotential(league, team.id, p).mean : e;
      const dead = p.contract ? p.contract.proration * p.contract.yearsLeft : 0;
      return { p, v: e * 0.7 + pot * 0.3 + dead / 1500 + careerDepthBonus(league, p) - (p.injury && p.injury.weeks > 12 ? 5 : 0) };
    })
    .sort((a, b) => a.v - b.v);
  let n = roster.length;
  for (const { p } of scored) {
    if (n <= max) break;
    const c = counts.get(p.pos) ?? 0;
    const minKeep = Math.max(1, CONFIG.starters[p.pos] + (p.pos === 'K' || p.pos === 'P' ? 0 : 1));
    if (c <= minKeep) continue;
    counts.set(p.pos, c - 1);
    const t = league.teams[p.teamId!]!;
    t.deadCap += p.contract ? p.contract.proration * p.contract.yearsLeft : 0;
    p.teamId = null;
    p.status = 'fa';
    rosterChanged(league);
    p.contract = null;
    p.yearsWithTeam = 0;
    cut.push(p);
    n--;
  }
  fixDepth(league, team);
  return cut;
}

/** Cut inefficient veteran contracts until the team can afford a full roster. */
export function aiCapCleanup(league: League, team: Team): Player[] {
  const roster = teamPlayers(league, team.id);
  const reserve = Math.max(0, CONFIG.league.rosterMax - roster.length) * CONFIG.league.minSalary + 3000;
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
      return { p, savings: hit - dead, eff: (v - 58) / Math.max(1, hit / 1000) };
    })
    .filter((x) => x.savings > 800)
    .sort((a, b) => a.eff - b.eff);
  for (const { p } of cands) {
    if (capSpace(league, team) >= reserve) break;
    const c = counts.get(p.pos) ?? 0;
    if (c <= CONFIG.starters[p.pos]) continue;
    counts.set(p.pos, c - 1);
    team.deadCap += p.contract!.proration * p.contract!.yearsLeft;
    p.teamId = null;
    p.status = 'fa';
    rosterChanged(league);
    p.contract = null;
    p.yearsWithTeam = 0;
    cut.push(p);
  }
  fixDepth(league, team);
  return cut;
}

export function cheapestHit(p: Player): number {
  return capHit(p.contract);
}
