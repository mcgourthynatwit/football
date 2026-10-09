// Generated leagues cached on disk for tests. Generating a league with its prior season takes ~2.5 s; loading
// one back takes ~20 ms. Each call returns an independent copy of what `generateLeague` returns for those arguments.
//
// Cache key, by FIXTURE_KEY:
// - `source` (default): a hash of the engine source. Always correct; any engine edit regenerates every fixture.
// - `golden` (`npm run test:fast`): a hash of test/golden.json and the save types. For behavior-preserving refactors (PLAN §16.5),
//   generation output doesn't change, so the cache survives engine edits. That's safe because the golden tests
//   generate their leagues fresh and fail if generation changed. Run plain `npm test` before committing.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import v8 from 'node:v8';
import { invalidateCaches } from '../src/engine/core/cache';
import { generateLeague, type GenerateOptions } from '../src/engine/gen/league';
import type { League } from '../src/engine/types';

const ROOT = join(import.meta.dirname, '..');
const DIR = join(ROOT, '.cache', 'leagues');
const MODE = process.env.FIXTURE_KEY === 'golden' ? 'golden' : 'source';

let keyPrefix: string | null = null;

function prefix(): string {
  if (keyPrefix) return keyPrefix;
  const h = createHash('sha1');
  // The save shape (types) too: a refactor can add a field without changing any outcome.
  if (MODE === 'golden')
    for (const f of ['test/golden.json', 'src/engine/types.ts'])
      if (existsSync(join(ROOT, f))) h.update(readFileSync(join(ROOT, f)));
      else {
        const walk = (dir: string) => {
          for (const name of readdirSync(dir).sort()) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path);
            else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) h.update(path.slice(ROOT.length)).update(readFileSync(path));
          }
        };
        for (const d of ['engine', 'core', 'sports']) if (existsSync(join(ROOT, 'src', d))) walk(join(ROOT, 'src', d)); // every engine directory (PLAN §16.3)
      }
  return (keyPrefix = `${MODE}-${h.digest('hex').slice(0, 16)}`);
}

/** `generateLeague(seed, coachName, opts)`, served from the disk cache when its key still matches. */
export function testLeague(seed: string, coachName = 'You', opts: GenerateOptions = {}): League {
  const pre = prefix();
  const key = createHash('sha1')
    .update(JSON.stringify([seed, coachName, opts]))
    .digest('hex')
    .slice(0, 16);
  const file = join(DIR, `${pre}-${key}.bin`);
  try {
    const l = v8.deserialize(readFileSync(file)) as League;
    invalidateCaches(); // engine caches key on league and player ids, which every generated league reuses
    return l;
  } catch {
    // Missing or unreadable: generate and store it.
  }
  const l = generateLeague(seed, coachName, opts);
  mkdirSync(DIR, { recursive: true });
  pruneStale(pre);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, v8.serialize(l));
  renameSync(tmp, file); // atomic, so a parallel worker never reads half a file
  return l;
}

let pruned = false;

/** Fixtures of this mode under an older key can never be read again: drop them (once per process). */
function pruneStale(pre: string) {
  if (pruned) return;
  pruned = true;
  for (const name of readdirSync(DIR)) if (name.startsWith(`${MODE}-`) && !name.startsWith(`${pre}-`)) rmSync(join(DIR, name), { force: true });
}
