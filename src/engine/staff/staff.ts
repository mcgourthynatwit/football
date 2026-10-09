// Coaching staffs: lookups, reputation, the budget, what coaches do on the field and in development, and
// hire/fire/extend. Skills are hidden truth; everything the UI shows goes through reputation (public, noisy
// for coaches without a track record) or perceived player archetypes.
import { archetypeOf } from '../archetypes';
import { CONFIG } from '../config/balance';
import { clamp, hashNormal } from '../core/rng';
import { scoutPayroll } from '../scouts';
import { letterGrade } from '../ratings';
import type { League, Player, Pos, Side, Staffer, StaffRole } from '../types';
import { coachArchetype, roleGroup, schemeById, schemeFit, type ArchEffects, type Fit, type Scheme, type StaffSpec } from './model';
import { addNews } from '../news';
import { rulesOf, type Sport, sportOf } from '../sport';
import { facilityDevEdge, facilityFaAppeal } from '../club/facilities';
import type { StaffId, TeamId } from '../ids';

const S = CONFIG.staff;
const READ = CONFIG.perception.readRange;
const ST = (l: League): StaffSpec => sportOf(l).staff;

/** A skill's distance from a typical coach, in effect units. */
export const skillEdge = (skill: number) => (skill - S.pivot) / S.span;

export type Skill = 'tactics' | 'develop' | 'lead';
export const SKILLS: readonly Skill[] = ['tactics', 'develop', 'lead'];
export const SKILL_LABEL: Record<Skill, string> = { tactics: 'Game planning', develop: 'Development', lead: 'Leadership' };

export function staffOf(l: League, teamId: TeamId | null, role: StaffRole): Staffer | null {
  if (teamId === null) return null;
  const id = l.teams[teamId]?.staff?.[role];
  return id === undefined ? null : (l.staff?.[id] ?? null);
}

export function teamStaff(l: League, teamId: TeamId): Partial<Record<StaffRole, Staffer>> {
  const out: Partial<Record<StaffRole, Staffer>> = {};
  for (const r of ST(l).roles) {
    const s = staffOf(l, teamId, r);
    if (s) out[r] = s;
  }
  return out;
}

export function vacancies(l: League, teamId: TeamId): StaffRole[] {
  return ST(l).roles.filter((r) => !staffOf(l, teamId, r));
}

/** Unemployed coaches, best reputation first. */
export function staffPool(l: League, role?: StaffRole): Staffer[] {
  return Object.values(l.staff ?? {})
    .filter((s) => s.teamId === null && !s.retired && (!role || s.role === role))
    .sort((a, b) => reputation(l, b) - reputation(l, a) || a.id - b.id);
}

/** Role-weighted skill (truth). `as` scores him for another chair, e.g. a coordinator interviewing for head coach. */
export function coachOverall(l: League, s: Staffer, as: StaffRole = s.role): number {
  const w = S.weights[roleGroup(ST(l), as)];
  return s.tactics * w.tactics + s.develop * w.develop + s.lead * w.lead;
}

function repNoiseSd(s: Staffer): number {
  if (s.user) return 0; // the user built his own coach
  return clamp(S.repSd.max - S.repSd.perYear * s.exp, S.repSd.min, S.repSd.max);
}

/** Public read of a coach's overall: truth plus a stable misread that shrinks with his track record. */
export function reputation(l: League, s: Staffer, as: StaffRole = s.role): number {
  return clamp(coachOverall(l, s, as) + repNoiseSd(s) * hashNormal(l.seed, 'staff-rep', s.id), READ[0], READ[1]);
}

export function repSkill(l: League, s: Staffer, k: Skill): number {
  return clamp(s[k] + repNoiseSd(s) * hashNormal(l.seed, 'staff-rep', s.id, k), READ[0], READ[1]);
}

export function coachGrade(l: League, s: Staffer, as: StaffRole = s.role): string {
  return letterGrade(reputation(l, s, as));
}

/** A coach's public overall: his reputation, rounded. Never true skill (a thin track record can mislead). */
export function coachRating(l: League, s: Staffer, as: StaffRole = s.role): number {
  return Math.round(reputation(l, s, as));
}

function staffScore(l: League, teamId: TeamId): number {
  let sum = 0;
  const st = ST(l);
  for (const r of st.roles) {
    const s = staffOf(l, teamId, r);
    sum += st.chairWeights[r] * (s ? reputation(l, s) : S.vacantRating);
  }
  return sum;
}

/** Every team's staff, best first, with its rank (1 = best). */
export function staffRankings(l: League): { teamId: TeamId; rating: number; rank: number }[] {
  return l.teams
    .map((t) => ({ teamId: t.id, score: staffScore(l, t.id) }))
    .sort((a, b) => b.score - a.score || a.teamId - b.teamId)
    .map(({ teamId, score }, i) => ({ teamId, rating: Math.round(score), rank: i + 1 }));
}

