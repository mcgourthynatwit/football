import { describe, expect, it } from 'vitest';
import { setUserTeam } from '../../engine/gen/league';
import { testLeague } from '../../../test/fixtures';
import { advance, simWeek } from '../../engine/season/flow';
import { computeStandings } from '../../engine/season/standings';
import { teamGames, teamPlayerLines, teamTotals } from './team-stats';
import { asTeamId } from '../../engine/ids';

describe('team stats', () => {
  const lg = testLeague('team-stats');
  setUserTeam(lg, asTeamId(3));
  for (let i = 0; i < 10 && lg.phase !== 'regular'; i++) advance(lg);
  for (let w = 0; w < 6; w++) simWeek(lg);
  const st = computeStandings(lg);

  it('totals agree with standings for every team', () => {
    for (const t of lg.teams) {
      const tot = teamTotals(teamGames(lg.games, t.id, 'regular'));
      const s = st[t.id]!;
      expect([tot.w, tot.l, tot.t, tot.pf, tot.pa]).toEqual([s.w, s.l, s.t, s.pf, s.pa]);
    }
  });

  it('game log is in week order and mirrors the opponent view', () => {
    const tg = teamGames(lg.games, lg.userTeamId);
    expect(tg.length).toBeGreaterThan(0);
    expect(tg.map((g) => g.game.week)).toEqual([...tg.map((g) => g.game.week)].sort((a, b) => a - b));
    for (const g of tg) {
      const mirror = teamGames(lg.games, g.opp).find((x) => x.game.id === g.game.id)!;
      expect([mirror.pf, mirror.pa]).toEqual([g.pa, g.pf]);
      expect(mirror.us).toBe(g.them);
    }
  });

  it('player lines only include players on our side and sum to team passing/rushing', () => {
    const tg = teamGames(lg.games, lg.userTeamId);
    const lines = Object.values(teamPlayerLines(tg));
    const tot = teamTotals(tg);
    expect(lines.reduce((s, x) => s + x.pa, 0)).toBe(tot.us.passAtt);
    expect(lines.reduce((s, x) => s + x.pc, 0)).toBe(tot.us.passCmp);
    expect(lines.reduce((s, x) => s + x.ra, 0)).toBe(tot.us.rushAtt);
    for (const x of lines) expect(x.gp).toBeLessThanOrEqual(tg.length);
  });
});
