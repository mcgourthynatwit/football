import { depthBonus } from '../modes/mode';
import { perceivedOverall } from '../perception';
import { posOverall } from '../ratings';
import { sportOf, type Sport } from '../sport';
import type { DepthChart, League, Player, Pos, Team } from '../types';
import { teamPlayers } from '../roster';
import type { TeamId } from '../ids';

export function emptyDepth(sport: Sport): DepthChart {
  const d = {} as DepthChart;
  for (const p of sport.positions) d[p] = [];
  return d;
}

/** Rebuild a team's depth chart from its own perception of its players. */
export function autoDepth(league: League, team: Team): void {
  const sp = sportOf(league);
  const roster = teamPlayers(league, team.id);
  const d = emptyDepth(sp);
  for (const p of roster) d[p.pos].push(p.id);
  for (const pos of sp.positions) {
    d[pos].sort((a, b) => depthScore(league, team.id, league.players[b]!) - depthScore(league, team.id, league.players[a]!));
  }
  team.depth = d;
}

function depthScore(league: League, teamId: TeamId, p: Player): number {
  return perceivedOverall(league, teamId, p).mean + depthBonus(league, p) - (p.injury && p.injury.weeks > 0 ? 100 : 0);
}

/** Drop departed players and append new arrivals, keeping the user's ordering. */
export function fixDepth(league: League, team: Team): void {
  const roster = teamPlayers(league, team.id);
  const ids = new Set(roster.map((p) => p.id));
  for (const pos of sportOf(league).positions) team.depth[pos] = (team.depth[pos] ?? []).filter((id) => ids.has(id) && league.players[id]!.pos === pos);
  for (const p of roster) {
    if (!team.depth[p.pos].includes(p.id)) team.depth[p.pos].push(p.id);
  }
  if (team.plan.featured) team.plan.featured = team.plan.featured.filter((id) => ids.has(id));
}

const REPLACEMENT_OVR = 48;

export function starters(sport: Sport, team: Team, pos: Pos): number[] {
  return team.depth[pos].slice(0, sport.starters[pos]);
}

/** Team strength: starters' ratings weighted by position (sport.strengthWeight); an empty slot plays like a street free agent. */
function teamStrength(league: League, team: Team, rate: (p: Player, pos: Pos) => number): number {
  const sp = sportOf(league);
  const W = sp.strengthWeight;
  let s = 0;
  let t = 0;
  for (const pos of sp.positions) {
    const ids = starters(sp, team, pos);
    for (const id of ids) {
      const p = league.players[id]!;
      s += rate(p, pos) * W[pos];
      t += W[pos];
    }
    const missing = sp.starters[pos] - ids.length;
    s += missing * REPLACEMENT_OVR * W[pos];
    t += missing * W[pos];
  }
  return t ? s / t : 50;
}

/** Truth-based team strength (used by the calibration harness and owner expectations). */
export function trueStrength(league: League, team: Team): number {
  const sp = sportOf(league);
  return teamStrength(league, team, (p, pos) => posOverall(sp, p.ratings, pos));
}

/** Team strength as `viewer` reads it (perceived overalls at each player's own position). */
export function perceivedStrength(league: League, team: Team, viewer: TeamId): number {
  return teamStrength(league, team, (p) => perceivedOverall(league, viewer, p).mean);
}
