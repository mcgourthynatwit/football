import { describe, expect, it } from 'vitest';
import { Rng } from '../../../engine/core/rng';
import { testLeague } from '../../../../test/fixtures';
import type { League } from '../../../engine/types';
import type { FootballPos as Pos } from '../keys';
import { buildSimTeam } from './build';
import { GameSim } from './moments';
import type { MomentLevel } from './moments';
import type { MomentKind } from '../types';
import { asGameId } from '../../../engine/ids';

const league = testLeague('moments', 'X', { priorSeason: false });

type Policy = 'rec' | 'random' | 'first';

function focusGame(l: League, i: number, pos: Pos, read: number, level: MomentLevel = 'key'): GameSim {
  const r = new Rng('moments').fork('game', i);
  const sim = new GameSim({
    home: buildSimTeam(l, l.teams[i % 32]!, r.fork('h'), { isUser: false, playoff: false }),
    away: buildSimTeam(l, l.teams[(i * 7 + 3) % 32]!, r.fork('a'), { isUser: false, playoff: false }),
    rng: r.fork('s'),
    weather: 'clear',
    recordLog: true,
  });
  sim.focus = { playerId: sim.teams[0].g[pos][0]!.id, read, level, side: 0 };
  return sim;
}

function run(sim: GameSim, policy: Policy, rng = new Rng('policy')) {
  let guard = 0;
  while (!sim.isOver() && guard++ < 10000) {
    const d = sim.pending;
    if (d) sim.decide(policy === 'rec' ? d.recommended : policy === 'first' ? d.options[0]!.id : rng.pick(d.options).id);
    else sim.step();
  }
  return sim;
}

describe('player moments', () => {
  it('pause the focus QB and RB on key snaps, and games still finish', () => {
    for (const pos of ['QB', 'RB'] as const) {
      const sim = run(focusGame(league, 1, pos, 0.5), 'rec');
      expect(sim.isOver()).toBe(true);
      expect(sim.moments.length).toBeGreaterThan(pos === 'QB' ? 8 : 2);
      const kinds = new Set(sim.moments.map((m) => m.kind));
      if (pos === 'QB') expect(kinds.has('qbRead')).toBe(true);
      else expect(kinds.has('rbHole')).toBe(true);
      for (const m of sim.moments) expect(m.outcome).toBeTruthy();
    }
  });

  it('are deterministic given the same choices', () => {
    const a = run(focusGame(league, 2, 'QB', 0.4, 'more'), 'random', new Rng('same'));
    const b = run(focusGame(league, 2, 'QB', 0.4, 'more'), 'random', new Rng('same'));
    expect(a.log).toEqual(b.log);
    expect(a.moments).toEqual(b.moments);
  });

  it('survive a snapshot taken mid-snap', () => {
    const live = focusGame(league, 3, 'QB', 0.6, 'all');
    while (!live.pending) live.step();
    live.decide(live.pending.recommended);
    while (!live.pending) live.step(); // a second moment, likely mid-play
    const snap = JSON.parse(JSON.stringify(live.snapshot(asGameId(99))));
    const resumed = focusGame(league, 3, 'QB', 0.6, 'all');
    expect(resumed.restore(snap)).toBe(true);
    run(live, 'rec');
    run(resumed, 'rec');
    expect(resumed.log).toEqual(live.log);
    expect(resumed.moments).toEqual(live.moments);
  });

  it('reward good decisions: the recommended read beats random choices', () => {
    let rec = 0;
    let rnd = 0;
    for (let i = 0; i < 40; i++) {
      rec += run(focusGame(league, i, 'QB', 0.5), 'rec').score[0];
      rnd += run(focusGame(league, i, 'QB', 0.5), 'random', new Rng(`r${i}`)).score[0];
    }
    expect(rec).toBeGreaterThan(rnd * 1.2);
  });

  it('reward read quality: a sharper reader grades out better and throws fewer picks', () => {
    const tally = (read: number) => {
      let good = 0;
      let graded = 0;
      let ints = 0;
      for (let i = 0; i < 60; i++) {
        const sim = run(focusGame(league, i, 'QB', read, 'all'), 'rec');
        good += sim.moments.filter((m) => m.good === true).length;
        graded += sim.moments.filter((m) => m.good !== null).length;
        ints += sim.box.players[sim.focus!.playerId]!.pint;
      }
      return { good: good / graded, ints };
    };
    const low = tally(0.05);
    const high = tally(0.95);
    expect(high.good).toBeGreaterThan(low.good + 0.03);
    expect(high.ints).toBeLessThan(low.ints);
  });

  it('have no dominant option: each kind has more than one best answer by the truth', () => {
    const best = new Map<MomentKind, Map<string, number>>();
    for (let i = 0; i < 30; i++) {
      for (const pos of ['QB', 'RB'] as const) {
        const sim = run(focusGame(league, i, pos, 0.5, 'all'), 'first');
        for (const m of sim.moments) {
          const byKind = best.get(m.kind) ?? new Map<string, number>();
          // Reads name the receiver: group targets by position (WR, TE, RB checkdown) against throw away / run.
          const opt = m.kind === 'qbRead' ? (/\((RB|WR|TE)\)/.exec(m.best)?.[1] ?? m.best.split(' (')[0]!) : m.best.split(' (')[0]!;
          byKind.set(opt, (byKind.get(opt) ?? 0) + 1);
          best.set(m.kind, byKind);
        }
      }
    }
    for (const kind of ['qbAudible', 'qbPocket', 'qbRead', 'rbHole', 'rbContact'] as const) {
      const counts = [...(best.get(kind)?.values() ?? [])];
      const total = counts.reduce((a, b) => a + b, 0);
      expect(counts.length, kind).toBeGreaterThanOrEqual(2);
      expect(Math.max(...counts) / total, kind).toBeLessThan(0.9);
    }
  });
});
