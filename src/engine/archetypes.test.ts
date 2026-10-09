import { describe, expect, it } from 'vitest';
import { archetypeOf, classifyArchetype, WELL_ROUNDED } from './archetypes';
import { Rng } from './core/rng';
import { makeRatings } from '../sports/football/gen';
import { keyAttrs, posOverall } from './ratings';
import { POSITIONS } from '../sports/football/keys';
import { ARCHETYPES } from '../sports/football/archetypes';
import { football } from '../sports/football';

describe('archetypes', () => {
  it('only tilt attributes that count toward the position overall', () => {
    for (const pos of POSITIONS) for (const a of ARCHETYPES[pos]) for (const k of Object.keys(a.tilt)) expect(keyAttrs(football, pos)).toContain(k);
  });

  it('change the profile, not the overall, and read back from the ratings they shaped', () => {
    const rng = new Rng('arch-test');
    for (const pos of POSITIONS)
      for (const a of ARCHETYPES[pos]) {
        let hits = 0;
        const n = 200;
        for (let i = 0; i < n; i++) {
          const r = makeRatings(football, rng, pos, 70, a);
          expect(Math.abs(posOverall(football, r, pos) - 70)).toBeLessThan(0.5);
          if (archetypeOf(football, r, pos).id === a.id) hits++;
        }
        expect(hits / n, `${pos} ${a.name}`).toBeGreaterThan(0.6);
      }
  });

  it('reads a flat profile as well-rounded', () => {
    expect(classifyArchetype(football, 'QB', () => 70)).toBe(WELL_ROUNDED);
  });
});
