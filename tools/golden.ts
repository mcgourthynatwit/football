// Golden master (PLAN §16.5): scripted, seeded runs through every mode, digested per checkpoint. Refactors before R4
// must leave the digest identical; test/golden.test.ts checks it. The digest is a projection of outcomes (results,
// players, contracts, staff, books, career), not the raw save, so moving a field (R3) means updating `project`, not
// re-baselining.
//
//   npx tsx tools/golden.ts            check against test/golden.json
//   npx tsx tools/golden.ts --write    re-baseline (only in a phase that allows behavior changes)
//   npx tsx tools/golden.ts --years 3  longer runs (written to / checked against test/golden-<years>y.json)
//   npx tsx tools/golden.ts --check-rosters   also verify every roster lookup against a full scan
//   npx tsx tools/golden.ts --parts    list every part that differs at any checkpoint (not just the first difference)
import '../src/sports';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyActivity, ACTIVITIES } from '../src/engine/career/activities';
import { applyCareerGame, createCareerSim, createRookie } from '../src/sports/football/career';
import { resolveEvent } from '../src/engine/events/events';
import { generateLeague, setUserTeam } from '../src/engine/gen/league';
import { startOwner } from '../src/engine/owner/owner';
import { advance, applyCutDown, applyGame, rosterLimitProblem, userGameThisWeek } from '../src/engine/season/flow';
import { createSim } from '../src/sports/football/match';
import type { CoachSim } from '../src/sports/football/match/coach';
import type { League } from '../src/engine/types';
import { setRosterCheck } from '../src/engine/roster';
import { intelOf } from '../src/engine/intel';
import { jobOffers } from '../src/engine/modes/coach';
import { takeJob } from '../src/engine/modes/mode';
import { careerWeekGame } from '../src/engine/modes/career';
import { asTeamId, type TeamId } from '../src/engine/ids';

export type Mode = 'coach' | 'owner' | 'career';
export interface RunSpec {
  name: string;
  mode: Mode;
  seed: string;
  team: TeamId;
}

export const RUNS: RunSpec[] = [
  { name: 'coach', mode: 'coach', seed: 'golden-coach', team: asTeamId(7) },
  { name: 'owner', mode: 'owner', seed: 'golden-owner', team: asTeamId(20) },
  { name: 'career', mode: 'career', seed: 'golden-career', team: asTeamId(0) },
];

export interface Checkpoint {
  at: string; // "2027 seasonEnd"
  parts: Record<string, string>;
  summary: string;
}

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16);

