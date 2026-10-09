// Football's postseason: 7 seeds per conference (4 division winners, 3 wild cards), the top seed on a bye, then
// re-seeded rounds to a neutral-site final. The season flow calls these through sport.season.
import { addNews } from '../../engine/news';
import { computeStandings, divisionOrder, rankTeams, type Standing } from '../../engine/season/standings';
import { rulesOf, type PostseasonResult } from '../../engine/sport';
import { NO_USER, type Game, type League } from '../../engine/types';
import { asGameId, type TeamId } from '../../engine/ids';
import { coachOf } from '../../engine/modes/mode';

/** Wild card, divisional, conference, final. */
export const ROUNDS = 4;

/** Seeds 1–7 for a conference: 4 division winners then 3 wild cards. */
export function playoffSeeds(league: League, conf: number, st: Record<number, Standing>): TeamId[] {
  const winners: TeamId[] = [];
  const rest: TeamId[] = [];
  for (let d = 0; d < 4; d++) {
    const o = divisionOrder(league, conf, d, st);
    winners.push(o[0]!);
    rest.push(...o.slice(1));
  }
  const seededWinners = rankTeams(league, winners, st);
  const wc = rankTeams(league, rest, st).slice(0, 3);
  return [...seededWinners, ...wc];
}

const userIn = (l: League, g: Game) => g.home === l.userTeamId || g.away === l.userTeamId;
const hasUser = (l: League) => l.userTeamId !== NO_USER;
const winner = (g: Game): TeamId => (g.score![0] > g.score![1] ? g.home : g.away);

/** After the last regular-season week: seed both conferences and schedule the wild-card round. */
export function startPostseason(l: League) {
  const st = computeStandings(l);
  l.playoffSeeds = [playoffSeeds(l, 0, st), playoffSeeds(l, 1, st)];
  l.phase = 'playoffs';
  l.week = rulesOf(l).regularWeeks + 1;
  const inIt = l.playoffSeeds.some((s) => s.includes(l.userTeamId));
  if (hasUser(l))
    addNews(
      l,
      inIt
        ? `You're in the playoffs as the #${l.playoffSeeds.find((s) => s.includes(l.userTeamId))!.indexOf(l.userTeamId) + 1} seed!`
        : 'Your season is over. No playoffs this year.',
      'league',
      inIt ? 'ticket' : 'sun',
    );
  if (inIt) coachOf(l).playoffApps++;
  for (const seeds of l.playoffSeeds) {
    for (const [a, b] of [
      [1, 6],
      [2, 5],
      [3, 4],
    ] as const)
      l.games.push({ id: asGameId(l.nextGameId++), season: l.season, week: rulesOf(l).regularWeeks + 1, home: seeds[a]!, away: seeds[b]!, played: false, playoffRound: 1 });
  }
}

/** After a playoff week: schedule the next round once this one is played. Returns true when the final is done. */
export function advancePostseason(l: League): boolean {
  const round = l.week - rulesOf(l).regularWeeks;
  const games = l.games.filter((g) => g.playoffRound === round);
  if (games.some((g) => !g.played)) return false;
  const seeds = l.playoffSeeds!;
  const seedOf = (id: TeamId) => {
    for (const s of seeds) {
      const i = s.indexOf(id);
      if (i >= 0) return i;
    }
    return 9;
  };
  const alive = (conf: number) => {
    const s = seeds[conf]!;
    const winners = games.map(winner).filter((id) => s.includes(id));
    if (round === 1) winners.push(s[0]!);
    return winners.sort((a, b) => seedOf(a) - seedOf(b));
  };
  const add = (h: TeamId, a: TeamId, r: number, neutral = false) =>
    l.games.push({ id: asGameId(l.nextGameId++), season: l.season, week: rulesOf(l).regularWeeks + r, home: h, away: a, played: false, playoffRound: r, neutral });
  if (round === 1) {
    for (const c of [0, 1]) {
      const w = alive(c);
      add(w[0]!, w[3]!, 2);
      add(w[1]!, w[2]!, 2);
    }
  } else if (round === 2) {
    for (const c of [0, 1]) {
      const w = alive(c);
      add(w[0]!, w[1]!, 3);
    }
  } else if (round === 3) {
    const c0 = games.map(winner).find((id) => seeds[0]!.includes(id))!;
    const c1 = games.map(winner).find((id) => seeds[1]!.includes(id))!;
    add(c0, c1, 4, true);
  } else return true;
  l.week++;
  const userLost = games.some((g) => userIn(l, g) && winner(g) !== l.userTeamId);
  if (userLost) addNews(l, `Eliminated in the ${['', 'Wild Card round', 'Divisional round', 'Conference Championship'][round]}.`, 'game', 'x');
  return false;
}

/** How far a team went: the label history shows, the deepest round played (0 = missed) and the title. */
export function postseasonResult(l: League, teamId: TeamId): PostseasonResult {
  let depth = 0;
  let champion = false;
  for (const g of l.games) {
    if (!g.playoffRound || (g.home !== teamId && g.away !== teamId)) continue;
    depth = Math.max(depth, g.playoffRound);
    if (g.playoffRound === ROUNDS && winner(g) === teamId) champion = true;
  }
  const label = champion ? 'Champion' : ['Missed playoffs', 'Lost Wild Card', 'Lost Divisional', 'Lost Conference', 'Lost Final'][depth]!;
  return { label, depth, champion };
}

export function roundName(l: League, round: number): string {
  return ['', 'Wild Card', 'Divisional', 'Conference', l.champName][round] ?? '';
}
