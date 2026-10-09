// Football's match engine as the sport sees it: a sim for a scheduled game, built from both teams' active rosters.
// Background games are headless PlaySims; a game the user watches is a CoachSim; a career game is a GameSim.
import { Rng } from '../../../engine/core/rng';
import type { Game, League } from '../../../engine/types';
import { buildSimTeam, gameWeather } from './build';
import { CoachSim } from './coach';
import { GameSim } from './moments';
import { PlaySim } from './plays';
import type { GameInput } from './resolve';
import type { Weather } from '../types';

export interface CreateSimOptions {
  interactive: boolean; // pauses for the user's coaching decisions
  recordLog: boolean; // keep the play-by-play text
  playCalls?: boolean; // with interactive: the user calls plays on key downs
}

function simInput(l: League, g: Game, opts: CreateSimOptions): GameInput {
  const r = new Rng(l.seed).fork('game', g.id);
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const playoff = !!g.playoffRound;
  g.weather = g.weather ?? (g.neutral ? 'dome' : gameWeather(r.fork('wx'), home, g.week));
  return {
    home: buildSimTeam(l, home, r.fork('home'), { isUser: g.home === l.userTeamId, playoff }),
    away: buildSimTeam(l, away, r.fork('away'), { isUser: g.away === l.userTeamId, playoff }),
    rng: r.fork('sim'),
    weather: g.weather as Weather,
    neutral: g.neutral,
    playoff,
    recordLog: opts.recordLog,
    interactive: opts.interactive,
    playCalls: opts.playCalls,
  };
}

/** A game played out in the background (sport.match.create): no decisions, no odds, no moments. */
export function createHeadlessSim(l: League, g: Game, opts: { recordLog: boolean }): PlaySim {
  return new PlaySim(simInput(l, g, { interactive: false, recordLog: opts.recordLog }));
}

/** A game the user watches as head coach (decisions and play calls when `interactive`). */
export function createSim(l: League, g: Game, opts: CreateSimOptions): CoachSim {
  return new CoachSim(simInput(l, g, opts));
}

/** The user's game for this league: a career game with his player's moments, or a coached game with the user's decisions. */
export function createLiveSim(l: League, g: Game): CoachSim {
  return l.career ? createMomentSim(l, g) : createSim(l, g, { interactive: l.settings.coachMoments, recordLog: true, playCalls: l.settings.playCalls });
}

/** A game the user's career player plays in (moments are switched on by setting `focus`). */
export function createMomentSim(l: League, g: Game): GameSim {
  return new GameSim(simInput(l, g, { interactive: false, recordLog: true }));
}
