// Hard rule 1 (engine purity), enforced until ESLint exists: the engine runs unchanged in Node, and every random
// draw goes through Rng. Applies to every engine directory, including src/core and src/sports once they exist (PLAN §16).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const ENGINE_DIRS = ['src/engine', 'src/core', 'src/sports'].map((d) => join(ROOT, d)).filter(existsSync);

const RULES: [RegExp, string][] = [
  [/Math\.random/, 'Math.random (use the Rng you were handed)'],
  [/\bDate\b/, 'Date'],
  [/performance\.now/, 'performance.now'],
  [/\b(document|window|localStorage|navigator)\.[A-Za-z]/, 'DOM API'],
  [/from '(react|react-dom|dexie|zustand)/, 'UI or storage library import'],
  [/from '[./]*(ui|store|worker|server)\//, 'import from src/ui, src/store, src/worker or server'],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

it('engine code is pure: no Math.random, clocks, DOM or UI/storage imports', () => {
  const bad: string[] = [];
  for (const f of ENGINE_DIRS.flatMap(files))
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return; // comments may name what's forbidden
        for (const [re, what] of RULES) if (re.test(line)) bad.push(`${relative(ROOT, f)}:${i + 1} ${what}`);
      });
  expect(bad).toEqual([]);
});
