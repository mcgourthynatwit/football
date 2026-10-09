// Coaching staffs: lookups, reputation, the budget, what coaches do on the field and in development, and
// hire/fire/extend. Skills are hidden truth; everything the UI shows goes through reputation (public, noisy
// for coaches without a track record) or perceived player archetypes.
import { archetypeOf } from '../archetypes';
import { CONFIG } from '../config/balance';
import { registerCache } from '../core/cache';
import { clamp, hashNormal } from '../core/rng';
import { facilityDevEdge, facilityFaAppeal } from '../owner/hooks';
import { scoutPayroll } from '../scouts';
import { letterGrade } from '../ratings';
import { POSITIONS, STAFF_ROLES, type League, type Player, type Pos, type Staffer, type StaffRole } from '../types';
import { coachArchetype, POS_COACH, roleGroup, schemeById, schemeFit, sideOf, type Fit, type Scheme, type Side } from './defs';

const S = CONFIG.staff;

/** A skill's distance from a typical coach, in effect units. */
export const skillEdge = (skill: number) => (skill - S.pivot) / S.span;

export type Skill = 'tactics' | 'develop' | 'lead';
export const SKILLS: readonly Skill[] = ['tactics', 'develop', 'lead'];
export const SKILL_LABEL: Record<Skill, string> = { tactics: 'Game planning', develop: 'Development', lead: 'Leadership' };

export function staffOf(l: League, teamId: number | null, role: StaffRole): Staffer | null {
  if (teamId === null) return null;
  const id = l.teams[teamId]?.staff?.[role];
  return id === undefined ? null : (l.staff?.[id] ?? null);
}

export function teamStaff(l: League, teamId: number): Partial<Record<StaffRole, Staffer>> {
  const out: Partial<Record<StaffRole, Staffer>> = {};
  for (const r of STAFF_ROLES) {
    const s = staffOf(l, teamId, r);
    if (s) out[r] = s;
  }
  return out;
}

export function vacancies(l: League, teamId: number): StaffRole[] {
  return STAFF_ROLES.filter((r) => !staffOf(l, teamId, r));
}

/** Unemployed coaches, best reputation first. */
export function staffPool(l: League, role?: StaffRole): Staffer[] {
  return Object.values(l.staff ?? {})
    .filter((s) => s.teamId === null && !s.retired && (!role || s.role === role))
    .sort((a, b) => reputation(l, b) - reputation(l, a) || a.id - b.id);
}

/** Role-weighted skill (truth). `as` scores him for another chair, e.g. a coordinator interviewing for head coach. */
export function coachOverall(s: Staffer, as: StaffRole = s.role): number {
  const w = S.weights[roleGroup(as)];
  return s.tactics * w.tactics + s.develop * w.develop + s.lead * w.lead;
}

function repNoiseSd(s: Staffer): number {
  if (s.user) return 0; // the user built his own coach
  return clamp(S.repSd.max - S.repSd.perYear * s.exp, S.repSd.min, S.repSd.max);
}

/** Public read of a coach's overall: truth plus a stable misread that shrinks with his track record. */
export function reputation(l: League, s: Staffer, as: StaffRole = s.role): number {
  return clamp(coachOverall(s, as) + repNoiseSd(s) * hashNormal(l.seed, 'staff-rep', s.id), 1, 99);
}

export function repSkill(l: League, s: Staffer, k: Skill): number {
  return clamp(s[k] + repNoiseSd(s) * hashNormal(l.seed, 'staff-rep', s.id, k), 1, 99);
}

export function coachGrade(l: League, s: Staffer, as: StaffRole = s.role): string {
  return letterGrade(reputation(l, s, as));
}

/** A coach's public overall: his reputation, rounded. Never true skill (a thin track record can mislead). */
export function coachRating(l: League, s: Staffer, as: StaffRole = s.role): number {
  return Math.round(reputation(l, s, as));
}

/** Weights of each chair in a staff's overall (sums to 1). */
const STAFF_WEIGHTS: Record<StaffRole, number> = { hc: 0.3, oc: 0.2, dc: 0.2, qb: 0.06, skill: 0.06, ol: 0.06, dl: 0.06, db: 0.06 };
const VACANT_RATING = 40;