/** 1 (known quantity) to 5 dots, like player confidence. */
export function repConfidence(s: Staffer): number {
  return clamp(Math.round(5 - (repNoiseSd(s) - S.repSd.min) / ((S.repSd.max - S.repSd.min) / 4)), 1, 5);
}

const capScale = (l: League) => l.cap / rulesOf(l).cap;

/** $K a coach asks per league year, from his reputation for that chair. */
export function askingSalary(l: League, s: Staffer, role: StaffRole = s.role): number {
  const legendary = coachArchetype(ST(l), s.arch)?.tier === 'legendary';
  const raw = ST(l).salary[role] * Math.exp((reputation(l, s, role) - S.pivot) / S.salary.perE) * (legendary ? S.salary.legendaryMult : 1) * capScale(l);
  return Math.max(S.salary.min, Math.round(raw / 10) * 10);
}

export function staffBudget(l: League): number {
  return Math.round(S.budget * capScale(l));
}

/** Salaries of the current staff (coaches and scouts) plus this league year's buyouts. */
export function staffPayroll(l: League, teamId: TeamId): number {
  let sum = (l.teams[teamId]?.staffDead ?? 0) + scoutPayroll(l, teamId);
  for (const s of Object.values(teamStaff(l, teamId))) sum += s.salary;
  return sum;
}

/** The systems a team runs: its coordinators', unless the head coach installs his own (the user in coach mode). */
export function teamSchemes(l: League, teamId: TeamId | null): Record<Side, Scheme | null> {
  const st = ST(l);
  const own = staffOf(l, teamId, st.head)?.schemes;
  const out = {} as Record<Side, Scheme | null>;
  for (const side of st.sides) out[side] = schemeById(st, own ? own[side] : staffOf(l, teamId, st.coordinator[side])?.scheme);
  return out;
}

export function schemeFor(l: League, teamId: TeamId | null, pos: Pos): Scheme | null {
  const side = ST(l).sideOf[pos];
  if (!side) return null;
  return teamSchemes(l, teamId)[side];
}

/** Truth fit of a player in a team's scheme (engine use; the UI reads fits through perceived archetypes). */
export function playerFit(l: League, p: Player, teamId: TeamId | null = p.teamId): Fit {
  return fitInScheme(sportOf(l), p, schemeFor(l, teamId, p.pos));
}

export function fitInScheme(sport: Sport, p: Player, scheme: Scheme | null): Fit {
  return scheme ? schemeFit(scheme, p.pos, archetypeOf(sport, p.ratings, p.pos).id) : 0;
}

const NO_EFFECTS: ArchEffects = {};
/** An archetype's flat effects (sport.staff.effects); none for a vacancy or an archetype without any. */
export function archEffects(l: League, s: Staffer | null): ArchEffects {
  return (s && ST(l).effects[s.arch]) || NO_EFFECTS;
}

function teaches(st: StaffSpec, s: Staffer, pos: Pos, side: Side | null): boolean {
  const t = coachArchetype(st, s.arch)?.teaches;
  if (!t) return true;
  return typeof t === 'string' ? t === side : t.includes(pos);
}

/** Development edge a player gets from his coaches (effect units, 0 = typical staff), before scheme fit. */
export function devEdge(l: League, p: Player, teamId: TeamId | null = p.teamId): number {
  if (!l.staff || teamId === null || p.status !== 'active') return 0;
  const D = S.dev;
  const st = ST(l);
  const side = st.sideOf[p.pos];
  const hc = staffOf(l, teamId, st.head);
  const coord = side ? staffOf(l, teamId, st.coordinator[side]) : null;
  const posRole = st.posCoach[p.pos];
  const pc = posRole ? staffOf(l, teamId, posRole) : null;
  const e = (s: Staffer | null) => (s ? skillEdge(s.develop) : D.vacant);
  // A position with no side (football: kickers and punters) answers only to the head coach.
  let edge = side ? D.head * e(hc) + D.coord * e(coord) + D.pos * e(pc) : D.head * e(hc);
  for (const s of [hc, coord]) if (s && teaches(st, s, p.pos, side)) edge += archEffects(l, s).dev ?? 0;
  return edge;
}

/** What progression needs from the staff (and the club's training center) for one player. */
export function devCoaching(l: League, p: Player): { edge: number; fit: Fit } {
  const active = p.status === 'active';
  return { edge: devEdge(l, p) + (active ? facilityDevEdge(l, p.teamId) : 0), fit: active ? playerFit(l, p) : 0 };
}

/** Career training multiplier (§13.2): better teachers and a scheme that suits him make each session count for more. */
export function trainingMult(l: League, p: Player): number {
  const { edge, fit } = devCoaching(l, p);
  return clamp(1 + S.dev.careerTrainK * edge + S.dev.careerFit * fit, 0.6, 1.6);
}

/** Morale target points from the head coach (leadership and style). */
export function hcMorale(l: League, teamId: TeamId): number {
  const hc = staffOf(l, teamId, ST(l).head);
  if (!hc) return S.morale.hcK * S.vacant;
  return S.morale.hcK * skillEdge(hc.lead) + (archEffects(l, hc).morale ?? 0);
}