/** JSON with sorted keys, so moving code that builds objects in another key order doesn't change the digest. */
export function canon(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
    .join(',')}}`;
}

/** The outcome projection of a league, split into parts so a mismatch points at the system that diverged. */
export function project(l: League): Record<string, unknown> {
  const players = Object.values(l.players).sort((a, b) => a.id - b.id);
  // A player's sport fields, read by name so the projection stays the same for any sport (football's below).
  const own = (p: (typeof players)[number]) => p as unknown as Record<string, unknown>;
  return {
    clock: { season: l.season, phase: l.phase, week: l.week, cap: l.cap, faDay: l.faDay, user: l.userTeamId, mode: l.mode },
    games: l.games.map((g) => ({ id: g.id, week: g.week, home: g.home, away: g.away, played: g.played, score: g.score, ot: g.ot, weather: g.weather, round: g.playoffRound })),
    boxes: l.games.map((g) => g.box ?? null),
    logs: l.games.map((g) => ({ log: g.log, decisions: g.decisions, moments: g.moments })),
    history: { league: l.history, teams: l.teams.map((t) => t.history), seeds: l.playoffSeeds, last: l.lastStandings },
    players: players.map((p) => ({
      id: p.id,
      name: [p.first, p.last],
      pos: p.pos,
      age: p.age,
      status: p.status,
      teamId: p.teamId,
      ratings: p.ratings,
      potential: p.potential,
      traits: p.traits,
      dev: p.dev,
      illusion: p.illusion,
      body: [p.height, p.weight, own(p).forty, own(p).bench, own(p).vertical, p.measured, own(p).drills],
      contract: p.contract,
      injury: p.injury,
      suspension: p.suspension,
      morale: p.morale,
      mood: [p.moodLog, p.moodMemory],
      experience: p.experience,
      yearsWithTeam: p.yearsWithTeam,
      draft: p.draft,
      awards: p.awards,
      learned: [own(p).learned, own(p).posPenalty],
      retiredSeason: p.retiredSeason,
    })),
    stats: players.map((p) => [p.id, p.stats]),
    intel: players.map((p) => {
      const it = intelOf(l, p.id);
      return [p.id, it.points, it.looks, it.workout, it.medical, it.revealed, it.interviewed, it.tag];
    }),
    blocks: l.teams.map((t) => t.block),
    teams: l.teams.map((t) => ({ id: t.id, depth: t.depth, plan: t.plan, deadCap: t.deadCap, capBonus: t.capBonus, mode: t.mode, staff: t.staff, staffDead: t.staffDead })),
    picks: l.picks,
    draft: [l.draft, l.draftClassSeason],
    market: l.faOffers,
    trades: l.trades,
    news: l.news,
    events: l.events.map((e) => [e.defId, e.ctx]),
    staff: l.staff,
    coach: l.coach,
    owner: l.owner,
    career: l.career,
    scouts: [l.scouts, l.scoutRecords, l.scoutPoints],
    misc: [l.weekBoosts, l.settings],
  };
}

function checkpoint(l: League): Checkpoint {
  const parts: Record<string, string> = {};
  for (const [k, v] of Object.entries(project(l))) parts[k] = sha(canon(v));
  const last = l.history.at(-1);
  const champ = last ? l.teams[last.champion]!.abbrev : '-';
  return { at: `${l.season} ${l.phase} w${l.week}`, parts, summary: `champion ${champ}, user ${last?.userRecord || '-'} ${last?.userResult || ''}`.trim() };
}

/** Events get every kind of answer over a run: the choice rotates with the event id. */
function answerEvents(l: League) {
  while (l.events.length) {
    const ev = l.events[0]!;
    resolveEvent(l, ev.uid, ev.choices[ev.uid % ev.choices.length]!.id);
  }
}

/** Play out a paused sim taking the staff's recommendation at every decision. */
function playRecommended(sim: CoachSim) {
  for (let guard = 0; !sim.isOver() && guard < 20000; guard++) {
    if (sim.pending) sim.decide(sim.pending.recommended);
    else sim.step();
  }
}

function step(l: League, spec: RunSpec): void {
  answerEvents(l);
  if (spec.mode === 'career') {
    for (const a of ACTIVITIES) applyActivity(l, a.id);
    const g = careerWeekGame(l);
    if (g && !g.played && (l.phase === 'regular' || l.phase === 'playoffs')) {
      const sim = createCareerSim(l, g);
      playRecommended(sim);
      applyCareerGame(l, g, sim);
    }
    const r = advance(l);
    if (!r.ok) throw new Error(`career run stalled in ${l.phase}: ${r.message ?? ''}`);
    return;
  }
  if (l.phase === 'fired') {
    takeJob(l, jobOffers(l)[0]!);
    return;
  }
  // Coach mode: the user coaches every third week and every playoff game (coach moments, key-down play calls) and
  // takes the staff's advice; the other weeks, and every owner-mode game, sim headless. Coached games are the slow
  // part (Monte Carlo odds), so this keeps the run short while covering both paths.
  const coached = spec.mode === 'coach' && ((l.phase === 'regular' && l.week % 3 === 1) || l.phase === 'playoffs');
  const g = coached && userGameThisWeek(l);
  if (g) {
    const sim = createSim(l, g, { interactive: true, recordLog: true, playCalls: true });
    playRecommended(sim);
    applyGame(l, g, sim.result());
  }
  // The user's front office leaves cuts to the staff.
  if (l.phase === 'preseason' && rosterLimitProblem(l)) applyCutDown(l, l.teams[l.userTeamId]!);
  const r = advance(l);
  if (!r.ok) throw new Error(`${spec.mode} run stalled in ${l.phase}: ${r.message ?? ''}`);
}

/** One run: a fresh league (with its generated prior season), then `years` league years, checkpointing at each phase change. */
export function runGolden(spec: RunSpec, years = 1): Checkpoint[] {
  const l = generateLeague(spec.seed);
  if (spec.mode === 'career') createRookie(l, { first: 'Sam', last: 'Rivers', pos: 'QB', archetype: 'gunslinger', stock: 'day2' });
  else {
    setUserTeam(l, spec.team);
    if (spec.mode === 'owner') startOwner(l, spec.team);
  }
  const out = [checkpoint(l)];
  const end = l.season + years;
  for (let guard = 0; guard < 400 && !(l.season === end && l.phase === 'preseason'); guard++) {
    const phase = l.phase;
    step(l, spec);
    if (l.phase !== phase) out.push(checkpoint(l));
  }
  if (!(l.season === end && l.phase === 'preseason')) throw new Error(`${spec.name} run did not reach the ${end} preseason`);
  return out;
}

export function baselineFile(years: number): string {
  return join(import.meta.dirname, '..', 'test', years === 1 ? 'golden.json' : `golden-${years}y.json`);
}

export function readBaseline(years: number): Record<string, Checkpoint[]> | null {
  const f = baselineFile(years);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, Checkpoint[]>) : null;
}

/** Every part that differs at any checkpoint, or null when identical (`--parts`: what a change touched, run-wide). */
export function partDiffs(got: Checkpoint[], want: Checkpoint[] | undefined): string[] | null {
  if (!want || got.length !== want.length || got.some((c, i) => c.at !== want[i]!.at)) return ['checkpoints'];
  const parts = new Set<string>();
  got.forEach((c, i) => Object.keys({ ...want[i]!.parts, ...c.parts }).forEach((k) => c.parts[k] !== want[i]!.parts[k] && parts.add(k)));
  return parts.size ? [...parts] : null;
}

/** The first difference between a run and its baseline, or null when identical. */
export function firstDiff(name: string, got: Checkpoint[], want: Checkpoint[] | undefined): string | null {
  if (!want) return `${name}: no baseline`;
  for (let i = 0; i < Math.max(got.length, want.length); i++) {
    const g = got[i];
    const w = want[i];
    if (!g || !w) return `${name}: ${got.length} checkpoints, baseline has ${want.length}`;
    if (g.at !== w.at) return `${name} checkpoint ${i}: at "${g.at}", baseline "${w.at}"`;
    const parts = Object.keys({ ...w.parts, ...g.parts }).filter((k) => g.parts[k] !== w.parts[k]);
    if (parts.length) return `${name} at ${g.at}: ${parts.join(', ')} differ (${g.summary} vs ${w.summary})`;
  }
  return null;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes('--check-rosters')) setRosterCheck(true); // verify the roster index against full scans (slow)
  const years = Number(args[args.indexOf('--years') + 1]) || 1;
  const results: Record<string, Checkpoint[]> = {};
  for (const spec of RUNS) {
    const t = performance.now();
    results[spec.name] = runGolden(spec, years);
    console.log(`${spec.name}: ${results[spec.name]!.length} checkpoints, ${Math.round(performance.now() - t)} ms, ${results[spec.name]!.at(-1)!.summary}`);
  }
  if (args.includes('--write')) {
    writeFileSync(baselineFile(years), JSON.stringify(results, null, 1) + '\n');
    console.log(`wrote ${baselineFile(years)}`);
  } else {
    const base = readBaseline(years);
    if (args.includes('--parts'))
      for (const r of RUNS) console.log(`${r.name}: ${partDiffs(results[r.name]!, base?.[r.name])?.join(', ') ?? 'identical'}`);
    const diffs = RUNS.map((r) => firstDiff(r.name, results[r.name]!, base?.[r.name])).filter((d): d is string => !!d);
    if (diffs.length) {
      for (const d of diffs) console.log(`DIFF ${d}`);
      process.exit(1);
    }
    console.log('golden: identical');
  }
}
