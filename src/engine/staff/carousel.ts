// Coaching staff generation and the yearly coaching carousel: records, aging and growth, retirements,
// AI firings, expiring deals, head-coach poaching, AI hiring and a replenished pool of free-agent coaches.
import { careerLog } from '../career/state';
import { CONFIG } from '../config/balance';
import { clamp, Rng } from '../core/rng';
import { randomName } from '../gen/names';
import { NO_USER, type League, type Staffer, type StaffRole, type Team } from '../types';
import { ASSISTANT_ARCH, coachArchetype, coordinators, roleGroup, schemeById, schemesFor, sideOfRole, type CoachTier, type StaffSpec } from './model';
import {
  applyFire,
  applyHire,
  askingSalary,
  coachOverall,
  fitInScheme,
  playerFit,
  reputation,
  roleName,
  roomFor,
  staffBudget,
  staffName,
  staffOf,
  staffPayroll,
  staffPool,
  vacancies,
} from './staff';
import { userCoachSalary } from './user-coach';
import { addNews } from '../news';
import { sportOf } from '../sport';
import { controlledPlayerId } from '../modes/mode';
import { asStaffId, type TeamId } from '../ids';

const S = CONFIG.staff;
const C = S.carousel;
const ST = (l: League): StaffSpec => sportOf(l).staff;

const news = (l: League, text: string, icon: string, kind: League['news'][number]['kind'] = 'transaction') => addNews(l, text, kind, icon);

export function createStaffer(l: League, rng: Rng, role: StaffRole, opts: { teamId: TeamId | null; tier?: CoachTier; young?: boolean }): Staffer {
  const st = ST(l);
  const group = roleGroup(st, role);
  const { first, last } = randomName(rng);
  let arch = ASSISTANT_ARCH;
  let sk: { mean: number; sd: number } = S.skill.assistant;
  let tilt: { tactics?: number; develop?: number; lead?: number } = {};
  if (group !== 'assistant') {
    const W = S.tierWeights;
    const tier = opts.tier ?? rng.weighted<CoachTier>(['legendary', 'elite', 'pro'], [W.legendary, W.elite, W.pro]);
    const options = st.archetypes.filter((a) => a.tier === tier && a.roles.includes(role));
    const a = options.length ? rng.pick(options) : coachArchetype(st, st.fallbackArchetype)!;
    arch = a.id;
    tilt = a.tilt;
    sk = S.skill[a.tier];
  }
  const skill = (k: 'tactics' | 'develop' | 'lead') => clamp(Math.round(rng.normal(sk.mean, sk.sd) + (tilt[k] ?? 0) * S.archTilt), S.skill.min, S.skill.max);
  const [lo, hi] = S.ages[group];
  const age = opts.young ? rng.int(lo, Math.round((lo + hi) / 2)) : rng.int(lo, hi);
  const s: Staffer = {
    id: asStaffId(l.nextStaffId!++),
    first,
    last,
    role,
    age,
    arch,
    tactics: skill('tactics'),
    develop: skill('develop'),
    lead: skill('lead'),
    teamId: opts.teamId,
    salary: 0,
    yearsLeft: 0,
    exp: opts.young ? rng.int(0, C.startExp.youngMax) : clamp(age - lo - rng.int(0, C.startExp.offsetMax), 0, C.startExp.max),
    since: l.season,
    record: [],
  };
  const side = sideOfRole(st, role);
  if (side) s.scheme = rng.pick(schemesFor(st, side)).id;
  st.onCreate?.(s, rng);
  if (opts.teamId !== null) {
    s.yearsLeft = rng.int(1, S.hireYears[group] + 1);
    s.since = l.season - rng.int(0, Math.min(s.exp, C.startExp.tenureMax));
  }
  s.salary = askingSalary(l, s);
  return s;
}

