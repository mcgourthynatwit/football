import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config/balance';
import { FB } from './balance';
import { resolveEvent } from '../../engine/events/events';
import { testLeague } from '../../../test/fixtures';
import { resolveOffers } from '../../engine/offseason/market';
import { posOverall } from '../../engine/ratings';
import { NO_USER, type League } from '../../engine/types';
import { ACTIVITIES, activityBlock, applyActivity, applyTraining } from '../../engine/career/activities';
import { applyCareerGame, createCareerSim, createRookie } from './career';
import { adjustCeiling, careerPlayer } from '../../engine/career/state';
import { football } from '.';
import { rosterChanged } from '../../engine/roster';
import { acceptOffer, careerWeekGame, simCareer, startCareer } from '../../engine/modes/career';
import { advance } from '../../engine/season/flow';
import { asGameId } from '../../engine/ids';
import { fbPlayer } from './types';

const K = CONFIG.career;

function rookieLeague(seed = 'career', pos: 'QB' | 'RB' = 'QB'): League {
  const l = testLeague(seed, 'Me', { priorSeason: false });
  createRookie(l, { first: 'Sam', last: 'Rivers', pos, archetype: pos === 'QB' ? 'gunslinger' : 'power', stock: 'day2' });
  return l;
}

/** Spend the week's energy, play the week's game with the staff's recommended reads, advance. */
function playWeek(l: League) {
  while (l.events.length) resolveEvent(l, l.events[0]!.uid, l.events[0]!.choices[0]!.id);
  for (const a of ACTIVITIES) applyActivity(l, a.id);
  const g = careerWeekGame(l);
  if (g && !g.played && (l.phase === 'regular' || l.phase === 'playoffs')) {
    const sim = createCareerSim(l, g);
    let guard = 0;
    while (!sim.isOver() && guard++ < 10000) {
      if (sim.pending) sim.decide(sim.pending.recommended);
      else sim.step();
    }
    applyCareerGame(l, g, sim);
  }
  return advance(l);
}