function staffScore(l: League, teamId: number): number {
  let sum = 0;
  for (const r of STAFF_ROLES) {
    const s = staffOf(l, teamId, r);
    sum += STAFF_WEIGHTS[r] * (s ? reputation(l, s) : VACANT_RATING);
  }
  return sum;
}

/** A whole staff's public overall: the chairs' reputations, weighted (an empty chair counts as a poor coach). */
export function staffRating(l: League, teamId: number): number {
  return Math.round(staffScore(l, teamId));
}

/** Every team's staff, best first, with its rank (1 = best). */
export function staffRankings(l: League): { teamId: number; rating: number; rank: number }[] {
  return l.teams
    .map((t) => ({ teamId: t.id, score: staffScore(l, t.id) }))
    .sort((a, b) => b.score - a.score || a.teamId - b.teamId)
    .map(({ teamId, score }, i) => ({ teamId, rating: Math.round(score), rank: i + 1 }));
}

/** 1 (known quantity) to 5 dots, like player confidence. */
export function repConfidence(s: Staffer): number {
  return clamp(Math.round(5 - (repNoiseSd(s) - S.repSd.min) / ((S.repSd.max - S.repSd.min) / 4)), 1, 5);
}

const capScale = (l: League) => l.cap / CONFIG.league.cap;

/** $K a coach asks per league year, from his reputation for that chair. */
export function askingSalary(l: League, s: Staffer, role: StaffRole = s.role): number {
  const legendary = coachArchetype(s.arch)?.tier === 'legendary';
  const raw = S.salary.base[role] * Math.exp((reputation(l, s, role) - S.pivot) / S.salary.perE) * (legendary ? S.salary.legendaryMult : 1) * capScale(l);
  return Math.max(S.salary.min, Math.round(raw / 10) * 10);
}

export function staffBudget(l: League): number {
  return Math.round(S.budget * capScale(l));
}

/** Salaries of the current staff (coaches and scouts) plus this league year's buyouts. */
export function staffPayroll(l: League, teamId: number): number {
  let sum = (l.teams[teamId]?.staffDead ?? 0) + scoutPayroll(l, teamId);
  for (const s of Object.values(teamStaff(l, teamId))) sum += s.salary;
  return sum;
}

/** The systems a team runs: its coordinators', unless the head coach installs his own (the user in coach mode). */
export function teamSchemes(l: League, teamId: number | null): { off: Scheme | null; def: Scheme | null } {
  const own = staffOf(l, teamId, 'hc')?.schemes;
  if (own) return { off: schemeById(own.off), def: schemeById(own.def) };
  return { off: schemeById(staffOf(l, teamId, 'oc')?.scheme), def: schemeById(staffOf(l, teamId, 'dc')?.scheme) };
}

export function schemeFor(l: League, teamId: number | null, pos: Pos): Scheme | null {
  const side = sideOf(pos);
  if (!side) return null;
  const s = teamSchemes(l, teamId);
  return side === 'off' ? s.off : s.def;
}

/** Truth fit of a player in a team's scheme (engine use; the UI reads fits through perceived archetypes). */
export function playerFit(l: League, p: Player, teamId: number | null = p.teamId): Fit {
  return fitInScheme(p, schemeFor(l, teamId, p.pos));
}

export function fitInScheme(p: Player, scheme: Scheme | null): Fit {
  return scheme ? schemeFit(scheme, p.pos, archetypeOf(p.ratings, p.pos).id) : 0;
}

type Effects = NonNullable<(typeof S.effects)[string]>;
const NO_EFFECTS: Effects = {};
export function archEffects(s: Staffer | null): Effects {
  return (s && S.effects[s.arch]) || NO_EFFECTS;
}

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
  const sum: SimCoaching = { pass: 0, run: 0, protect: 0, passD: 0, runD: 0, rush: 0, discipline: 0 };
  const fit: Partial<Record<Pos, number>> = {};
  const nFit: Partial<Record<Pos, number>> = {};
  for (const t of l.teams) {
    const c = rawCoaching(l, t.id);
    for (const k of Object.keys(sum) as (keyof SimCoaching)[]) sum[k] += c[k] / l.teams.length;
    const schemes = teamSchemes(l, t.id);
    for (const pos of POSITIONS) {
      const side = sideOf(pos);
      if (!side) continue;
      const scheme = side === 'off' ? schemes.off : schemes.def;
      for (const id of t.depth[pos].slice(0, CONFIG.starters[pos])) {
        const p = l.players[id];
        if (!p) continue;
        fit[pos] = (fit[pos] ?? 0) + rawFitBonus(fitInScheme(p, scheme));
        nFit[pos] = (nFit[pos] ?? 0) + 1;
      }
    }
  }
  for (const pos of POSITIONS) if (nFit[pos]) fit[pos] = fit[pos]! / nFit[pos]!;
  const norms: Norms = { coaching: sum, fit };
  normsCache.set(l, norms);
  return norms;
}

