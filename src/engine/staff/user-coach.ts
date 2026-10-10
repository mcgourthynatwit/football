// Coach mode: the user is the head coach who also runs the front office. He's a Staffer in his team's head
// chair (flagged `user`), built from a pool of skill points: an archetype (its tier costs points), the system he
// installs on each side of the game, and his three skills. He's never fired, aged, poached or paid off by the
// carousel, and he follows the user to a new job.
import { CONFIG } from '../config/balance';
import type { League, Side, Staffer } from '../types';
import { addNews } from '../news';
import { capIndex, sportOf } from '../sport';
import { coachArchetype, schemeById, schemesFor, type CoachArchetype, type StaffSpec } from './model';
import { applyFire, staffOf, SKILLS, type Skill } from './staff';
import { coachOf, modeOf } from '../modes/mode';
import { asStaffId, type TeamId } from '../ids';

const U = CONFIG.staff.userCoach;

export interface CoachBuild {
  arch: string;
  schemes: Record<Side, string>; // the scheme id he installs on each side
  tactics: number;
  develop: number;
  lead: number;
}

export const isCoachMode = (l: League) => modeOf(l).id === 'coach';

/** Every archetype is open to the user, whatever chairs it's drawn for at generation. */
export const userArchetypes = (st: StaffSpec): readonly CoachArchetype[] => st.archetypes;

export function archCost(st: StaffSpec, archId: string): number {
  const a = coachArchetype(st, archId);
  return a ? U.archCost[a.tier] : 0;
}

export function buildSpent(st: StaffSpec, b: CoachBuild): number {
  return SKILLS.reduce((sum, k) => sum + (b[k] - U.base), 0) + archCost(st, b.arch);
}

export const buildLeft = (st: StaffSpec, b: CoachBuild) => U.points - buildSpent(st, b);

/** An even, pro-tier build that spends every point. */
export function defaultBuild(st: StaffSpec): CoachBuild {
  const each = Math.floor(U.points / SKILLS.length);
  const schemes = Object.fromEntries(st.sides.map((sd) => [sd, schemesFor(st, sd)[0]!.id])) as Record<Side, string>;
  const b: CoachBuild = { arch: st.fallbackArchetype, schemes, tactics: U.base + each, develop: U.base + each, lead: U.base + each };
  b.tactics += U.points - buildSpent(st, b);
  return b;
}

/** Highest `k` can go in this build (the skill cap, or what the points left allow). */
export function skillRoom(st: StaffSpec, b: CoachBuild, k: Skill): number {
  return Math.min(U.max, b[k] + buildLeft(st, b));
}

/** Why a set of schemes isn't valid (one per side, each of that side), or null. */
function schemesProblem(st: StaffSpec, schemes: Record<Side, string>): string | null {
  for (const sd of st.sides) if (schemeById(st, schemes[sd])?.side !== sd) return `Pick ${/^[aeiou]/.test(st.sideAdjective[sd]) ? 'an' : 'a'} ${st.sideAdjective[sd]} scheme.`;
  return null;
}

export function buildProblem(st: StaffSpec, b: CoachBuild): string | null {
  if (!coachArchetype(st, b.arch)) return 'Pick an archetype.';
  const schemes = schemesProblem(st, b.schemes);
  if (schemes) return schemes;
  for (const k of SKILLS) if (!Number.isInteger(b[k]) || b[k] < U.base || b[k] > U.max) return `Each skill must be between ${U.base} and ${U.max}.`;
  if (buildLeft(st, b) < 0) return `That build is ${-buildLeft(st, b)} points over.`;
  return null;
}

export function userCoach(l: League): Staffer | null {
  const s = staffOf(l, l.userTeamId, sportOf(l).staff.head);
  return s?.user ? s : null;
}

/** The user's own pay: a typical head coach's salary, from the same staff budget. */
export function userCoachSalary(l: League): number {
  const st = sportOf(l).staff;
  return Math.round((st.salary[st.head] * capIndex(l)) / 10) * 10;
}

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] ?? 'Coach', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1]! };
}

