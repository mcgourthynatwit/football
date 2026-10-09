import { describe, expect, it } from 'vitest';
import { CONFIG } from './config/balance';
import { invalidateCaches } from './core/cache';
import { setUserTeam } from './gen/league';
import { testLeague } from '../../test/fixtures';
import { infoLevel, perceivedAttr, perceivedTrait, scoutRead } from './perception';
import { applyScoutYear, ensureScouts, lookQuality, scoutGroup, SCOUT_GONE, scoutMarket, teamScouts } from './scouts';
import {
  applyExtendScout,
  applyFireScout,
  applyHireScout,
  applyMedical,
  applyRecordScoutReads,
  applyScout,
  applyWorkout,
  scoutLean,
  scoutTrackRecord,
  workoutsLeft,
} from './scouting';
import type { League, Player, Scout } from './types';
import { football } from '../sports/football';
import { intelFor, intelOf } from './intel';
import { asScoutId, asTeamId } from './ids';

const SC = CONFIG.scouts;

function league(seed = 'scouts'): League {
  invalidateCaches();
  const l = testLeague(seed, 'Me', { priorSeason: false });
  setUserTeam(l, asTeamId(5));
  l.scoutPoints = 1_000;
  return l;
}

const prospects = (l: League) => Object.values(l.players).filter((p) => p.status === 'prospect' && p.pos !== 'K' && p.pos !== 'P');
const staff = (l: League) => teamScouts(l);
/** A controlled scout, for tests: replaces the user's staff with exactly these. */
function setStaff(l: League, ...scouts: Partial<Scout>[]): Scout[] {
  for (const s of teamScouts(l)) s.teamId = SCOUT_GONE;
  return scouts.map((x) => {
    const s: Scout = { id: asScoutId(l.nextScoutId!++), first: 'T', last: 'Scout', age: 40, skill: 60, specialty: null, bias: null, salary: 300, years: 3, teamId: l.userTeamId, ...x };
    l.scouts!.push(s);
    return s;
  });
}

