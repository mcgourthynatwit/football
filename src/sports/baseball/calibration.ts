// Headless calibration (PLAN §16.6 R7): play whole regular seasons on fresh leagues (so the rotation, bullpen rest
// and the spread of team records all count) and compare to recent-era league bands. Values are recent-era from
// memory, per team-game unless noted, to be checked against published season stats before they're locked.
import { generateLeague } from '../../engine/gen/league';
import { advance } from '../../engine/season/flow';
import { computeStandings } from '../../engine/season/standings';
import type { League } from '../../engine/types';
import type { BoxScore, StatLine } from './types';

export interface Band {
  key: string;
  label: string;
  lo: number;
  hi: number;
  target: number;
}

export const BANDS: Band[] = [
  { key: 'runs', label: 'Runs / team-game', target: 4.4, lo: 4.1, hi: 4.7 },
  { key: 'avg', label: 'Batting average', target: 0.245, lo: 0.235, hi: 0.255 },
  { key: 'obp', label: 'On-base %', target: 0.315, lo: 0.305, hi: 0.325 },
  { key: 'slg', label: 'Slugging %', target: 0.405, lo: 0.39, hi: 0.42 },
  { key: 'kPct', label: 'Strikeout % of PA', target: 0.225, lo: 0.21, hi: 0.24 },
  { key: 'bbPct', label: 'Walk % of PA', target: 0.085, lo: 0.075, hi: 0.095 },
  { key: 'hr', label: 'Home runs / team-game', target: 1.12, lo: 1.0, hi: 1.3 },
  { key: 'sb', label: 'Stolen bases / team-game', target: 0.75, lo: 0.55, hi: 0.95 },
  { key: 'err', label: 'Errors / team-game', target: 0.55, lo: 0.45, hi: 0.65 },
  { key: 'spIp', label: 'Starter innings / start', target: 5.2, lo: 4.9, hi: 5.6 },
  { key: 'pitches', label: 'Pitches / team-game', target: 146, lo: 138, hi: 154 },
  { key: 'home', label: 'Home win %', target: 0.535, lo: 0.51, hi: 0.56 },
  { key: 'extra', label: 'Extra-inning games %', target: 0.08, lo: 0.06, hi: 0.105 },
  { key: 'oneRun', label: 'One-run games %', target: 0.28, lo: 0.24, hi: 0.32 },
  { key: 'winSd', label: 'SD of team wins (season)', target: 11.5, lo: 9.5, hi: 13.5 },
];

export interface CalibrationResult {
  games: number;
  metrics: Record<string, number>;
  failures: string[];
}

/** Play `games` regular-season games' worth of whole seasons (at least one), on fresh leagues seeded from `seed`. */
export function runCalibration(games: number, seed = 'calib'): CalibrationResult {
  const seasons = Math.max(1, Math.round(games / 2430));
  const t = { g: 0, runs: 0, pa: 0, ab: 0, h: 0, d2: 0, d3: 0, hr: 0, bb: 0, hbp: 0, so: 0, sb: 0, e: 0, spOuts: 0, starts: 0, pit: 0, home: 0, extra: 0, oneRun: 0 };
  const winSds: number[] = [];
  for (let s = 0; s < seasons; s++) {
    const l: League = generateLeague(`${seed}-${s}`, 'Calibration', { sport: 'baseball', priorSeason: false });
    for (let i = 0; i < 60 && l.phase !== 'playoffs' && l.phase !== 'seasonEnd'; i++) {
      l.events = [];
      if (!advance(l).ok) break;
    }
    const reg = l.games.filter((g) => g.played && !g.playoffRound);
    for (const g of reg) {
      const box = g.box as BoxScore;
      t.g++;
      t.runs += g.score![0] + g.score![1];
      if (g.score![0] > g.score![1]) t.home++;
      if (g.ot) t.extra++;
      if (Math.abs(g.score![0] - g.score![1]) === 1) t.oneRun++;
      for (const side of [0, 1] as const) {
        t.e += box.teams[side].e;
        t.pit += box.teams[side].pit;
        const sp = box.players[box.pitchers[side][0]!] as StatLine;
        t.spOuts += sp.outs;
        t.starts++;
      }
      for (const id in box.players) {
        const x = box.players[id] as StatLine;
        t.pa += x.pa;
        t.ab += x.ab;
        t.h += x.h;
        t.d2 += x.d2;
        t.d3 += x.d3;
        t.hr += x.hr;
        t.bb += x.bb;
        t.hbp += x.hbp;
        t.so += x.so;
        t.sb += x.sb;
      }
    }
    const st = computeStandings(l);
    const w = l.teams.map((x) => st[x.id]!.w);
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    winSds.push(Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length));
  }
  const tg = t.g * 2;
  const tb = t.h + t.d2 + 2 * t.d3 + 3 * t.hr;
  const metrics: Record<string, number> = {
    runs: t.runs / tg,
    avg: t.h / t.ab,
    obp: (t.h + t.bb + t.hbp) / t.pa,
    slg: tb / t.ab,
    kPct: t.so / t.pa,
    bbPct: t.bb / t.pa,
    hr: t.hr / tg,
    sb: t.sb / tg,
    err: t.e / tg,
    spIp: t.spOuts / 3 / t.starts,
    pitches: t.pit / tg,
    home: t.home / t.g,
    extra: t.extra / t.g,
    oneRun: t.oneRun / t.g,
    winSd: winSds.reduce((a, b) => a + b, 0) / winSds.length,
  };
  const failures = BANDS.filter((b) => !(metrics[b.key]! >= b.lo && metrics[b.key]! <= b.hi)).map((b) => b.key);
  return { games: t.g, metrics, failures };
}

export function formatCalibration(r: CalibrationResult): string {
  return BANDS.map((b) => {
    const v = r.metrics[b.key]!;
    const ok = !r.failures.includes(b.key);
    const f = (x: number) => (Math.abs(x) < 1 ? x.toFixed(3) : x.toFixed(2));
    return `${ok ? 'PASS' : 'FAIL'} ${b.label.padEnd(28)} ${f(v).padStart(8)}   target ${String(b.target).padEnd(6)} band [${b.lo}, ${b.hi}]`;
  }).join('\n');
}
