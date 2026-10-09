import { careerDepthBonus } from '../career/hooks';
import { CONFIG } from '../config/balance';
import { teamPlayers } from '../contracts';
import { perceivedOverall } from '../perception';
import { posOverall } from '../ratings';
import { staffOf, teamSchemes } from '../staff/staff';
import { POSITIONS, type GamePlan, type League, type Player, type Pos, type Team } from '../types';

export function defaultPlan(): GamePlan {
  return {
    passRate: 0.56,
    aggressiveness: 0.5,
    tempo: 'normal',
    fourthDown: 'normal',
    blitzRate: 0.28,
    manRate: 0.45,
    focus: 'none',
    concepts: { quick: 1.2, medium: 1.2, deep: 0.55, screen: 0.35, playAction: 0.6 },
    runMix: { inside: 1, outside: 1 },
  };
}

export function emptyDepth(): Record<Pos, number[]> {
  const d = {} as Record<Pos, number[]>;
  for (const p of POSITIONS) d[p] = [];
  return d;
}

/** Rebuild a team's depth chart from its own perception of its players. */
export function autoDepth(league: League, team: Team): void {
  const roster = teamPlayers(league, team.id);
  const d = emptyDepth();
  for (const p of roster) d[p.pos].push(p.id);
  for (const pos of POSITIONS) {
    d[pos].sort((a, b) => depthScore(league, team.id, league.players[b]!) - depthScore(league, team.id, league.players[a]!));
  }
  team.depth = d;
}

function depthScore(league: League, teamId: number, p: Player): number {
  return perceivedOverall(league, teamId, p).mean + careerDepthBonus(league, p) - (p.injury && p.injury.weeks > 0 ? 100 : 0);
}

/** Drop departed players and append new arrivals, keeping the user's ordering. */
export function fixDepth(league: League, team: Team): void {
  const roster = teamPlayers(league, team.id);
  const ids = new Set(roster.map((p) => p.id));
  for (const pos of POSITIONS) team.depth[pos] = (team.depth[pos] ?? []).filter((id) => ids.has(id) && league.players[id]!.pos === pos);
  for (const p of roster) {
    if (!team.depth[p.pos].includes(p.id)) team.depth[p.pos].push(p.id);
  }
  if (team.plan.featured) team.plan.featured = team.plan.featured.filter((id) => ids.has(id));
}

/** AI coordinators tailor the plan to their personnel. */
export function aiPlan(league: League, team: Team): GamePlan {
  const plan = defaultPlan();
  const best = (pos: Pos, n: number) => {
    const ids = team.depth[pos].slice(0, n);
    if (!ids.length) return 55;
    return ids.reduce((s, id) => s + perceivedOverall(league, team.id, league.players[id]!).mean, 0) / ids.length;
  };
  const passGame = best('QB', 1) * 0.6 + best('WR', 3) * 0.4;
  const runGame = best('RB', 1) * 0.5 + best('IOL', 3) * 0.25 + best('OT', 2) * 0.25;
  plan.passRate = Math.min(0.66, Math.max(0.46, 0.56 + (passGame - runGame) * 0.008));
  const cover = best('CB', 3) * 0.6 + best('S', 2) * 0.4;
  const rush = best('EDGE', 2) * 0.6 + best('DT', 2) * 0.4;
  plan.blitzRate = Math.min(0.42, Math.max(0.16, 0.28 + (cover - rush) * 0.006));
  plan.manRate = Math.min(0.7, Math.max(0.25, 0.45 + (best('CB', 2) - 72) * 0.012));
  const qb = team.depth.QB[0] !== undefined ? league.players[team.depth.QB[0]] : undefined;
  if (qb) plan.concepts.deep = Math.max(0.3, 0.55 + (qb.ratings.dac - 72) * 0.01);
  const h = (team.id * 7919) % 100;
  plan.fourthDown = staffOf(league, team.id, 'hc')?.fourth ?? (h < 20 ? 'aggressive' : h > 85 ? 'conservative' : 'normal');
  plan.aggressiveness = 0.35 + (h % 30) / 100;
  applySchemeTilt(league, team, plan);
  return plan;
}

/** The coordinators' schemes lean the plan (pass rate, concepts, run direction, blitz and man rates) within the usual bounds. */
function applySchemeTilt(league: League, team: Team, plan: GamePlan) {
  const schemes = teamSchemes(league, team.id);
  const off = CONFIG.staff.offPlan[schemes.off?.id ?? ''];
  if (off) {
    plan.passRate = Math.min(0.68, Math.max(0.42, plan.passRate + off.passRate));
    const c = plan.concepts;
    c.quick *= off.quick;
    c.medium *= off.medium;
    c.deep *= off.deep;
    c.screen *= off.screen;
    c.playAction *= off.playAction;
    plan.runMix = { inside: plan.runMix.inside * off.inside, outside: plan.runMix.outside * off.outside };
  }
  const def = CONFIG.staff.defPlan[schemes.def?.id ?? ''];
  if (def) {
    plan.blitzRate = Math.min(0.45, Math.max(0.12, plan.blitzRate + def.blitz));
    plan.manRate = Math.min(0.8, Math.max(0.15, plan.manRate + def.man));
  }
}

const REPLACEMENT_OVR = 48;

export function starters(team: Team, pos: Pos): number[] {
  return team.depth[pos].slice(0, CONFIG.starters[pos]);
}

/** Truth-based team strength (used by the calibration harness and owner expectations). */
export function trueStrength(league: League, team: Team): number {
  const W: Record<Pos, number> = { QB: 4, RB: 0.8, WR: 1, TE: 0.8, OT: 1, IOL: 0.8, EDGE: 1.1, DT: 0.9, LB: 0.7, CB: 1, S: 0.7, K: 0.3, P: 0.2 };
  let s = 0;
  let t = 0;
  for (const pos of POSITIONS) {
    const ids = starters(team, pos);
    for (const id of ids) {
      const p = league.players[id]!;
      s += posOverall(p.ratings, pos) * W[pos];
      t += W[pos];
    }
    // An empty starting slot plays like a street free agent.
    const missing = CONFIG.starters[pos] - ids.length;
    s += missing * REPLACEMENT_OVR * W[pos];
    t += missing * W[pos];
  }
  return t ? s / t : 50;
}

export function perceivedStrength(league: League, team: Team, viewer: number): number {
  const W: Record<Pos, number> = { QB: 4, RB: 0.8, WR: 1, TE: 0.8, OT: 1, IOL: 0.8, EDGE: 1.1, DT: 0.9, LB: 0.7, CB: 1, S: 0.7, K: 0.3, P: 0.2 };
  let s = 0;
  let t = 0;
  for (const pos of POSITIONS) {
    const ids = starters(team, pos);
    for (const id of ids) {
      const p = league.players[id]!;
      s += perceivedOverall(league, viewer, p).mean * W[pos];
      t += W[pos];
    }
    // An empty starting slot plays like a street free agent.
    const missing = CONFIG.starters[pos] - ids.length;
    s += missing * REPLACEMENT_OVR * W[pos];
    t += missing * W[pos];
  }
  return t ? s / t : 50;
}
