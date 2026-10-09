import { describe, expect, it } from 'vitest';
import { Rng } from '../../../engine/core/rng';
import { testLeague } from '../../../../test/fixtures';
import { buildSimTeam } from './build';
import { GameSim } from './game';
import { CONFIG } from '../../../engine/config/balance';
import { liveLine, spreadFor, trueLine, type Line } from './line';
import { expectedPoints } from './wp';

function fitSlope(xs: number[], ys: number[]) {
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * (ys[i]! - my);
    sxx += (x - mx) ** 2;
  });
  return { slope: sxy / sxx, bias: my - mx };
}

function newSim(seed: string) {
  const lg = testLeague(seed);
  const r = new Rng(seed);
  return new GameSim({
    home: buildSimTeam(lg, lg.teams[0]!, r.fork('h'), {
      isUser: false,
      playoff: false,
    }),
    away: buildSimTeam(lg, lg.teams[1]!, r.fork('a'), {
      isUser: false,
      playoff: false,
    }),
    rng: r.fork('s'),
    weather: 'clear',
  });
}

describe('point spread and over/under', () => {
  it('the pregame line is unbiased and scaled to simulated results', () => {
    const lines: Line[] = [];
    const margins: number[] = [];
    const totals: number[] = [];
    for (const seed of ['line-a', 'line-b', 'line-c', 'line-d', 'line-e', 'line-f']) {
      const lg = testLeague(seed);
      const rng = new Rng(seed).fork('games');
      for (let i = 0; i < 600; i++) {
        const g = rng.fork(i);
        const h = g.int(0, 31);
        let a = g.int(0, 30);
        if (a >= h) a++;
        const home = lg.teams[h]!;
        const away = lg.teams[a]!;
        const sim = new GameSim({
          home: buildSimTeam(lg, home, g.fork('h'), {
            isUser: false,
            playoff: false,
          }),
          away: buildSimTeam(lg, away, g.fork('a'), {
            isUser: false,
            playoff: false,
          }),
          rng: g.fork('sim'),
          weather: 'clear',
        });
        sim.simToEnd();
        lines.push(trueLine(lg, home, away));
        margins.push(sim.score[0] - sim.score[1]);
        totals.push(sim.score[0] + sim.score[1]);
      }
    }
    const m = fitSlope(
      lines.map((l) => l.homeMargin),
      margins,
    );
    const t = fitSlope(
      lines.map((l) => l.total),
      totals,
    );
    expect(Math.abs(m.bias)).toBeLessThan(1);
    expect(m.slope).toBeGreaterThan(0.85);
    expect(m.slope).toBeLessThan(1.15);
    expect(Math.abs(t.bias)).toBeLessThan(1.5);
    // O/U varies little within a league (SD ~4.5 pts vs ~13 pts of game noise), so its slope is noisy
    // league to league (0.9–1.5 per league); this band is ~3 SE for six pooled leagues.
    expect(t.slope).toBeGreaterThan(0.75);
    expect(t.slope).toBeLessThan(1.35);
  });

  it('live line starts from the pregame line and ends at the final score', () => {
    const sim = newSim('live');
    const pre: Line = { homeMargin: 4, total: 45 };
    sim.linePrior = pre.homeMargin;
    const start = liveLine(sim, pre);
    // Before kickoff the receiving team holds the value of a fresh possession on top of the spread.
    const kick = expectedPoints(CONFIG.sim.wp.kickoffBall);
    expect(start.homeMargin).toBeCloseTo(4 + (sim.kicker === 1 ? kick : -kick));
    expect(start.total).toBeCloseTo(45);
    sim.simToEnd();
    const end = liveLine(sim, pre);
    expect(end.homeMargin).toBe(sim.score[0] - sim.score[1]);
    expect(end.total).toBe(sim.score[0] + sim.score[1]);
  });

  it('the spread shifts win probability, and fades as the clock runs', () => {
    const sim = newSim('prior');
    sim.phase = 'scrimmage';
    sim.poss = 0;
    sim.ballOn = 50;
    const even = sim.winProbFor(0);
    sim.linePrior = 7;
    const fav = sim.winProbFor(0);
    expect(fav).toBeGreaterThan(even + 0.1);
    expect(sim.winProbFor(1)).toBeCloseTo(1 - fav);
    sim.q = 4;
    sim.clock = 60;
    sim.linePrior = 0;
    const lateEven = sim.winProbFor(0);
    sim.linePrior = 7;
    expect(sim.winProbFor(0) - lateEven).toBeLessThan(fav - even);
  });

  it('possession deep in opponent territory moves the line toward the offense', () => {
    const sim = newSim('poss');
    const pre: Line = { homeMargin: 0, total: 44 };
    sim.phase = 'scrimmage';
    sim.poss = 0;
    sim.ballOn = 90;
    const redZone = liveLine(sim, pre);
    sim.ballOn = 5;
    const backedUp = liveLine(sim, pre);
    expect(redZone.homeMargin).toBeGreaterThan(backedUp.homeMargin + 4);
    expect(redZone.total).toBeGreaterThan(backedUp.total);
    expect(redZone.homeWp).toBeGreaterThan(backedUp.homeWp);
  });

  it('spreadFor uses betting sign and half points', () => {
    expect(spreadFor(3.3, 0)).toBe(-3.5);
    expect(spreadFor(3.3, 1)).toBe(3.5);
    expect(spreadFor(0.1, 0)).toBe(-0);
  });
});
