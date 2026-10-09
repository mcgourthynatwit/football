// Baseball game plans: the manager's tendencies and the batting order an AI manager writes from his own read of
// his hitters (perceived ratings, never the truth). The game-day builder (match/build.ts) fixes the order for
// injuries and platoons.
import { perceivedAttr } from '../../engine/perception';
import { staffOf } from '../../engine/staff/staff';
import type { League, PlayerId, Team } from '../../engine/types';
import { BB } from './balance';
import { battingOrder } from './match/build';
import type { GamePlan } from './types';
import type { BaseballAttr, BaseballPos } from './keys';
import { HITTERS } from './ratings';

export function defaultPlan(): GamePlan {
  return { order: [], steal: 0.5, hook: BB.sim.hook, bullpen: 'normal' };
}

export function aiPlan(l: League, team: Team): GamePlan {
  const plan = defaultPlan();
  const read = (id: PlayerId, a: BaseballAttr) => perceivedAttr(l, team.id, l.players[id]!, a).mean;
  const nine: { id: PlayerId; con: number; pow: number; eye: number; avk: number; spd: number }[] = [];
  const used = new Set<number>();
  for (const pos of HITTERS as readonly BaseballPos[]) {
    const id = team.depth[pos].find((x) => !used.has(x) && l.players[x]?.teamId === team.id);
    if (id === undefined) continue;
    used.add(id);
    nine.push({ id, con: read(id, 'con'), pow: read(id, 'pow'), eye: read(id, 'eye'), avk: read(id, 'avk'), spd: read(id, 'spd') });
  }
  plan.order = battingOrder(nine).map((b) => b.id);
  // A manager who knows his speed runs more; one who trusts his pen goes to it sooner.
  const mgr = staffOf(l, team.id, 'mgr');
  plan.steal = mgr ? BB.sim.stealPlan.base + (mgr.tactics / 100) * BB.sim.stealPlan.tactics : defaultPlan().steal;
  return plan;
}

export function keepOnly(plan: GamePlan, roster: ReadonlySet<PlayerId>): void {
  plan.order = plan.order.filter((id) => roster.has(id));
}