export function simCoaching(l: League, teamId: number): SimCoaching {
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

function rawCoaching(l: League, teamId: number, skill: SkillOf = trueSkill): SimCoaching {
  const G = S.game;
  const hc = staffOf(l, teamId, 'hc');
  const oc = staffOf(l, teamId, 'oc');
  const dc = staffOf(l, teamId, 'dc');
  const tHc = hc ? skillEdge(skill(hc, 'tactics')) : G.vacant;
  const off = G.coord * (oc ? skillEdge(skill(oc, 'tactics')) : G.vacant) + G.hc * tHc;
  const def = G.coord * (dc ? skillEdge(skill(dc, 'tactics')) : G.vacant) + G.hc * tHc;
  const h = archEffects(hc);
  const o = archEffects(oc);
  const d = archEffects(dc);
  const leadEdge = hc ? skillEdge(skill(hc, 'lead')) : G.vacant;
  return {
    pass: off * G.passK + (h.pass ?? 0) + (o.pass ?? 0),
    run: off * G.runK + (h.run ?? 0) + (o.run ?? 0),
    protect: off * G.pressureK + (h.protect ?? 0) + (o.protect ?? 0),
    passD: def * G.passK + (h.passD ?? 0) + (d.passD ?? 0),
    runD: def * G.runK + (h.runD ?? 0) + (d.runD ?? 0),
    rush: def * G.pressureK + (h.rush ?? 0) + (d.rush ?? 0),
    discipline: clamp(1 - G.disciplineK * (leadEdge + (h.discipline ?? 0) + (d.discipline ?? 0) * 0.5), 0.6, 1.4),
  };
}

/**
 * One number for a staff's game-day edge over the league's average staff (the sum of its logit edges), for the
 * point spread. `public` reads coaches by reputation, so the line the user sees never leaks true skill.
 */
export function coachingIndex(l: League, teamId: number, view: 'truth' | 'public'): number {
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

function teaches(s: Staffer, pos: Pos, side: Side | null): boolean {
  const t = coachArchetype(s.arch)?.teaches;
  if (!t) return true;
  return typeof t === 'string' ? t === side : t.includes(pos);
}

/** Development edge a player gets from his coaches (effect units, 0 = typical staff), before scheme fit. */
export function devEdge(l: League, p: Player, teamId: number | null = p.teamId): number {
  if (!l.staff || teamId === null || p.status !== 'active') return 0;
  const D = S.dev;
  const side = sideOf(p.pos);
  const hc = staffOf(l, teamId, 'hc');
  const coord = side ? staffOf(l, teamId, side === 'off' ? 'oc' : 'dc') : null;
  const posRole = POS_COACH[p.pos];
  const pc = posRole ? staffOf(l, teamId, posRole) : null;
  const e = (s: Staffer | null) => (s ? skillEdge(s.develop) : D.vacant);
  // Kickers and punters only have the head coach.
  let edge = side ? D.hc * e(hc) + D.coord * e(coord) + D.pos * e(pc) : D.hc * e(hc);
  for (const s of [hc, coord]) if (s && teaches(s, p.pos, side)) edge += archEffects(s).dev ?? 0;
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
export function hcMorale(l: League, teamId: number): number {
  const hc = staffOf(l, teamId, 'hc');
  if (!hc) return S.morale.hcK * S.game.vacant;
  return S.morale.hcK * skillEdge(hc.lead) + (archEffects(hc).morale ?? 0);
}

/** A free agent's extra pull toward a team: scheme fit, the head coach's reputation and the player facilities. */
export function faAppeal(l: League, p: Player, teamId: number): number {
  const fit = playerFit(l, p, teamId);
  const hc = staffOf(l, teamId, 'hc');
  const rep = hc ? skillEdge(reputation(l, hc)) : S.game.vacant;
  return (fit > 0 ? S.fa.fit : fit < 0 ? S.fa.misfit : 0) + S.fa.hcK * rep + facilityFaAppeal(l, teamId);
}

// ---------- hire / fire / extend ----------

function news(l: League, text: string, icon: string) {
  l.news.unshift({ season: l.season, week: l.week, text, kind: 'transaction', icon });
  if (l.news.length > 300) l.news.length = 300;
}

export function staffName(s: Staffer) {
  return `${s.first} ${s.last}`.trim();
}

/** Budget room for hiring into `role` (the current holder's buyout replaces his salary this year). */
export function roomFor(l: League, teamId: number, role: StaffRole): number {
  const cur = staffOf(l, teamId, role);
  const freed = cur ? cur.salary - buyoutOf(cur) : 0;
  return staffBudget(l) - staffPayroll(l, teamId) + freed;
}

function buyoutOf(s: Staffer): number {
  return Math.round(s.salary * Math.min(S.buyout, Math.max(0, s.yearsLeft)));
}

/** Let a coach go. His buyout counts against this league year's staff budget (not for an expired deal or a promotion elsewhere). */
export function applyFire(l: League, teamId: number, role: StaffRole, opts: { quiet?: boolean; noBuyout?: boolean } = {}): Staffer | null {
  const s = staffOf(l, teamId, role);
  const t = l.teams[teamId]!;
  if (!s || s.user) return null;
  if (!opts.noBuyout) t.staffDead = (t.staffDead ?? 0) + buyoutOf(s);
  delete t.staff![role];
  s.teamId = null;
  s.yearsLeft = 0;
  s.since = l.season;
  if (teamId === l.userTeamId && !opts.quiet) news(l, `Fired ${ROLE(role)} ${staffName(s)}.`, 'door');
  return s;
}

const ROLE = (r: StaffRole) =>
  ({
    hc: 'head coach',
    oc: 'offensive coordinator',
    dc: 'defensive coordinator',
    qb: 'QB coach',
    skill: 'skill positions coach',
    ol: 'O-line coach',
    dl: 'front seven coach',
    db: 'secondary coach',
  })[r];
export const roleName = ROLE;

/** Why a hire can't happen, or null. */
export function hireProblem(l: League, teamId: number, s: Staffer, role: StaffRole = s.role): string | null {
  if (s.teamId !== null || s.retired) return `${staffName(s)} isn't available.`;
  if (staffOf(l, teamId, role)?.user) return "You're the head coach.";
  if (role !== s.role && !(role === 'hc' && roleGroup(s.role) === 'coord')) return `${staffName(s)} doesn't coach that job.`;
  const ask = askingSalary(l, s, role);
  if (ask > roomFor(l, teamId, role)) return `Hiring ${staffName(s)} ($${(ask / 1000).toFixed(2)}M) would put you over the staff budget.`;
  return null;
}

/** Hire a free-agent coach into `role`, replacing (and paying off) whoever holds it. `force` skips the budget (AI teams must field a staff). */
export function applyHire(l: League, teamId: number, staffId: number, role?: StaffRole, force = false): string | null {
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
  s.yearsLeft = S.hireYears[roleGroup(r)];
  s.since = l.season;
  t.staff = { ...t.staff, [r]: s.id };
  if (teamId === l.userTeamId) news(l, `Hired ${staffName(s)} as ${ROLE(r)} (${s.yearsLeft} yr, $${(s.salary / 1000).toFixed(2)}M/yr).`, 'handshake');
  return null;
}

/** Extend a coach at his current asking salary. */
export function extensionTerms(l: League, s: Staffer): { salary: number; years: number } {
  return { salary: Math.max(s.salary, askingSalary(l, s)), years: s.yearsLeft + S.extendYears };
}

export function applyExtend(l: League, teamId: number, role: StaffRole): string | null {
  const s = staffOf(l, teamId, role);
  if (!s) return 'Nobody to extend.';
  if (s.user) return "You don't negotiate with yourself.";
  const terms = extensionTerms(l, s);
  if (staffPayroll(l, teamId) - s.salary + terms.salary > staffBudget(l)) return `Extending ${staffName(s)} would put you over the staff budget.`;
  s.salary = terms.salary;
  s.yearsLeft = terms.years;
  if (teamId === l.userTeamId) news(l, `Extended ${ROLE(role)} ${staffName(s)} through ${l.season + s.yearsLeft - 1}.`, 'sign');
  return null;
}
