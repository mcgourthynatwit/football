import { perceivedStrength } from '../ai/depth';
import { CONFIG } from '../config/balance';
import { MEDIA } from '../perception';
import type { League } from '../types';

const C = CONFIG.powerRankings;

export interface PowerRow {
  teamId: number;
  rank: number; // 1 = best
  score: number; // points of margin vs. an average team on a neutral field
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  margin: number; // schedule-adjusted margin per game (capped), 0 before any games
  sos: number; // average opponent margin rating
  roster: number; // media roster read, in points vs. league average
  rosterRank: number;
  results: string; // oldest→newest, W/L/T
}

/** Last week with a played game (0 before the season starts). */
export function lastPlayedWeek(league: League): number {
  let w = 0;
  for (const g of league.games) if (g.played && g.week > w) w = g.week;
  return w;
}

/**
 * Media power rankings through `throughWeek`: the public roster read, shrunk toward results as games pile up.
 * Results are a simple-rating-system margin (capped per game, adjusted for opponents) plus a win% term.
 * The roster read uses current rosters, so earlier weeks re-rank with today's depth charts.
 */
export function powerRankings(league: League, throughWeek = lastPlayedWeek(league)): PowerRow[] {
  const n = league.teams.length;
  const str = league.teams.map((t) => perceivedStrength(league, t, MEDIA));
  const avgStr = str.reduce((a, b) => a + b, 0) / n;
  const rows: PowerRow[] = league.teams.map((t, i) => ({
    teamId: t.id,
    rank: 0,
    score: 0,
    w: 0,
    l: 0,
    t: 0,
    pf: 0,
    pa: 0,
    margin: 0,
    sos: 0,
    roster: (str[i]! - avgStr) * C.rosterPtsPerOvr,
    rosterRank: 0,
    results: '',
  }));

  const opps: number[][] = league.teams.map(() => []);
  const capped = new Array<number>(n).fill(0);
  const games = league.games.filter((g) => g.played && g.score && g.week <= throughWeek).sort((a, b) => a.week - b.week);
  for (const g of games) {
    const [hs, as] = g.score!;
    const d = Math.max(-C.marginCap, Math.min(C.marginCap, hs - as));
    for (const [id, pf, pa, m] of [
      [g.home, hs, as, d],
      [g.away, as, hs, -d],
    ] as const) {
      const r = rows[id]!;
      r.pf += pf;
      r.pa += pa;
      const res = pf > pa ? 'W' : pf < pa ? 'L' : 'T';
      r[res === 'W' ? 'w' : res === 'L' ? 'l' : 't']++;
      r.results += res;
      capped[id]! += m;
    }
    opps[g.home]!.push(g.away);
    opps[g.away]!.push(g.home);
  }

  const { rating, sos, gp } = solveSrs(capped, opps);

  for (const r of rows) {
    const g = gp[r.teamId]!;
    r.margin = rating[r.teamId]!;
    r.sos = sos[r.teamId]!;
    const winPct = g ? (r.w + r.t / 2) / g : 0.5;
    const results = r.margin + C.winPts * (winPct - 0.5);
    const wRes = g / (g + C.priorGames);
    r.score = (1 - wRes) * r.roster + wRes * results;
  }

  [...rows].sort((a, b) => b.roster - a.roster || a.teamId - b.teamId).forEach((r, i) => (r.rosterRank = i + 1));
  const ranked = [...rows].sort((a, b) => b.score - a.score || a.teamId - b.teamId);
  ranked.forEach((r, i) => (r.rank = i + 1));
  return ranked;
}

/** SRS: rating = average capped margin + average opponent rating, iterated to a fixed point and re-centred. */
function solveSrs(capped: number[], opps: number[][]): { rating: number[]; sos: number[]; gp: number[] } {
  const n = capped.length;
  const gp = opps.map((o) => o.length);
  const avgMargin = capped.map((m, i) => (gp[i] ? m / gp[i] : 0));
  let rating = [...avgMargin];
  let sos = new Array<number>(n).fill(0);
  const any = gp.some((g) => g > 0);
  for (let it = 0; it < C.sosIterations && any; it++) {
    sos = opps.map((o) => (o.length ? o.reduce((a, id) => a + rating[id]!, 0) / o.length : 0));
    const next = avgMargin.map((m, i) => m + sos[i]!);
    const mean = next.reduce((a, b) => a + b, 0) / n;
    rating = next.map((x) => x - mean);
  }
  return { rating, sos, gp };
}

/** Schedule-adjusted margin ratings (points vs. an average team) from this season's games before `beforeWeek`; public results only. */
export function srsRatings(league: League, beforeWeek: number): { rating: number[]; gp: number[] } {
  const n = league.teams.length;
  const capped = new Array<number>(n).fill(0);
  const opps: number[][] = league.teams.map(() => []);
  for (const g of league.games) {
    if (!g.played || !g.score || g.week >= beforeWeek) continue;
    const d = Math.max(-C.marginCap, Math.min(C.marginCap, g.score[0] - g.score[1]));
    capped[g.home]! += d;
    capped[g.away]! -= d;
    opps[g.home]!.push(g.away);
    opps[g.away]!.push(g.home);
  }
  const { rating, gp } = solveSrs(capped, opps);
  return { rating, gp };
}
