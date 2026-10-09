// Read-only summaries of what already happened: a finished season's table, a draft class, and how a
// roster was put together. Used by the franchise picker and the History page.
import type { League, Player, Team } from '../types';
import { teamPlayers } from '../roster';
import { capSpace, payroll } from '../cap';
import { rulesOf } from '../sport';
import type { TeamId } from '../ids';

export interface FinalRow {
  team: Team;
  w: number;
  l: number;
  t: number;
  pf?: number;
  pa?: number;
  seed?: number;
  result: string;
}

/** A finished season's final records, grouped [conf][div] and ordered best-first (the draft order breaks ties). */
export function finalStandings(l: League, season: number): FinalRow[][][] {
  const out: FinalRow[][][] = [
    [[], [], [], []],
    [[], [], [], []],
  ];
  for (const team of l.teams) {
    const h = team.history.find((x) => x.season === season);
    if (h) out[team.conf]![team.div]!.push({ team, ...h });
  }
  // lastStandings is only the most recent season's order; older seasons fall back to record alone.
  const order = l.history.at(-1)?.season === season ? (l.lastStandings ?? []) : [];
  const rank = (id: TeamId) => (order.includes(id) ? order.indexOf(id) : 99);
  const pct = (r: FinalRow) => (r.w + r.t / 2) / Math.max(1, r.w + r.l + r.t);
  for (const conf of out) for (const div of conf) div.sort((a, b) => pct(b) - pct(a) || rank(a.team.id) - rank(b.team.id));
  return out;
}

/** Players picked in `season`'s draft, in pick order. */
export function draftClass(l: League, season: number): Player[] {
  return Object.values(l.players)
    .filter((p) => p.draft?.season === season)
    .sort((a, b) => a.draft!.pick - b.draft!.pick);
}

export type AcquiredHow = 'draft' | 'undrafted' | 'fa' | 'resign' | 'trade' | 'original';

export interface Acquisition {
  how: AcquiredHow;
  season: number; // league year of the move
  label: string;
}

/** First season the league actually simulated; rosters before it were generated, not built. */
export function originSeason(l: League): number {
  return Math.min(l.season, ...l.history.map((h) => h.season));
}

/** How a rostered player came to his current team, as far as the transaction record shows. */
export function acquisition(l: League, p: Player): Acquisition {
  const c = p.contract;
  if (c && !c.rookie && c.signedSeason === l.season && p.yearsWithTeam > 0) return { how: 'resign', season: l.season, label: 'Re-signed' };
  const joined = l.season - p.yearsWithTeam;
  if (joined <= originSeason(l)) return { how: 'original', season: joined, label: `Since ${joined}` };
  if (p.draft && p.draft.teamId === p.teamId && p.draft.season === joined) return { how: 'draft', season: joined, label: `Drafted R${p.draft.round} #${p.draft.pick}` };
  if (c && c.signedSeason === joined) {
    if (!p.draft && p.experience === p.yearsWithTeam) return { how: 'undrafted', season: joined, label: 'Undrafted FA' };
    return { how: 'fa', season: joined, label: 'Free agent' };
  }
  return { how: 'trade', season: joined, label: 'Trade' };
}

export interface Departure {
  p: Player;
  to: string; // where he went: another team's abbreviation, "Retired" or "Unsigned"
}

/** Players who played for `teamId` last season and are no longer on the roster. */
export function departures(l: League, teamId: TeamId): Departure[] {
  const last = l.season - 1;
  const out: Departure[] = [];
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.teamId === teamId || p.stats[last]?.teamId !== teamId) continue;
    const to = p.status === 'retired' ? 'Retired' : p.teamId !== null ? l.teams[p.teamId]!.abbrev : 'Unsigned';
    out.push({ p, to });
  }
  return out;
}

export interface CapSummary {
  cap: number;
  payroll: number;
  dead: number;
  space: number;
  nextYearCommitted: number; // cap charges already on the books for next league year
  nextYearCap: number;
}

export function capSummary(l: League, team: Team): CapSummary {
  let next = 0;
  for (const p of teamPlayers(l, team.id)) {
    const c = p.contract;
    if (c && c.yearsLeft >= 2) next += c.salary + c.proration; // base cuts reset at the rollover
  }
  return {
    cap: l.cap,
    payroll: payroll(l, team.id),
    dead: team.deadCap,
    space: capSpace(l, team),
    nextYearCommitted: next,
    nextYearCap: Math.round(l.cap * (1 + rulesOf(l).capGrowth)),
  };
}
