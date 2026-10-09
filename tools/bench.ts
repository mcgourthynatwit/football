// Engine benchmark (PLAN §16.7): best-of-N wall time for generation, a regular-season week, the whole regular season
// and each offseason phase, coach mode with the user's games simmed headless. Record results in PLAN §16.7.
//
//   npx tsx tools/bench.ts [--runs 3] [--seed bench]
import '../src/sports';
import { autoResolveEvents } from '../src/engine/events/events';
import { generateLeague, setUserTeam } from '../src/engine/gen/league';
import { advance, applyCutDown, rosterLimitProblem } from '../src/engine/season/flow';
import type { League, Phase } from '../src/engine/types';
import { asTeamId } from '../src/engine/ids';

const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1]! : d);
const runs = Number(opt('--runs', '3'));
const seed = opt('--seed', 'bench');

// Read through a function: TypeScript narrows `l.phase` across loops and doesn't see `advance` change it.
const phaseOf = (l: League): Phase => l.phase;

function step(l: League) {
  autoResolveEvents(l);
  if (l.phase === 'preseason' && rosterLimitProblem(l)) applyCutDown(l, l.teams[l.userTeamId]!);
  const r = advance(l);
  if (!r.ok) throw new Error(`stalled in ${l.phase}: ${r.message ?? ''}`);
}

function once(): Record<string, number> {
  const out: Record<string, number> = {};
  let t = performance.now();
  const l = generateLeague(seed);
  out['generate (with prior season)'] = performance.now() - t;
  setUserTeam(l, asTeamId(0));
  step(l); // preseason → regular
  t = performance.now();
  step(l);
  out['one regular-season week'] = performance.now() - t;
  t = performance.now();
  while (phaseOf(l) === 'regular') step(l);
  out['rest of the regular season'] = performance.now() - t;
  const phases: Partial<Record<Phase, number>> = {};
  for (let guard = 0; guard < 80 && phaseOf(l) !== 'regular'; guard++) {
    const ph = l.phase === 'fired' ? 'seasonEnd' : l.phase;
    if (l.phase === 'fired') l.phase = 'seasonEnd';
    t = performance.now();
    step(l);
    phases[ph] = (phases[ph] ?? 0) + performance.now() - t;
  }
  for (const [ph, ms] of Object.entries(phases)) out[`phase: ${ph}`] = ms;
  return out;
}

const best: Record<string, number> = {};
for (let i = 0; i < runs; i++) for (const [k, v] of Object.entries(once())) best[k] = Math.min(best[k] ?? Infinity, v);
best['regular season (week 1 + rest)'] = best['one regular-season week']! + best['rest of the regular season']!;
console.log(`bench (best of ${runs}, seed ${seed}, node ${process.version})`);
for (const [k, v] of Object.entries(best)) console.log(`${String(Math.round(v)).padStart(7)} ms  ${k}`);
