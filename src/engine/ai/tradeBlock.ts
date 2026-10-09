// AI teams publish a trade block based on their situation: rebuilders shop veterans, contenders
// shop surplus depth, cap-strapped teams shop inefficient contracts, unhappy players ask out.
import { CONFIG } from '../config/balance';
import { hashUniform } from '../core/rng';
import { perceivedOverall } from '../perception';
import type { League, Player, Pos } from '../types';
import { indexed, isSpecialist, sportOf } from '../sport';
import { onBlock, teamPlayers } from '../roster';
import { capHit, capSpace } from '../cap';

const B = CONFIG.tradeBlock;

export function refreshTradeBlocks(l: League) {
  const sp = sportOf(l);
  for (const team of l.teams) {
    const roster = teamPlayers(l, team.id);
    if (team.id === l.userTeamId) {
      // The user's own listings stay; drop anyone who has since left (retired, expired).
      for (const id in team.block) if (!roster.some((p) => p.id === Number(id))) delete team.block[id];
      continue;
    }
    team.block = {};
    const est = new Map<number, number>(roster.map((p) => [p.id, perceivedOverall(l, team.id, p).mean]));
    const byPos = new Map<Pos, Player[]>();
    for (const p of roster) byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), p]);
    for (const arr of byPos.values()) arr.sort((a, b) => est.get(b.id)! - est.get(a.id)!);
    const isStarter = (p: Player) => byPos.get(p.pos)!.indexOf(p) < sp.starters[p.pos];
    const space = capSpace(l, team);
    const cands: { p: Player; score: number; reason: string }[] = [];
    for (const p of roster) {
      const e = est.get(p.id)!;
      const hit = capHit(p.contract);
      const jitter = hashUniform(l.seed, 'block', l.season, l.week, p.id) * B.jitter;
      if (p.morale < CONFIG.morale.thresholds.wantsOut) cands.push({ p, score: B.requestScore + jitter, reason: 'Requested a trade' });
      if (team.mode === 'rebuild' && p.age >= B.rebuildVetAge && e >= B.rebuildVetOvr)
        cands.push({ p, score: e - B.scoreBase + (p.age - B.rebuildVetAge) * B.rebuildVetPerYear + jitter, reason: 'Veteran on a rebuilding team' });
      if (team.mode !== 'rebuild' && !isStarter(p) && e >= B.surplusOvr && byPos.get(p.pos)!.length > sp.rosterTemplate[p.pos] - 1)
        cands.push({ p, score: e - B.scoreBase + jitter, reason: 'Surplus depth' });
      if (space < indexed(l, B.capSpace) && hit >= indexed(l, B.capHit) && (e - CONFIG.replacement.value) / (hit / indexed(l, 1000)) < B.capEfficiency)
        cands.push({ p, score: B.capScore + hit / indexed(l, B.capPer) + jitter, reason: 'Cap relief' });
      if (team.mode === 'balanced' && p.age >= B.expiringAge && !isStarter(p) && (p.contract?.yearsLeft ?? 0) <= 1 && e >= B.expiringOvr)
        cands.push({ p, score: e - B.expiringBase + jitter, reason: 'Expiring veteran' });
    }
    cands.sort((a, b) => b.score - a.score);
    let n = 0;
    for (const c of cands) {
      if (n >= B.maxByMode[team.mode]) break;
      if (team.block[c.p.id] !== undefined) continue;
      if (isSpecialist(sp, c.p.pos) && c.reason !== 'Requested a trade') continue;
      if (sp.protectedStarters.includes(c.p.pos) && isStarter(c.p) && team.mode !== 'rebuild') continue;
      team.block[c.p.id] = c.reason;
      n++;
    }
  }
}

export function blockedPlayers(l: League): Player[] {
  return Object.values(l.players).filter((p) => onBlock(l, p));
}
