// Fit the pregame line (FB.sim.line) by least squares on simulated games: final margin and total against
// per-position starter strength (true ratings plus the scheme-fit bonus the sim applies) and coaching. The margin
// coefficients, per starter, are football's `impact` table (sport.impact: team strength and the point spread).
// Usage: npx tsx tools/fit-line.ts [games=30000]   Prints the constants to paste into balance.ts.
import '../src/sports';
import { FB } from '../src/sports/football/balance';
import { Rng } from '../src/engine/core/rng';
import { generateLeague } from '../src/engine/gen/league';
import { buildSimTeam } from '../src/sports/football/match/build';
import { GameSim } from '../src/sports/football/match/game';
import { posStrengths, trueRate } from '../src/sports/football/match/line';
import { type League } from '../src/engine/types';
import { POSITIONS } from '../src/sports/football/keys';
import { STARTERS } from '../src/sports/football/rules';
import { coachingIndex } from '../src/sports/football/match/coaching';

const games = Number(process.argv[2] ?? 30000);
const seeds = ['fl-a', 'fl-b', 'fl-c', 'fl-d', 'fl-e', 'fl-f'];
const P = POSITIONS.length;
const avg = FB.sim.line.avgOvr;

// Normal equations, accumulated: margin ~ home + Σ β_pos·Δpos + β_c·Δcoach; total ~ base + Σ γ_pos·(sum_pos − 2·avg).
const dm = P + 2;
const dt = P + 1;
const XtXm = Array.from({ length: dm }, () => new Array<number>(dm).fill(0));
const Xtym = new Array<number>(dm).fill(0);
const XtXt = Array.from({ length: dt }, () => new Array<number>(dt).fill(0));
const Xtyt = new Array<number>(dt).fill(0);
const acc = (A: number[][], b: number[], x: number[], y: number) => {
  for (let i = 0; i < x.length; i++) {
    b[i]! += x[i]! * y;
    for (let j = 0; j < x.length; j++) A[i]![j]! += x[i]! * x[j]!;
  }
};
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

const leagues: League[] = seeds.map((s) => generateLeague(s));
const cache = leagues.map((lg) => lg.teams.map((t) => ({ pos: posStrengths(lg, t, trueRate(lg)), coach: coachingIndex(lg, t.id, 'truth') })));
let sse = 0;
const rows: { x: number[]; y: number; xt: number[]; yt: number }[] = [];
for (let i = 0; i < games; i++) {
  const li = i % leagues.length;
  const lg = leagues[li]!;
  const g = new Rng('fit-line').fork(i);
  const h = g.int(0, 31);
  let a = g.int(0, 30);
  if (a >= h) a++;
  const sim = new GameSim({
    home: buildSimTeam(lg, lg.teams[h]!, g.fork('h'), { isUser: false, playoff: false }),
    away: buildSimTeam(lg, lg.teams[a]!, g.fork('a'), { isUser: false, playoff: false }),
    rng: g.fork('sim'),
    weather: 'clear',
  });
  let guard = 0;
  while (sim.phase !== 'over' && guard++ < 5000) {
    if (sim.pending) sim.decide(sim.pending.recommended, false);
    sim.step();
  }
  const H = cache[li]![h]!;
  const A = cache[li]![a]!;
  const x = [1, ...POSITIONS.map((p) => H.pos[p] - A.pos[p]), H.coach - A.coach];
  const xt = [1, ...POSITIONS.map((p) => H.pos[p] + A.pos[p] - 2 * avg)];
  const y = sim.score[0] - sim.score[1];
  const yt = sim.score[0] + sim.score[1];
  acc(XtXm, Xtym, x, y);
  acc(XtXt, Xtyt, xt, yt);
  rows.push({ x, y, xt, yt });
}
const bm = solve(XtXm, Xtym);
const bt = solve(XtXt, Xtyt);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
for (const r of rows) sse += (r.y - r.x.reduce((s, v, i) => s + v * bm[i]!, 0)) ** 2;
console.log(`// ${games} games over ${seeds.length} leagues; margin RMSE ${Math.sqrt(sse / rows.length).toFixed(2)}`);
console.log(`homeEdge: ${r2(bm[0]!)},`);
// A better player never makes a team worse: specialists' coefficients sit inside the fit's noise, so impact has a floor.
const IMPACT_FLOOR = 0.005;
console.log(`impact: { ${POSITIONS.map((p, i) => `${p}: ${r4(Math.max(IMPACT_FLOOR, bm[i + 1]! / STARTERS[p]))}`).join(', ')} },`);
console.log(`staffK: ${r2(bm[P + 1]!)},`);
console.log(`baseTotal: ${r2(bt[0]!)},`);
console.log(`totalK: { ${POSITIONS.map((p, i) => `${p}: ${r3(bt[i + 1]!)}`).join(', ')} },`);
