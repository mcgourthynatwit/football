// Headless calibration: sim many games and compare to real-league statistical bands.
import { trueStrength } from '../../engine/ai/depth';
import { Rng } from '../../engine/core/rng';
import { generateLeague } from '../../engine/gen/league';
import type { League } from '../../engine/types';
import { buildSimTeam, gameWeather } from './match/build';
import { PlaySim } from './match/plays';

export interface Band {
  key: string;
  label: string;
  lo: number;
  hi: number;
  target: number;
}

// Approximate recent-era league averages (per team-game unless noted).
export const BANDS: Band[] = [
  { key: 'pts', label: 'Points / team-game', target: 22.5, lo: 20.5, hi: 24.5 },
  { key: 'plays', label: 'Off. plays (incl sacks)', target: 63, lo: 59, hi: 67 },
  { key: 'yards', label: 'Total yards', target: 335, lo: 310, hi: 360 },
  { key: 'ypp', label: 'Yards / play', target: 5.35, lo: 5.0, hi: 5.7 },
  { key: 'dropback', label: 'Dropback share', target: 0.59, lo: 0.55, hi: 0.63 },
  { key: 'cmp', label: 'Completion %', target: 0.645, lo: 0.62, hi: 0.67 },
  { key: 'ypa', label: 'Yards / attempt', target: 7.0, lo: 6.6, hi: 7.4 },
  { key: 'intPct', label: 'INT % of attempts', target: 0.023, lo: 0.018, hi: 0.028 },
  { key: 'sacks', label: 'Sacks taken', target: 2.4, lo: 2.0, hi: 2.8 },
  { key: 'ypc', label: 'Rush yards / carry', target: 4.3, lo: 4.0, hi: 4.6 },
  { key: 'to', label: 'Turnovers', target: 1.3, lo: 1.05, hi: 1.6 },
  { key: 'pen', label: 'Accepted penalties', target: 6, lo: 4.5, hi: 8 },
  { key: 'third', label: '3rd-down conv %', target: 0.39, lo: 0.35, hi: 0.43 },
  { key: 'rz', label: 'Red-zone TD %', target: 0.56, lo: 0.48, hi: 0.64 },
  { key: 'fg', label: 'FG %', target: 0.85, lo: 0.8, hi: 0.9 },
  { key: 'punts', label: 'Punts', target: 4, lo: 3.2, hi: 4.8 },
  { key: 'fourthAtt', label: '4th-down attempts', target: 1.5, lo: 0.9, hi: 2.3 },
  { key: 'fourthConv', label: '4th-down conv %', target: 0.52, lo: 0.42, hi: 0.62 },
  { key: 'home', label: 'Home win % (game)', target: 0.55, lo: 0.51, hi: 0.59 },
  { key: 'ot', label: 'Overtime games %', target: 0.055, lo: 0.025, hi: 0.09 },
  { key: 'oneScore', label: 'One-score games (≤8)', target: 0.48, lo: 0.4, hi: 0.56 },
  { key: 'm3', label: 'Margin exactly 3', target: 0.14, lo: 0.09, hi: 0.18 },
  { key: 'm7', label: 'Margin exactly 7', target: 0.09, lo: 0.055, hi: 0.13 },
  { key: 'marginSd', label: 'Margin SD vs expected', target: 13.5, lo: 12, hi: 15.5 },
  // Truth-based strength predicts better than a betting line (~66% for favorites), so the band sits higher.
  { key: 'favWin', label: 'Stronger team wins %', target: 0.7, lo: 0.62, hi: 0.76 },
];

export interface CalibrationResult {
  games: number;
  metrics: Record<string, number>;
  failures: string[];
}

