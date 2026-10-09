import { expect, it } from 'vitest';
import { generateLeague } from '../src/engine/gen/league';
import { testLeague } from './fixtures';

// JSON, not v8 bytes: V8 encodes the same number differently (small int vs double) depending on how it was computed.
it('a cached test league is exactly the league generateLeague builds', () => {
  const cached = testLeague('fixture-fidelity', 'x', { priorSeason: false });
  const again = testLeague('fixture-fidelity', 'x', { priorSeason: false }); // served from disk on the second call at the latest
  const fresh = JSON.stringify(generateLeague('fixture-fidelity', 'x', { priorSeason: false }));
  expect(JSON.stringify(cached)).toBe(fresh);
  expect(JSON.stringify(again)).toBe(fresh);
  expect(again).not.toBe(cached); // independent copies
});