/** Staff every team and seed the pool of free-agent coaches. Deterministic from the league seed. */
export function generateStaff(l: League) {
  const rng = new Rng(l.seed).fork('staff-gen');
  l.staff = {};
  l.nextStaffId = l.nextStaffId ?? 1;
  const st = ST(l);
  for (const t of l.teams) {
    t.staff = {};
    for (const role of st.roles) {
      const s = createStaffer(l, rng.fork(t.id, role), role, { teamId: t.id });
      l.staff[s.id] = s;
      t.staff[role] = s.id;
    }
    // Starting staffs fit inside the budget: trim salaries (not skills) if the draw ran long.
    const pay = staffPayroll(l, t.id);
    const cap = staffBudget(l) * C.startBudgetFill;
    if (pay > cap) for (const r of st.roles) staffOf(l, t.id, r)!.salary = Math.round((staffOf(l, t.id, r)!.salary * cap) / pay / 10) * 10;
  }
  for (const role of st.roles) {
    for (let i = 0; i < st.poolTarget[role]; i++) {
      const s = createStaffer(l, rng.fork('pool', role, i), role, {
        teamId: null,
        tier: roleGroup(st, role) === 'assistant' ? undefined : poolTier(rng.fork('pool-tier', role, i)),
      });
      l.staff[s.id] = s;
    }
  }
}

// The pool is mostly journeymen; the best coaches are employed.
function poolTier(rng: Rng): CoachTier {
  return rng.chance(S.tierWeights.elite * 0.6) ? 'elite' : 'pro';
}

/** Older saves have no coaches: staff them the same way a new league would. */
export function ensureStaff(l: League): boolean {
  if (l.staff && l.teams.every((t) => t.staff)) return false;
  generateStaff(l);
  return true;
}

/** Season-end: write each coach's line (team record by role). Called once the final standings are in. */
export function recordStaffSeason(l: League) {
  if (!l.staff) return;
  for (const t of l.teams) {
    const h = t.history.find((x) => x.season === l.season);
    if (!h) continue;
    for (const role of ST(l).roles) {
      const s = staffOf(l, t.id, role);
      if (!s) continue;
      s.record.unshift({ season: l.season, teamId: t.id, role, w: h.w, l: h.l, t: h.t });
      if (s.record.length > C.history) s.record.length = C.history;
    }
  }
}

function lastWinPct(t: Team, season: number): number | null {
  const h = t.history.find((x) => x.season === season);
  if (!h) return null;
  const g = h.w + h.l + h.t;
  return g ? (h.w + h.t / 2) / g : null;
}

/** Seasons in a row this coach has held his job with his team. */
function tenure(s: Staffer, season: number): number {
  return season - s.since + 1;
}

/**
 * The offseason carousel (seasonEnd → re-sign, before the season number rolls). `l.season` is the season
 * just played. Order: age and grow, retire, AI firings, expiring deals, head-coach hires (with poaching),
 * coordinator and assistant hires, then top the pool back up.
 */
