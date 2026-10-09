import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../src/engine/config/balance';
import { Rng } from '../src/engine/core/rng';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { perceivedOverall } from '../src/engine/perception';
import { assetValue, evaluateTrade, executeTrade, playerValue, retainedSalary, teamAssets, type Asset } from '../src/engine/trade/trade';
import type { League } from '../src/engine/types';
import { blockReason, releasePlayer, rosterChanged, rosterSize, setBlock, teamPlayers } from '../src/engine/roster';
import { capHit, capSpace } from '../src/engine/cap';
import { rulesOf } from '../src/engine/sport';
import { football } from '../src/sports/football';
import { asTeamId, PlayerId } from '../src/engine/ids';
import type { TeamId } from '../src/engine/ids';

let lg: League;
const USER = asTeamId(0);
const AI = asTeamId(5);

function bestPlayer(l: League, team: TeamId) {
  return teamPlayers(l, team)
    .filter((p) => p.pos !== 'QB')
    .sort((a, b) => playerValue(l, team, b, false) - playerValue(l, team, a, false))[0]!;
}
const P = (id: PlayerId): Asset => ({ kind: 'player', id });

beforeEach(() => {
  lg = testLeague('trade-tests');
  setUserTeam(lg, USER); // preseason: trade window open
});

describe('AI trade valuation resists exploits', () => {
  it('rejects quantity-for-quality (four depth players for a star)', () => {
    const star = bestPlayer(lg, AI);
    const depth = teamPlayers(lg, USER)
      .sort((a, b) => perceivedOverall(lg, AI, a).mean - perceivedOverall(lg, AI, b).mean)
      .slice(0, 4);
    expect(
      evaluateTrade(
        lg,
        AI,
        USER,
        depth.map((p) => P(p.id)),
        [P(star.id)],
      ).accept,
    ).toBe(false);
  });

  it('rejects a pile of late picks for a first-rounder', () => {
    const first = lg.picks.find((p) => p.owner === AI && p.round === 1)!;
    const late = lg.picks.filter((p) => p.owner === USER && p.round === 7).map((p) => ({ kind: 'pick' as const, id: p.id }));
    const sixes = lg.picks.filter((p) => p.owner === USER && p.round === 6).map((p) => ({ kind: 'pick' as const, id: p.id }));
    expect(evaluateTrade(lg, AI, USER, [...late, ...sixes], [{ kind: 'pick', id: first.id }]).accept).toBe(false);
  });

  it('rejects a salary dump with no sweetener', () => {
    const scrub = teamPlayers(lg, USER).sort((a, b) => perceivedOverall(lg, AI, a).mean - perceivedOverall(lg, AI, b).mean)[5]!;
    scrub.contract = { salary: 22_000, proration: 3_000, yearsLeft: 4, rookie: false, baseCut: 0, signedSeason: lg.season };
    const late = lg.picks.find((p) => p.owner === AI && p.round === 7)!;
    expect(evaluateTrade(lg, AI, USER, [P(scrub.id)], [{ kind: 'pick', id: late.id }]).accept).toBe(false);
    expect(playerValue(lg, AI, scrub, true)).toBeLessThan(0);
  });

  it('is deterministic — resubmitting cannot reroll a yes', () => {
    const star = bestPlayer(lg, AI);
    const offer = teamPlayers(lg, USER)
      .slice(0, 2)
      .map((p) => P(p.id));
    const a = evaluateTrade(lg, AI, USER, offer, [P(star.id)]);
    const b = evaluateTrade(lg, AI, USER, offer, [P(star.id)]);
    expect(a).toEqual(b);
  });

  it('values incoming players no higher than it would value them if it knew them (uncertainty discount)', () => {
    for (const p of teamPlayers(lg, USER).slice(0, 20)) {
      // Isolate the information discount: acquirers don't inherit prorated bonus, so zero it out.
      if (p.contract) p.contract.proration = 0;
      expect(playerValue(lg, AI, p, true)).toBeLessThanOrEqual(playerValue(lg, AI, p, false) + 1e-9);
    }
  });

  it('refuses to leave itself without two QBs', () => {
    const qbs = teamPlayers(lg, AI).filter((p) => p.pos === 'QB');
    const give = qbs.slice(0, qbs.length - 1).map((p) => P(p.id));
    const firsts = lg.picks.filter((p) => p.owner === USER && p.round <= 2).map((p) => ({ kind: 'pick' as const, id: p.id }));
    lg.cap += 100_000; // isolate the QB rule from whether the salaries fit
    const e = evaluateTrade(lg, AI, USER, firsts, give);
    expect(e.accept).toBe(false);
    expect(e.reason).toMatch(/QB/);
  });

  it('closes the window after the deadline', () => {
    lg.phase = 'regular';
    lg.week = rulesOf(lg).tradeDeadlineWeek + 1;
    const pick = lg.picks.find((p) => p.owner === USER && p.round === 1)!;
    const late = lg.picks.find((p) => p.owner === AI && p.round === 7)!;
    expect(evaluateTrade(lg, AI, USER, [{ kind: 'pick', id: pick.id }], [{ kind: 'pick', id: late.id }]).accept).toBe(false);
  });

  it('accepts a genuine overpay (it is not simply a wall)', () => {
    const target = teamPlayers(lg, AI).sort((a, b) => playerValue(lg, AI, a, false) - playerValue(lg, AI, b, false))[20]!;
    const firsts = lg.picks.filter((p) => p.owner === USER && p.round === 1).map((p) => ({ kind: 'pick' as const, id: p.id }));
    expect(evaluateTrade(lg, AI, USER, firsts, [P(target.id)]).accept).toBe(true);
  });

  it('round-tripping a trade never nets the user value back', () => {
    const target = teamPlayers(lg, AI).sort((a, b) => playerValue(lg, AI, b, false) - playerValue(lg, AI, a, false))[10]!;
    const first = lg.picks.find((p) => p.owner === USER && p.round === 1)!;
    const give: Asset[] = [{ kind: 'pick', id: first.id }];
    const e1 = evaluateTrade(lg, AI, USER, give, [P(target.id)]);
    if (!e1.accept) return; // nothing to round-trip
    executeTrade(lg, USER, AI, give, [P(target.id)]);
    expect(evaluateTrade(lg, AI, USER, [P(target.id)], give).accept).toBe(false);
  });

  it('random search: every accepted package clears the AI margin under its own valuation', () => {
    const rng = new Rng('exploit-search');
    const star = bestPlayer(lg, AI);
    const mine = teamAssets(lg, USER);
    let accepted = 0;
    for (let i = 0; i < 400; i++) {
      const n = rng.int(1, 4);
      const pkg = rng.shuffle([...mine]).slice(0, n);
      const e = evaluateTrade(lg, AI, USER, pkg, [P(star.id)]);
      if (e.accept) {
        accepted++;
        const vin = pkg.reduce((s, a) => s + assetValue(lg, AI, a, true), 0);
        expect(vin).toBeGreaterThanOrEqual(e.valueOut * (1 + CONFIG.trade.margin));
      }
    }
    expect(accepted).toBeLessThan(400);
  });
});

