import { describe, expect, it } from 'vitest';
import { FB } from './balance';
import { invalidateCaches } from '../../engine/core/cache';
import { setUserTeam } from '../../engine/gen/league';
import { testLeague } from '../../../test/fixtures';
import { perceivedOverall } from '../../engine/perception';
import { applyPositionChange, conversion, positionFit } from './position-change';
import { posOverall } from '../../engine/ratings';
import type { League, Player, Pos } from '../../engine/types';
import { football } from '.';
import { teamPlayers } from '../../engine/roster';
import { asTeamId } from '../../engine/ids';
import { fbPlan, fbPlayer } from './types';

const USER = asTeamId(3);
function setup(): League {
  const l = testLeague('pos-change', 'x', { priorSeason: false });
  setUserTeam(l, USER);
  return l;
}
const first = (l: League, pos: Pos): Player => teamPlayers(l, USER).find((p) => p.pos === pos)!;

describe('position changes', () => {
  it('only allow realistic moves', () => {
    const l = setup();
    const qb = first(l, 'QB');
    expect(applyPositionChange(l, qb, 'OT')).toMatch(/realistic/);
    expect(qb.pos).toBe('QB');
    const k = first(l, 'K');
    expect(applyPositionChange(l, k, 'P')).toBeNull();
    expect(k.pos).toBe('P');
  });

  it('do what the preview projected', () => {
    const l = setup();
    for (const [from, to] of [
      ['CB', 'S'],
      ['LB', 'EDGE'],
      ['OT', 'IOL'],
      ['EDGE', 'DT'],
    ] as [Pos, Pos][]) {
      const p = first(l, from);
      const preview = positionFit(l, USER, p, to).est.mean;
      applyPositionChange(l, p, to);
      invalidateCaches();
      expect(Math.abs(perceivedOverall(l, USER, p).mean - preview), `${from}>${to}`).toBeLessThan(0.3);
      expect(p.potential).toBeGreaterThanOrEqual(posOverall(football, p.ratings, to));
    }
  });

  it('favor the bigger, zone-savvy corner at safety', () => {
    const l = setup();
    const cb = first(l, 'CB');
    const base = { ...cb.ratings };
    const at = (weight: number, zone: number, man: number) => {
      cb.ratings = { ...base, zcv: zone, mcv: man };
      cb.weight = weight;
      invalidateCaches();
      return positionFit(l, USER, cb, 'S').gain;
    };
    expect(at(206, 75, 75)).toBeGreaterThan(at(178, 75, 75));
    expect(at(195, 85, 65)).toBeGreaterThan(at(195, 65, 85));
  });

  it("can't pump ratings by flipping back and forth", () => {
    const l = setup();
    const cb = first(l, 'CB');
    const r0 = { ...cb.ratings };
    const cost = FB.positionChange.moves.CB.S;
    for (let i = 0; i < 4; i++) {
      applyPositionChange(l, cb, 'S');
      applyPositionChange(l, cb, 'CB');
    }
    expect(cb.pos).toBe('CB');
    expect(cb.ratings.awr).toBeCloseTo(Math.max(15, r0.awr - cost), 5);
    const P = FB.positionChange;
    // Body changes trade strength for speed along a fixed line; nothing else moves once he's back.
    expect(cb.ratings.str - r0.str).toBeLessThanOrEqual(P.maxBodyChange * P.strPerLb + 1e-9);
    for (const a of ['mcv', 'zcv', 'tkl', 'rds', 'cth'] as const) expect(cb.ratings[a]).toBeCloseTo(r0[a], 5);
    expect(fbPlayer(cb).posPenalty ?? 0).toBe(0);
  });

  it('keep the depth chart consistent', () => {
    const l = setup();
    const team = l.teams[USER]!;
    const wr = first(l, 'WR');
    fbPlan(team).featured = [wr.id];
    applyPositionChange(l, wr, 'CB');
    expect(team.depth.WR).not.toContain(wr.id);
    expect(team.depth.CB).toContain(wr.id);
    expect(fbPlan(team).featured).not.toContain(wr.id);
    expect(conversion(wr, 'WR').learnCost).toBe(0);
  });
});