export function advanceStaffYear(l: League) {
  if (!l.staff) return;
  const rng = new Rng(l.seed).fork('staff-year', l.season);
  const season = l.season;
  const user = l.userTeamId;
  const before = controlledStaffKey(l);
  const st = ST(l);
  for (const t of l.teams) t.staffDead = 0;

  // Aging, growth, experience, contracts, retirement.
  for (const s of Object.values(l.staff).sort((a, b) => a.id - b.id)) {
    if (s.retired) continue;
    if (s.user) {
      s.age++;
      s.exp++;
      s.salary = userCoachSalary(l);
      continue;
    }
    const r = rng.fork('age', s.id);
    s.age++;
    if (s.teamId !== null) s.exp++;
    const G = C.growth;
    const drift = s.age < G.youngAge ? G.young : s.age > G.oldAge ? G.old : 0;
    for (const k of ['tactics', 'develop', 'lead'] as const) s[k] = clamp(Math.round(s[k] + drift + r.normal(0, G.sd)), S.skill.min, S.skill.max);
    maybeSavant(l, s, r);
    if (s.teamId !== null) s.yearsLeft--;
    const idle = s.teamId === null ? season - s.since : 0;
    const retireP = s.age >= C.retireAge ? (s.age - C.retireAge + 1) * C.retirePerYear : 0;
    if (idle >= C.poolMaxIdle || r.chance(retireP)) retireCoach(l, s);
  }

  // AI firings after a bad year.
  for (const t of l.teams) {
    if (t.id === user) continue;
    const r = rng.fork('fire', t.id);
    const wp = lastWinPct(t, season);
    if (wp === null) continue;
    const hc = staffOf(l, t.id, st.head);
    const rule = hc ? C.fireHc.find(([below, minYears]) => wp < below && tenure(hc, season) >= minYears) : undefined;
    if (hc && rule && r.chance(rule[2])) {
      applyFire(l, t.id, st.head);
      news(l, `The ${t.name} fire ${st.noun[st.head]} ${staffName(hc)} after a ${recordOf(t, season)} season.`, 'fired', 'league');
      for (const role of coordinators(st)) if (staffOf(l, t.id, role) && r.chance(C.fireCoordWithHc)) applyFire(l, t.id, role);
    } else if (wp < C.fireCoordWin) {
      const role = r.pick(coordinators(st));
      if (staffOf(l, t.id, role) && r.chance(C.fireCoord)) applyFire(l, t.id, role);
    }
  }

  // Expiring deals: AI keeps the good ones; the user's walk unless extended beforehand.
  for (const s of Object.values(l.staff).sort((a, b) => a.id - b.id)) {
    if (s.teamId === null || s.yearsLeft > 0 || s.user) continue;
    const t = l.teams[s.teamId]!;
    if (t.id !== user && coachOverall(l, s) >= C.resignMinOvr && askingSalary(l, s) <= roomFor(l, t.id, s.role)) {
      s.salary = askingSalary(l, s);
      s.yearsLeft = S.hireYears[roleGroup(st, s.role)];
      continue;
    }
    if (t.id === user) news(l, `${st.label[s.role]} ${staffName(s)}'s contract expired. He's a free agent.`, 'door');
    applyFire(l, t.id, s.role, { quiet: true, noBuyout: true });
  }

  topUpPool(l, rng.fork('pool'));
  fillAiVacancies(l, rng.fork('hire'));
  topUpPool(l, rng.fork('pool-after'));
  if (controlledPlayerId(l) !== null) logControlledStaffChanges(l, before);
}

function recordOf(t: Team, season: number): string {
  const h = t.history.find((x) => x.season === season);
  return h ? `${h.w}-${h.l}${h.t ? `-${h.t}` : ''}` : '';
}

function maybeSavant(l: League, s: Staffer, r: Rng) {
  const st = ST(l);
  const a = coachArchetype(st, s.arch);
  if (!a || a.tier === 'legendary' || s.tactics < C.savantMin || !r.chance(C.savantChance)) return;
  const side = sideOfRole(st, s.role) ?? (r.chance(0.5) ? st.sides[0]! : st.sides[1]!);
  s.arch = st.savant[side];
  const where = s.teamId !== null ? ` of the ${l.teams[s.teamId]!.name}` : '';
  news(l, `${st.label[s.role]} ${staffName(s)}${where} is now regarded as a ${coachArchetype(st, s.arch)!.name}.`, 'star', 'league');
}

function retireCoach(l: League, s: Staffer) {
  if (s.teamId !== null) {
    const t = l.teams[s.teamId]!;
    if (t.id === l.userTeamId) news(l, `${ST(l).label[s.role]} ${staffName(s)} retires from coaching.`, 'retire');
    delete t.staff![s.role];
  }
  s.teamId = null;
  s.retired = true;
  delete l.staff![s.id];
}

