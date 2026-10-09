// Reliability of live win probability: predicted vs actual win rate by bucket over simulated games.
// Usage: npx tsx tools/wp-check.ts [games=2000]   (LATE=600 keeps only the last 600 secs of regulation)
import '../src/sports';
import { Rng } from '../src/engine/core/rng';
import { generateLeague } from '../src/engine/gen/league';
import { buildSimTeam } from '../src/sports/football/match/build';
import { GameSim } from '../src/sports/football/match/game';
import { trueLine } from '../src/sports/football/match/line';

const games = Number(process.argv[2] ?? 2000);
const bins = [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.995, 1.0001];
const n = new Array(bins.length).fill(0),
  w = new Array(bins.length).fill(0),
  pSum = new Array(bins.length).fill(0);
let brier = 0,
  cnt = 0,
  ll = 0;
const late = { n: 0, w: 0, p: 0 };
const leagues = ['wp-a', 'wp-b', 'wp-c', 'wp-d'].map((s) => generateLeague(s));
for (let i = 0; i < games; i++) {
  const lg = leagues[i % leagues.length]!;
  const g = new Rng('wpcheck').fork(i);
  const h = g.int(0, 31);
  let a = g.int(0, 30);
  if (a >= h) a++;
  const sim = new GameSim({
    home: buildSimTeam(lg, lg.teams[h]!, g.fork('h'), { isUser: false, playoff: false }),
    away: buildSimTeam(lg, lg.teams[a]!, g.fork('a'), { isUser: false, playoff: false }),
    rng: g.fork('sim'),
    weather: 'clear',
  });
  sim.linePrior = trueLine(lg, lg.teams[h]!, lg.teams[a]!).homeMargin;
  const ps: [number, number][] = [];
  let guard = 0;
  while (sim.phase !== 'over' && guard++ < 5000) {
    if (sim.pending) sim.decide(sim.pending.recommended, false);
    ps.push([sim.winProbFor(0), sim.secsLeft()]);
    sim.step();
  }
  const y = sim.score[0] > sim.score[1] ? 1 : sim.score[0] < sim.score[1] ? 0 : 0.5;
  for (const [p0, secs] of ps) {
    if (process.env.LATE && secs > Number(process.env.LATE)) continue;
    for (const [p, yy] of [
      [p0, y],
      [1 - p0, 1 - y],
    ] as const) {
      let b = 0;
      while (b < bins.length - 1 && p >= bins[b + 1]!) b++;
      n[b]++;
      w[b] += yy;
      pSum[b] += p;
      if (secs < 600 && Math.round(p * 100) >= 99) {
        late.n++;
        late.w += yy;
        late.p += p;
      }
    }
    brier += (p0 - y) ** 2;
    cnt++;
    const pc = Math.min(1 - 1e-6, Math.max(1e-6, p0));
    ll += -(y * Math.log(pc) + (1 - y) * Math.log(1 - pc));
  }
}
console.log('bin        n      pred   actual');
for (let b = 0; b < bins.length - 1; b++)
  if (n[b]) console.log(`${bins[b]!.toFixed(3)}-${bins[b + 1]!.toFixed(3)} ${String(n[b]).padStart(7)} ${(pSum[b] / n[b]).toFixed(4)} ${(w[b] / n[b]).toFixed(4)}`);
console.log(`brier ${(brier / cnt).toFixed(4)}  logloss ${(ll / cnt).toFixed(4)}`);
console.log(`shown >=99% with <10min left: n=${late.n} pred ${(late.p / late.n).toFixed(4)} actual ${(late.w / late.n).toFixed(4)}`);
