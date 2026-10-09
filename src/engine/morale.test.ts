import { describe, expect, it } from 'vitest';
import { CONFIG } from './config/balance';
import { invalidateCaches } from './core/cache';
import { setUserTeam } from './gen/league';
import { testLeague } from '../../test/fixtures';
import { advanceMorale, applyMoraleChange, moodReport, moraleTarget } from './morale';
import { resolveEvent } from './events/events';
import { MEDIA, perceivedOverall } from './perception';
import type { League, Player } from './types';
import { teamPlayers } from './roster';
import { makeContract } from './cap';
import { sportOf } from './sport';
import { asTeamId } from './ids';

function league(seed: string): League {
  invalidateCaches();
  const lg = testLeague(seed);
  setUserTeam(lg, asTeamId(5));
  return lg;
}

const media = (l: League, p: Player) => perceivedOverall(l, MEDIA, p).mean;

/** A backup at a one-starter position, plus the starter ahead of him. */
function qbPair(l: League) {
  const depth = l.teams[l.userTeamId]!.depth.QB;
  return { starter: l.players[depth[0]!]!, backup: l.players[depth[1]!]! };
}

describe('morale drivers', () => {
  it('a starter demoted behind a worse player wants to start; promoting him fixes it', () => {
    const l = league('mood-role');
    const { starter, backup } = qbPair(l);
    starter.prefs.role = 0.6;
    const depth = l.teams[l.userTeamId]!.depth.QB;
    const startingTarget = moraleTarget(l, starter);
    depth.splice(0, 2, backup.id, starter.id);
    invalidateCaches();
    expect(media(l, starter)).toBeGreaterThan(media(l, backup) - CONFIG.morale.role.deservesGap);
    const benched = moodReport(l, starter);
    const role = benched.drivers.find((d) => d.key === 'role');
    expect(role?.delta).toBeLessThan(0);
    expect(role?.fix).toMatch(/depth chart/);
    expect(benched.tags.map((t) => t.label)).toContain('Wants to start');
    expect(moraleTarget(l, starter)).toBeLessThan(startingTarget - 5);
  });

  it('an underpaid veteran wants a raise, with a fix that matches his contract status', () => {
    const l = league('mood-money');
    const p = teamPlayers(l, l.userTeamId).find((x) => media(l, x) >= 75 && !x.contract?.tagged)!;
    p.prefs.money = 0.6;
    p.contract = makeContract(sportOf(l), 1000, 3, l.season);
    let money = moodReport(l, p).drivers.find((d) => d.key === 'money')!;
    expect(money.delta).toBeLessThanOrEqual(-CONFIG.morale.tagMin);
    expect(money.fix).toMatch(/final contract year/);
    p.contract = makeContract(sportOf(l), 1000, 1, l.season);
    money = moodReport(l, p).drivers.find((d) => d.key === 'money')!;
    expect(money.fix).toMatch(/Extend him/);
  });

  it('losing hurts veterans who care about winning more than young players', () => {
    const l = league('mood-win');
    const [a, b] = teamPlayers(l, l.userTeamId);
    for (const p of [a!, b!]) p.prefs.winning = 0.5;
    a!.age = 33;
    b!.age = 23;
    l.teams[l.userTeamId]!.history.push({ season: l.season - 1, w: 2, l: 15, t: 0, result: '', pf: 0, pa: 0 });
    const hurt = (p: Player) => moodReport(l, p).drivers.find((d) => d.key === 'winning')!.delta;
    expect(hurt(a!)).toBeLessThan(hurt(b!));
    expect(hurt(b!)).toBeLessThan(0);
  });
});

describe('morale drift and memory', () => {
  it('drifts toward the target each week; a benching shows as a trend, not an event', () => {
    const l = league('mood-drift');
    const p = teamPlayers(l, l.userTeamId)[0]!;
    p.morale = Math.max(0, moraleTarget(l, p) - 30);
    const target = moraleTarget(l, p);
    const gap0 = target - p.morale;
    advanceMorale(l);
    const gap1 = target - p.morale;
    expect(gap1).toBeGreaterThan(0);
    expect(gap1).toBeCloseTo(gap0 * (1 - CONFIG.morale.driftPerWeek), 5);
    const r = moodReport(l, p);
    expect(r.trend).toBe('up');
    expect(r.drivers.some((d) => d.key === 'events')).toBe(false);
  });

  it('remembers event-driven changes, names them, and lets them fade', () => {
    const l = league('mood-memory');
    const p = teamPlayers(l, l.userTeamId)[0]!;
    applyMoraleChange(l, p, -1, 'too small to remember');
    expect(p.moodLog ?? []).toHaveLength(0);
    applyMoraleChange(l, p, -20, 'Refused his extension');
    const r = moodReport(l, p);
    expect(r.drivers.find((d) => d.key === 'events')?.why).toMatch(/Refused his extension/);
    expect(r.tags.map((t) => t.label)).toContain('Holding a grudge');
    const mem0 = p.moodMemory!;
    for (let i = 0; i < 20; i++) advanceMorale(l);
    expect(Math.abs(p.moodMemory ?? 0)).toBeLessThan(Math.abs(mem0) * 0.1);
  });

  it('event resolutions log morale changes with the event and choice', () => {
    const l = league('mood-event');
    const p = teamPlayers(l, l.userTeamId).find((x) => x.age <= 27)!;
    l.events.push({
      uid: 999,
      defId: 'workhorse',
      title: 'First In, Last Out',
      body: '',
      icon: 'dumbbell',
      choices: [{ id: 'praise', label: 'Praise him in front of the team' }],
      ctx: { pid: p.id },
    });
    resolveEvent(l, 999, 'praise');
    expect(p.moodLog?.[0]?.why).toBe('First In, Last Out (praise him in front of the team)');
    expect(p.moodLog?.[0]?.delta).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const a = league('mood-det');
    const b = league('mood-det');
    for (let i = 0; i < 3; i++) {
      advanceMorale(a);
      advanceMorale(b);
    }
    const snap = (l: League) => Object.values(l.players).map((p) => p.morale);
    expect(snap(a)).toEqual(snap(b));
  });
});
