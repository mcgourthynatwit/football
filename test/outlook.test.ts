import { describe, expect, it } from 'vitest';
import { biggestNeeds, teamOutlook } from '../src/engine/ai/outlook';
import { teamPlayers } from '../src/engine/contracts';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { POSITIONS } from '../src/sports/football/keys';

describe('team outlook', () => {
  it('covers every position with ranks inside the league', () => {
    const l = testLeague('outlook');
    setUserTeam(l, 3);
    const o = teamOutlook(l, 3);
    expect(o.map((x) => x.pos)).toEqual([...POSITIONS]);
    for (const x of o) {
      expect(x.rank).toBeGreaterThanOrEqual(1);
      expect(x.rank).toBeLessThanOrEqual(32);
      expect(Number.isFinite(x.nextGrade)).toBe(true);
    }
  });

  it('flags a position whose starters are all expiring and projects a drop', () => {
    const l = testLeague('outlook-2');
    setUserTeam(l, 3);
    for (const p of teamPlayers(l, 3).filter((x) => x.pos === 'CB')) p.contract!.yearsLeft = 1;
    const cb = teamOutlook(l, 3).find((x) => x.pos === 'CB')!;
    expect(cb.expiring).toBe(3);
    expect(cb.delta).toBeLessThan(-5);
    expect(cb.risks.join(' ')).toMatch(/expiring/);
    expect(biggestNeeds(l, teamOutlook(l, 3), 'next').map((x) => x.pos)).toContain('CB');
  });

  it('the best team at a position ranks first', () => {
    const l = testLeague('outlook-3');
    setUserTeam(l, 0);
    const ranks = l.teams.map((t) => teamOutlook(l, t.id, 0).find((x) => x.pos === 'QB')!.rank);
    expect(ranks).toContain(1);
  });
});
