// Position changes (PLAN §2.1: one attribute vector, per-position weights). A move re-weights the
// same skills, reshapes the body toward the new spot's frame, charges a one-time learning cost in
// awareness, and docks contact skills while he stays undersized there. Previews use the viewer's
// perceived ratings plus those known adjustments, so they never reveal truth.
import { classifyArchetype, type Archetype } from '../../engine/archetypes';
import { FB } from './balance';
import { clamp } from '../../engine/core/rng';
import { BODY } from './gen';
import { perceivedAttr, perceivedOverall, perceivedOverallWith, type Estimate } from '../../engine/perception';
import { posOverall } from '../../engine/ratings';
import type { Attr, League, Player, Pos } from '../../engine/types';
import { fbPlan, fbPlayer, fbPos } from './types';
import { addNews } from '../../engine/news';
import { sportOf } from '../../engine/sport';
import { STARTERS } from './rules';
import { teamPlayers } from '../../engine/roster';
import type { TeamId } from '../../engine/ids';

const C = FB.positionChange;
/** Skills that suffer when a player is too light for where he lines up. */
const CONTACT: Attr[] = ['str', 'rds', 'tkl', 'pbk', 'rbk', 'btk'];
const SKILL: Pos[] = ['RB', 'WR', 'TE'];

export function allowedMoves(pos: Pos): Pos[] {
  return Object.keys(C.moves[fbPos(pos)]) as Pos[];
}

export interface Conversion {
  delta: Partial<Record<Attr, number>>; // rating changes the move makes
  weightChange: number; // lbs
  undersized: number; // sds under the new position's frame beyond one, after the weight change
  contactPenalty: number; // contact-skill points docked while he plays there
  learnCost: number; // awareness lost learning the spot
}

/** What moving `p` to `to` would do to his ratings and frame. Deterministic; public inputs only. */
export function conversion(p: Player, to: Pos): Conversion {
  const delta: Partial<Record<Attr, number>> = {};
  const add = (a: Attr, v: number) => (delta[a] = (delta[a] ?? 0) + v);
  // Give back the old spot's size penalty before charging the new one.
  const f = fbPlayer(p);
  if (f.posPenalty) for (const a of CONTACT) add(a, f.posPenalty);
  const [, , wm, ws] = BODY[fbPos(to)];
  const weightChange = Math.round(clamp((wm - p.weight) * C.bodyShare, -C.maxBodyChange, C.maxBodyChange));
  add('str', weightChange * C.strPerLb);
  add('spd', -weightChange * C.spdPerLb);
  add('agi', -weightChange * C.agiPerLb);
  const undersized = Math.max(0, (wm - (p.weight + weightChange)) / ws - 1);
  const contactPenalty = undersized * C.contactPenalty;
  if (contactPenalty) for (const a of CONTACT) add(a, -contactPenalty);
  const learnCost = f.learned.includes(fbPos(to)) ? 0 : ((C.moves[fbPos(p.pos)] as Partial<Record<Pos, number>>)[to] ?? 0);
  if (learnCost) add('awr', -learnCost);
  return { delta, weightChange, undersized, contactPenalty, learnCost };
}

export interface PositionFit {
  to: Pos;
  est: Estimate; // viewer's projected overall there
  gain: number; // vs. the viewer's read of his overall now
  arch: Archetype; // the style he'd play there, as the viewer reads it
  depthSlot: number; // where he'd slot on his team's depth chart at `to` (1 = starter-first)
  conv: Conversion;
}

export function positionFit(l: League, teamId: TeamId, p: Player, to: Pos): PositionFit {
  const conv = conversion(p, to);
  const est = perceivedOverallWith(l, teamId, p, to, conv.delta);
  const arch = classifyArchetype(sportOf(l), to, (a) => clamp(perceivedAttr(l, teamId, p, a).mean + (conv.delta[a] ?? 0), 1, 99));
  const mates = p.teamId === null ? [] : teamPlayers(l, p.teamId).filter((x) => x.pos === to && x.id !== p.id);
  const depthSlot = 1 + mates.filter((x) => perceivedOverall(l, teamId, x).mean > est.mean).length;
  return { to, est, gain: est.mean - perceivedOverall(l, teamId, p).mean, arch, depthSlot, conv };
}

/** Every allowed move, best projected gain first. */
export function positionFits(l: League, teamId: TeamId, p: Player): PositionFit[] {
  return allowedMoves(p.pos)
    .map((to) => positionFit(l, teamId, p, to))
    .sort((a, b) => b.gain - a.gain);
}

/** The move worth pointing out, if one projects clearly better. */
export function suggestedMove(l: League, teamId: TeamId, p: Player): PositionFit | null {
  if (p.status !== 'active') return null;
  const best = positionFits(l, teamId, p)[0];
  if (!best) return null;
  const starts = best.depthSlot <= STARTERS[fbPos(best.to)];
  return best.gain >= C.fitHintAny || (best.gain >= C.fitHint && starts) ? best : null;
}

/** Move a rostered player to `to`. Returns an error message, or null on success. */
export function applyPositionChange(l: League, p: Player, to: Pos): string | null {
  if (p.status !== 'active' || p.teamId === null) return 'Only rostered players can change positions.';
  if (!allowedMoves(p.pos).includes(to)) return `${p.pos} to ${to} isn't a realistic move.`;
  const from = p.pos;
  const conv = conversion(p, to);
  const sp = sportOf(l);
  const before = posOverall(sp, p.ratings, from);
  for (const k in conv.delta) p.ratings[k as Attr] = clamp(p.ratings[k as Attr] + (conv.delta[k as Attr] ?? 0), 15, 99);
  p.weight += conv.weightChange;
  fbPlayer(p).posPenalty = conv.contactPenalty || undefined;
  const after = posOverall(sp, p.ratings, to);
  // Potential is a peak position overall, so it moves with the re-weighting.
  p.potential = clamp(p.potential + (after - before), after, 99);
  fbPlayer(p).learned = [...new Set([...fbPlayer(p).learned, fbPos(from)])].filter((x) => x !== to);
  p.pos = to;
  const team = l.teams[p.teamId]!;
  team.depth[from] = team.depth[from].filter((id) => id !== p.id);
  if (!team.depth[to].includes(p.id)) team.depth[to].push(p.id);
  if (!SKILL.includes(to)) fbPlan(team).featured = fbPlan(team).featured.filter((id) => id !== p.id);
  if (team.id === l.userTeamId) addNews(l, `Moved ${p.first} ${p.last} from ${from} to ${to}.`, 'transaction', 'clipboard');
  return null;
}
