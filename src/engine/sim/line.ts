// Point spread and over/under. The pregame line is linear in each position's starter strength (rating plus the
// scheme-fit bonus the sim applies) and coaching, fit on simulated games (tools/fit-line.ts); in-game, the spread
// is GameSim.expectedMargin (lead + expected points of the possession + pregame edge scaled by time left).
import { CONFIG } from '../config/balance';
import { perceivedOverall } from '../perception';
import { posOverall } from '../ratings';
import { perceivedArchetype } from '../prospect-report';
import { POSITIONS, type Game, type League, type Player, type Pos, type Team } from '../types';
import { schemeFit } from '../staff/defs';
import { coachingIndex, fitInScheme, fitRatingBonus, schemeFor } from '../staff/staff';
import { available } from './build';
import type { GameSim } from './game';
import { expectedPoints } from './wp';

const LN = CONFIG.sim.line;

export interface Line {
  homeMargin: number; // expected home points minus away points
  total: number; // expected combined points
}

export type Rate = (p: Player, pos: Pos) => number;
export type PosStrength = Record<Pos, number>;

/** Mean rating of the healthy starters at each position, in depth-chart order (an empty slot plays like a replacement). */
export function posStrengths(league: League, team: Team, rate: Rate): PosStrength {
  const out = {} as PosStrength;
  for (const pos of POSITIONS) {
    const ids = team.depth[pos].filter((id) => {
      const p = league.players[id];
      return p && p.teamId === team.id && available(p);
    });
    let s = 0;
    for (let i = 0; i < CONFIG.starters[pos]; i++) {
      const id = ids[i];
      s += id === undefined ? LN.replacementOvr : rate(league.players[id]!, pos);
    }
    out[pos] = s / CONFIG.starters[pos];
  }
  return out;
}

/** True overall plus the scheme-fit rating bonus the sim gives him (calibration, tests and tools only). */
export function trueRate(league: League): Rate {
  return (p, pos) => posOverall(p.ratings, pos) + fitRatingBonus(league, fitInScheme(p, schemeFor(league, p.teamId, pos)), pos);
}

/** `viewer`'s read: perceived overall plus the fit bonus for the style they believe he plays (never true ratings). */
export function perceivedRate(league: League, viewer: number): Rate {
  return (p, pos) => {
    const scheme = schemeFor(league, p.teamId, pos);
    const fit = scheme ? schemeFit(scheme, pos, perceivedArchetype(league, viewer, p).id) : 0;
    return perceivedOverall(league, viewer, p, pos).mean + fitRatingBonus(league, fit, pos);
  };
}

/** Linear line fit on simulated games by tools/fit-line.ts. `staffEdge`: home coaching index minus away's. */
export function lineFromPositions(home: PosStrength, away: PosStrength, neutral: boolean, staffEdge = 0): Line {
  let homeMargin = (neutral ? 0 : LN.homeEdge) + LN.staffK * staffEdge;
  let total = LN.baseTotal;
  for (const pos of POSITIONS) {
    homeMargin += LN.posK[pos] * (home[pos] - away[pos]);
    total += LN.totalK[pos] * (home[pos] + away[pos] - 2 * LN.avgOvr);
  }
  return { homeMargin, total };
}

/** The line as `viewer`'s staff sees it (perceived ratings and styles only, so it never leaks true strength). */
export function pregameLine(league: League, game: Game, viewer: number): Line {
  const rate = perceivedRate(league, viewer);
  const home = posStrengths(league, league.teams[game.home]!, rate);
  const away = posStrengths(league, league.teams[game.away]!, rate);
  // Coaches enter by reputation, like the players by perception.
  const staff = coachingIndex(league, game.home, 'public') - coachingIndex(league, game.away, 'public');
  return lineFromPositions(home, away, !!game.neutral, staff);
}

/** Truth-based line, for calibration and tests only. */
export function trueLine(league: League, home: Team, away: Team, neutral = false): Line {
  const rate = trueRate(league);
  const staff = coachingIndex(league, home.id, 'truth') - coachingIndex(league, away.id, 'truth');
  return lineFromPositions(posStrengths(league, home, rate), posStrengths(league, away, rate), neutral, staff);
}

export interface LiveLine extends Line {
  homeWp: number;
}

/**
 * Live line. Margin and win probability come from the sim (set `sim.linePrior = pre.homeMargin` so they carry the spread).
 * Total = points on the board + the current possession's value over a fresh drive + the pregame scoring rate for the time left.
 */
export function liveLine(sim: GameSim, pre: Line): LiveLine {
  const scored = sim.score[0] + sim.score[1];
  const homeMargin = sim.expectedMargin(0);
  const homeWp = sim.winProbFor(0);
  if (sim.phase === 'over') return { homeMargin, total: scored, homeWp };
  let value = 0;
  if (sim.phase === 'pat') value = CONFIG.sim.xpProb;
  else if (sim.phase === 'scrimmage') value = expectedPoints(sim.ballOn, sim.down, sim.toGo) - expectedPoints(CONFIG.sim.wp.kickoffBall);
  return { homeMargin, total: scored + value + (pre.total * sim.secsLeft()) / 3600, homeWp };
}

/** Spread in betting convention for `side`: negative = favored by that many points. Rounded to the half point. */
export function spreadFor(homeMargin: number, side: 0 | 1): number {
  const m = side === 0 ? homeMargin : -homeMargin;
  return -Math.round(m * 2) / 2;
}
