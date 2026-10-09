import { coachOf, gameForm } from '../../../engine/modes/mode';
import { FB } from '../balance';
import { clamp, type Rng } from '../../../engine/core/rng';
import { posOverall } from '../../../engine/ratings';
import { fitInScheme, teamSchemes } from '../../../engine/staff/staff';
import { sideOf } from '../staff-defs';
import type { League, Player, Pos, Ratings, Team } from '../../../engine/types';
import type { SimPlayer, SimTeam } from './resolve';
import { sportOf } from '../../../engine/sport';
import { ATTRS, POSITIONS } from '../keys';
import { STARTERS } from '../rules';
import { fitRatingBonus, simCoaching } from './coaching';
import type { Scheme } from '../../../engine/staff/model';
import { teamPlayers } from '../../../engine/roster';
import { fbPlan, fbPos, type GamePlan, type Weather } from '../types';
import type { FootballPos } from '../keys';

const NEED: Record<FootballPos, number> = { QB: 2, RB: 2, WR: 4, TE: 2, OT: 3, IOL: 4, EDGE: 3, DT: 3, LB: 3, CB: 4, S: 3, K: 1, P: 1 };

export function available(p: Player): boolean {
  return p.status === 'active' && !(p.injury && p.injury.weeks > 0) && p.suspension <= 0;
}

type Schemes = { off: Scheme | null; def: Scheme | null };

function toSim(league: League, p: Player, rng: Rng, playoff: boolean, schemes: Schemes): SimPlayer {
  const sd = FB.sim.formSdBase + FB.sim.formSdConsistency * (1 - p.traits.consistency / 100);
  let form = rng.normal(0, sd);
  if (playoff) form += (p.traits.clutch - 50) * FB.sim.clutchPlayoffScale;
  form += gameForm(league, p); // the mode's game-day form (career: his health and happiness)
  form += fitRatingBonus(league, fitInScheme(sportOf(league), p, schemeOn(schemes, p.pos)), p.pos);
  const r: Ratings = { ...p.ratings };
  for (const a of ATTRS) r[a] = clamp(r[a] + form, 1, 110);
  return { id: p.id, name: `${p.first[0]}. ${p.last}`, pos: fbPos(p.pos), r, t: p.traits };
}

function schemeOn(s: Schemes, pos: Pos): Scheme | null {
  const side = sideOf(pos);
  return side === 'off' ? s.off : side === 'def' ? s.def : null;
}

export function buildSimTeam(league: League, team: Team, rng: Rng, opts: { isUser: boolean; playoff: boolean }): SimTeam {
  const roster = teamPlayers(league, team.id).filter(available);
  const schemes = teamSchemes(league, team.id);
  const used = new Set<number>();
  const g = {} as Record<FootballPos, SimPlayer[]>;
  for (const pos of POSITIONS) {
    const ids = team.depth[pos].filter((id) => {
      const p = league.players[id];
      return p && p.teamId === team.id && available(p);
    });
    g[pos] = ids.map((id) => toSim(league, league.players[id]!, rng, opts.playoff, schemes));
    ids.slice(0, STARTERS[pos]).forEach((id) => used.add(id));
  }
  // Fill thin positions with the best available teammates from elsewhere.
  for (const pos of POSITIONS) {
    if (g[pos].length >= NEED[pos]) continue;
    const extras = roster
      .filter((p) => !used.has(p.id) && p.pos !== pos)
      .map((p) => ({ p, ovr: posOverall(sportOf(league), p.ratings, pos) }))
      .sort((a, b) => b.ovr - a.ovr)
      .map((x) => x.p);
    for (const p of extras) {
      if (g[pos].length >= NEED[pos]) break;
      const sp = toSim(league, p, rng, opts.playoff, schemes);
      sp.pos = pos;
      g[pos].push(sp);
      used.add(p.id);
    }
  }
  let boost = league.weekBoosts[team.id] ?? 0;
  if (opts.isUser) boost += (coachOf(league).chemistry - 50) * FB.sim.chemistryScale;
  const coaching = simCoaching(league, team.id);
  return { teamId: team.id, abbrev: team.abbrev, name: `${team.city} ${team.name}`, isUser: opts.isUser, plan: copyPlan(fbPlan(team)), g, boost, coaching };
}

// Per-game copy so in-game adjustments never touch the saved league.
function copyPlan(p: GamePlan): GamePlan {
  return { ...p, concepts: { ...p.concepts }, runMix: { ...p.runMix }, featured: [...p.featured] };
}

export function gameWeather(rng: Rng, team: Team, week: number): Weather {
  if (team.roof === 'dome') return 'dome';
  const late = week >= 12;
  if (team.climate === 'cold' && late) return rng.weighted<Weather>(['clear', 'snow', 'wind', 'rain'], [55, 18, 15, 12]);
  if (team.climate === 'warm' && week <= 5) return rng.weighted<Weather>(['clear', 'heat', 'rain'], [70, 20, 10]);
  return rng.weighted<Weather>(['clear', 'rain', 'wind'], [78, 12, 10]);
}
