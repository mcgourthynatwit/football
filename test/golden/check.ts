// Shared by the per-run golden tests (one file each, so vitest runs them in parallel). PLAN §16.5.
import { expect } from 'vitest';
import { firstDiff, readBaseline, RUNS, runGolden } from '../../tools/golden';

export function checkGolden(name: string) {
  const spec = RUNS.find((r) => r.name === name)!;
  const diff = firstDiff(name, runGolden(spec), readBaseline(1)?.[name]);
  // A difference means behavior changed. Before R4 that's a bug in the refactor; see `npx tsx tools/golden.ts`.
  expect(diff).toBeNull();
}
