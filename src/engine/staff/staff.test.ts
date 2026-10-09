import { describe, expect, it } from 'vitest';
import { archetypeOf } from '../archetypes';
import { CONFIG } from '../config/balance';
import { Rng } from '../core/rng';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { moodReport } from '../morale';
import { progressPlayer } from '../offseason/progression';
import { posOverall } from '../ratings';
import { buildSimTeam } from '../../sports/football/match/build';
import { GameSim } from '../../sports/football/match/game';
import { NO_USER, type League, type Player } from '../types';
import { STAFF_ROLES } from '../../sports/football/keys';
import { advanceStaffYear, ensureStaff, generateStaff } from './carousel';
import { COACH_ARCHETYPES, DEF_SCHEMES, OFF_SCHEMES } from '../../sports/football/staff-defs';
import {
  applyFire,
  applyHire,
  askingSalary,
  coachRating,
  devEdge,
  hireProblem,
  playerFit,
  reputation,
  staffBudget,
  staffOf,
  staffPayroll,
  staffPool,
  staffRankings,
} from './staff';
import { football } from '../../sports/football';
import { simCoaching } from '../../sports/football/match/coaching';
import { schemeFit } from './model';
import { asTeamId } from '../ids';
import type { TeamId } from '../ids';

const fresh = (seed: string) => testLeague(seed, 'T', { priorSeason: false });

function margin(l: League, team: TeamId, opp: TeamId, games: number, seed: string): number {
  let sum = 0;
  for (let g = 0; g < games; g++) {
    const r = new Rng(seed).fork(g);
    const home = g % 2 === 0;
    const A = buildSimTeam(l, l.teams[team]!, r.fork('a'), { isUser: false, playoff: false });
    const B = buildSimTeam(l, l.teams[opp]!, r.fork('b'), { isUser: false, playoff: false });
    const sim = new GameSim({ home: home ? A : B, away: home ? B : A, rng: r.fork('sim'), weather: 'clear' });
    while (sim.step()) {}
    sum += home ? sim.score[0] - sim.score[1] : sim.score[1] - sim.score[0];
  }
  return sum / games;
}

function setStaffSkill(l: League, team: TeamId, v: number) {
  for (const role of STAFF_ROLES) {
    const s = staffOf(l, team, role)!;
    s.tactics = v;
    s.develop = v;
    s.lead = v;
    if (role === 'hc' || role === 'oc' || role === 'dc') s.arch = 'journeyman';
  }
}

describe('coaching staff generation', () => {
  it('staffs every team, seeds the pool and fits the budget, deterministically', () => {
    const a = fresh('staff-gen');
    const b = fresh('staff-gen');
    expect(JSON.stringify(a.staff)).toEqual(JSON.stringify(b.staff));
    for (const t of a.teams) {
      for (const role of STAFF_ROLES) expect(staffOf(a, t.id, role)?.teamId).toBe(t.id);
      expect(staffPayroll(a, t.id)).toBeLessThanOrEqual(staffBudget(a));
      expect(staffOf(a, t.id, 'oc')!.scheme && OFF_SCHEMES.some((s) => s.id === staffOf(a, t.id, 'oc')!.scheme)).toBe(true);
      expect(DEF_SCHEMES.some((s) => s.id === staffOf(a, t.id, 'dc')!.scheme)).toBe(true);
    }
    for (const role of STAFF_ROLES) expect(staffPool(a, role).length).toBe(football.staff.poolTarget[role]);
  });

  it('keeps legendary coaches rare', () => {
    let top = 0;
    let legendary = 0;
    for (const seed of ['r1', 'r2', 'r3', 'r4']) {
      const l = fresh(seed);
      for (const t of l.teams)
        for (const role of ['hc', 'oc', 'dc'] as const) {
          top++;
          if (COACH_ARCHETYPES.find((a) => a.id === staffOf(l, t.id, role)!.arch)?.tier === 'legendary') legendary++;
        }
    }
    expect(legendary / top).toBeGreaterThan(0.005);
    expect(legendary / top).toBeLessThan(0.08);
  });

  it('backfills older saves the same way a new league is staffed', () => {
    const l = fresh('staff-backfill');
    const want = JSON.stringify(l.staff);
    delete l.staff;
    l.nextStaffId = 1;
    for (const t of l.teams) delete t.staff;
    expect(ensureStaff(l)).toBe(true);
    expect(JSON.stringify(l.staff)).toEqual(want);
    expect(ensureStaff(l)).toBe(false);
  });

  it('every scheme has fits, and every fit names a real player archetype', () => {
    const ids = new Set<string>();
    const l = fresh('staff-arch');
    for (const p of Object.values(l.players)) ids.add(`${p.pos}:${archetypeOf(football, p.ratings, p.pos).id}`);
    for (const s of [...OFF_SCHEMES, ...DEF_SCHEMES]) {
      expect(Object.keys(s.fits).length).toBeGreaterThan(0);
      for (const [pos, list] of Object.entries({ ...s.fits })) for (const a of list ?? []) expect(ids.has(`${pos}:${a}`), `${s.id} ${pos}:${a}`).toBe(true);
      for (const [pos, list] of Object.entries({ ...s.misfits })) for (const a of list ?? []) expect(ids.has(`${pos}:${a}`), `${s.id} ${pos}:${a}`).toBe(true);
    }
    expect(schemeFit(null, 'QB', 'gunslinger')).toBe(0);
  });
});

