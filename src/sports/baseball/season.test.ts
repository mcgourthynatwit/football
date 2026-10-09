import { describe, expect, it } from 'vitest';
import { testLeague } from '../../../test/fixtures';
import { advance } from '../../engine/season/flow';
import { seriesWins } from '../../engine/season/series';
import type { League } from '../../engine/types';
import type { TeamId } from '../../engine/ids';
import { runCalibration } from './calibration';

const bbLeague = (seed: string) => testLeague(seed, 'You', { sport: 'baseball', priorSeason: false });

function playTo(l: League, stop: (l: League) => boolean) {
  for (let i = 0; i < 80 && !stop(l); i++) {
    l.events = [];
    expect(advance(l).ok).toBe(true);
  }
}

describe('baseball season', () => {
  it('plays 162 games a club and decides every postseason series by a majority of its games', () => {
    const l = bbLeague('bb-season');
    playTo(l, (x) => x.phase === 'seasonEnd');
    const games = new Map<TeamId, number>();
    for (const g of l.games.filter((x) => x.played && !x.playoffRound)) {
      expect(g.score![0]).not.toBe(g.score![1]);
      for (const t of [g.home, g.away]) games.set(t, (games.get(t) ?? 0) + 1);
    }
    expect(games.size).toBe(l.teams.length);
    for (const n of games.values()) expect(n).toBe(162);

    const series = new Map<string, { round: number; a: TeamId; b: TeamId; bestOf: number }>();
    for (const g of l.games.filter((x) => x.playoffRound && x.series)) {
      const [a, b] = g.home < g.away ? [g.home, g.away] : [g.away, g.home];
      series.set(`${g.playoffRound}-${a}-${b}`, { round: g.playoffRound!, a, b, bestOf: g.series!.bestOf });
      expect(g.played).toBe(true); // games past the clincher are dropped, not left unplayed
    }
    expect(series.size).toBeGreaterThan(0);
    for (const s of series.values()) {
      const [wa, wb] = seriesWins(l, s.round, s.a, s.b);
      expect(Math.max(wa, wb)).toBe(Math.ceil(s.bestOf / 2));
    }
    expect(l.history.at(-1)?.champion).toBeDefined();
  });

  it('is deterministic: the same seed plays the same week', () => {
    const scores = () => {
      const l = bbLeague('bb-det');
      playTo(l, (x) => x.games.some((g) => g.played));
      return l.games.filter((g) => g.played).map((g) => g.score);
    };
    expect(scores()).toEqual(scores());
  });

  it('stays inside real-league statistical bands (smoke calibration)', () => {
    const r = runCalibration(4860, 'smoke'); // two seasons: one season's spread of team wins is too noisy for its band;
    expect(r.failures).toEqual([]);
  });
});
