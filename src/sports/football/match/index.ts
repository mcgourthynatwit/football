// Football's match engine as the sport sees it: a GameSim for a scheduled game, built from both teams' active rosters.
import { Rng } from '../../../engine/core/rng';
import type { Game, League } from '../../../engine/types';
import { buildSimTeam, gameWeather } from './build';
import { GameSim } from './game';

export interface CreateSimOptions {
  interactive: boolean; // pauses for the user's coaching decisions (and player moments when focused)
  recordLog: boolean; // keep the play-by-play text
  playCalls?: boolean; // with interactive: the user calls plays on key downs
}

export function createSim(l: League, g: Game, opts: CreateSimOptions): GameSim {
  const r = new Rng(l.seed).fork('game', g.id);
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const playoff = !!g.playoffRound;
  g.weather = g.weather ?? (g.neutral ? 'dome' : gameWeather(r.fork('wx'), home, g.week));
  return new GameSim({
    home: buildSimTeam(l, home, r.fork('home'), { isUser: g.home === l.userTeamId, playoff }),
    away: buildSimTeam(l, away, r.fork('away'), { isUser: g.away === l.userTeamId, playoff }),
    rng: r.fork('sim'),
    weather: g.weather,
    neutral: g.neutral,
    playoff,
    recordLog: opts.recordLog,
    interactive: opts.interactive,
    playCalls: opts.playCalls,
  });
}