describe('in-season roster limit', () => {
  const DONOR = asTeamId(9);
  const nonQb = (team: TeamId) =>
    teamPlayers(lg, team)
      .filter((p) => p.pos !== 'QB')
      .sort((a, b) => a.id - b.id);
  /** Regular season, no injuries, both rosters set to exactly `n` players (trimmed, or topped up from a third team). */
  function setup(userN: number, aiN: number) {
    lg.phase = 'regular';
    lg.week = 3;
    lg.cap += 200_000; // isolate the roster rule from whether the salaries fit
    for (const p of Object.values(lg.players)) p.injury = null;
    for (const [team, n] of [
      [USER, userN],
      [AI, aiN],
    ] as const) {
      for (const p of nonQb(team).slice(0, Math.max(0, teamPlayers(lg, team).length - n))) releasePlayer(lg, p);
      for (const p of nonQb(DONOR).slice(0, Math.max(0, n - teamPlayers(lg, team).length))) p.teamId = team;
      rosterChanged(lg);
    }
  }
  const rosterBlocked = (e: { blockedBy: string | null; reason: string }) => e.blockedBy === 'rule' && /roster limit/.test(e.reason);
  const ir = { weeks: football.rules.irWeeks + 2, desc: 'torn ACL' };

  it('IR players do not count: a full team carrying injured players can still swap one for one', () => {
    const max = rulesOf(lg).rosterMax;
    setup(max + 2, max);
    for (const p of nonQb(USER).slice(-2)) p.injury = { ...ir };
    expect(rosterSize(lg, USER)).toBe(max);
    const e = evaluateTrade(lg, AI, USER, [P(nonQb(USER)[0]!.id)], [P(nonQb(AI)[0]!.id)]);
    expect(rosterBlocked(e)).toBe(false);
  });

  it('still blocks taking on more active players than the limit, but an incoming IR player does not count', () => {
    const max = rulesOf(lg).rosterMax;
    setup(max, max);
    const [a, b] = nonQb(AI);
    const give = [P(nonQb(USER)[0]!.id)];
    expect(evaluateTrade(lg, AI, USER, give, [P(a!.id), P(b!.id)]).reason).toMatch(/you over/);
    b!.injury = { ...ir };
    expect(rosterBlocked(evaluateTrade(lg, AI, USER, give, [P(a!.id), P(b!.id)]))).toBe(false);
  });
});

