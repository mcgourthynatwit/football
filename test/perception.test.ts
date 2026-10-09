import { describe, expect, it } from 'vitest';
import { posOverall } from '../src/engine/ratings';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { infoLevel, perceivedOverall, sdFromInfo } from '../src/engine/perception';
import { football } from '../src/sports/football';
import { asTeamId } from '../src/engine/ids';

describe('perception', () => {
  it('uncertainty shrinks with information', () => {
    for (let i = 0; i < 100; i += 5) expect(sdFromInfo(i + 5)).toBeLessThan(sdFromInfo(i));
  });

  it('a team knows its own long-tenured players better than rivals do', () => {
    const lg = testLeague('perc');
    setUserTeam(lg, asTeamId(0));
    const vets = Object.values(lg.players).filter((p) => p.teamId === 0 && p.yearsWithTeam >= 3);
    for (const p of vets) expect(infoLevel(lg, asTeamId(0), p)).toBeGreaterThan(infoLevel(lg, asTeamId(7), p));
  });

  it('prospect estimates carry a shared league-wide misread (busts are correlated across teams)', () => {
    const lg = testLeague('perc2');
    setUserTeam(lg, asTeamId(0));
    const pros = Object.values(lg.players).filter((p) => p.status === 'prospect');
    let agree = 0;
    let n = 0;
    for (const p of pros) {
      if (Math.abs(p.illusion) < 5) continue;
      const truth = posOverall(football, p.ratings, p.pos);
      const errs = [3, 9, 17, 25].map((t) => perceivedOverall(lg, asTeamId(t), p).mean - truth);
      n++;
      if (errs.every((e) => Math.sign(e) === Math.sign(p.illusion))) agree++;
    }
    expect(n).toBeGreaterThan(10);
    expect(agree / n).toBeGreaterThan(0.5);
  });

  it('different teams disagree about the same prospect', () => {
    const lg = testLeague('perc3');
    setUserTeam(lg, asTeamId(0));
    const p = Object.values(lg.players).find((x) => x.status === 'prospect')!;
    const views = new Set([1, 2, 3, 4, 5].map((t) => Math.round(perceivedOverall(lg, asTeamId(t), p).mean * 10)));
    expect(views.size).toBeGreaterThan(1);
  });
});
