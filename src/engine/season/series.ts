// Best-of-N postseason series (PLAN §16.6 R7: core, so baseball and basketball share it). A series is scheduled as
// all its possible games, one a day; a game the series no longer needs is dropped before it's played.
import { asGameId, type TeamId } from '../ids';
import type { Game, League } from '../types';

/** Home field by game number for the higher seed: 2-2-1-1-1 (best of seven), 2-2-1 (five), 1-1-1 (three). */
const HIGH_HOME: Record<number, readonly boolean[]> = {
  3: [true, true, true],
  5: [true, true, false, false, true],
  7: [true, true, false, false, true, false, true],
};

/** Schedule a best-of-`bestOf` series between `high` (the better seed) and `low` in `week`, days 1..bestOf. */
export function scheduleSeries(l: League, week: number, round: number, high: TeamId, low: TeamId, bestOf: number): void {
  const home = HIGH_HOME[bestOf] ?? Array.from({ length: bestOf }, (_, i) => i % 2 === 0);
  for (let n = 1; n <= bestOf; n++) {
    const highHome = home[n - 1]!;
    l.games.push({
      id: asGameId(l.nextGameId++),
      season: l.season,
      week,
      day: n,
      home: highHome ? high : low,
      away: highHome ? low : high,
      played: false,
      playoffRound: round,
      series: { n, bestOf },
    });
  }
}

const inSeries = (g: Game, round: number, a: TeamId, b: TeamId) => g.playoffRound === round && ((g.home === a && g.away === b) || (g.home === b && g.away === a));

/** Games each side has won so far in the series between `a` and `b` in `round`. */
export function seriesWins(l: League, round: number, a: TeamId, b: TeamId): [number, number] {
  let wa = 0;
  let wb = 0;
  for (const g of l.games) {
    if (!g.played || !inSeries(g, round, a, b)) continue;
    const homeWon = g.score![0] > g.score![1];
    if ((homeWon ? g.home : g.away) === a) wa++;
    else wb++;
  }
  return [wa, wb];
}

/** The series winner, or null while it's still going. */
export function seriesWinner(l: League, round: number, a: TeamId, b: TeamId, bestOf: number): TeamId | null {
  const need = Math.floor(bestOf / 2) + 1;
  const [wa, wb] = seriesWins(l, round, a, b);
  return wa >= need ? a : wb >= need ? b : null;
}

/** A scheduled series game that's no longer needed: one side has already won. */
export function seriesDecided(l: League, g: Game): boolean {
  return !!g.series && g.playoffRound !== undefined && seriesWinner(l, g.playoffRound, g.home, g.away, g.series.bestOf) !== null;
}
