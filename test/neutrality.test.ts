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
    stripComments(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => {
        for (const [re, what] of RULES) if (re.test(line)) bad.push(`${rel}:${i + 1} ${what}: ${line.trim().slice(0, 100)}`);
      });
  }
  expect(bad).toEqual([]);
});

// Modes are plugins (PLAN §16.3): core systems ask modes/mode.ts's generic questions instead of checking which mode is on.
const MODE_HOMES = ['src/engine/modes/', 'src/engine/owner/', 'src/engine/career/'];
const MODE_CHECK = /isOwnerMode|ownerOf\(|isCareerPlayer|\.mode\s*(===|!==)\s*'(owner|career|coach)'|\b(l|league|lg)\.mode\s*\?\?|\b(l|league|lg)\.(career|owner)\b/;

it('core systems never check the mode: they ask the mode plugin', () => {
  const bad: string[] = [];
  for (const f of CORE.flatMap(files)) {
    const rel = relative(ROOT, f);
    if (MODE_HOMES.some((h) => rel.startsWith(h))) continue;
    stripComments(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => MODE_CHECK.test(line) && bad.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`));
  }
  expect(bad).toEqual([]);
});

// The generic UI and the store (PLAN §16.6 R6): sport widgets come from the registry (src/ui/sport-ui.ts) and sport
// facts from the Sport, so no generic page names a sport, its positions, stat keys or staff roles, or its vocabulary.
const UI_DIRS = ['src/ui', 'src/store'].map((d) => join(ROOT, d));
const STAT = 'py|ry|recy|ptd|rtd|rectd|sacks|dint|pint|pc|ra|rec|tg|tkl|fgm|fga|xpm|xpa|pun|puny|sk|fum|pd|ff';
const UI_RULES: [RegExp, string][] = [
  [/from '[./]*sports\//, 'imports a sport (use the Sport or the sport UI registry)'],
  [new RegExp(`['"](${POS})['"]`), 'football position literal'],
  [new RegExp(`['"](${STAT})['"]`), 'football stat key literal'],
  [/\.(py|ry|recy|ptd|rtd|rectd|sacks|dint|pint|fgm|fga|xpm|xpa|pun|puny)\b/, 'football stat access'],
  [new RegExp(`['"](${ROLE}|off|def)['"]`), 'football staff role or side literal'],
  [/\b(touchdown|quarterback|kickoff|field goal|end zone|gridiron)\b/i, 'football vocabulary'],
];

function uiFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? uiFiles(p) : /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : [];
  });
}

it('the generic UI never names a sport: no sport imports, positions, stat keys, staff roles or vocabulary', () => {
  const bad: string[] = [];
  for (const f of UI_DIRS.flatMap(uiFiles)) {
    const rel = relative(ROOT, f);
    stripComments(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => {
        for (const [re, what] of UI_RULES) if (re.test(line)) bad.push(`${rel}:${i + 1} ${what}: ${line.trim().slice(0, 100)}`);
      });
  }
  expect(bad).toEqual([]);
});
