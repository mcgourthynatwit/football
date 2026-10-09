// The organization around a baseball club (PLAN §16.6 R7): club control by service time, competitive-balance picks,
// the farm, and revenue sharing. One league is walked from the end of a season to opening day.
import { beforeAll, describe, expect, it } from 'vitest';
import { testLeague } from '../../../test/fixtures';
import { payrollBudget } from '../../engine/cap';
import { marketOf } from '../../engine/club/market';
import { CONFIG } from '../../engine/config/balance';
import { minSalary } from '../../engine/ratings';
import { activeRosterCount, farmPlayers, teamPlayers } from '../../engine/roster';
import { advance } from '../../engine/season/flow';
import { rulesOf, sportOf } from '../../engine/sport';
import { evaluateTrade } from '../../engine/trade/trade';
import { livePicks } from '../../engine/trade/draft-trade';
import type { League, Player } from '../../engine/types';
import { posOverall } from '../../engine/ratings';

function playTo(l: League, stop: (l: League) => boolean) {
  for (let i = 0; i < 120 && !stop(l); i++) {
    l.events = [];
    expect(advance(l).ok).toBe(true);
  }
}

describe('baseball organization', () => {
  let l: League;
  let preArb: Player;
  let arb: Player;

  beforeAll(() => {
    l = testLeague('bb-org', 'You', { sport: 'baseball', priorSeason: false });
    playTo(l, (x) => x.phase === 'seasonEnd');
    // Two expiring players on one club: one before arbitration (2 seasons after this one), one in it (4).
    const team = l.teams[3]!;
    const roster = teamPlayers(l, team.id).sort((a, b) => posOverall(sportOf(l), b.ratings, b.pos) - posOverall(sportOf(l), a.ratings, a.pos));
    [arb, preArb] = [roster[0]!, roster[1]!];
    for (const [p, exp] of [
      [preArb, 1],
      [arb, 3],
    ] as const) {
      p.experience = exp;
      p.contract!.yearsLeft = 1;
    }
  });

  it('renews players short of free-agent service: near the minimum, then through arbitration', () => {
    playTo(l, (x) => x.phase === 'resign');
    expect(preArb.teamId).toBe(3);
    expect(preArb.contract!.yearsLeft).toBe(1);
    expect(preArb.contract!.salary).toBeLessThanOrEqual(minSalary(l, preArb.experience));
    expect(arb.teamId).toBe(3);
    expect(arb.contract!.yearsLeft).toBe(1);
    expect(arb.contract!.salary).toBeGreaterThan(minSalary(l, arb.experience));
  });

  it('gives the smallest markets an extra pick after rounds 1 and 2, and those picks never trade', () => {
    playTo(l, (x) => x.phase === 'draft');
    const n = rulesOf(l).market.balancePicks;
    const balance = l.picks.filter((pk) => pk.season === l.season && pk.balance);
    expect(balance.length).toBe(n * 2);
    const smallest = [...l.teams].sort((a, b) => marketOf(l, a.id) - marketOf(l, b.id) || a.id - b.id).slice(0, n);
    for (const t of smallest) expect(balance.filter((pk) => pk.owner === t.id).length).toBe(2);
    // Every balance pick in round 1 comes after every regular round-1 pick and before round 2's.
    const r1 = l.picks.filter((pk) => pk.season === l.season && pk.round === 1 && !pk.balance).map((pk) => pk.overall!);
    const r2 = l.picks.filter((pk) => pk.season === l.season && pk.round === 2 && !pk.balance).map((pk) => pk.overall!);
    for (const pk of balance.filter((x) => x.round === 1)) expect(pk.overall!).toBeGreaterThan(Math.max(...r1));
    for (const pk of balance.filter((x) => x.round === 1)) expect(pk.overall!).toBeLessThan(Math.min(...r2));
    // Exploit: a balance pick can't be bought, whatever is offered for it.
    const pk = balance[0]!;
    const buyer = l.teams.find((t) => t.id !== pk.owner)!;
    const offer = livePicks(l, buyer.id).map((x) => ({ kind: 'pick' as const, id: x.id }));
    const ev = evaluateTrade(l, pk.owner, buyer.id, offer, [{ kind: 'pick', id: pk.id }]);
    expect(ev.accept).toBe(false);
    expect(livePicks(l, pk.owner).some((x) => x.id === pk.id)).toBe(false);
  });

  it('starts draftees in the farm and opens the season with full active rosters and farms within their limit', () => {
    playTo(l, (x) => x.phase === 'regular');
    const drafted = Object.values(l.players).filter((p) => p.draft?.season === l.season - 1 || p.draft?.season === l.season);
    expect(drafted.length).toBeGreaterThan(0);
    expect(drafted.filter((p) => p.status === 'farm').length / drafted.length).toBeGreaterThan(0.6);
    const R = rulesOf(l);
    for (const t of l.teams) {
      expect(activeRosterCount(l, t.id)).toBeLessThanOrEqual(R.rosterMax);
      expect(activeRosterCount(l, t.id)).toBeGreaterThanOrEqual(R.rosterMin);
      expect(farmPlayers(l, t.id).length).toBeLessThanOrEqual(R.farm!.max);
    }
    // Farm players stay off the payroll and their deals don't run.
    const f = farmPlayers(l, l.teams[0]!.id)[0]!;
    expect(f.contract).not.toBeNull();
    expect(teamPlayers(l, l.teams[0]!.id).includes(f)).toBe(false);
  });

  it('revenue sharing lifts small-market payroll budgets toward the median', () => {
    const small = [...l.teams].sort((a, b) => marketOf(l, a.id) - marketOf(l, b.id))[0]!;
    const T = CONFIG.luxuryTax;
    const lerp = T.budget[0] + (T.budget[1] - T.budget[0]) * ((marketOf(l, small.id) - CONFIG.clubMarket.range[0]) / (CONFIG.clubMarket.range[1] - CONFIG.clubMarket.range[0]));
    expect(payrollBudget(l, small)).toBeGreaterThan(Math.round(l.cap * lerp * T.mode[small.mode]));
  });
});
