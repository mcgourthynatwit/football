import { describe, expect, it } from 'vitest';
import { CONFIG } from './config/balance';
import { invalidateCaches } from './core/cache';
import { Rng } from './core/rng';
import { setUserTeam } from './gen/league';
import { testLeague } from '../../test/fixtures';
import { createPlayer } from '../sports/football/gen';
import { ensureMakeup, injuryWeeksFor, mentorGrowth, perceivedDev, personas } from './makeup';
import { progressPlayer } from './offseason/progression';
import { playerGrade } from './ratings';
import { MAKEUP_TRAITS, type League, type Player } from './types';
import { football } from '../sports/football';
import { teamPlayers } from './roster';
import { asTeamId } from './ids';

function league(seed: string, prior = false): League {
  invalidateCaches();
  const lg = testLeague(seed, 'x', { priorSeason: prior });
  setUserTeam(lg, asTeamId(3));
  return lg;
}

describe('player grades', () => {
  it('run A++ (superstar) down to F, best-first', () => {
    const mins = CONFIG.grades.player.map((g) => g.min);
    expect([...mins].sort((a, b) => b - a)).toEqual(mins);
    expect(playerGrade(99)).toBe('A++');
    expect(playerGrade(95)).toBe('A++');
    expect(playerGrade(94.9)).toBe('A+');
    expect(playerGrade(75)).toBe('B-');
    expect(playerGrade(20)).toBe('F');
  });
});

describe('makeup and development curves', () => {
  it('are generated for everyone, deterministically', () => {
    const a = league('makeup');
    const b = league('makeup');
    const pa = Object.values(a.players);
    expect(pa.every((p) => MAKEUP_TRAITS.every((k) => p.traits[k] >= 1 && p.traits[k] <= 99) && p.dev.growth > 0)).toBe(true);
    expect(pa.map((p) => [p.traits, p.dev])).toEqual(Object.values(b.players).map((p) => [p.traits, p.dev]));
    // Real spread, centred near the configured means.
    const lead = pa.map((p) => p.traits.leadership);
    const mean = lead.reduce((s, x) => s + x, 0) / lead.length;
    expect(Math.abs(mean - CONFIG.makeup.traitMean.leadership)).toBeLessThan(2);
    expect(new Set(pa.map((p) => p.dev.peak)).size).toBeGreaterThanOrEqual(5);
  });

  it('are backfilled into older saves', () => {
    const lg = league('backfill');
    const p = Object.values(lg.players)[0]!;
    const before = { ...p.traits };
    const loose = p as unknown as { traits: Record<string, number | undefined>; dev?: unknown };
    for (const k of MAKEUP_TRAITS) delete loose.traits[k];
    delete loose.dev;
    expect(ensureMakeup(lg)).toBe(true);
    expect(p.dev).toBeDefined();
    for (const k of MAKEUP_TRAITS) expect(p.traits[k]).toBeGreaterThan(0);
    expect(p.traits.workEthic).toBe(before.workEthic); // core traits untouched
    expect(ensureMakeup(lg)).toBe(false);
  });

  it('bend development: fast growers grow more, early decliners fall faster', () => {
    const avg = (fn: (p: Player, i: number) => number, n = 300) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += fn(createPlayer(football, new Rng('dev').fork(i), i, 'WR', 62, 22, { potential: 85 }), i);
      return s / n;
    };
    const grow = (g: number) => avg((p, i) => ((p.dev = { peak: 0, growth: g, decline: 1 }), progressPlayer(football, p, new Rng('g').fork(i), 16)));
    expect(grow(1.4)).toBeGreaterThan(grow(0.7) + 1);
    const age = (d: number) =>
      avg((p, i) => {
        p.age = 32;
        p.dev = { peak: 0, growth: 1, decline: d };
        return progressPlayer(football, p, new Rng('d').fork(i), 16);
      });
    expect(age(1.5)).toBeLessThan(age(0.6) - 1);
    // A late bloomer is still growing at an age his position has usually peaked.
    const late = avg((p, i) => {
      p.age = football.peakAge.WR;
      p.potential = 88;
      p.dev = { peak: 2, growth: 1, decline: 1 };
      return progressPlayer(football, p, new Rng('l').fork(i), 16);
    });
    expect(late).toBeGreaterThan(1);
  });

  it('scale injuries by toughness, leaving short ones alone', () => {
    const lg = league('tough');
    const p = Object.values(lg.players)[0]!;
    p.traits.toughness = 95;
    const tough = injuryWeeksFor(p, 10);
    p.traits.toughness = 5;
    const soft = injuryWeeksFor(p, 10);
    expect(tough).toBeLessThan(10);
    expect(soft).toBeGreaterThan(10);
    expect(injuryWeeksFor(p, 1)).toBe(1);
  });

  it('let a veteran leader mentor young players at his position', () => {
    const lg = league('mentor');
    const room = teamPlayers(lg, asTeamId(3)).filter((p) => p.pos === 'WR');
    const young = room[0]!;
    const vet = room[1]!;
    for (const p of room) p.traits.leadership = 20;
    young.age = 22;
    vet.age = 31;
    expect(mentorGrowth(lg, young)).toBe(0);
    vet.traits.leadership = 100;
    expect(mentorGrowth(lg, young)).toBeCloseTo(CONFIG.makeup.mentorGrowth);
    young.age = 30;
    expect(mentorGrowth(lg, young)).toBe(0);
  });
});

describe('makeup reads', () => {
  it('come from perception: nothing on a stranger, personas and a development read on a long-time player', () => {
    const lg = league('reads');
    const stranger = Object.values(lg.players).find((p) => p.status === 'prospect')!;
    expect(perceivedDev(lg, lg.userTeamId, stranger)).toBeNull();
    expect(personas(lg, lg.userTeamId, stranger)).toEqual([]);
    const vet = teamPlayers(lg, lg.userTeamId).find((p) => p.age >= 30)!;
    vet.yearsWithTeam = 6;
    vet.traits.leadership = 99;
    vet.traits.ego = 5;
    invalidateCaches();
    const ids = personas(lg, lg.userTeamId, vet).map((x) => x.id);
    expect(ids).toContain('mentor');
    expect(ids).not.toContain('captain'); // same group: the stronger read wins
    expect(perceivedDev(lg, lg.userTeamId, vet)).not.toBeNull();
    expect(personas(lg, lg.userTeamId, vet)).toEqual(personas(lg, lg.userTeamId, vet));
  });
});
