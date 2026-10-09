// Who is on which roster, and the only code that moves a player off one (release, trade). All money is integer $K.
import { capModel } from './cap';
import { registerCache } from './core/cache';
import type { League, Player, Team } from './types';
import { rulesOf } from './sport';
import type { PlayerId, TeamId } from './ids';

// Active rosters by team, built from one scan of the players (ascending id, the order a scan gives) and dropped
// whenever a player changes team or status (`rosterChanged`) or the league changes outside the engine
// (`invalidateCaches`, which every store action and `advance` call). Before this, every lookup scanned every player
let rosterIndex = new WeakMap<League, Map<number, Player[]>>();
registerCache('rosters', () => (rosterIndex = new WeakMap()));

/** Call after changing any player's `teamId` or `status`, or adding or removing players. */
export function rosterChanged(league: League): void {
  rosterIndex.delete(league);
}

let checkRosters = false;
/** Debug: verify every lookup against a full scan, so a mutation that skipped `rosterChanged` fails loudly. */
export function setRosterCheck(on: boolean): void {
  checkRosters = on;
}

function scanRoster(league: League, teamId: TeamId): Player[] {
  const out: Player[] = [];
  for (const id in league.players) {
    const p = league.players[id]!;
    if (p.teamId === teamId && p.status === 'active') out.push(p);
  }
  return out;
}

export function teamPlayers(league: League, teamId: TeamId): Player[] {
  let byTeam = rosterIndex.get(league);
  if (!byTeam) {
    byTeam = new Map();
    for (const id in league.players) {
      const p = league.players[id]!;
      if (p.teamId !== null && p.status === 'active') (byTeam.get(p.teamId) ?? byTeam.set(p.teamId, []).get(p.teamId)!).push(p);
    }
    rosterIndex.set(league, byTeam);
  }
  const out = byTeam.get(teamId)?.slice() ?? []; // a copy: callers sort in place
  if (checkRosters) {
    const scan = scanRoster(league, teamId);
    if (scan.length !== out.length || scan.some((p, i) => p !== out[i])) throw new Error(`stale roster index for team ${teamId}: a mutation skipped rosterChanged()`);
  }
  return out;
}

/** Release a player: the cap model says what stays on this league year's books. */
export function releasePlayer(league: League, p: Player): number {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  const dead = capModel(league).deadOnRelease(p.contract);
  if (team) team.deadCap += dead;
  p.teamId = null;
  p.status = 'fa';
  p.contract = null;
  p.yearsWithTeam = 0;
  p.onBlock = false;
  rosterChanged(league);
  if (team) removeFromDepth(team, p.id);
  return dead;
}

/** Trade: the cap model splits the deal between what the sending club keeps and what the new one takes on. */
export function transferPlayer(league: League, p: Player, toTeam: TeamId): void {
  const from = p.teamId === null ? null : league.teams[p.teamId];
  if (from && p.contract) {
    const { dead, contract } = capModel(league).onTrade(p.contract);
    from.deadCap += dead;
    p.contract = contract;
  }
  if (from) removeFromDepth(from, p.id);
  p.teamId = toTeam;
  rosterChanged(league);
  p.yearsWithTeam = 0;
  p.onBlock = false;
  const to = league.teams[toTeam]!;
  to.depth[p.pos].push(p.id);
}

export function removeFromDepth(team: Team, pid: PlayerId): void {
  for (const pos in team.depth) {
    const arr = team.depth[pos as keyof typeof team.depth];
    const i = arr.indexOf(pid);
    if (i >= 0) arr.splice(i, 1);
  }
}

/** Players out `irWeeks`+ are on IR and don't count against the in-season roster limit. */
export function onIr(league: League, p: Player): boolean {
  return (p.injury?.weeks ?? 0) >= rulesOf(league).irWeeks;
}

export function activeRosterCount(league: League, teamId: TeamId): number {
  return teamPlayers(league, teamId).filter((p) => !onIr(league, p)).length;
}
