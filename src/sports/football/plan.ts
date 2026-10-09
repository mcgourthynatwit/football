// Football game plans: the default, and the AI coordinators' plan built from their personnel and schemes.
import { FB } from './balance';
import { perceivedOverall } from '../../engine/perception';
import { staffOf, teamSchemes } from '../../engine/staff/staff';
import type { League, PlayerId, Pos, Team } from '../../engine/types';
import { fbStaffer, type GamePlan } from './types';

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
    featured: [],
  };
}

/** Focal points who left the roster come off the plan. */
export function keepOnly(plan: GamePlan, roster: ReadonlySet<PlayerId>): void {
  plan.featured = plan.featured.filter((id) => roster.has(id));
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
  const hc = staffOf(league, team.id, 'hc');
  plan.fourthDown = (hc && fbStaffer(hc).fourth) ?? (h < 20 ? 'aggressive' : h > 85 ? 'conservative' : 'normal');
  plan.aggressiveness = 0.35 + (h % 30) / 100;
  applySchemeTilt(league, team, plan);
  return plan;
}

/** The coordinators' schemes lean the plan (pass rate, concepts, run direction, blitz and man rates) within the usual bounds. */
function applySchemeTilt(league: League, team: Team, plan: GamePlan) {
  const schemes = teamSchemes(league, team.id);
  const off = FB.staff.offPlan[schemes.off?.id ?? ''];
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
  const def = FB.staff.defPlan[schemes.def?.id ?? ''];
  if (def) {
    plan.blitzRate = Math.min(0.45, Math.max(0.12, plan.blitzRate + def.blitz));
    plan.manRate = Math.min(0.8, Math.max(0.15, plan.manRate + def.man));
  }
}
