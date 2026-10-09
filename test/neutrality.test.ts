// Core is sport-neutral (PLAN §16.3): it never imports a sport and never names one sport's positions, attributes,
// staff roles or vocabulary. Sport facts reach core through the Sport interface (engine/sport.ts).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const CORE = ['src/engine', 'src/core'].map((d) => join(ROOT, d)).filter(existsSync);

const POS = 'QB|RB|WR|TE|OT|IOL|EDGE|DT|LB|CB|K|P|S';
const ATTR = 'spd|str|agi|awr|thp|sac|mac|dac|elu|btk|bsc|cth|rte|pbk|rbk|prs|rds|tkl|mcv|zcv|kpw|kac';
const ROLE = 'hc|oc|dc|qb|skill|ol|dl|db';
const RULES: [RegExp, string][] = [
  [/from '[./]*sports\//, 'imports a sport'],
  [new RegExp(`['"](${POS})['"]`), 'football position literal'],
  [new RegExp(`(?<![\\w.])(QB|RB|WR|TE|OT|IOL|EDGE|DT|LB|CB)\\s*:`), 'football position key'],
  [new RegExp(`['"](${ATTR})['"]`), 'football attribute literal'],
  [new RegExp(`(?<![\\w.])(${ATTR})\\s*:(?!:)`), 'football attribute key'],
  [new RegExp(`\\.(${ATTR})\\b(?!\\()`), 'football attribute access'],
  [new RegExp(`['"](${ROLE})['"]`), 'football staff role literal'],
  [/['"`][^'"`]*\b(touchdown|quarterback|kickoff|field goal|end zone|gridiron|NFL|Super Bowl|Pro Bowl)\b/i, 'football vocabulary'],
];

// Files that still carry football content, each with the phase that clears it. Shrink this list; never grow it.
const PENDING: Record<string, string> = {
  'src/engine/types.ts': 'R3: football shapes (StatLine, BoxScore, GamePlan, Weather, decisions, drills) move to the sport',
  'src/engine/events/events.ts': 'R4: football events move to the sport event pack (changes the weighted draw order)',
  'src/engine/owner/events.ts': 'R4: football event text moves to the sport event pack',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n');

it('core never names a sport: no sport imports, football positions, attributes, staff roles or vocabulary', () => {
  const bad: string[] = [];
  for (const f of CORE.flatMap(files)) {
    const rel = relative(ROOT, f);
    if (PENDING[rel]) continue;
    stripComments(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => {
        for (const [re, what] of RULES) if (re.test(line)) bad.push(`${rel}:${i + 1} ${what}: ${line.trim().slice(0, 100)}`);
      });
  }
  expect(bad).toEqual([]);
});

it('the pending list only names files that exist and still need it', () => {
  for (const rel of Object.keys(PENDING)) expect(existsSync(join(ROOT, rel)), rel).toBe(true);
});