/** A free agent's extra pull toward a team: scheme fit, the head coach's reputation and the player facilities. */
export function faAppeal(l: League, p: Player, teamId: TeamId): number {
  const fit = playerFit(l, p, teamId);
  const hc = staffOf(l, teamId, ST(l).head);
  const rep = hc ? skillEdge(reputation(l, hc)) : S.vacant;
  return (fit > 0 ? S.fa.fit : fit < 0 ? S.fa.misfit : 0) + S.fa.hcK * rep + facilityFaAppeal(l, teamId);
}

// ---------- hire / fire / extend ----------

const news = (l: League, text: string, icon: string) => addNews(l, text, 'transaction', icon);

export function staffName(s: Staffer) {
  return `${s.first} ${s.last}`.trim();
}

/** Budget room for hiring into `role` (the current holder's buyout replaces his salary this year). */
export function roomFor(l: League, teamId: TeamId, role: StaffRole): number {
  const cur = staffOf(l, teamId, role);
  const freed = cur ? cur.salary - buyoutOf(cur) : 0;
  return staffBudget(l) - staffPayroll(l, teamId) + freed;
}

function buyoutOf(s: Staffer): number {
  return Math.round(s.salary * Math.min(S.buyout, Math.max(0, s.yearsLeft)));
}

/** Let a coach go. His buyout counts against this league year's staff budget (not for an expired deal or a promotion elsewhere). */
export function applyFire(l: League, teamId: TeamId, role: StaffRole, opts: { quiet?: boolean; noBuyout?: boolean } = {}): Staffer | null {
  const s = staffOf(l, teamId, role);
  const t = l.teams[teamId]!;
  if (!s || s.user) return null;
  if (!opts.noBuyout) t.staffDead = (t.staffDead ?? 0) + buyoutOf(s);
  delete t.staff![role];
  s.teamId = null;
  s.yearsLeft = 0;
  s.since = l.season;
  if (teamId === l.userTeamId && !opts.quiet) news(l, `Fired ${roleName(l, role)} ${staffName(s)}.`, 'door');
  return s;
}

/** A chair as it reads in a sentence ("QB coach"). */
export const roleName = (l: League, r: StaffRole) => ST(l).noun[r];

/** Why a hire can't happen, or null. */
export function hireProblem(l: League, teamId: TeamId, s: Staffer, role: StaffRole = s.role): string | null {
  if (s.teamId !== null || s.retired) return `${staffName(s)} isn't available.`;
  if (staffOf(l, teamId, role)?.user) return "You're the head coach.";
  const st = ST(l);
  if (role !== s.role && !(role === st.head && roleGroup(st, s.role) === 'coord')) return `${staffName(s)} doesn't coach that job.`;
  const ask = askingSalary(l, s, role);
  if (ask > roomFor(l, teamId, role)) return `Hiring ${staffName(s)} ($${(ask / 1000).toFixed(2)}M) would put you over the staff budget.`;
  return null;
}

/** Hire a free-agent coach into `role`, replacing (and paying off) whoever holds it. `force` skips the budget (AI teams must field a staff). */
export function applyHire(l: League, teamId: TeamId, staffId: StaffId, role?: StaffRole, force = false): string | null {
  const s = l.staff?.[staffId];
  if (!s) return 'No such coach.';
  const r = role ?? s.role;
  const problem = force ? null : hireProblem(l, teamId, s, r);
  if (problem) return problem;
  const t = l.teams[teamId]!;
  if (staffOf(l, teamId, r)) applyFire(l, teamId, r, { quiet: true });
  s.salary = askingSalary(l, s, r);
  s.role = r;
  s.teamId = teamId;
  s.yearsLeft = S.hireYears[roleGroup(ST(l), r)];
  s.since = l.season;
  t.staff = { ...t.staff, [r]: s.id };
  if (teamId === l.userTeamId) news(l, `Hired ${staffName(s)} as ${roleName(l, r)} (${s.yearsLeft} yr, $${(s.salary / 1000).toFixed(2)}M/yr).`, 'handshake');
  return null;
}

/** Extend a coach at his current asking salary. */
export function extensionTerms(l: League, s: Staffer): { salary: number; years: number } {
  return { salary: Math.max(s.salary, askingSalary(l, s)), years: s.yearsLeft + S.extendYears };
}

export function applyExtend(l: League, teamId: TeamId, role: StaffRole): string | null {
  const s = staffOf(l, teamId, role);
  if (!s) return 'Nobody to extend.';
  if (s.user) return "You don't negotiate with yourself.";
  const terms = extensionTerms(l, s);
  if (staffPayroll(l, teamId) - s.salary + terms.salary > staffBudget(l)) return `Extending ${staffName(s)} would put you over the staff budget.`;
  s.salary = terms.salary;
  s.yearsLeft = terms.years;
  if (teamId === l.userTeamId) news(l, `Extended ${roleName(l, role)} ${staffName(s)} through ${l.season + s.yearsLeft - 1}.`, 'sign');
  return null;
}
