// Coach mode: the user is the head coach who also runs the front office. He's a Staffer in his team's `hc`
// chair (flagged `user`), built from a pool of skill points: an archetype (its tier costs points), the offensive
// and defensive systems he installs, and his three skills. He's never fired, aged, poached or paid off by the
// carousel, and he follows the user to a new job.
import { CONFIG } from '../config/balance';
import type { League, Staffer } from '../types';
import { COACH_ARCHETYPES, coachArchetype, DEF_SCHEMES, OFF_SCHEMES, schemeById } from './defs';
import { applyFire, staffOf, SKILLS, type Skill } from './staff';

const U = CONFIG.staff.userCoach;

export interface CoachBuild {
  arch: string;
  off: string; // offensive scheme id
  def: string; // defensive scheme id
  tactics: number;
  develop: number;
  lead: number;
}

export const isCoachMode = (l: League) => (l.mode ?? 'coach') === 'coach';

/** Every archetype is open to the user, whatever chairs it's drawn for at generation. */
export const USER_ARCHETYPES = COACH_ARCHETYPES;

export function archCost(archId: string): number {
  const a = coachArchetype(archId);
  return a ? U.archCost[a.tier] : 0;
}

export function buildSpent(b: CoachBuild): number {
  return SKILLS.reduce((sum, k) => sum + (b[k] - U.base), 0) + archCost(b.arch);
}

export const buildLeft = (b: CoachBuild) => U.points - buildSpent(b);

/** An even, pro-tier build that spends every point. */
export function defaultBuild(): CoachBuild {
  const each = Math.floor(U.points / SKILLS.length);
  const b: CoachBuild = { arch: 'journeyman', off: OFF_SCHEMES[0]!.id, def: DEF_SCHEMES[0]!.id, tactics: U.base + each, develop: U.base + each, lead: U.base + each };
  b.tactics += U.points - buildSpent(b);
  return b;
}

/** Highest `k` can go in this build (the skill cap, or what the points left allow). */
export function skillRoom(b: CoachBuild, k: Skill): number {
  return Math.min(U.max, b[k] + buildLeft(b));
}

export function buildProblem(b: CoachBuild): string | null {
  if (!coachArchetype(b.arch)) return 'Pick an archetype.';
  if (schemeById(b.off)?.side !== 'off') return 'Pick an offensive scheme.';
  if (schemeById(b.def)?.side !== 'def') return 'Pick a defensive scheme.';
  for (const k of SKILLS) if (!Number.isInteger(b[k]) || b[k] < U.base || b[k] > U.max) return `Each skill must be between ${U.base} and ${U.max}.`;
  if (buildLeft(b) < 0) return `That build is ${-buildLeft(b)} points over.`;
  return null;
}

export function userCoach(l: League): Staffer | null {
  const s = staffOf(l, l.userTeamId, 'hc');
  return s?.user ? s : null;
}

/** The user's own pay: a typical head coach's salary, from the same staff budget. */
export function userCoachSalary(l: League): number {
  return Math.round((CONFIG.staff.salary.base.hc * l.cap) / CONFIG.league.cap / 10) * 10;
}

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] ?? 'Coach', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1]! };
}

/** Put the user in the head-coach chair, built from `b`. The incumbent goes to the pool; the team, not the user, pays him off. */
export function applyUserCoach(l: League, b: CoachBuild): string | null {
  if (!isCoachMode(l)) return 'Only a head coach and GM builds his own coach.';
  if (!l.staff || !l.teams[l.userTeamId]) return 'No team to coach.';
  const problem = buildProblem(b);
  if (problem) return problem;
  if (userCoach(l)) return 'You already run this staff.';
  if (staffOf(l, l.userTeamId, 'hc')) applyFire(l, l.userTeamId, 'hc', { quiet: true, noBuyout: true });
  const s: Staffer = {
    id: l.nextStaffId!++,
    ...splitName(l.coach.name),
    role: 'hc',
    age: l.coach.age,
    arch: b.arch,
    tactics: b.tactics,
    develop: b.develop,
    lead: b.lead,
    fourth: 'normal',
    user: true,
    schemes: { off: b.off, def: b.def },
    teamId: l.userTeamId,
    salary: userCoachSalary(l),
    yearsLeft: 0,
    exp: 0,
    since: l.season,
    record: [],
  };
  l.staff[s.id] = s;
  l.teams[l.userTeamId]!.staff = { ...l.teams[l.userTeamId]!.staff, hc: s.id };
  return null;
}

/** New systems go in over the offseason, not between games. */
export function canChangeSchemes(l: League): boolean {
  return l.phase !== 'regular' && l.phase !== 'playoffs' && !l.live;
}

export function applyUserSchemes(l: League, off: string, def: string): string | null {
  const s = userCoach(l);
  if (!s) return 'You are not the head coach.';
  if (!canChangeSchemes(l)) return 'Schemes can only change in the offseason.';
  if (schemeById(off)?.side !== 'off' || schemeById(def)?.side !== 'def') return 'Pick an offensive and a defensive scheme.';
  if (s.schemes?.off === off && s.schemes.def === def) return null;
  s.schemes = { off, def };
  l.news.unshift({
    season: l.season,
    week: l.week,
    text: `You're installing the ${schemeById(off)!.name} offense and the ${schemeById(def)!.name} defense.`,
    kind: 'transaction',
    icon: 'clipboard',
  });
  return null;
}

/** A new job: the user's coach leaves his old chair empty (the carousel fills it) and replaces the new team's head coach. */
export function moveUserCoach(l: League, fromTeamId: number, toTeamId: number) {
  const s = staffOf(l, fromTeamId, 'hc');
  if (!s?.user) return;
  delete l.teams[fromTeamId]!.staff!.hc;
  if (staffOf(l, toTeamId, 'hc')) applyFire(l, toTeamId, 'hc', { quiet: true, noBuyout: true });
  s.teamId = toTeamId;
  s.since = l.season;
  l.teams[toTeamId]!.staff = { ...l.teams[toTeamId]!.staff, hc: s.id };
}