export function runCalibration(games: number, seed = 'calib', league?: League): CalibrationResult {
  // Bands were tuned on freshly generated rosters; a played-in league runs slightly hotter at QB (see PLAN.md MVP status).
  const lg = league ?? generateLeague(seed, 'Calibration', { priorSeason: false });
  const rng = new Rng(seed).fork('games');
  const str = lg.teams.map((t) => trueStrength(lg, t));
  const acc: Record<string, number> = {};
  const add = (k: string, v: number) => (acc[k] = (acc[k] ?? 0) + v);
  const pairs: { diff: number; margin: number }[] = [];
  let homeWins = 0,
    ties = 0,
    ot = 0,
    oneScore = 0,
    m3 = 0,
    m7 = 0,
    favWins = 0,
    favGames = 0;
  for (let i = 0; i < games; i++) {
    const g = rng.fork(i);
    const h = g.int(0, 31);
    let a = g.int(0, 30);
    if (a >= h) a++;
    const home = lg.teams[h]!;
    const away = lg.teams[a]!;
    const sim = new PlaySim({
      home: buildSimTeam(lg, home, g.fork('h'), { isUser: false, playoff: false }),
      away: buildSimTeam(lg, away, g.fork('a'), { isUser: false, playoff: false }),
      rng: g.fork('sim'),
      weather: gameWeather(g, home, g.int(1, 18)),
    });
    sim.simToEnd();
    for (const tb of sim.box.teams) {
      add('pts', 0);
      add('plays', tb.passAtt + tb.sacked + tb.rushAtt);
      add('yards', tb.yards);
      add('passAtt', tb.passAtt);
      add('passCmp', tb.passCmp);
      add('passYds', tb.passYds);
      add('sacked', tb.sacked);
      add('rushAtt', tb.rushAtt);
      add('rushYds', tb.rushYds);
      add('ints', tb.ints);
      add('to', tb.turnovers);
      add('pen', tb.penalties);
      add('thirdAtt', tb.thirdAtt);
      add('thirdConv', tb.thirdConv);
      add('rzAtt', tb.rzAtt);
      add('rzTd', tb.rzTd);
      add('fga', tb.fga);
      add('fgm', tb.fgm);
      add('punts', tb.punts);
      add('fourthAtt', tb.fourthAtt);
      add('fourthConv', tb.fourthConv);
    }
    add('pts', sim.score[0] + sim.score[1]);
    const margin = sim.score[0] - sim.score[1];
    if (margin > 0) homeWins++;
    if (margin === 0) ties++;
    if (sim.ot) ot++;
    const am = Math.abs(margin);
    if (am <= 8) oneScore++;
    if (am === 3) m3++;
    if (am === 7) m7++;
    const d = str[h]! - str[a]!;
    pairs.push({ diff: d, margin });
    if (Math.abs(d) > 0.5 && margin !== 0) {
      favGames++;
      if (Math.sign(d) === Math.sign(margin)) favWins++;
    }
  }
  const tg = games * 2;
  // Linear fit of margin on strength diff → residual SD.
  const mx = pairs.reduce((s, p) => s + p.diff, 0) / pairs.length;
  const my = pairs.reduce((s, p) => s + p.margin, 0) / pairs.length;
  let sxy = 0,
    sxx = 0;
  for (const p of pairs) {
    sxy += (p.diff - mx) * (p.margin - my);
    sxx += (p.diff - mx) ** 2;
  }
  const b = sxx ? sxy / sxx : 0;
  const resid = Math.sqrt(pairs.reduce((s, p) => s + (p.margin - my - b * (p.diff - mx)) ** 2, 0) / pairs.length);
  const v = (k: string) => acc[k] ?? 0;
  const metrics: Record<string, number> = {
    pts: v('pts') / tg,
    plays: v('plays') / tg,
    yards: v('yards') / tg,
    ypp: v('yards') / v('plays'),
    dropback: (v('passAtt') + v('sacked')) / v('plays'),
    cmp: v('passCmp') / v('passAtt'),
    ypa: v('passYds') / v('passAtt'),
    intPct: v('ints') / v('passAtt'),
    sacks: v('sacked') / tg,
    ypc: v('rushYds') / v('rushAtt'),
    to: v('to') / tg,
    pen: v('pen') / tg,
    third: v('thirdConv') / v('thirdAtt'),
    rz: v('rzTd') / v('rzAtt'),
    fg: v('fgm') / v('fga'),
    punts: v('punts') / tg,
    fourthAtt: v('fourthAtt') / tg,
    fourthConv: v('fourthConv') / Math.max(1, v('fourthAtt')),
    home: homeWins / Math.max(1, games - ties),
    ot: ot / games,
    oneScore: oneScore / games,
    m3: m3 / games,
    m7: m7 / games,
    marginSd: resid,
    favWin: favWins / Math.max(1, favGames),
    marginPerStrength: b,
    ties: ties / games,
  };
  const failures = BANDS.filter((bd) => !(metrics[bd.key]! >= bd.lo && metrics[bd.key]! <= bd.hi)).map(
    (bd) => `${bd.label}: ${metrics[bd.key]!.toFixed(3)} not in [${bd.lo}, ${bd.hi}]`,
  );
  return { games, metrics, failures };
}

export function formatCalibration(r: CalibrationResult): string {
  const rows = BANDS.map((b) => {
    const v = r.metrics[b.key]!;
    const ok = v >= b.lo && v <= b.hi;
    return `${ok ? 'PASS' : 'FAIL'} ${b.label.padEnd(26)} ${v.toFixed(3).padStart(8)}   target ${String(b.target).padEnd(6)} band [${b.lo}, ${b.hi}]`;
  });
  rows.push(`   margin per strength pt: ${r.metrics.marginPerStrength!.toFixed(2)}   ties: ${(r.metrics.ties! * 100).toFixed(2)}%`);
  return rows.join('\n');
}