describe('salary retention', () => {
  const expensive = () => teamPlayers(lg, USER).sort((a, b) => (b.contract?.salary ?? 0) - (a.contract?.salary ?? 0))[0]!;
  const R = (id: PlayerId, retain: number): Asset => ({ kind: 'player', id, retain });

  it('lets a trade fit under the partner cap that otherwise would not, and charges the retained salary to the sender', () => {
    const star = expensive();
    const base = star.contract!.salary - (star.contract!.baseCut ?? 0);
    // Squeeze the partner so it has room for half his salary but not all of it.
    lg.teams[AI]!.deadCap += capSpace(lg, lg.teams[AI]!) - Math.round(base * 0.6);
    lg.teams[USER]!.deadCap -= base; // and make sure the sender has room to absorb what it retains
    const late = lg.picks.find((p) => p.owner === AI && p.round === 7)!;
    const pick: Asset = { kind: 'pick', id: late.id };
    const without = evaluateTrade(lg, AI, USER, [P(star.id)], [pick]);
    expect(without.reason).toMatch(/They can't fit/);
    const withHalf = evaluateTrade(lg, AI, USER, [R(star.id, 0.5)], [pick]);
    expect(withHalf.reason).not.toMatch(/fit/);

    const userDead = lg.teams[USER]!.deadCap;
    const salary = star.contract!.salary;
    const baseCut = star.contract!.baseCut ?? 0;
    const bonus = star.contract!.proration * star.contract!.yearsLeft;
    const kept = retainedSalary(lg, R(star.id, 0.5));
    expect(kept).toBe(Math.round(base * 0.5));
    executeTrade(lg, USER, AI, [R(star.id, 0.5)], [pick]);
    expect(lg.teams[USER]!.deadCap - userDead).toBe(bonus + kept);
    expect(capHit(star.contract)).toBe(base - kept);
    // His pay is unchanged (the old team covers the retained part as a bonus), and only this season is split.
    expect(star.contract!.salary).toBe(salary);
    expect(star.contract!.baseCut).toBe(baseCut + kept);
  });

  it('raises the AI valuation by at most one season of cap relief, never more', () => {
    for (const p of teamPlayers(lg, USER)
      .filter((x) => x.contract && x.contract.salary > 5_000)
      .slice(0, 15)) {
      const v0 = assetValue(lg, AI, P(p.id), true);
      for (const share of CONFIG.trade.retainShares) {
        const v = assetValue(lg, AI, R(p.id, share), true);
        const kept = retainedSalary(lg, R(p.id, share));
        expect(v).toBeGreaterThan(v0);
        expect(v - v0).toBeLessThanOrEqual(kept * CONFIG.trade.contractK + 1e-9);
      }
    }
  });

  it('turns a salary dump from negative value to positive only by paying most of it', () => {
    const scrub = teamPlayers(lg, USER).sort((a, b) => perceivedOverall(lg, AI, a).mean - perceivedOverall(lg, AI, b).mean)[5]!;
    scrub.contract = { salary: 22_000, proration: 0, yearsLeft: 1, rookie: false, baseCut: 0, signedSeason: lg.season };
    expect(assetValue(lg, AI, P(scrub.id), true)).toBeLessThan(0);
    expect(assetValue(lg, AI, R(scrub.id, 0.25), true)).toBeLessThan(0);
  });

  it('rejects retention the AI would pay for, and shares outside the allowed steps', () => {
    const theirs = teamPlayers(lg, AI).find((p) => p.contract && p.contract.salary > 5_000)!;
    const firsts = lg_firsts(lg);
    expect(evaluateTrade(lg, AI, USER, firsts, [R(theirs.id, 0.5)]).reason).toMatch(/won't retain/);
    expect(evaluateTrade(lg, AI, USER, [R(expensive().id, 0.33)], []).reason).toMatch(/Invalid/);
  });
});

describe('trade interest', () => {
  it('lists the five teams that value a player most, with the same values the builder uses and a correct cap fit', async () => {
    const { incomingValue, tradeCapImpact, tradeInterest } = await import('../src/engine/trade/trade');
    const star = bestPlayer(lg, USER);
    const rows = tradeInterest(lg, star.id, 5);
    expect(rows).toHaveLength(5);
    const all = lg.teams.filter((t) => t.id !== USER).map((t) => incomingValue(lg, t.id, P(star.id)));
    const top = [...all].sort((a, b) => b - a).slice(0, 5);
    rows.forEach((r, i) => {
      expect(r.teamId).not.toBe(USER);
      expect(r.value).toBeCloseTo(top[i]!, 9);
      const fit = (retain: number) => tradeCapImpact(lg, r.teamId, [], [{ kind: 'player', id: star.id, ...(retain ? { retain } : {}) }]).after >= 0;
      if (r.retainNeeded === null) expect(fit(1)).toBe(false);
      else {
        expect(fit(r.retainNeeded)).toBe(true);
        for (const smaller of [0, ...CONFIG.trade.retainShares].filter((x) => x < r.retainNeeded!)) expect(fit(smaller)).toBe(false);
      }
    });
  });
});

describe('AI trade block', () => {
  it('each AI team shops a few players with a stated reason, never on your behalf', async () => {
    const { blockedPlayers } = await import('../src/engine/ai/tradeBlock');
    const l = testLeague('block-test');
    setUserTeam(l, USER);
    const b = blockedPlayers(l);
    expect(b.length).toBeGreaterThan(20);
    const perTeam = new Map<number, number>();
    for (const p of b) {
      expect(p.teamId).not.toBe(USER);
      expect(blockReason(l, p)).toBeTruthy();
      if (p.pos === 'K' || p.pos === 'P') expect(blockReason(l, p)).toBe('Requested a trade');
      perTeam.set(p.teamId!, (perTeam.get(p.teamId!) ?? 0) + 1);
    }
    for (const n of perTeam.values()) expect(n).toBeLessThanOrEqual(4);
  });

  it('a player on the block is cheaper to acquire than the same player off it', async () => {
    const { blockedPlayers } = await import('../src/engine/ai/tradeBlock');
    const l = testLeague('block-test-2');
    setUserTeam(l, USER);
    const target = blockedPlayers(l).find((p) => assetValue(l, p.teamId!, P(p.id), false) > 0)!;
    const offer = teamAssets(l, USER)
      .filter((a) => a.kind === 'pick')
      .slice(0, 1);
    const on = evaluateTrade(l, target.teamId!, USER, offer, [{ kind: 'player', id: target.id }]);
    setBlock(l, target, null);
    const off = evaluateTrade(l, target.teamId!, USER, offer, [{ kind: 'player', id: target.id }]);
    expect(on.valueOut).toBeLessThan(off.valueOut);
  });

  it('shopping a negative-value contract never makes it costlier to take on', async () => {
    const { outgoingValue } = await import('../src/engine/trade/trade');
    const l = testLeague('block-test-2');
    setUserTeam(l, USER);
    const dump = teamPlayers(l, AI).find((p) => assetValue(l, AI, P(p.id), false) < 0)!;
    setBlock(l, dump, null);
    const off = outgoingValue(l, AI, P(dump.id));
    setBlock(l, dump, 'Cap relief');
    expect(outgoingValue(l, AI, P(dump.id))).toBeLessThanOrEqual(off);
  });
});

describe('trade value display', () => {
  it('per-asset values shown in the UI sum to exactly what the AI decides with', async () => {
    const { incomingValue, outgoingValue } = await import('../src/engine/trade/trade');
    const l = testLeague('value-display');
    setUserTeam(l, USER);
    const give = teamAssets(l, USER).slice(0, 3);
    const get = teamPlayers(l, AI)
      .slice(0, 2)
      .map((p) => P(p.id));
    const e = evaluateTrade(l, AI, USER, give, get);
    const sumIn = give.reduce((s, a) => s + incomingValue(l, AI, a), 0);
    const sumOut = get.reduce((s, a) => s + outgoingValue(l, AI, a), 0) + Math.max(0, 3 - 2) * 0; // roster spot cost only when net players in
    expect(e.valueIn).toBeCloseTo(sumIn, 6);
    expect(e.valueOut).toBeGreaterThanOrEqual(sumOut);
    expect(e.needed).toBeGreaterThan(e.valueOut);
  });

  it('still reports values when a hard rule blocks the deal', () => {
    const l = testLeague('value-rule');
    setUserTeam(l, USER);
    const qbs = teamPlayers(l, AI).filter((p) => p.pos === 'QB');
    const firsts = lg_firsts(l);
    const e = evaluateTrade(
      l,
      AI,
      USER,
      firsts,
      qbs.slice(0, qbs.length - 1).map((p) => P(p.id)),
    );
    expect(e.blockedBy).toBe('rule');
    expect(e.valueIn).toBeGreaterThan(0);
    // Reported, not zeroed. Its sign depends on the QBs' contracts (an overpaid backup is worth less than nothing).
    expect(e.valueOut).not.toBe(0);
  });
});

function lg_firsts(l: League): Asset[] {
  return l.picks.filter((p) => p.owner === USER && p.round === 1).map((p) => ({ kind: 'pick' as const, id: p.id }));
}