function topUpPool(l: League, rng: Rng) {
  const st = ST(l);
  for (const role of st.roles) {
    const have = staffPool(l, role).length;
    for (let i = have; i < st.poolTarget[role]; i++) addPoolCoach(l, rng.fork(role, i), role);
  }
}

function addPoolCoach(l: League, rng: Rng, role: StaffRole): Staffer {
  const s = createStaffer(l, rng, role, { teamId: null, young: true, tier: roleGroup(ST(l), role) === 'assistant' ? undefined : poolTier(rng.fork('tier')) });
  s.since = l.season;
  l.staff![s.id] = s;
  return s;
}

/** AI teams fill empty chairs: head coaches first (worst teams pick first), then coordinators, then assistants. */
function fillAiVacancies(l: League, rng: Rng) {
  const order = [...l.teams].sort((a, b) => (lastWinPct(a, l.season) ?? 0.5) - (lastWinPct(b, l.season) ?? 0.5) || a.id - b.id);
  const ai = order.filter((t) => t.id !== l.userTeamId);
  const st = ST(l);
  for (const t of ai) if (!staffOf(l, t.id, st.head)) hireHeadCoach(l, t);
  for (const role of st.roles) {
    if (role === st.head) continue;
    for (const t of ai) if (!staffOf(l, t.id, role)) hireBestFit(l, t, role, rng.fork(t.id, role));
  }
}

/** A head-coach search: free agents plus coordinators from winning teams (including the user's). */
function hireHeadCoach(l: League, t: Team) {
  const st = ST(l);
  const head = st.head;
  const cands: Staffer[] = [...staffPool(l, head), ...coordinators(st).flatMap((r) => staffPool(l, r))];
  for (const o of l.teams) {
    if (o.id === t.id) continue;
    const wp = lastWinPct(o, l.season) ?? 0;
    for (const role of coordinators(st)) {
      const s = staffOf(l, o.id, role);
      if (s && wp >= C.poachWin && reputation(l, s, head) >= C.poachMinOvr) cands.push(s);
    }
  }
  const room = roomFor(l, t.id, head);
  const ranked = cands.map((s) => ({ s, score: reputation(l, s, head) + (s.teamId !== null ? C.hcIncumbent : 0) })).sort((a, b) => b.score - a.score || a.s.id - b.s.id);
  const pick = ranked.find(({ s }) => askingSalary(l, s, head) <= room)?.s ?? cheapest(l, cands, head);
  if (!pick) return;
  const from = pick.teamId;
  if (from !== null) {
    const role = pick.role;
    applyFire(l, from, role, { quiet: true, noBuyout: true });
    if (from === l.userTeamId) news(l, `Your ${roleName(l, role)} ${staffName(pick)} has left to become ${st.noun[head]} of the ${t.city} ${t.name}.`, 'door');
  }
  applyHire(l, t.id, pick.id, head, true);
  news(l, `The ${t.city} ${t.name} hire ${staffName(pick)} as ${st.noun[head]}.`, 'handshake', 'league');
}

function cheapest(l: League, cands: Staffer[], role: StaffRole): Staffer | undefined {
  return [...cands].filter((s) => s.teamId === null).sort((a, b) => askingSalary(l, a, role) - askingSalary(l, b, role) || a.id - b.id)[0];
}

/** Coordinators and assistants: the best affordable free agent, leaning toward a scheme the roster already fits. */
function hireBestFit(l: League, t: Team, role: StaffRole, rng: Rng) {
  let cands = staffPool(l, role);
  if (!cands.length) cands = [addPoolCoach(l, rng, role)];
  const room = roomFor(l, t.id, role);
  // A head coach who installs his own systems makes a coordinator's scheme moot.
  const st = ST(l);
  const ownSystems = !!staffOf(l, t.id, st.head)?.schemes;
  const score = (s: Staffer) => reputation(l, s) + (roleGroup(st, role) === 'coord' && !ownSystems ? schemeRosterFit(l, t, s.scheme) * C.coordFitK : 0);
  const ranked = cands.map((s) => ({ s, v: score(s) })).sort((a, b) => b.v - a.v || a.s.id - b.s.id);
  const pick = ranked.find(({ s }) => askingSalary(l, s) <= room)?.s ?? cheapest(l, cands, role);
  if (pick) applyHire(l, t.id, pick.id, role, true);
}