describe('ratings and rankings', () => {
  it('rates coaches by reputation and ranks every staff once, best first', () => {
    const l = fresh('staff-rank');
    const hc = staffOf(l, asTeamId(0), 'hc')!;
    expect(coachRating(l, hc)).toBe(Math.round(reputation(l, hc)));
    const ranks = staffRankings(l);
    expect(ranks.map((r) => r.rank)).toEqual(l.teams.map((_, i) => i + 1));
    expect(new Set(ranks.map((r) => r.teamId)).size).toBe(l.teams.length);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i]!.rating).toBeLessThanOrEqual(ranks[i - 1]!.rating);
    // Emptying a chair drops the staff down the list.
    const before = ranks.find((r) => r.teamId === ranks[0]!.teamId)!.rank;
    applyFire(l, ranks[0]!.teamId, 'hc');
    applyFire(l, ranks[0]!.teamId, 'oc');
    expect(staffRankings(l).find((r) => r.teamId === ranks[0]!.teamId)!.rank).toBeGreaterThan(before);
  });
});

describe('hiring and firing', () => {
  it('fires with a buyout, refuses hires over budget, and replaces a coach', () => {
    const l = fresh('staff-hire');
    setUserTeam(l, asTeamId(3));
    const oc = staffOf(l, asTeamId(3), 'oc')!;
    const before = staffPayroll(l, asTeamId(3));
    applyFire(l, asTeamId(3), 'oc');
    expect(staffOf(l, asTeamId(3), 'oc')).toBeNull();
    expect(oc.teamId).toBeNull();
    expect(l.teams[3]!.staffDead).toBe(Math.round(oc.salary * Math.min(CONFIG.staff.buyout, 1)));
    expect(staffPayroll(l, asTeamId(3))).toBe(before - oc.salary + l.teams[3]!.staffDead!);

    const cand = staffPool(l, 'oc')[0]!;
    l.teams[3]!.staffDead = staffBudget(l); // no room at all
    expect(hireProblem(l, asTeamId(3), cand)).toMatch(/budget/);
    expect(applyHire(l, asTeamId(3), cand.id)).toMatch(/budget/);
    l.teams[3]!.staffDead = 0;
    expect(applyHire(l, asTeamId(3), cand.id)).toBeNull();
    expect(staffOf(l, asTeamId(3), 'oc')).toBe(cand);
    expect(cand.salary).toBe(askingSalary(l, cand));

    // An offensive coordinator can't take the defensive chair.
    const oc2 = staffPool(l, 'oc')[0]!;
    expect(hireProblem(l, asTeamId(3), oc2, 'dc')).toMatch(/doesn't coach/);
  });
});

describe('coaching on the field', () => {
  it('a better staff wins by more with the same rosters', () => {
    const l = fresh('staff-sim');
    setStaffSkill(l, asTeamId(0), 45);
    const poor = margin(l, asTeamId(0), asTeamId(1), 700, 'm');
    setStaffSkill(l, asTeamId(0), 88);
    const good = margin(l, asTeamId(0), asTeamId(1), 700, 'm');
    expect(good - poor).toBeGreaterThan(1.5);
    // ...but coaching doesn't beat talent: a much better roster still matters more than the staff gap.
    expect(good - poor).toBeLessThan(8);
  });

  it('savant archetypes add edges on their side of the ball; discipline follows the head coach', () => {
    const l = fresh('staff-fx');
    setStaffSkill(l, asTeamId(0), 70);
    const base = simCoaching(l, asTeamId(0));
    staffOf(l, asTeamId(0), 'oc')!.arch = 'off-savant';
    staffOf(l, asTeamId(0), 'dc')!.arch = 'def-savant';
    staffOf(l, asTeamId(0), 'hc')!.arch = 'disciplinarian';
    const fx = simCoaching(l, asTeamId(0));
    expect(fx.pass).toBeGreaterThan(base.pass);
    expect(fx.run).toBeGreaterThan(base.run);
    expect(fx.passD).toBeGreaterThan(base.passD);
    expect(fx.rush).toBeGreaterThan(base.rush);
    expect(fx.discipline).toBeLessThan(base.discipline);
  });
});

describe('coaching and development', () => {
  const youngsters = (l: League) => Object.values(l.players).filter((p) => p.status === 'active' && p.age <= 23 && p.pos !== 'K' && p.pos !== 'P');

  it('better teachers develop young players faster', () => {
    const l = fresh('staff-dev');
    const grow = (edge: number, fit: -1 | 0 | 1 = 0) => {
      let sum = 0;
      for (const p of youngsters(l)) {
        const c = structuredClone(p) as Player;
        sum += progressPlayer(football, c, new Rng('dev').fork(p.id), 10, { edge, fit });
      }
      return sum / youngsters(l).length;
    };
    expect(grow(1)).toBeGreaterThan(grow(0) + 0.3);
    expect(grow(0)).toBeGreaterThan(grow(-1) + 0.3);
    expect(grow(0, 1)).toBeGreaterThan(grow(0, -1));
  });

  it('development edge follows the position coach and the archetype that teaches that position', () => {
    const l = fresh('staff-dev2');
    setStaffSkill(l, asTeamId(0), 70);
    const qb = l.players[l.teams[0]!.depth.QB[0]!]!;
    const wr = l.players[l.teams[0]!.depth.WR[0]!]!;
    const e0 = devEdge(l, qb);
    staffOf(l, asTeamId(0), 'qb')!.develop = 95;
    expect(devEdge(l, qb)).toBeGreaterThan(e0);
    const w0 = devEdge(l, wr);
    staffOf(l, asTeamId(0), 'oc')!.arch = 'qb-whisperer';
    expect(devEdge(l, wr)).toBeCloseTo(w0); // QB Whisperer only teaches quarterbacks
    expect(devEdge(l, qb)).toBeGreaterThan(e0 + 0.5);
  });

  it('a miscast starter says so', () => {
    const l = fresh('staff-mood');
    setUserTeam(l, asTeamId(0));
    const oc = staffOf(l, asTeamId(0), 'oc')!;
    const qb = l.players[l.teams[0]!.depth.QB[0]!]!;
    const arch = archetypeOf(football, qb.ratings, 'QB').id;
    const scheme = OFF_SCHEMES.find((s) => s.misfits.QB?.includes(arch));
    if (!scheme) return; // well-rounded QBs fit nowhere badly
    oc.scheme = scheme.id;
    expect(playerFit(l, qb)).toBe(-1);
    expect(moodReport(l, qb).tags.some((t) => t.key === 'scheme')).toBe(true);
  });
});

describe('the coaching carousel', () => {
  it('keeps every AI team staffed, never double-books a coach, and tops up the pool', () => {
    const l = fresh('staff-carousel');
    setUserTeam(l, asTeamId(5));
    const rng = new Rng('records');
    for (let year = 0; year < 4; year++) {
      for (const t of l.teams) {
        const w = rng.int(1, 16);
        t.history.push({ season: l.season, w, l: 17 - w, t: 0, result: 'Missed playoffs' });
      }
      advanceStaffYear(l);
      l.season++;
      const seen = new Map<number, number>();
      for (const t of l.teams) {
        for (const role of STAFF_ROLES) {
          const s = staffOf(l, t.id, role);
          if (t.id !== 5) expect(s, `${t.abbrev} ${role}`).not.toBeNull();
          if (!s) continue;
          expect(s.teamId).toBe(t.id);
          expect(seen.has(s.id)).toBe(false);
          seen.set(s.id, t.id);
        }
      }
      for (const role of STAFF_ROLES) expect(staffPool(l, role).length).toBeGreaterThanOrEqual(football.staff.poolTarget[role]);
    }
    // Firings happen: somebody changed head coaches in four years.
    expect(l.news.some((n) => /fire head coach/.test(n.text))).toBe(true);
  });

  it('is deterministic', () => {
    const run = () => {
      const l = fresh('staff-carousel-det');
      l.userTeamId = NO_USER;
      for (const t of l.teams) t.history.push({ season: l.season, w: t.id % 17, l: 17 - (t.id % 17), t: 0, result: '' });
      advanceStaffYear(l);
      return JSON.stringify(l.staff);
    };
    expect(run()).toEqual(run());
  });

  it('regenerating staff leaves player ratings alone', () => {
    const l = fresh('staff-regen');
    const ovr = Object.values(l.players).map((p) => posOverall(football, p.ratings, p.pos));
    generateStaff(l);
    expect(Object.values(l.players).map((p) => posOverall(football, p.ratings, p.pos))).toEqual(ovr);
  });
});
