import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config/balance';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { STAFF_ROLES } from '../../sports/football/keys';
import { advanceStaffYear } from './carousel';
import { coachArchetype, DEF_SCHEMES, OFF_SCHEMES, STAFF } from '../../sports/football/staff-defs';
import { applyExtend, applyFire, hireProblem, reputation, staffOf, staffPool, staffPayroll, teamSchemes } from './staff';
import {
  applyCoachPoints,
  applyUserCoach,
  applyUserSchemes,
  archCost,
  buildLeft,
  buildProblem,
  defaultBuild,
  skillPointCost,
  spendCoachPoint,
  userCoach,
  userCoachSalary,
  type CoachBuild,
} from './user-coach';
import { coachOf, takeJob } from '../modes/mode';
import { asTeamId } from '../ids';

const U = CONFIG.staff.userCoach;

function coachLeague(seed = 'uc') {
  const l = testLeague(seed, 'Pat Doe', { priorSeason: false });
  setUserTeam(l, asTeamId(3));
  return l;
}

const build = (over: Partial<CoachBuild> = {}): CoachBuild => ({ ...defaultBuild(STAFF), ...over });

describe('building the user coach', () => {
  it('the default build is valid and spends every point', () => {
    expect(buildProblem(STAFF, defaultBuild(STAFF))).toBeNull();
    expect(buildLeft(STAFF, defaultBuild(STAFF))).toBe(0);
  });

  it('an archetype tier costs points from the same pool', () => {
    const legend = 'off-savant';
    expect(coachArchetype(legend)?.tier).toBe('legendary');
    expect(archCost(STAFF, legend)).toBe(U.archCost.legendary);
    expect(buildProblem(STAFF, build({ arch: legend }))).toMatch(/over/);
    const b = build({ arch: legend, tactics: U.base, develop: U.base, lead: U.base + U.points - U.archCost.legendary });
    expect(buildProblem(STAFF, b)).toBeNull();
  });

  it('rejects skills out of range and schemes on the wrong side', () => {
    expect(buildProblem(STAFF, build({ tactics: U.max + 1, develop: U.base, lead: U.base }))).toMatch(/between/);
    expect(buildProblem(STAFF, build({ tactics: U.base - 1 }))).toMatch(/between/);
    expect(buildProblem(STAFF, build({ schemes: { ...defaultBuild(STAFF).schemes, off: DEF_SCHEMES[0]!.id } }))).toMatch(/offensive/);
    expect(buildProblem(STAFF, build({ schemes: { ...defaultBuild(STAFF).schemes, def: OFF_SCHEMES[0]!.id } }))).toMatch(/defensive/);
  });
});

