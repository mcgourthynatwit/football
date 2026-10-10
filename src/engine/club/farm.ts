// The farm system (PLAN §16.6 R7, rules.farm): prospects a club controls off the active roster. The club never
// manages minor-league games: each prospect sits at the level his club's read places him, plays a share of a season
// (more if the club makes him a priority), and gets a stat line from the sport's statistical model. Development,
// prospect rankings and the ETA (the season his club expects him ready) all come from here.
import { CONFIG } from '../config/balance';
import { Rng } from '../core/rng';
import { peakAgeOf, perceivedDev } from '../makeup';
import { infoLevel, MEDIA, perceivedOverall, perceivedPotential } from '../perception';
import { askingAav, signPlayer } from '../offseason/market';
import { minSalary } from '../ratings';
import { callUp, canSendDown, farmPlayers, rosterLimit, rosterSize, sendDown, teamPlayers } from '../roster';
import { fixDepth } from '../ai/depth';
import { rulesOf, sportOf } from '../sport';
import type { League, Player, Team } from '../types';
import type { PlayerId, TeamId } from '../ids';

const F = CONFIG.farm;

/** The level index (into rules.farm.levels) a club's read places a prospect at. */
export function farmLevel(l: League, teamId: TeamId, p: Player): number {
  const farm = rulesOf(l).farm;
  if (!farm) return 0;
  const o = perceivedOverall(l, teamId, p).mean;
  let level = 0;
  farm.levels.forEach((lv, i) => {
    if (o >= farm.ready - lv.gap) level = i;
  });
  return level;
}

export const levelName = (l: League, level: number): string => rulesOf(l).farm?.levels[level]?.name ?? '';

/** Still a prospect: in a farm, or on an active roster without a full big-league season yet. */
export function isProspect(l: League, p: Player): boolean {
  if (!rulesOf(l).farm || p.teamId === null) return false;
  return p.status === 'farm' || (p.status === 'active' && p.experience <= F.prospectMaxExp && p.age <= F.prospectMaxAge);
}

/** How a viewer values a prospect: mostly ceiling, some present, younger worth more. */
export function prospectScore(l: League, viewer: TeamId, p: Player): number {
  const S = F.score;
  return S.pot * perceivedPotential(l, viewer, p).mean + S.now * perceivedOverall(l, viewer, p).mean + S.agePer * (S.ageCenter - p.age);
}

export interface ProspectRank {
  p: Player;
  rank: number;
  score: number;
}

