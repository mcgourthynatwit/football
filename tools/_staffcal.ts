import '../src/sports';
import { aiPlan } from '../src/sports/football/plan';
import { generateLeague } from '../src/engine/gen/league';
import { runCalibration } from '../src/sports/football/calibration';
import { Rng } from '../src/engine/core/rng';
import { buildSimTeam } from '../src/sports/football/match/build';
import { GameSim } from '../src/sports/football/match/game';
import { staffOf } from '../src/engine/staff/staff';
import type { League } from '../src/engine/types';
import type { TeamId } from '../src/engine/ids';

const mode = process.argv[2];
if (mode === 'before') {
  for (const seed of (process.env.SEEDS ?? 'calib,s2').split(',')) {
    const l = generateLeague(seed, 'C', { priorSeason: false });
    const withR = runCalibration(Number(process.env.GAMES ?? 4000), seed, l);
    const l2 = generateLeague(seed, 'C', { priorSeason: false });
    delete l2.staff;
    for (const t of l2.teams) { delete t.staff; t.plan = aiPlan(l2, t); }
    const noR = runCalibration(Number(process.env.GAMES ?? 4000), seed, l2);
    console.log(`seed ${seed}`);
    for (const k of Object.keys(withR.metrics)) console.log(`${k.padEnd(28)} ${noR.metrics[k]!.toFixed(3).padStart(8)} -> ${withR.metrics[k]!.toFixed(3).padStart(8)}`);
    console.log('fails with staff:', withR.failures);
  }
}
if (mode === 'effect') {
  // Same rosters, same seeds: a team with a given staff profile vs its opponent's real staff.
  const l = generateLeague('fx', 'C', { priorSeason: false });
  const set = (lg: League, team: TeamId, tactics: number, arch?: string) => {
    for (const r of ['hc', 'oc', 'dc'] as const) { const s = staffOf(lg, team, r)!; s.tactics = tactics; s.lead = tactics; s.arch = arch && (r !== 'dc' || !arch.startsWith('off')) && (r !== 'oc' || !arch.startsWith('def')) ? arch : 'journeyman'; }
  };
  const profiles: [string, (lg: League, t: TeamId) => void][] = [
    ['poor (45)', (lg, t) => set(lg, t, 45)],
    ['typical (70)', (lg, t) => set(lg, t, 70)],
    ['elite (82)', (lg, t) => set(lg, t, 82)],
    ['HC off-savant, rest 70', (lg, t) => { set(lg, t, 70); const h = staffOf(lg, t, 'hc')!; h.tactics = 96; h.arch = 'off-savant'; }],
    ['OC play-designer 84, rest 70', (lg, t) => { set(lg, t, 70); const h = staffOf(lg, t, 'oc')!; h.tactics = 88; h.arch = 'play-designer'; }],
    ['all three savants (95)', (lg, t) => { set(lg, t, 95); staffOf(lg, t, 'hc')!.arch = 'off-savant'; staffOf(lg, t, 'oc')!.arch = 'off-savant'; staffOf(lg, t, 'dc')!.arch = 'def-savant'; }],
  ];
  const saved = JSON.stringify(l.staff);
  for (const [name, apply] of profiles) {
    l.staff = JSON.parse(saved);
    for (const t of l.teams) if (t.id % 2 === 0) apply(l, t.id);
    let margin = 0, wins = 0, n = 0;
    for (let g = 0; g < 3000; g++) {
      const a = (g * 2) % 32, b = (g * 2 + 1 + 2 * (g % 7)) % 32;
      const r = new Rng('fx').fork('g', g);
      const home = g % 2 === 0;
      const A = buildSimTeam(l, l.teams[a]!, r.fork('a'), { isUser: false, playoff: false });
      const B = buildSimTeam(l, l.teams[b]!, r.fork('b'), { isUser: false, playoff: false });
      const sim = new GameSim({ home: home ? A : B, away: home ? B : A, rng: r.fork('sim'), weather: 'clear' });
      while (sim.step()) {}
      const m = home ? sim.score[0] - sim.score[1] : sim.score[1] - sim.score[0];
      margin += m; wins += m > 0 ? 1 : m === 0 ? 0.5 : 0; n++;
    }
    console.log(`${name.padEnd(24)} margin ${(margin / n).toFixed(2)}  win% ${(wins / n).toFixed(3)}`);
  }
}