/** Put the user in the head-coach chair, built from `b`. The incumbent goes to the pool; the team, not the user, pays him off. */
export function applyUserCoach(l: League, b: CoachBuild): string | null {
  if (!isCoachMode(l)) return 'Only a head coach and GM builds his own coach.';
  if (!l.teams[l.userTeamId]) return 'No team to coach.';
  const st = sportOf(l).staff;
  const problem = buildProblem(st, b);
  if (problem) return problem;
  if (userCoach(l)) return 'You already run this staff.';
  if (staffOf(l, l.userTeamId, st.head)) applyFire(l, l.userTeamId, st.head, { quiet: true, noBuyout: true });
  const s: Staffer = {
    id: asStaffId(l.nextStaffId!++),
    ...splitName(coachOf(l).name),
    role: st.head,
    age: coachOf(l).age,
    arch: b.arch,
    tactics: b.tactics,
    develop: b.develop,
    lead: b.lead,
    ...st.userCoach,
    user: true,
    schemes: { ...b.schemes },
    teamId: l.userTeamId,
    salary: userCoachSalary(l),
    yearsLeft: 0,
    exp: 0,
    since: l.season,
    record: [],
  };
  l.staff[s.id] = s;
  l.teams[l.userTeamId]!.staff = { ...l.teams[l.userTeamId]!.staff, [st.head]: s.id };
  return null;
}

/** New systems go in over the offseason, not between games. */
export function canChangeSchemes(l: League): boolean {
  return l.phase !== 'regular' && l.phase !== 'playoffs' && !l.live;
}

export function applyUserSchemes(l: League, schemes: Record<Side, string>): string | null {
  const s = userCoach(l);
  if (!s) return 'You are not the head coach.';
  if (!canChangeSchemes(l)) return 'Schemes can only change in the offseason.';
  const st = sportOf(l).staff;
  const problem = schemesProblem(st, schemes);
  if (problem) return problem;
  if (st.sides.every((sd) => s.schemes?.[sd] === schemes[sd])) return null;
  s.schemes = { ...schemes };
  addNews(l, `You're installing ${st.sides.map((sd) => `the ${schemeById(st, schemes[sd])!.name} ${st.sideNoun[sd]}`).join(' and ')}.`, 'transaction', 'clipboard');
  return null;
}

/** A new job: the user's coach leaves his old chair empty (the carousel fills it) and replaces the new team's head coach. */
export function moveUserCoach(l: League, fromTeamId: TeamId, toTeamId: TeamId) {
  const head = sportOf(l).staff.head;
  const s = staffOf(l, fromTeamId, head);
  if (!s?.user) return;
  delete l.teams[fromTeamId]!.staff![head];
  if (staffOf(l, toTeamId, head)) applyFire(l, toTeamId, head, { quiet: true, noBuyout: true });
  s.teamId = toTeamId;
  s.since = l.season;
  l.teams[toTeamId]!.staff = { ...l.teams[toTeamId]!.staff, [head]: s.id };
}

// ---------- skill points earned on the job ----------

/** Points to raise one of the user coach's skills by one (2 above `costAbove`). */
export const skillPointCost = (value: number) => (value >= U.costAbove ? 2 : 1);

/** Credit the user coach with skill points (coach mode), with the reasons, and say so. */
export function applyCoachPoints(l: League, earned: { text: string; points: number }[]): void {
  const c = coachOf(l);
  const got = earned.filter((e) => e.points > 0);
  const total = got.reduce((s, e) => s + e.points, 0);
  if (!total) return;
  c.points += total;
  c.pointLog = [...got.map((e) => ({ season: l.season, ...e })), ...c.pointLog].slice(0, U.logMax);
  addNews(
    l,
    `You earned ${total} skill point${total === 1 ? '' : 's'} (${got.map((e) => e.text.toLowerCase()).join(', ')}). Spend them on the coaching staff page.`,
    'career',
    'award',
  );
}

/** Spend points to raise a skill by one. Returns why not, or null. */
export function spendCoachPoint(l: League, skill: Skill): string | null {
  const me = userCoach(l);
  if (!me) return 'You are not the head coach here.';
  const c = coachOf(l);
  if (me[skill] >= U.max) return `${skill} is at the cap (${U.max}).`;
  const cost = skillPointCost(me[skill]);
  if (c.points < cost) return `That takes ${cost} point${cost === 1 ? '' : 's'}; you have ${c.points}.`;
  c.points -= cost;
  me[skill]++;
  return null;
}
