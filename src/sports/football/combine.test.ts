import { describe, expect, it } from 'vitest';
import { athleticScore, DRILLS, drillPercentile, drillValue } from './combine';
import { testLeague } from '../../../test/fixtures';
import { fbPlayer } from './types';

describe('combine', () => {
  const lg = testLeague('combine', 'x', { priorSeason: false });
  const players = Object.values(lg.players);

  it('hides every drill until a prospect is measured', () => {
    const p = players.find((x) => x.status === 'prospect')!;
    expect(p.measured).toBe(false);
    for (const d of DRILLS) expect(drillValue(p, d.key)).toBeUndefined();
    expect(athleticScore(lg, p)).toBeUndefined();
  });

  it('scores measured players 0-10 against their position, centred near 5', () => {
    const scores = players.map((p) => athleticScore(lg, p)).filter((x): x is number => x !== undefined);
    expect(scores.length).toBeGreaterThan(1500);
    expect(Math.min(...scores)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...scores)).toBeLessThanOrEqual(10);
    expect(Math.abs(scores.reduce((a, b) => a + b, 0) / scores.length - 5)).toBeLessThan(0.3);
  });

  it('a faster time is a higher percentile', () => {
    const wrs = players.filter((p) => p.pos === 'WR' && p.measured).sort((a, b) => fbPlayer(a).drills!.cone - fbPlayer(b).drills!.cone);
    expect(drillPercentile(lg, wrs[0]!, 'cone')!).toBeGreaterThan(drillPercentile(lg, wrs.at(-1)!, 'cone')!);
  });

  it('agility shows up in the agility drills', () => {
    const lb = players.filter((p) => p.pos === 'LB' && fbPlayer(p).drills);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const quick = lb.filter((p) => p.ratings.agi >= 70);
    const slow = lb.filter((p) => p.ratings.agi < 60);
    expect(mean(quick.map((p) => fbPlayer(p).drills!.cone))).toBeLessThan(mean(slow.map((p) => fbPlayer(p).drills!.cone)) - 0.1);
    expect(mean(quick.map((p) => fbPlayer(p).drills!.shuttle))).toBeLessThan(mean(slow.map((p) => fbPlayer(p).drills!.shuttle)));
  });
});
