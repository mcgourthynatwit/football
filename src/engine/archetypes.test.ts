import { describe, expect, it } from 'vitest';
import { ARCHETYPES, archetypeOf, classifyArchetype, WELL_ROUNDED } from './archetypes';
import { Rng } from './core/rng';
import { makeRatings } from './gen/players';
import { keyAttrs, posOverall } from './ratings';
import { POSITIONS } from './types';

describe('archetypes', () => {
  it('only tilt attributes that count toward the position overall', () => {
    for (const pos of POSITIONS) for (const a of ARCHETYPES[pos]) for (const k of Object.keys(a.tilt)) expect(keyAttrs(pos)).toContain(k);
  });

  it('change the profile, not the overall, and read back from the ratings they shaped', () => {
    const rng = new Rng('arch-test');
    for (const pos of POSITIONS)
      for (const a of ARCHETYPES[pos]) {
        let hits = 0;
        const n = 200;
        for (let i = 0; i < n; i++) {
          const r = makeRatings(rng, pos, 70, a);
          expect(Math.abs(posOverall(r, pos) - 70)).toBeLessThan(0.5);
          if (archetypeOf(r, pos).id === a.id) hits++;
        }
        expect(hits / n, `${pos} ${a.name}`).toBeGreaterThan(0.6);
      }
  });

  it('reads a flat profile as well-rounded', () => {
    expect(classifyArchetype('QB', () => 70)).toBe(WELL_ROUNDED);
  });
});
