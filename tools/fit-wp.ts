// Fit the live win-probability drive tables (CONFIG.sim.wp) from simulated games: P(drive ends in a TD / made FG)
// by down, distance bucket and field position, plus the fresh-drive odds after a kickoff.
// Usage: npx tsx tools/fit-wp.ts [games=6000]   Prints the arrays to paste into balance.ts.
import '../src/sports';
import { CONFIG } from '../src/engine/config/balance';
import { Rng } from '../src/engine/core/rng';
import { generateLeague } from '../src/engine/gen/league';
import { buildSimTeam } from '../src/sports/football/match/build';
import { GameSim } from '../src/sports/football/match/game';
import { trueLine } from '../src/sports/football/match/line';

const W = CONFIG.sim.wp;
const games = Number(process.argv[2] ?? 6000);
const MIN_HALF = 240; // only drives with this much of the half left (the model scales late drives by clock itself)
const YB = 10; // yard knots at own 5, 15, ... 95
const TB = W.toGoBuckets.length + 1;
const K = 150; // smoothing: cells shrink toward the down-by-distance multiplier model with this many pseudo-snaps

type Cell = { n: number; td: number; fg: number };
const cells: Cell[][][] = [0, 1, 2, 3].map(() => Array.from({ length: TB }, () => Array.from({ length: YB }, () => ({ n: 0, td: 0, fg: 0 }))));
const any: Cell[] = Array.from({ length: YB }, () => ({ n: 0, td: 0, fg: 0 }));
const fresh = { n: 0, td: 0, fg: 0 };

const tgBucket = (toGo: number) => {
  const i = W.toGoBuckets.findIndex((b) => toGo <= b);
  return i < 0 ? TB - 1 : i;
};
const yBucket = (ballOn: number) => Math.min(YB - 1, Math.max(0, Math.round((ballOn - 5) / 10)));

interface Snap {
  ballOn: number;
  down: number;
  toGo: number;
  count: boolean; // late-half and overtime snaps keep the drive open but aren't fit
}

const leagues = ['fit-a', 'fit-b', 'fit-c', 'fit-d'].map((s) => generateLeague(s));
for (let i = 0; i < games; i++) {
  const lg = leagues[i % leagues.length]!;
  const g = new Rng('fit-wp').fork(i);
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
  let drive: Snap[] = [];
  let off: 0 | 1 = 0;
  let startScore = 0;
  let afterKick = false;
  let driveFresh = false;
  const close = () => {
    if (drive.length) {
      const pts = sim.score[off] - startScore;
      const td = pts >= 6 ? 1 : 0;
      const fg = pts === 3 ? 1 : 0;
      for (const s of drive) {
        if (!s.count) continue;
        const c = cells[s.down - 1]![tgBucket(s.toGo)]![yBucket(s.ballOn)]!;
        c.n++;
        c.td += td;
        c.fg += fg;
        const y = any[yBucket(s.ballOn)]!;
        y.n++;
        y.td += td;
        y.fg += fg;
      }
      if (driveFresh) {
        fresh.n++;
        fresh.td += td;
        fresh.fg += fg;
      }
    }
    drive = [];
  };
  let guard = 0;
  while (sim.phase !== 'over' && guard++ < 5000) {
    if (sim.pending) sim.decide(sim.pending.recommended, false);
    if (sim.phase === 'scrimmage') {
      const half = sim.q <= 2 ? sim.secsLeft() - 1800 : sim.secsLeft();
      if (drive.length && sim.poss !== off) close();
      if (!drive.length) {
        off = sim.poss;
        startScore = sim.score[off];
        driveFresh = afterKick && half > MIN_HALF;
        afterKick = false;
      }
      drive.push({ ballOn: sim.ballOn, down: sim.down, toGo: sim.toGo, count: half > MIN_HALF && sim.q <= 4 });
    } else {
      if (drive.length) close();
      if (sim.phase === 'kickoff') afterKick = true;
    }
    sim.step();
  }
  close();
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const base = (k: 'td' | 'fg') => any.map((c) => (c.n ? c[k] / c.n : 0));
const bTd = base('td');
const bFg = base('fg');
const out = (k: 'td' | 'fg', b: number[]) =>
  cells.map((byTg) => {
    // Multiplier for this down and distance against the any-down curve, then shrink sparse cells toward it.
    return byTg.map((row) => {
      let o = 0;
      let e = 0;
      for (let y = 0; y < YB; y++) {
        o += row[y]![k];
        e += row[y]!.n * b[y]!;
      }
      const mult = e > 0 ? o / e : 1;
      return row.map((c, y) => r3((c[k] + K * Math.min(0.98, b[y]! * mult)) / (c.n + K)));
    });
  });
console.log(`// ${games} games; fresh drives n=${fresh.n}`);
console.log(`freshTd: ${r3(fresh.td / fresh.n)}, freshFg: ${r3(fresh.fg / fresh.n)},`);
console.log(`tdByYard: [${bTd.map(r3).join(', ')}],`);
console.log(`fgByYard: [${bFg.map(r3).join(', ')}],`);
console.log(`driveTd: ${JSON.stringify(out('td', bTd))},`);
console.log(`driveFg: ${JSON.stringify(out('fg', bFg))},`);
console.log('cell counts', JSON.stringify(cells.map((d) => d.map((r) => r.map((c) => c.n)))));
