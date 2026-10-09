// Baseball's postseason: six clubs a league (three division winners, three wild cards), the top two on a bye. Each
// round is a best-of series (season/series.ts) played in a week: Wild Card (3), Division Series (5), League
// Championship Series (7), and the final (7).
import { addNews } from '../../engine/news';
import { computeStandings, divisionOrder, rankTeams, type Standing } from '../../engine/season/standings';
import { scheduleSeries, seriesWinner } from '../../engine/season/series';
import { rulesOf, type PostseasonResult } from '../../engine/sport';
import { NO_USER, type League } from '../../engine/types';
import type { TeamId } from '../../engine/ids';
import { coachOf } from '../../engine/modes/mode';

export const ROUNDS = 4;
const BEST_OF = [0, 3, 5, 7, 7];
const DIVISIONS = 3;

/** Seeds 1–6 for a league: the division winners by record, then the three best other records. */
export function playoffSeeds(l: League, conf: number, st: Record<number, Standing>): TeamId[] {
  const winners: TeamId[] = [];
  const rest: TeamId[] = [];
  for (let d = 0; d < DIVISIONS; d++) {
    const o = divisionOrder(l, conf, d, st);
    winners.push(o[0]!);
    rest.push(...o.slice(1));
  }
  return [...rankTeams(l, winners, st), ...rankTeams(l, rest, st).slice(0, 3)];
}

const hasUser = (l: League) => l.userTeamId !== NO_USER;
const weekOf = (l: League, round: number) => rulesOf(l).regularWeeks + round;

/** The series in a round, as [higher seed, lower seed] pairs (from the games scheduled for it). */
function seriesIn(l: League, round: number): [TeamId, TeamId][] {
  const out: [TeamId, TeamId][] = [];
  for (const g of l.games) {
    if (g.playoffRound !== round || g.series?.n !== 1) continue;
    out.push([g.home, g.away]); // game one is at the higher seed
  }
  return out;
}

export function startPostseason(l: League) {
  const st = computeStandings(l);
  l.playoffSeeds = [playoffSeeds(l, 0, st), playoffSeeds(l, 1, st)];
  l.phase = 'playoffs';
  l.week = weekOf(l, 1);
  const inIt = l.playoffSeeds.some((s) => s.includes(l.userTeamId));
  if (hasUser(l))
    addNews(
      l,
      inIt
        ? `You're in the postseason as the #${l.playoffSeeds.find((s) => s.includes(l.userTeamId))!.indexOf(l.userTeamId) + 1} seed!`
        : 'Your season is over. No postseason this year.',
      'league',
      inIt ? 'ticket' : 'sun',
    );
  if (inIt) coachOf(l).playoffApps++;
  for (const s of l.playoffSeeds) {
    scheduleSeries(l, l.week, 1, s[2]!, s[5]!, BEST_OF[1]!);
    scheduleSeries(l, l.week, 1, s[3]!, s[4]!, BEST_OF[1]!);
  }
}

/** After a postseason week: once every series in the round is decided, schedule the next. True when the final is done. */
export function advancePostseason(l: League): boolean {
  const round = l.week - rulesOf(l).regularWeeks;
  const series = seriesIn(l, round);
  const winners = series.map(([a, b]) => seriesWinner(l, round, a, b, BEST_OF[round]!));
  if (winners.some((w) => w === null)) return false;
  if (round === ROUNDS) return true;
  const seeds = l.playoffSeeds!;
  const seed = (id: TeamId) => Math.max(...seeds.map((s) => s.indexOf(id)));
  const confOf = (id: TeamId) => (seeds[0]!.includes(id) ? 0 : 1);
  const alive = (conf: number) => {
    const w = (winners as TeamId[]).filter((id) => confOf(id) === conf);
    if (round === 1) w.push(seeds[conf]![0]!, seeds[conf]![1]!);
    return w.sort((a, b) => seed(a) - seed(b));
  };
  const next = round + 1;
  const week = weekOf(l, next);
  if (next === 2)
    for (const c of [0, 1]) {
      const w = alive(c);
      scheduleSeries(l, week, 2, w[0]!, w[3]!, BEST_OF[2]!);
      scheduleSeries(l, week, 2, w[1]!, w[2]!, BEST_OF[2]!);
    }
  else if (next === 3)
    for (const c of [0, 1]) {
      const w = alive(c);
      scheduleSeries(l, week, 3, w[0]!, w[1]!, BEST_OF[3]!);
    }
  else {
    // The final: home field to the better regular-season record.
    const [a, b] = [alive(0)[0]!, alive(1)[0]!];
    const st = computeStandings(l);
    const [high, low] = rankTeams(l, [a, b], st);
    scheduleSeries(l, week, 4, high!, low!, BEST_OF[4]!);
  }
  const lostBy = series.find(([a, b], i) => (a === l.userTeamId || b === l.userTeamId) && winners[i] !== l.userTeamId);
  if (lostBy && hasUser(l)) addNews(l, `Eliminated in the ${roundName(l, round)}.`, 'game', 'x');
  l.week = week;
  return false;
}

/** How far a team went: the label history shows, the deepest round played (0 = missed) and the title. */
export function postseasonResult(l: League, teamId: TeamId): PostseasonResult {
  let depth = 0;
  for (const g of l.games) if (g.playoffRound && (g.home === teamId || g.away === teamId)) depth = Math.max(depth, g.playoffRound);
  let champion = false;
  if (depth === ROUNDS) {
    const [h, a] = seriesIn(l, ROUNDS)[0]!;
    champion = seriesWinner(l, ROUNDS, h, a, BEST_OF[ROUNDS]!) === teamId;
  }
  const label = champion ? 'Champion' : ['Missed postseason', 'Lost Wild Card', 'Lost Division Series', 'Lost LCS', 'Lost Final'][depth]!;
  return { label, depth, champion };
}

export function roundName(l: League, round: number): string {
  return ['', 'Wild Card Series', 'Division Series', 'League Championship Series', l.champName][round] ?? '';
}