describe('player career', () => {
  it('a created rookie joins a team on a rookie deal, and every front office goes to the AI', () => {
    const l = rookieLeague();
    const p = careerPlayer(l)!;
    expect(l.mode).toBe('career');
    expect(l.userTeamId).toBe(NO_USER);
    expect(p.teamId).not.toBeNull();
    expect(p.contract?.rookie).toBe(true);
    expect(p.draft?.round).toBeGreaterThanOrEqual(2);
    expect(l.teams[p.teamId!]!.depth.QB).toContain(p.id);
    expect(p.first).toBe('Sam');
  });

  it('a once-in-a-lifetime rookie goes first overall as a star-now freak athlete; generational goes top three', () => {
    const base = testLeague('career-stock', 'Me', { priorSeason: false });
    const day2 = createRookie(testLeague('career-stock', 'Me', { priorSeason: false }), { first: 'Sam', last: 'Rivers', pos: 'RB', archetype: 'power', stock: 'day2' });
    const star = createRookie(base, { first: 'Sam', last: 'Rivers', pos: 'RB', archetype: 'power', stock: 'lifetime' });
    expect(star.draft?.pick).toBe(1);
    expect(star.potential).toBe(99);
    expect(posOverall(football, star.ratings, 'RB')).toBeGreaterThanOrEqual(FB.career.stock.lifetime.ovr[0] - 2);
    expect(star.ratings.spd).toBeGreaterThan(day2.ratings.spd);
    expect(fbPlayer(star).forty).toBeLessThan(fbPlayer(day2).forty);
    expect(base.career!.fame).toBe(FB.career.rookieStartFame.lifetime);
    const gen = createRookie(testLeague('career-stock-2', 'Me', { priorSeason: false }), {
      first: 'Al',
      last: 'Moss',
      pos: 'QB',
      archetype: 'gunslinger',
      stock: 'generational',
    });
    expect(gen.draft!.pick).toBeLessThanOrEqual(3);
    expect(gen.potential).toBeGreaterThanOrEqual(97);
  });

  it('plays a season: games graded, paid, trained within the cap, and the log fills', () => {
    const l = rookieLeague('season');
    const p = careerPlayer(l)!;
    const c = l.career!;
    const cash0 = c.cash;
    for (let i = 0; i < 40 && l.phase !== 'seasonEnd'; i++) expect(playWeek(l).ok).toBe(true);
    expect(l.phase).toBe('seasonEnd');
    expect(c.grades.length).toBeGreaterThan(10);
    expect(c.cash).toBeGreaterThan(cash0);
    for (const v of Object.values(c.trained)) expect(v).toBeLessThanOrEqual(K.train.seasonCap + 1e-9);
    expect(c.log.length).toBeGreaterThan(20);
    expect(p.stats[l.season]?.gp).toBeGreaterThan(0);
  });

  it('is deterministic: same seed and same actions give the same career', () => {
    const run = () => {
      const l = rookieLeague('det');
      for (let i = 0; i < 6; i++) playWeek(l);
      return JSON.stringify([l.career, careerPlayer(l)]);
    };
    expect(run()).toBe(run());
  });

  it('training gains shrink near the ceiling and stop at the seasonal cap', () => {
    const l = rookieLeague('train');
    const p = careerPlayer(l)!;
    const first = applyTraining(l, p, ['spd']);
    let total = first;
    for (let i = 0; i < 20; i++) total += applyTraining(l, p, ['spd']);
    expect(total).toBeCloseTo(K.train.seasonCap, 6);
    p.potential = posOverall(football, p.ratings, p.pos) - K.train.ceilingOverPot; // at the ceiling
    expect(applyTraining(l, p, ['agi'])).toBe(0);
  });

  it('activities respect energy and weekly limits', () => {
    const l = rookieLeague('energy');
    const c = l.career!;
    c.energy = 1;
    const drills = ACTIVITIES.find((a) => a.id === 'drills')!;
    expect(activityBlock(l, drills)).toBeNull();
    expect(applyActivity(l, 'drills')).not.toBeNull();
    expect(c.energy).toBe(0);
    expect(activityBlock(l, drills)).not.toBeNull();
    c.energy = 3;
    expect(applyActivity(l, 'drills')).toBeNull(); // once per week
  });

  it('coach trust moves the depth chart', () => {
    const l = testLeague('trust', 'Me', { priorSeason: false });
    const t = l.teams[4]!;
    const backup = l.players[t.depth.QB[1]!]!;
    startCareer(l, backup.id);
    l.career!.trust = 100;
    simCareer(l, 'nextPhase'); // camp → week 1 (AI depth charts are rebuilt)
    const low = testLeague('trust', 'Me', { priorSeason: false });
    startCareer(low, backup.id);
    low.career!.trust = 0;
    simCareer(low, 'nextPhase');
    const rank = (lg: League) => lg.teams[4]!.depth.QB.indexOf(backup.id);
    expect(rank(l)).toBeLessThanOrEqual(rank(low));
    expect(rank(low)).toBeGreaterThanOrEqual(1);
  });

  it('free agency waits for the user, and accepting an offer signs him', () => {
    const l = rookieLeague('fa');
    const p = careerPlayer(l)!;
    const team = p.teamId!;
    p.teamId = null;
    p.status = 'fa';
    p.contract = null;
    rosterChanged(l);
    l.faOffers.push({ playerId: p.id, teamId: team, aav: 900, years: 2 });
    resolveOffers(l, 7);
    expect(p.status).toBe('fa');
    expect(acceptOffer(l, team)).toBe(true);
    expect(p.status).toBe('active');
    expect(careerPlayer(l)!.contract?.yearsLeft).toBe(2);
    expect(l.faOffers.some((o) => o.playerId === p.id)).toBe(false);
  });

  it('the ceiling can be raised (program, lifetime cap) or wasted, but only before peak age', () => {
    const l = rookieLeague('ceiling');
    const p = careerPlayer(l)!;
    const c = l.career!;
    const pot0 = p.potential;
    c.energy = 10;
    c.cash = 5000;
    const program = ACTIVITIES.find((a) => a.id === 'program')!;
    expect(activityBlock(l, program)).toBeNull();
    expect(applyActivity(l, 'program')).not.toBeNull();
    expect(p.potential).toBeCloseTo(pot0 + K.ceiling.program, 6);
    c.counts = {};
    expect(activityBlock(l, program)).toBe('Done this offseason');
    expect(adjustCeiling(l, 100)).toBeCloseTo(K.ceiling.lifetimeCap - K.ceiling.program, 6);
    expect(adjustCeiling(l, 1)).toBe(0); // cap reached
    expect(adjustCeiling(l, K.ceiling.incident)).toBeLessThan(0); // wasting it still counts
    p.age = football.peakAge[p.pos];
    const before = p.potential;
    expect(adjustCeiling(l, 2)).toBe(0);
    expect(p.potential).toBe(before);
  });

  it("a breakout season raises a young player's ceiling", () => {
    const l = rookieLeague('breakout');
    const p = careerPlayer(l)!;
    for (let i = 0; i < 40 && l.phase !== 'playoffs' && l.phase !== 'seasonEnd'; i++) playWeek(l);
    const c = l.career!;
    c.grades = c.grades.filter((g) => g.season !== l.season);
    for (let w = 1; w <= 10; w++) c.grades.push({ season: l.season, week: w, gameId: asGameId(-w), read: null, perf: 85 });
    const before = p.potential;
    for (let i = 0; i < 8 && l.phase !== 'seasonEnd'; i++) {
      while (l.events.length) resolveEvent(l, l.events[0]!.uid, l.events[0]!.choices.at(-1)!.id);
      advance(l);
    }
    expect(l.phase).toBe('seasonEnd');
    expect(p.potential).toBeCloseTo(before + K.ceiling.elite, 6);
    expect(c.log.some((e) => e.icon === 'sparkles')).toBe(true);
  });

  it('carries into the next season without auto-retiring, with contract talks when his deal is up', () => {
    const l = rookieLeague('offseason', 'RB');
    const p = careerPlayer(l)!;
    p.contract!.yearsLeft = 1;
    p.age = 33; // well past the running back retirement age
    for (let i = 0; i < 60 && l.phase !== 'resign'; i++) {
      while (l.events.length) resolveEvent(l, l.events[0]!.uid, l.events[0]!.choices.at(-1)!.id);
      advance(l);
    }
    expect(l.phase).toBe('resign');
    expect(p.status).not.toBe('retired');
    expect(l.career!.retired).toBeFalsy();
    if (p.teamId !== null) expect(l.events.some((e) => e.defId === 'pc_contract')).toBe(true);
  });
});