describe('the user as head coach', () => {
  it('takes the chair; the incumbent goes to the pool with no buyout', () => {
    const l = coachLeague();
    const old = staffOf(l, asTeamId(3), 'hc')!;
    const b = build({ schemes: { off: 'power-run', def: 'tampa-2' } as CoachBuild['schemes'] });
    expect(applyUserCoach(l, b)).toBeNull();
    const me = userCoach(l)!;
    expect(me.user).toBe(true);
    expect(me.first).toBe('Pat');
    expect(me.last).toBe('Doe');
    expect([me.tactics, me.develop, me.lead]).toEqual([b.tactics, b.develop, b.lead]);
    expect(me.salary).toBe(userCoachSalary(l));
    expect(old.teamId).toBeNull();
    expect(staffPool(l, 'hc')).toContain(old);
    expect(l.teams[3]!.staffDead ?? 0).toBe(0);
    expect(staffPayroll(l, asTeamId(3))).toBeLessThanOrEqual(CONFIG.staff.budget);
    expect(applyUserCoach(l, b)).toMatch(/already/);
  });

  it('installs his own schemes over the coordinators', () => {
    const l = coachLeague();
    applyUserCoach(l, build({ schemes: { off: 'air-raid', def: 'press-man' } as CoachBuild['schemes'] }));
    const s = teamSchemes(l, asTeamId(3));
    expect(s.off?.id).toBe('air-raid');
    expect(s.def?.id).toBe('press-man');
  });

  it("can't be fired, extended or replaced, and his reputation is what he built", () => {
    const l = coachLeague();
    applyUserCoach(l, build());
    const me = userCoach(l)!;
    expect(applyFire(l, asTeamId(3), 'hc')).toBeNull();
    expect(userCoach(l)).toBe(me);
    expect(applyExtend(l, asTeamId(3), 'hc')).toMatch(/yourself/);
    expect(hireProblem(l, asTeamId(3), staffPool(l, 'hc')[0]!, 'hc')).toMatch(/head coach/);
    expect(reputation(l, me)).toBeCloseTo(me.tactics * 0.4 + me.develop * 0.3 + me.lead * 0.3, 6);
  });

  it('changes schemes only in the offseason', () => {
    const l = coachLeague();
    applyUserCoach(l, build());
    l.phase = 'regular';
    expect(applyUserSchemes(l, { off: 'wide-zone', def: 'multiple' } as CoachBuild['schemes'])).toMatch(/offseason/);
    l.phase = 'resign';
    expect(applyUserSchemes(l, { off: 'wide-zone', def: 'multiple' } as CoachBuild['schemes'])).toBeNull();
    expect(teamSchemes(l, asTeamId(3)).off?.id).toBe('wide-zone');
  });

  it('survives the carousel year after year with the skills he built', () => {
    const l = coachLeague();
    const b = build({ tactics: 90, develop: 70, lead: 65 });
    applyUserCoach(l, b);
    const me = userCoach(l)!;
    const age = me.age;
    for (let y = 0; y < 8; y++) {
      advanceStaffYear(l);
      l.season++;
    }
    expect(userCoach(l)).toBe(me);
    expect(me.retired).toBeFalsy();
    expect([me.tactics, me.develop, me.lead]).toEqual([90, 70, 65]);
    expect(me.age).toBe(age + 8);
    for (const t of l.teams) for (const r of STAFF_ROLES) if (t.id !== 3) expect(staffOf(l, t.id, r)).not.toBeNull();
  });

  it('follows the user to a new job; his old team hires a head coach', () => {
    const l = coachLeague();
    applyUserCoach(l, build());
    const me = userCoach(l)!;
    takeJob(l, asTeamId(9));
    expect(staffOf(l, asTeamId(9), 'hc')).toBe(me);
    expect(me.teamId).toBe(9);
    expect(staffOf(l, asTeamId(3), 'hc')).toBeNull();
    advanceStaffYear(l);
    expect(staffOf(l, asTeamId(3), 'hc')?.user).toBeFalsy();
    expect(staffOf(l, asTeamId(3), 'hc')).not.toBeNull();
  });

  it('is only for coach mode', () => {
    const l = coachLeague();
    l.mode = 'owner';
    expect(applyUserCoach(l, build())).toMatch(/head coach and GM/);
  });
});

describe('skill points earned on the job', () => {
  it('a season earns points, and a playoff run and the owner goal earn more; spending raises a skill, dearer near the top', () => {
    const l = testLeague('coach-points');
    setUserTeam(l, asTeamId(4));
    applyUserCoach(l, defaultBuild(STAFF));
    const c = coachOf(l);
    applyCoachPoints(l, [
      { text: 'A season on the job', points: 2 },
      { text: 'Made the playoffs', points: 1 },
      { text: 'Missed the goal', points: 0 },
    ]);
    expect(c.points).toBe(3);
    expect(c.pointLog.map((e) => e.text)).toEqual(['A season on the job', 'Made the playoffs']);
    const me = userCoach(l)!;
    const before = me.lead;
    expect(spendCoachPoint(l, 'lead')).toBeNull();
    expect(me.lead).toBe(before + 1);
    expect(c.points).toBe(3 - skillPointCost(before));
    me.tactics = CONFIG.staff.userCoach.costAbove;
    c.points = 1;
    expect(spendCoachPoint(l, 'tactics')).toMatch(/takes 2/);
    me.develop = CONFIG.staff.userCoach.max;
    c.points = 5;
    expect(spendCoachPoint(l, 'develop')).toMatch(/cap/);
  });
});
