import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/core/rng';
import { generateLeague } from '../src/engine/gen/league';
import { makeSchedule } from '../src/engine/season/schedule';

describe('schedule', () => {
  for (const seed of ['a', 'b', 'c']) {
    it(`is valid for seed ${seed} across 3 seasons`, () => {
      const lg = generateLeague(seed);
      for (let y = 0; y < 3; y++) {
        lg.season = 2027 + y;
        const games = makeSchedule(lg, new Rng(seed).fork(y));
        expect(games.length).toBe(272);
        const perTeam = new Map<number, number>();
        const home = new Map<number, number>();
        const weekTeams = new Map<number, Set<number>>();
        for (const g of games) {
          perTeam.set(g.home, (perTeam.get(g.home) ?? 0) + 1);
          perTeam.set(g.away, (perTeam.get(g.away) ?? 0) + 1);
          home.set(g.home, (home.get(g.home) ?? 0) + 1);
          const s = weekTeams.get(g.week) ?? new Set();
          expect(s.has(g.home) || s.has(g.away)).toBe(false);
          s.add(g.home);
          s.add(g.away);
          weekTeams.set(g.week, s);
          expect(g.home).not.toBe(g.away);
        }
        for (let t = 0; t < 32; t++) {
          expect(perTeam.get(t)).toBe(17);
          expect(home.get(t)! >= 8 && home.get(t)! <= 9).toBe(true);
        }
        expect(weekTeams.size).toBe(18);
      }
    });
  }
});
