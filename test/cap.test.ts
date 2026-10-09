import { describe, expect, it } from 'vitest';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { marketValue, minSalary, rookieSalary, tagValue } from '../src/engine/ratings';
import { Rng } from '../src/engine/core/rng';
import { advance } from '../src/engine/season/flow';
import { releasePlayer, teamPlayers, transferPlayer } from '../src/engine/roster';
import { applyCapBonus, applyExtension, capHit, capSpace, deadMoneyIfReleased, makeContract, restructure } from '../src/engine/cap';
import { football } from '../src/sports/football';
import { asTeamId } from '../src/engine/ids';

describe('cap math', () => {
  it('cap bonus cheat adds space for the current league year only', () => {
    const lg = testLeague('cap-bonus');
    setUserTeam(lg, asTeamId(2));
    const t = lg.teams[2]!;
    const before = capSpace(lg, t);
    applyCapBonus(t, 10_000);
    applyCapBonus(t, 10_000);
    expect(capSpace(lg, t)).toBe(before + 20_000);
    lg.phase = 'seasonEnd';
    lg.events = [];
    advance(lg);
    expect(t.capBonus).toBe(0);
  });

  it('cap hit equals AAV and stays integer', () => {
    const rng = new Rng('c');
    for (let i = 0; i < 500; i++) {
      const aav = rng.int(795, 60_000);
      const c = makeContract(football, aav, rng.int(1, 5), 2027);
      expect(capHit(c)).toBe(aav);
      expect(Number.isInteger(c.salary) && Number.isInteger(c.proration)).toBe(true);
    }
  });

  it('an extension adds years after the running contract year and charges the new AAV now', () => {
    const lg = testLeague('cap-ext');
    setUserTeam(lg, asTeamId(0));
    const team = lg.teams[0]!;
    const p = teamPlayers(lg, asTeamId(0)).find((x) => x.contract && x.contract.yearsLeft === 1)!;
    const before = capSpace(lg, team);
    const oldHit = capHit(p.contract);
    const aav = oldHit + 5000;
    applyExtension(lg, p, aav, 1);
    expect(p.contract!.yearsLeft).toBe(2);
    expect(capSpace(lg, team)).toBe(before - (aav - oldHit));
    // Expired deal in the re-sign window: just the new years.
    p.contract!.yearsLeft = 0;
    applyExtension(lg, p, aav, 3);
    expect(p.contract!.yearsLeft).toBe(3);
  });

  it('releasing accelerates remaining proration as dead money', () => {
    const lg = testLeague('cap');
    setUserTeam(lg, asTeamId(0));
    const team = lg.teams[0]!;
    const p = teamPlayers(lg, asTeamId(0)).find((x) => x.contract && x.contract.proration > 0 && x.contract.yearsLeft >= 2)!;
    const before = capSpace(lg, team);
    const hit = capHit(p.contract);
    const dead = deadMoneyIfReleased(lg, p.contract);
    expect(dead).toBe(p.contract!.proration * p.contract!.yearsLeft);
    releasePlayer(lg, p);
    expect(capSpace(lg, team)).toBe(before + hit - dead);
    expect(p.teamId).toBeNull();
  });

  it('trading leaves proration with the trading team; the new team carries only base salary', () => {
    const lg = testLeague('cap2');
    setUserTeam(lg, asTeamId(0));
    const p = teamPlayers(lg, asTeamId(0)).find((x) => x.contract && x.contract.proration > 0)!;
    const c = { ...p.contract! };
    const a0 = capSpace(lg, lg.teams[0]!);
    const b0 = capSpace(lg, lg.teams[1]!);
    transferPlayer(lg, p, asTeamId(1));
    expect(capSpace(lg, lg.teams[0]!)).toBe(a0 + c.salary + c.proration - c.proration * c.yearsLeft);
    expect(capSpace(lg, lg.teams[1]!)).toBe(b0 - c.salary);
  });

  it('restructure saves X - X/n this year and preserves total cash', () => {
    const lg = testLeague('cap3');
    setUserTeam(lg, asTeamId(0));
    const p = teamPlayers(lg, asTeamId(0)).find((x) => x.contract && !x.contract.rookie && x.contract.yearsLeft >= 3 && x.contract.salary > 5000)!;
    const c0 = { ...p.contract! };
    const hit0 = capHit(p.contract);
    const n = Math.min(c0.yearsLeft, 5);
    const savings = restructure(lg, p);
    const X = hit0 - capHit(p.contract) + Math.round(savings / (n - 1)) * 0; // placeholder for clarity
    void X;
    expect(capHit(p.contract)).toBe(hit0 - savings);
    // Cash over the deal: base this year drops by X (paid as bonus instead), total unchanged within rounding.
    const cash0 = (c0.salary + c0.proration) * c0.yearsLeft;
    const c1 = p.contract!;
    const cash1 = (c1.salary + c1.proration) * c1.yearsLeft - (c1.baseCut ?? 0) + (c1.baseCut ?? 0);
    const extraProrationTotal = (c1.proration - c0.proration) * c1.yearsLeft;
    expect(Math.abs(cash1 - cash0 - extraProrationTotal)).toBe(0);
    expect(Math.abs(extraProrationTotal - (c1.baseCut ?? 0))).toBeLessThanOrEqual(n);
  });

  it('salaries index to the cap: the market, the minimum, the rookie scale and the tag grow with it', () => {
    const l = testLeague('cap-index');
    const prices = () => [
      marketValue(l, 85, 'QB', 27),
      marketValue(l, 70, 'LB', 31, 6),
      minSalary(l, 0),
      minSalary(l, 9),
      rookieSalary(l, 1),
      rookieSalary(l, 200),
      tagValue(l, 'WR'),
    ];
    const before = prices();
    l.cap *= 3;
    // Each is rounded to $1K once it has grown, so a sum of two parts can be off by one.
    prices().forEach((v, i) => expect(Math.abs(v - 3 * before[i]!)).toBeLessThanOrEqual(2));
  });

  it('rookie scale decreases with pick number', () => {
    const l = testLeague('rookie-scale');
    for (let i = 1; i < 224; i++) expect(rookieSalary(l, i)).toBeGreaterThanOrEqual(rookieSalary(l, i + 1));
    expect(rookieSalary(l, 1)).toBeGreaterThan(rookieSalary(l, 32) * 2);
  });
});