describe('scouts', () => {
  it('a club comes with its scouts, and a market of others is open; the same seed gives the same people', () => {
    const a = league();
    const b = league();
    expect(staff(a)).toHaveLength(SC.start);
    expect(scoutMarket(a)).toHaveLength(SC.pool);
    expect(staff(a)).toEqual(staff(b));
    ensureScouts(a); // idempotent
    expect(staff(a)).toHaveLength(SC.start);
  });

  it('every point is a look by one scout: specialists first, then whoever has looked least', () => {
    const l = league();
    const p = prospects(l).find((x) => scoutGroup(football, x.pos) === 'DB')!;
    const [db, gen1, gen2] = setStaff(l, { specialty: 'DB' }, { specialty: null }, { specialty: 'OL' });
    applyScout(l, p);
    expect(intelOf(l, p.id).looks).toEqual({ [db!.id]: 1 });
    applyScout(l, p, 1, gen1!.id);
    applyScout(l, p, 1, gen2!.id);
    expect(intelOf(l, p.id).looks![gen1!.id]).toBe(1);
    expect(intelOf(l, p.id).points).toBe(3);
    expect(applyScout(l, p, 1, asScoutId(99_999))).toBe(false); // not one of ours
  });

  it('a better scout, and a specialist, learn more from the same points', () => {
    const l = league();
    const p = prospects(l).find((x) => scoutGroup(football, x.pos) === 'QB')!;
    const [bad, good, spec] = setStaff(l, { skill: SC.skill[0] }, { skill: SC.skill[1] }, { skill: SC.skill[1], specialty: 'QB' });
    expect(lookQuality(football, good!, p)).toBeGreaterThan(lookQuality(football, bad!, p));
    expect(lookQuality(football, spec!, p)).toBeGreaterThan(lookQuality(football, good!, p));
    const infoAfter = (s: Scout) => {
      intelFor(l, p.id).looks = { [s.id]: 4 };
      intelFor(l, p.id).points = 4;
      return infoLevel(l, l.userTeamId, p);
    };
    expect(infoAfter(good!)).toBeGreaterThan(infoAfter(bad!));
    expect(infoAfter(spec!)).toBeGreaterThan(infoAfter(good!));
  });

  it('a biased scout stays wrong however often he looks; a second scout dilutes it', () => {
    const l = league();
    const p = prospects(l).find((x) => !x.measured)!;
    const phys = football.physical.find((a) => a in p.ratings)!;
    const [fan, plain] = setStaff(l, { bias: 'athletes' }, { bias: null });
    const clean = setStaff(l, { bias: null })[0]!;
    // Same looks, same noise draw (combined read): the only difference is who took them.
    const readWith = (looks: Record<number, number>) => {
      invalidateCaches();
      intelFor(l, p.id).looks = looks;
      intelFor(l, p.id).points = Object.values(looks).reduce((s, x) => s + x, 0);
      return perceivedAttr(l, l.userTeamId, p, phys).mean;
    };
    const biased2 = readWith({ [fan!.id]: 2 }) - readWith({ [clean.id]: 2 });
    const biased8 = readWith({ [fan!.id]: 8 }) - readWith({ [clean.id]: 8 });
    expect(biased2).toBeCloseTo(SC.bias, 0);
    expect(biased8).toBeCloseTo(SC.bias, 0); // more looks by the same man: just as wrong
    const mixed = readWith({ [fan!.id]: 4, [plain!.id]: 4 }) - readWith({ [clean.id]: 8 });
    expect(mixed).toBeCloseTo(SC.bias / 2, 0);
    // His own report carries all of it.
    intelFor(l, p.id).looks = { [fan!.id]: 4, [clean.id]: 4 };
    expect(scoutRead(l, fan!, p).ovr.mean).not.toBe(scoutRead(l, clean, p).ovr.mean);
  });

  it('a workout sharpens the read and sees past some of the college tape; slots run out', () => {
    const l = league();
    const ps = prospects(l);
    const p = ps.find((x) => Math.abs(x.illusion) >= 3 && Math.abs(x.illusion) <= 10)!; // a clear misread that won't clip at the rating bounds
    const before = infoLevel(l, l.userTeamId, p);
    const attr = (Object.keys(p.ratings) as (keyof Player['ratings'])[]).find((a) => !football.physical.includes(a))!;
    const at = () => perceivedAttr(l, l.userTeamId, p, attr, 50).mean; // same info, same noise: only the misread differs
    const misread = at();
    expect(applyWorkout(l, p)).toBeNull();
    invalidateCaches();
    expect(infoLevel(l, l.userTeamId, p)).toBeGreaterThan(before);
    expect(at() - misread).toBeCloseTo(-p.illusion * SC.workout.illusionCut, 5);
    expect(applyWorkout(l, p)).not.toBeNull(); // once
    for (const q of ps.filter((x) => x !== p).slice(0, SC.workout.slots - 1)) expect(applyWorkout(l, q)).toBeNull();
    expect(workoutsLeft(l)).toBe(0);
    expect(
      applyWorkout(
        l,
        ps.find((x) => !intelOf(l, x.id).workout)!,
      ),
    ).not.toBeNull();
  });

  it('a medical reveals durability', () => {
    const l = league();
    const p = prospects(l)[0]!;
    expect(perceivedTrait(l, l.userTeamId, p, 'injuryProne')).toBeNull();
    expect(applyMedical(l, p)).toBeNull();
    expect(perceivedTrait(l, l.userTeamId, p, 'injuryProne')).not.toBeNull();
  });

  it('hiring is capped by head count and the staff budget; firing and extending work', () => {
    const l = league();
    const pool = scoutMarket(l);
    expect(applyHireScout(l, pool[0]!.id)).toBeNull();
    expect(staff(l)).toHaveLength(SC.start + 1);
    for (let i = SC.start + 1; i < SC.max; i++) applyHireScout(l, scoutMarket(l)[0]!.id);
    expect(staff(l)).toHaveLength(SC.max);
    expect(applyHireScout(l, scoutMarket(l)[0]!.id)).not.toBeNull();
    const s = staff(l)[0]!;
    const years = s.years;
    expect(applyExtendScout(l, s.id)).toBeNull();
    expect(s.years).toBe(years + 2);
    expect(applyFireScout(l, s.id)).toBeNull();
    expect(s.teamId).toBe(SCOUT_GONE);
    expect(staff(l)).toHaveLength(SC.max - 1);
  });

  it('deals run out at the new league year and the market turns over', () => {
    const l = league();
    const s = staff(l)[0]!;
    s.years = 1;
    const market = scoutMarket(l).map((x) => x.id);
    l.season++;
    expect(applyScoutYear(l)).toContain(`${s.first} ${s.last}`);
    expect(s.teamId).toBe(SCOUT_GONE);
    expect(scoutMarket(l).map((x) => x.id)).not.toEqual(market);
  });

  it('drafted players go into their scouts’ track records, and a scout who reads high shows a lean once players have film', () => {
    const l = league();
    const [high, fair] = setStaff(l, { bias: 'harsh', skill: 80 }, { skill: 80 });
    high!.bias = null;
    const ps = prospects(l).slice(0, 8);
    for (const p of ps) {
      intelFor(l, p.id).looks = { [high!.id]: 3, [fair!.id]: 3 };
      intelFor(l, p.id).points = 6;
      p.draft = { season: l.season, round: 1, pick: 1, teamId: asTeamId(0) };
    }
    applyRecordScoutReads(l, l.season);
    expect(l.scoutRecords!.filter((r) => r.scoutId === high!.id)).toHaveLength(8);
    applyRecordScoutReads(l, l.season); // once per draft
    expect(l.scoutRecords!.filter((r) => r.scoutId === high!.id)).toHaveLength(8);
    // Pretend his reads came in 5 points high, then give the players film.
    for (const r of l.scoutRecords!) if (r.scoutId === high!.id) r.ovr += 5;
    for (const p of ps) {
      p.status = 'active';
      p.experience = 3;
    }
    invalidateCaches();
    expect(scoutTrackRecord(l, high!.id)).toHaveLength(8);
    const lean = scoutLean(l, high!.id)!;
    expect(lean.lean).toBeGreaterThan(2);
    expect(scoutLean(l, fair!.id)!.lean).toBeLessThan(-2);
  });
});
