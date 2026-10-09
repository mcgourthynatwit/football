import { describe, expect, it } from 'vitest';
import { Rng } from '../../../engine/core/rng';
import { FB } from '../balance';
import { testLeague } from '../../../../test/fixtures';
import { buildSimTeam } from './build';
import { PlaySim } from './plays';
import { trueLine } from './line';
import { winProb, winProbKickoff, winProbTry, wpText } from './wp';

describe('win probability model', () => {
  it('is symmetric between the two sides', () => {
    for (const [lead, secs, ballOn, edge] of [
      [3, 1200, 40, 2.5],
      [-8, 95, 70, -4],
      [0, 3600, 25, 0],
    ] as const) {
      expect(winProb(lead, secs, true, ballOn, edge) + winProb(-lead, secs, false, ballOn, -edge)).toBeCloseTo(1, 9);
    }
  });

  it('keeps a late one-score lead uncertain and separates one score from two', () => {
    expect(winProb(7, 180, false, 25)).toBeLessThan(0.92);
    expect(winProb(7, 180, false, 25)).toBeGreaterThan(0.75);
    // Down 8 needs a TD and two; down 9 needs two scores.
    expect(winProb(9, 120, false, 25) - winProb(8, 120, false, 25)).toBeGreaterThan(0.015);
    expect(winProb(4, 120, false, 25) - winProb(3, 120, false, 25)).toBeGreaterThan(0.03);
  });

  it('shrinks a drive’s scoring odds as the half runs out', () => {
    expect(winProb(-4, 10, true, 30)).toBeLessThan(winProb(-4, 100, true, 30));
    expect(winProb(-4, 100, true, 30)).toBeLessThan(winProb(-4, 600, true, 30));
  });

  it('the scorer takes the better try: two when down 2 late, the kick when tied late', () => {
    const xp = FB.sim.xpProb;
    const two = FB.sim.wp.twoPt;
    const after = (lead: number) => winProbKickoff(lead, 20, false);
    expect(winProbTry(-2, 20, true)).toBeCloseTo(Math.max(xp * after(-1) + (1 - xp) * after(-2), two * after(0) + (1 - two) * after(-2)), 9);
    expect(winProbTry(-2, 20, true)).toBeCloseTo(two * after(0) + (1 - two) * after(-2), 9);
    expect(winProbTry(0, 20, true)).toBeCloseTo(xp * after(1) + (1 - xp) * after(0), 9);
  });

  it('the spread favors the stronger side, less as the clock runs', () => {
    const early = winProbKickoff(0, 3600, true, 7) - winProbKickoff(0, 3600, true, 0);
    const late = winProb(0, 120, true, 25, 7) - winProb(0, 120, true, 25, 0);
    expect(early).toBeGreaterThan(0.1);
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(early);
  });

  it('is symmetric with down, distance and the second-half kickoff too', () => {
    for (const [lead, secs, ballOn, edge, down, toGo, r2] of [
      [3, 2400, 40, 2.5, 3, 7, true],
      [-8, 95, 70, -4, 4, 2, false],
      [0, 3600, 25, 0, 1, 10, false],
    ] as const) {
      expect(winProb(lead, secs, true, ballOn, edge, down, toGo, r2) + winProb(-lead, secs, false, ballOn, -edge, down, toGo, !r2)).toBeCloseTo(1, 9);
    }
  });

  // Halftime resets possession to the second-half receiver. The old single chain of drives gave whoever had the
  // ball first an extra drive: about 55% for the opening receiver of an even game.
  it('an even game is a coin flip at the opening kickoff', () => {
    expect(winProbKickoff(0, 3600, true, 0, false)).toBeGreaterThan(0.48);
    expect(winProbKickoff(0, 3600, true, 0, false)).toBeLessThan(0.52);
    // Getting the ball back after halftime is worth something in a tie game, but not a full extra drive.
    expect(winProb(0, 2000, true, 25, 0, 1, 10, true)).toBeGreaterThan(winProb(0, 2000, true, 25, 0, 1, 10, false));
    expect(winProbKickoff(0, 1800, true, 0)).toBeLessThan(0.58);
  });

  it('reads down and distance: a 4th-and-long is worth less than a 1st-and-10 at the same spot', () => {
    const at = (down: number, toGo: number) => winProb(-3, 900, true, 45, 0, down, toGo);
    expect(at(1, 10)).toBeGreaterThan(at(3, 10));
    expect(at(3, 2)).toBeGreaterThan(at(3, 12));
    expect(at(3, 12)).toBeGreaterThan(at(4, 12));
    expect(at(1, 10) - at(4, 12)).toBeGreaterThan(0.03);
  });

  it('live odds never read 0% or 100% until the game is over', () => {
    expect(wpText(0.9996)).toBe('>99%');
    expect(wpText(0.0004)).toBe('<1%');
    expect(wpText(0.994)).toBe('99%');
    expect(wpText(1, true)).toBe('100%');
    expect(wpText(0, true)).toBe('0%');
  });

  it('is calibrated late in simulated games: near-certain calls hold up', () => {
    const lg = testLeague('wp-reliability');
    let n = 0;
    let pSum = 0;
    let wins = 0;
    for (let i = 0; i < 300; i++) {
      const g = new Rng('wp-reliability').fork(i);
      const h = g.int(0, 31);
      let a = g.int(0, 30);
      if (a >= h) a++;
      const sim = new PlaySim({
        home: buildSimTeam(lg, lg.teams[h]!, g.fork('h'), { isUser: false, playoff: false }),
        away: buildSimTeam(lg, lg.teams[a]!, g.fork('a'), { isUser: false, playoff: false }),
        rng: g.fork('sim'),
        weather: 'clear',
      });
      sim.linePrior = trueLine(lg, lg.teams[h]!, lg.teams[a]!).homeMargin;
      const calls: [0 | 1, number][] = [];
      while (sim.step()) {
        if (sim.secsLeft() > 600 || sim.q > 4) continue;
        const p = sim.winProbFor(0);
        if (p >= 0.97) calls.push([0, p]);
        else if (p <= 0.03) calls.push([1, 1 - p]);
      }
      for (const [side, p] of calls) {
        n++;
        pSum += p;
        wins += sim.score[side] > sim.score[side === 0 ? 1 : 0] ? 1 : sim.score[0] === sim.score[1] ? 0.5 : 0;
      }
    }
    // The old normal-margin model blew ~1.4% of its 99%+ calls here against a predicted 0.2%. The model runs about
    // 0.3 points overconfident on 1,500-game samples, and 300 games carry about ±0.4 points of league and seed noise
    // (PLAN §16.6 R4), so the band is 0.8: still well inside the 1.2-point miss it guards against.
    expect(n).toBeGreaterThan(5000);
    expect(Math.abs(wins / n - pSum / n)).toBeLessThan(0.008);
  });

  // A calibrated WP doesn't drift on average from one snap to the next. Ignoring down and distance gave a sawtooth:
  // +0.5% per 1st-3rd down snap for the offense, then -2.2% on 4th down.
  it('has no drift from snap to snap on any down', () => {
    const lg = testLeague('wp-drift');
    const drift = [0, 0, 0, 0, 0];
    const n = [0, 0, 0, 0, 0];
    for (let i = 0; i < 150; i++) {
      const g = new Rng('wp-drift').fork(i);
      const h = g.int(0, 31);
      let a = g.int(0, 30);
      if (a >= h) a++;
      const sim = new PlaySim({
        home: buildSimTeam(lg, lg.teams[h]!, g.fork('h'), { isUser: false, playoff: false }),
        away: buildSimTeam(lg, lg.teams[a]!, g.fork('a'), { isUser: false, playoff: false }),
        rng: g.fork('sim'),
        weather: 'clear',
      });
      sim.linePrior = trueLine(lg, lg.teams[h]!, lg.teams[a]!).homeMargin;
      let prev: { side: 0 | 1; p: number; d: number } | null = null;
      while (sim.phase !== 'over') {
        const d = sim.phase === 'scrimmage' ? sim.down : 0;
        if (prev) {
          drift[prev.d]! += sim.winProbFor(prev.side) - prev.p;
          n[prev.d]!++;
        }
        prev = { side: sim.poss, p: sim.winProbFor(sim.poss), d };
        sim.step();
      }
    }
    for (const d of [1, 2, 3]) expect(Math.abs(drift[d]! / n[d]!)).toBeLessThan(0.0025);
    expect(Math.abs(drift[4]! / n[4]!)).toBeLessThan(0.012);
  });
});
