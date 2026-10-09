// What a football staff brings to a game (PLAN §15.2): logit edges for its offense and against the opponent's, a
// penalty multiplier from the head coach's discipline, and scheme-fit rating points, all relative to the league.
import { CONFIG } from '../../../engine/config/balance';
import { registerCache } from '../../../engine/core/cache';
import { clamp } from '../../../engine/core/rng';
import { sportOf } from '../../../engine/sport';
import type { Fit } from '../../../engine/staff/model';
import { archEffects, fitInScheme, repSkill, skillEdge, staffOf, teamSchemes, type Skill } from '../../../engine/staff/staff';
import type { League, Pos, Staffer } from '../../../engine/types';
import { FB } from '../balance';
import { sideOf } from '../staff-defs';
import type { TeamId } from '../../../engine/ids';

const S = FB.staff;
const VACANT = CONFIG.staff.vacant;

/** What a staff brings to a game: edges for its own offense, against the opponent's offense, and a penalty multiplier. */
export interface SimCoaching {
  pass: number; // completion logit for our offense
  run: number; // run edge for our offense
  protect: number; // pressure logit removed from our dropbacks
  passD: number; // completion logit removed from the opponent
  runD: number; // run edge removed from the opponent
  rush: number; // pressure logit added to the opponent's dropbacks
  discipline: number; // penalty-rate multiplier (1 = typical)
}

// Coaching and scheme fit are measured against the league: the average staff and the average lineup's fit
// add nothing, so the league's scoring environment (the calibration bands) doesn't depend on which coaches
// were drawn or how they age, and only the gap to the rest of the league matters.
interface Norms {
  coaching: SimCoaching;
  fit: Partial<Record<Pos, number>>; // mean fit rating bonus of the league's starters at each position
}
let normsCache = new WeakMap<League, Norms>();
registerCache('staff-norms', () => (normsCache = new WeakMap()));

function leagueNorms(l: League): Norms {
  const hit = normsCache.get(l);
  if (hit) return hit;
  const sp = sportOf(l);
  const sum: SimCoaching = { pass: 0, run: 0, protect: 0, passD: 0, runD: 0, rush: 0, discipline: 0 };
  const fit: Partial<Record<Pos, number>> = {};
  const nFit: Partial<Record<Pos, number>> = {};
  for (const t of l.teams) {
    const c = rawCoaching(l, t.id);
    for (const k of Object.keys(sum) as (keyof SimCoaching)[]) sum[k] += c[k] / l.teams.length;
    const schemes = teamSchemes(l, t.id);
    for (const pos of sp.positions) {
      const side = sideOf(pos);
      if (!side) continue;
      const scheme = schemes[side];
      for (const id of t.depth[pos].slice(0, sp.starters[pos])) {
        const p = l.players[id];
        if (!p) continue;
        fit[pos] = (fit[pos] ?? 0) + rawFitBonus(fitInScheme(sp, p, scheme));
        nFit[pos] = (nFit[pos] ?? 0) + 1;
      }
    }
  }
  for (const pos of sp.positions) if (nFit[pos]) fit[pos] = fit[pos]! / nFit[pos]!;
  const norms: Norms = { coaching: sum, fit };
  normsCache.set(l, norms);
  return norms;
}

export function simCoaching(l: League, teamId: TeamId): SimCoaching {
  const raw = rawCoaching(l, teamId);
  const n = leagueNorms(l).coaching;
  return {
    pass: raw.pass - n.pass,
    run: raw.run - n.run,
    protect: raw.protect - n.protect,
    passD: raw.passD - n.passD,
    runD: raw.runD - n.runD,
    rush: raw.rush - n.rush,
    discipline: raw.discipline / n.discipline,
  };
}

type SkillOf = (s: Staffer, k: Skill) => number;
const trueSkill: SkillOf = (s, k) => s[k];

function rawCoaching(l: League, teamId: TeamId, skill: SkillOf = trueSkill): SimCoaching {
  const G = S.game;
  const hc = staffOf(l, teamId, 'hc');
  const oc = staffOf(l, teamId, 'oc');
  const dc = staffOf(l, teamId, 'dc');
  const tHc = hc ? skillEdge(skill(hc, 'tactics')) : VACANT;
  const off = G.coord * (oc ? skillEdge(skill(oc, 'tactics')) : VACANT) + G.hc * tHc;
  const def = G.coord * (dc ? skillEdge(skill(dc, 'tactics')) : VACANT) + G.hc * tHc;
  const h = archEffects(l, hc);
  const o = archEffects(l, oc);
  const d = archEffects(l, dc);
  const leadEdge = hc ? skillEdge(skill(hc, 'lead')) : VACANT;
  return {
    pass: off * G.passK + (h.pass ?? 0) + (o.pass ?? 0),
    run: off * G.runK + (h.run ?? 0) + (o.run ?? 0),
    protect: off * G.pressureK + (h.protect ?? 0) + (o.protect ?? 0),
    passD: def * G.passK + (h.passD ?? 0) + (d.passD ?? 0),
    runD: def * G.runK + (h.runD ?? 0) + (d.runD ?? 0),
    rush: def * G.pressureK + (h.rush ?? 0) + (d.rush ?? 0),
    discipline: clamp(1 - G.disciplineK * (leadEdge + (h.discipline ?? 0) + (d.discipline ?? 0) * S.dcDiscipline), S.disciplineRange[0], S.disciplineRange[1]),
  };
}

/**
 * One number for a staff's game-day edge over the league's average staff (the sum of its logit edges), for the
 * point spread. `public` reads coaches by reputation, so the line the user sees never leaks true skill.
 */
export function coachingIndex(l: League, teamId: TeamId, view: 'truth' | 'public'): number {
  if (!l.staff) return 0;
  const skill: SkillOf = view === 'truth' ? trueSkill : (s, k) => repSkill(l, s, k);
  const sum = (c: SimCoaching) => c.pass + c.run + c.protect + c.passD + c.runD + c.rush;
  let mean = 0;
  for (const t of l.teams) mean += sum(rawCoaching(l, t.id, skill)) / l.teams.length;
  return sum(rawCoaching(l, teamId, skill)) - mean;
}

function rawFitBonus(fit: Fit): number {
  return fit > 0 ? S.game.fit : fit < 0 ? S.game.misfit : 0;
}

/**
 * Rating points a player gets in games for fitting (or not fitting) his team's scheme, relative to the league's
 * typical starter at his position, so each unit's league-wide strength (pass protection vs. rush, and so on) is unchanged.
 */
export function fitRatingBonus(l: League, fit: Fit, pos: Pos): number {
  if (!sideOf(pos)) return 0;
  return rawFitBonus(fit) - (leagueNorms(l).fit[pos] ?? 0);
}
