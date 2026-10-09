// AI teams publish a trade block based on their situation: rebuilders shop veterans, contenders
// shop surplus depth, cap-strapped teams shop inefficient contracts, unhappy players ask out.
import { CONFIG } from '../config/balance';
import { hashUniform } from '../core/rng';
import { capHit, capSpace, teamPlayers } from '../contracts';
import { perceivedOverall } from '../perception';
import type { League, Player, Pos } from '../types';

const MAX_BY_MODE = { rebuild: 4, balanced: 2, contend: 2 } as const;

export function refreshTradeBlocks(l: League) {
  for (const team of l.teams) {
    if (team.id === l.userTeamId) continue;
    const roster = teamPlayers(l, team.id);
    for (const p of roster) {
      p.onBlock = false;
      p.blockReason = undefined;
    }
    const est = new Map<number, number>(roster.map((p) => [p.id, perceivedOverall(l, team.id, p).mean]));
    const byPos = new Map<Pos, Player[]>();
    for (const p of roster) byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), p]);
    for (const arr of byPos.values()) arr.sort((a, b) => est.get(b.id)! - est.get(a.id)!);
    const isStarter = (p: Player) => byPos.get(p.pos)!.indexOf(p) < CONFIG.starters[p.pos];
    const space = capSpace(l, team);
    const cands: { p: Player; score: number; reason: string }[] = [];
    for (const p of roster) {
      const e = est.get(p.id)!;
      const hit = capHit(p.contract);
      const jitter = hashUniform(l.seed, 'block', l.season, l.week, p.id) * 4;
      if (p.morale < 30) cands.push({ p, score: 30 + jitter, reason: 'Requested a trade' });
      if (team.mode === 'rebuild' && p.age >= 28 && e >= 68) cands.push({ p, score: e - 50 + (p.age - 28) * 2 + jitter, reason: 'Veteran on a rebuilding team' });
      if (team.mode !== 'rebuild' && !isStarter(p) && e >= 64 && byPos.get(p.pos)!.length > CONFIG.rosterTemplate[p.pos] - 1) cands.push({ p, score: e - 50 + jitter, reason: 'Surplus depth' });
      if (space < 8000 && hit >= 8000 && (e - 60) / (hit / 1000) < 1.2) cands.push({ p, score: 20 + hit / 2000 + jitter, reason: 'Cap relief' });
      if (team.mode === 'balanced' && p.age >= 31 && !isStarter(p) && (p.contract?.yearsLeft ?? 0) <= 1 && e >= 64) cands.push({ p, score: e - 55 + jitter, reason: 'Expiring veteran' });
    }
    cands.sort((a, b) => b.score - a.score);
    let n = 0;
    for (const c of cands) {
      if (n >= MAX_BY_MODE[team.mode]) break;
      if (c.p.onBlock) continue;
      if ((c.p.pos === 'K' || c.p.pos === 'P') && c.reason !== 'Requested a trade') continue;
      if (c.p.pos === 'QB' && isStarter(c.p) && team.mode !== 'rebuild') continue;
      c.p.onBlock = true;
      c.p.blockReason = c.reason;
      n++;
    }
  }
}

export function blockedPlayers(l: League): Player[] {
  return Object.values(l.players).filter((p) => p.status === 'active' && p.onBlock);
}
