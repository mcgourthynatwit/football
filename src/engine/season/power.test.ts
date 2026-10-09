import { describe, expect, it } from 'vitest';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { advance, simWeek } from './flow';
import { lastPlayedWeek, powerRankings } from './power';
import { computeStandings } from './standings';
import { asTeamId } from '../ids';

describe('power rankings', () => {
  const lg = testLeague('power');
  setUserTeam(lg, asTeamId(5));
  for (let i = 0; i < 10 && lg.phase !== 'regular'; i++) advance(lg);
  const pre = powerRankings(lg);
  for (let w = 0; w < 8; w++) simWeek(lg);
  const now = powerRankings(lg);

  it('ranks every team exactly once', () => {
    for (const rows of [pre, now]) {
      expect(rows.map((r) => r.rank)).toEqual(lg.teams.map((_, i) => i + 1));
      expect(new Set(rows.map((r) => r.teamId)).size).toBe(lg.teams.length);
    }
  });

  it('preseason order is the media roster read', () => {
    expect(lastPlayedWeek(testLeague('power-empty'))).toBe(0);
    for (const r of pre) expect(r.rank).toBe(r.rosterRank);
  });

  it('records match standings and margin ratings are centred', () => {
    const st = computeStandings(lg);
    for (const r of now) {
      const s = st[r.teamId]!;
      expect([r.w, r.l, r.t, r.pf, r.pa]).toEqual([s.w, s.l, s.t, s.pf, s.pa]);
    }
    expect(Math.abs(now.reduce((a, r) => a + r.margin, 0))).toBeLessThan(1e-6);
  });

  it('results move teams: better records rank higher on average', () => {
    const top = now.slice(0, 8);
    const bottom = now.slice(-8);
    const wins = (rs: typeof now) => rs.reduce((a, r) => a + r.w, 0) / rs.length;
    expect(wins(top)).toBeGreaterThan(wins(bottom) + 2);
  });

  it('can be recomputed as of an earlier week, deterministically', () => {
    const wk = lastPlayedWeek(lg);
    const prev = powerRankings(lg, wk - 1);
    expect(prev.reduce((a, r) => a + r.w + r.l + r.t, 0)).toBeLessThan(now.reduce((a, r) => a + r.w + r.l + r.t, 0));
    expect(powerRankings(lg)).toEqual(now);
  });
});
