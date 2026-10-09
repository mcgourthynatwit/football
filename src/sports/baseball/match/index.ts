// Baseball's match engine as the sport sees it: a game built from both clubs' active rosters on the day.
import { Rng } from '../../../engine/core/rng';
import type { Game, League } from '../../../engine/types';
import { buildSide } from './build';
import { BaseballSim } from './game';
import { BB } from '../balance';
import type { Weather } from '../types';

function weatherFor(rng: Rng, g: Game): Weather {
  if (g.neutral) return 'clear';
  const u = rng.next();
  const w = BB.sim.weather;
  return u < w.windOut ? 'windOut' : u < w.windOut + w.windIn ? 'windIn' : 'clear';
}

/** A baseball game: the home starter is set first so the visitors can platoon against him, and vice versa. */
export function createBaseballSim(l: League, g: Game, opts: { recordLog: boolean; interactive: boolean }): BaseballSim {
  const r = new Rng(l.seed).fork('game', g.id);
  g.weather = g.weather ?? weatherFor(r.fork('wx'), g);
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const h0 = buildSide(l, home, g, null, g.home === l.userTeamId);
  const a0 = buildSide(l, away, g, null, g.away === l.userTeamId);
  return new BaseballSim({
    home: buildSide(l, home, g, a0.starter.throws, g.home === l.userTeamId),
    away: buildSide(l, away, g, h0.starter.throws, g.away === l.userTeamId),
    rng: r.fork('sim'),
    weather: g.weather as Weather,
    recordLog: opts.recordLog,
    interactive: opts.interactive,
  });
}

export const createHeadlessSim = (l: League, g: Game, opts: { recordLog: boolean }) => createBaseballSim(l, g, { recordLog: opts.recordLog, interactive: false });
export const createLiveSim = (l: League, g: Game) => createBaseballSim(l, g, { recordLog: true, interactive: l.settings.coachMoments });