/** Share of a team's starters on that side who'd fit a scheme, minus those who wouldn't (-1..1). */
export function schemeRosterFit(l: League, t: Team, schemeId: string | undefined): number {
  const sp = sportOf(l);
  const scheme = schemeById(sp.staff, schemeId);
  if (!scheme) return 0;
  let sum = 0;
  let n = 0;
  for (const pos of sp.positions) {
    if (sp.staff.sideOf[pos] !== scheme.side) continue;
    for (const id of t.depth[pos].slice(0, sp.starters[pos])) {
      const p = l.players[id];
      if (!p) continue;
      sum += fitInScheme(sp, p, scheme);
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Before the season opens, any chair the user left empty gets the staff's pick (the best affordable free agent). */
export function fillUserVacancies(l: League) {
  if (l.userTeamId === NO_USER || !l.staff) return;
  const t = l.teams[l.userTeamId];
  if (!t) return;
  for (const role of vacancies(l, t.id)) {
    const before = staffOf(l, t.id, role);
    hireBestFit(l, t, role, new Rng(l.seed).fork('staff-user-fill', l.season, role));
    const s = staffOf(l, t.id, role);
    if (s && s !== before) news(l, `With the chair still empty at ${sportOf(l).vocab.opener}, the front office named ${staffName(s)} ${roleName(l, role)}.`, 'handshake');
  }
}

// ---------- the player the user controls (career, §13): tell him when his coaches change ----------

function controlledStaffKey(l: League): string {
  const id = controlledPlayerId(l);
  const p = id === null ? undefined : l.players[id];
  if (!p || p.teamId === null) return '';
  const st = ST(l);
  const side = st.sideOf[p.pos];
  const pr = st.posCoach[p.pos];
  return [staffOf(l, p.teamId, st.head)?.id, side ? staffOf(l, p.teamId, st.coordinator[side])?.id : '', pr ? staffOf(l, p.teamId, pr)?.id : ''].join('|');
}

function logControlledStaffChanges(l: League, before: string) {
  const p = l.players[controlledPlayerId(l)!];
  if (!p || p.teamId === null || controlledStaffKey(l) === before) return;
  const [hcB, coB, pcB] = before.split('|');
  const st = ST(l);
  const coRole = st.coordinator[st.sideOf[p.pos] ?? st.sides[0]!];
  const hc = staffOf(l, p.teamId, st.head);
  const co = staffOf(l, p.teamId, coRole);
  const pr = st.posCoach[p.pos];
  const pc = pr ? staffOf(l, p.teamId, pr) : null;
  if (hc && String(hc.id) !== hcB) careerLog(l, `New ${st.noun[st.head]}: ${staffName(hc)}.`, 'handshake');
  if (co && String(co.id) !== coB) {
    const scheme = schemeById(st, co.scheme);
    const fit = playerFit(l, p);
    const how = fit > 0 ? 'Your game fits it well.' : fit < 0 ? "It isn't built for a player like you." : 'You should be fine in it.';
    careerLog(
      l,
      `New ${roleName(l, coRole)} ${staffName(co)} is installing the ${scheme?.name ?? 'new'} scheme. ${how}`,
      'clipboard',
      fit > 0 ? 'good' : fit < 0 ? 'bad' : undefined,
    );
  }
  if (pc && String(pc.id) !== pcB) careerLog(l, `New ${roleName(l, pr!)}: ${staffName(pc)}.`, 'handshake');
}
