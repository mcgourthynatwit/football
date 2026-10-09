import { describe, expect, it } from 'vitest';
import { testLeague } from '../../../test/fixtures';
import { setUserTeam } from '../gen/league';
import { modeOf, registerMode } from '../modes/mode';
import { startOwner } from '../owner/owner';
import type { League } from '../types';
import { advance, CORE_TICKS } from './flow';
import { tickHandlers, type Tick } from './ticks';
import { asTeamId } from '../ids';

const ids = (l: League, tick: Tick) => tickHandlers(l, tick, CORE_TICKS[tick]).map((h) => h.id);

describe('season ticks (§16.3 phase runner)', () => {
  it("core's handlers run in ascending order with unique ids", () => {
    for (const [tick, hs] of Object.entries(CORE_TICKS)) {
      expect(
        hs.map((h) => h.order),
        tick,
      ).toEqual([...hs.map((h) => h.order)].sort((a, b) => a - b));
      expect(new Set(hs.map((h) => h.id)).size, tick).toBe(hs.length);
    }
  });

  it("slots each mode's handlers between core's by order", () => {
    const coach = testLeague('ticks');
    setUserTeam(coach, asTeamId(3));
    expect(ids(coach, 'preseason').slice(3, 5)).toEqual(['draft-class', 'owner-goal']);
    expect(ids(coach, 'week')).toEqual(['injuries', 'medical']);
    const owner = testLeague('ticks');
    setUserTeam(owner, asTeamId(3));
    startOwner(owner, asTeamId(3));
    expect(ids(owner, 'week')).toEqual(['injuries', 'medical', 'owner-books', 'owner-events']);
    expect(ids(owner, 'newYear').slice(5, 8)).toEqual(['clock', 'owner-year', 'scouts']);
    expect(ids(owner, 'preseason').slice(3, 7)).toEqual(['draft-class', 'owner-goal', 'owner-projects', 'depth']);
  });

  it('plays a week as matchdays, each followed by the matchday tick, then the week tick once', () => {
    const l = testLeague('ticks-days');
    setUserTeam(l, asTeamId(0));
    while (l.phase !== 'regular') advance(l);
    const week = l.games.filter((g) => g.week === l.week);
    week.forEach((g, i) => (g.day = i % 2 ? 0 : 1)); // two matchdays, day 1 listed first
    const coach = modeOf(l);
    const seen: { tick: string; played: number[] }[] = [];
    const record = (tick: string) => (lg: League) => seen.push({ tick, played: lg.games.filter((g) => g.week === week[0]!.week && g.played).map((g) => g.id) });
    registerMode({ ...coach, ticks: { ...coach.ticks, matchday: [{ id: 't', order: 1, run: record('matchday') }], week: [{ id: 't', order: 1, run: record('week') }] } });
    try {
      advance(l);
    } finally {
      registerMode(coach);
    }
    const day0 = week.filter((g) => g.day === 0).map((g) => g.id);
    expect(seen.map((s) => s.tick)).toEqual(['matchday', 'matchday', 'week']);
    expect(seen[0]!.played.sort()).toEqual(day0.sort()); // day 0 plays first, whatever the listing order
    expect(seen[1]!.played.length).toBe(week.length);
  });
});