/** The consensus top prospects (the public read), best first. */
export function topProspects(l: League, n: number = F.topProspects): ProspectRank[] {
  return Object.values(l.players)
    .filter((p) => isProspect(l, p))
    .map((p) => ({ p, score: prospectScore(l, MEDIA, p) }))
    .sort((a, b) => b.score - a.score || a.p.id - b.p.id)
    .slice(0, n)
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

export interface FarmRank {
  teamId: TeamId;
  rank: number;
  points: number;
  ranked: number; // prospects in the top list
  best: Player | null;
}

/** Farm systems ranked on the consensus read: the depth of value in each club's best prospects. */
export function farmRankings(l: League): FarmRank[] {
  const top = new Map(topProspects(l).map((r) => [r.p.id, r.rank]));
  const rows = l.teams.map((t) => {
    const mine = [...farmPlayers(l, t.id), ...teamPlayers(l, t.id)]
      .filter((p) => isProspect(l, p))
      .map((p) => ({ p, s: prospectScore(l, MEDIA, p) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, F.orgTop);
    const points = mine.reduce((sum, x) => sum + Math.max(0, x.s - F.orgFloor), 0);
    return { teamId: t.id, points, ranked: mine.filter((x) => top.has(x.p.id)).length, best: mine[0]?.p ?? null };
  });
  return rows.sort((a, b) => b.points - a.points || a.teamId - b.teamId).map((r, i) => ({ ...r, rank: i + 1 }));
}

/** When a viewer expects a prospect ready for the majors: seasons [earliest, latest], null if it doesn't project him
 * there, or 'ready' if he already is. Projects the viewer's read of him forward at the growth rate it reads. */
export function eta(l: League, viewer: TeamId, p: Player): [number, number] | 'ready' | null {
  const farm = rulesOf(l).farm;
  if (!farm) return null;
  let o = perceivedOverall(l, viewer, p).mean;
  if (o >= farm.ready) return 'ready';
  const pot = perceivedPotential(l, viewer, p).mean;
  const dev = perceivedDev(l, viewer, p);
  const peak = dev ? (dev.peakAge[0] + dev.peakAge[1]) / 2 : sportOf(l).peakAge[p.pos];
  const rate = (CONFIG.dev.growthRate + CONFIG.dev.playingTimeBonus) * (dev ? F.etaGrowth[dev.growth] : 1);
  for (let y = 1; y <= F.etaMaxYears && p.age + y - 1 < peak; y++) {
    o += (pot - o) * rate;
    if (o >= farm.ready) {
      const unsure = !dev || infoLevel(l, viewer, p) < F.etaSureInfo;
      return [l.season + y, l.season + y + (unsure ? 1 : 0)];
    }
  }
  return null;
}

/** Mark (or unmark) a prospect to play every day. Returns why it can't, or null. */
export function setFarmPriority(l: League, team: Team, pid: PlayerId, on: boolean): string | null {
  const farm = rulesOf(l).farm;
  if (!farm) return 'This league has no farm system.';
  team.farmPriority = team.farmPriority.filter((id) => id !== pid && l.players[id]?.status === 'farm' && l.players[id]?.teamId === team.id);
  if (!on) return null;
  if (team.farmPriority.length >= farm.priorityMax) return `You can prioritize ${farm.priorityMax} prospects at a time.`;
  team.farmPriority.push(pid);
  return null;
}

/** An AI club makes its best prospects (by its own read) the everyday players. */
function aiPriorities(l: League, team: Team): PlayerId[] {
  const farm = rulesOf(l).farm!;
  return farmPlayers(l, team.id)
    .map((p) => ({ id: p.id, s: prospectScore(l, team.id, p) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, farm.priorityMax)
    .map((x) => x.id);
}

/** Season's end: every farm player's minor-league season at the level his club placed him (before development). */
export function applyFarmSeason(l: League): void {
  const farm = rulesOf(l).farm;
  const sport = sportOf(l);
  if (!farm || !sport.farmSeason) return;
  const rng = new Rng(l.seed).fork('farm', l.season);
  for (const t of l.teams) {
    const priority = new Set(t.id === l.userTeamId ? t.farmPriority : aiPriorities(l, t));
    for (const p of farmPlayers(l, t.id)) {
      const level = farmLevel(l, t.id, p);
      const share = priority.has(p.id) ? farm.share.priority : farm.share.normal;
      p.minors[l.season] = { level, line: sport.farmSeason(l, p, level, share, rng.fork(p.id)) as Player['minors'][number]['line'] };
    }
  }
}

/** A young player on the active roster well short of ready, before his peak: his development pays for it. */
export function rushedBy(l: League, p: Player, overall: number): number {
  const farm = rulesOf(l).farm;
  if (!farm || p.status !== 'active' || p.age >= peakAgeOf(sportOf(l), p)) return 0;
  return Math.max(0, farm.ready - farm.rushGap - overall);
}

/** The user calls a prospect up. Returns why he can't, or null. */
export function applyCallUp(l: League, p: Player): string | null {
  if (p.status !== 'farm' || p.teamId === null) return "He isn't in a farm system.";
  if (rosterSize(l, p.teamId) >= rosterLimit(l)) return `The active roster is full (${rosterLimit(l)}). Send someone down or release a player first.`;
  callUp(l, p);
  fixDepth(l, l.teams[p.teamId]!);
  return null;
}

/** The user options a player to the farm. Returns why he can't, or null. */
export function applySendDown(l: League, p: Player): string | null {
  const farm = rulesOf(l).farm;
  if (!farm || p.teamId === null) return 'This league has no farm system.';
  if (p.age > farm.optionAge) return `He's past option age (${farm.optionAge}): he can't be sent down, only released or traded.`;
  if (!canSendDown(l, p)) return `The farm is full (${farm.max}). Release a prospect first.`;
  sendDown(l, p);
  fixDepth(l, l.teams[p.teamId]!);
  return null;
}

/** Why a free agent won't sign a minor-league deal with the club now, or null if he will: the club has a farm with
 * room, its read has him short of ready, and he isn't asking much more than the minimum. */
export function minorDealProblem(l: League, teamId: TeamId, p: Player): string | null {
  const farm = rulesOf(l).farm;
  if (!farm) return 'This league has no farm system.';
  if (p.status !== 'fa') return "He isn't a free agent.";
  if (farmPlayers(l, teamId).length >= farm.max) return `The farm is full (${farm.max}).`;
  if (perceivedOverall(l, teamId, p).mean >= farm.ready) return 'He reads as big-league ready; he wants a big-league deal.';
  if (askingAav(l, p) > minSalary(l, p.experience) * F.minorDealAsk) return 'He wants a big-league deal.';
  return null;
}

/** Sign a free agent to a minor-league deal: the minimum, into the farm (no roster spot, no payroll). */
export function applyMinorDeal(l: League, teamId: TeamId, p: Player): string | null {
  const why = minorDealProblem(l, teamId, p);
  if (why) return why;
  signPlayer(l, p, teamId, minSalary(l, p.experience), rulesOf(l).rookieYears);
  sendDown(l, p);
  return null;
}

/** An AI club fills open farm spots with the free agents its read likes best. */
export function aiFillFarm(l: League, team: Team): void {
  const farm = rulesOf(l).farm;
  if (!farm) return;
  const room = farm.max - farmPlayers(l, team.id).length;
  if (room <= 0) return;
  Object.values(l.players)
    .filter((p) => p.status === 'fa' && p.age <= F.prospectMaxAge)
    .map((p) => ({ p, pot: perceivedPotential(l, team.id, p).mean }))
    .filter((x) => x.pot >= F.minorDealMinPot)
    .sort((a, b) => b.pot - a.pot || a.p.id - b.p.id)
    .filter((x) => !minorDealProblem(l, team.id, x.p))
    .slice(0, room)
    .forEach((x) => applyMinorDeal(l, team.id, x.p));
}
