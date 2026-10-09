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
let farmIndex = new WeakMap<League, Map<number, Player[]>>();
registerCache('rosters', () => {
  rosterIndex = new WeakMap();
  farmIndex = new WeakMap();
});

/** Call after changing any player's `teamId` or `status`, or adding or removing players. */
export function rosterChanged(league: League): void {
  rosterIndex.delete(league);
  farmIndex.delete(league);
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

/** A club's farm system: players it controls off the active roster (sports with `rules.farm`). */
export function farmPlayers(league: League, teamId: TeamId): Player[] {
  let byTeam = farmIndex.get(league);
  if (!byTeam) {
    byTeam = new Map();
    for (const id in league.players) {
      const p = league.players[id]!;
      if (p.teamId !== null && p.status === 'farm') (byTeam.get(p.teamId) ?? byTeam.set(p.teamId, []).get(p.teamId)!).push(p);
    }
    farmIndex.set(league, byTeam);
  }
  return byTeam.get(teamId)?.slice() ?? [];
}

/** Can his club option him to the farm? Young enough, and the farm has room. */
export function canSendDown(league: League, p: Player): boolean {
  const farm = rulesOf(league).farm;
  return !!farm && p.status === 'active' && p.teamId !== null && p.age <= farm.optionAge && farmPlayers(league, p.teamId).length < farm.max;
}

/** Option a player to the farm: off the active roster and its payroll, still under his club's control. */
export function sendDown(league: League, p: Player): void {
  const team = league.teams[p.teamId!]!;
  p.status = 'farm';
  rosterChanged(league);
  removeFromDepth(team, p.id);
  delete team.block[p.id];
}

/** Call a farm player up to the active roster. */
export function callUp(league: League, p: Player): void {
  const team = league.teams[p.teamId!]!;
  p.status = 'active';
  rosterChanged(league);
  if (!team.depth[p.pos].includes(p.id)) team.depth[p.pos].push(p.id);
}

/** Release a player (a cut, or a deal that ran out): the cap model says what stays on this league year's books. */
export function releasePlayer(league: League, p: Player): number {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  const dead = capModel(league).deadOnRelease(p.contract);
  if (team) team.deadCap += dead;
  leaveTeam(league, p);
  p.status = 'fa';
  p.contract = null;
  return dead;
}

/** Retirement: off the roster with no money owed. */
export function retirePlayer(league: League, p: Player): void {
  leaveTeam(league, p);
  p.status = 'retired';
  p.contract = null;
  p.injury = null;
  p.retiredSeason = league.season;
}

function leaveTeam(league: League, p: Player): void {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  p.teamId = null;
  p.yearsWithTeam = 0;
  rosterChanged(league);
  if (team) {
    removeFromDepth(team, p.id);
    delete team.block[p.id];
  }
}

/** Trade: the cap model splits the deal between what the sending club keeps and what the new one takes on. */
export function transferPlayer(league: League, p: Player, toTeam: TeamId): void {
  const from = p.teamId === null ? null : league.teams[p.teamId];
  if (from && p.contract) {
    const { dead, contract } = capModel(league).onTrade(p.contract);
    from.deadCap += dead;
    p.contract = contract;
  }
  if (from) {
    removeFromDepth(from, p.id);
    delete from.block[p.id];
  }
  p.teamId = toTeam;
  rosterChanged(league);
  p.yearsWithTeam = 0;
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

/** Why his club is shopping him ('' when the user listed him), or undefined when he isn't on its trade block. */
export function blockReason(league: League, p: Player): string | undefined {
  return p.status === 'active' && p.teamId !== null ? league.teams[p.teamId]!.block[p.id] : undefined;
}

export const onBlock = (league: League, p: Player): boolean => blockReason(league, p) !== undefined;

/** Put a player on his club's trade block (`reason` null takes him off). */
export function setBlock(league: League, p: Player, reason: string | null): void {
  if (p.teamId === null) return;
  const block = league.teams[p.teamId]!.block;
  if (reason === null) delete block[p.id];
  else block[p.id] = reason;
}

/** Players out `irWeeks`+ are on IR and don't count against the in-season roster limit. */
export function onIr(league: League, p: Player): boolean {
  return (p.injury?.weeks ?? 0) >= rulesOf(league).irWeeks;
}

/** The regular season or the postseason: when in-season roster rules apply. */
export const inSeason = (league: League) => league.phase === 'regular' || league.phase === 'playoffs';

/** The count the roster limit applies to: active players in season (IR excluded), everyone in the offseason. */
export function rosterSize(league: League, teamId: TeamId): number {
  const r = teamPlayers(league, teamId);
  return inSeason(league) ? r.filter((p) => !onIr(league, p)).length : r.length;
}

/** The active roster limit now: the regular-season one in season, the offseason one otherwise. */
export function rosterLimit(league: League): number {
  const L = rulesOf(league);
  return inSeason(league) ? L.rosterMax : L.offseasonRosterMax;
}

export function activeRosterCount(league: League, teamId: TeamId): number {
  return teamPlayers(league, teamId).filter((p) => !onIr(league, p)).length;
}
