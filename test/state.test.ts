import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { athleticScore } from '../src/sports/football/combine';
import { invalidateCaches, registeredCaches } from '../src/engine/core/cache';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { signPlayer } from '../src/engine/offseason/market';
import { computeStandings } from '../src/engine/season/standings';
import { perceivedStrengthRank } from '../src/engine/trade/trade';
import { winProb } from '../src/sports/football/match/wp';
import { useStore } from '../src/store/store';
import { simCoaching } from '../src/sports/football/match/coaching';
import { releasePlayer, teamPlayers } from '../src/engine/roster';
import { asGameId, asTeamId } from '../src/engine/ids';
import { coachOf } from '../src/engine/modes/mode';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') || p.endsWith('.ts') ? [p] : [];
  });
}

describe('shared state', () => {
  it('UI never memoizes on the mutable league object (use useDerived instead)', () => {
    // StartScreen memoizes a local, not-yet-loaded preview league, which is fine.
    const offenders = files('src/ui').filter((f) => !f.endsWith('StartScreen.tsx') && /\buseMemo\(/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('every engine cache is registered with the invalidation registry', () => {
    // Importing these modules registers their caches.
    void computeStandings;
    void perceivedStrengthRank;
    void winProb;
    void athleticScore;
    void simCoaching;
    expect(registeredCaches().sort()).toEqual([
      'baseball-measurables',
      'baseball-team-games',
      'combine',
      'facilities',
      'perception',
      'rosters',
      'staff-norms',
      'standings',
      'trade-best-value',
      'trade-rank',
      'wp',
    ]);
  });

  it('invalidating caches makes roster moves visible to derived data in the same week', () => {
    const l = testLeague('state-cache');
    setUserTeam(l, asTeamId(0));
    const victim = asTeamId(7);
    const before = perceivedStrengthRank(l, victim, asTeamId(0));
    // Gut the team: release every starter-quality player.
    for (const p of teamPlayers(l, victim).slice(0, 40)) releasePlayer(l, p);
    expect(perceivedStrengthRank(l, victim, asTeamId(0))).toBe(before); // stale without invalidation…
    invalidateCaches();
    expect(perceivedStrengthRank(l, victim, asTeamId(0))).toBeGreaterThan(before); // …fresh after
  });

  it('act() commits: release and signing are visible immediately and rev bumps', () => {
    const l = testLeague('state-store');
    setUserTeam(l, asTeamId(2));
    const store = useStore.getState();
    store.setLeague(l, null); // no save id → nothing is written to IndexedDB in tests
    const rev0 = useStore.getState().rev;
    const victim = teamPlayers(l, asTeamId(2))[0]!;
    useStore.getState().act((lg) => releasePlayer(lg, lg.players[victim.id]!));
    expect(useStore.getState().rev).toBe(rev0 + 1);
    expect(teamPlayers(useStore.getState().league!, asTeamId(2)).some((p) => p.id === victim.id)).toBe(false);
    expect(useStore.getState().league!.players[victim.id]!.status).toBe('fa');

    useStore.getState().act((lg) => signPlayer(lg, lg.players[victim.id]!, asTeamId(2), 1000, 1));
    expect(useStore.getState().rev).toBe(rev0 + 2);
    expect(teamPlayers(useStore.getState().league!, asTeamId(2)).some((p) => p.id === victim.id)).toBe(true);
  });

  it('act() still commits when the mutation throws part-way', () => {
    const l = testLeague('state-throw');
    setUserTeam(l, asTeamId(1));
    useStore.getState().setLeague(l, null);
    const rev0 = useStore.getState().rev;
    expect(() =>
      useStore.getState().act((lg) => {
        coachOf(lg).fans = 1;
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(useStore.getState().rev).toBe(rev0 + 1);
  });
});

describe('game in progress', () => {
  it('locks roster moves and sims until the game is finished, but not settings', async () => {
    const l = testLeague('live-lock');
    setUserTeam(l, asTeamId(0));
    const st = useStore.getState();
    st.setLeague(l, null);
    l.live = { gameId: asGameId(1), v: 1, rng: { seed: 'x', state: [1, 2, 3, 4] }, fields: {} };
    const fa = Object.values(l.players).find((p) => p.status === 'fa')!;

    expect(st.act((lg) => signPlayer(lg, lg.players[fa.id]!, asTeamId(0), 1000, 1))).toBeUndefined();
    expect(l.players[fa.id]!.teamId).toBeNull();
    expect(useStore.getState().toast).toMatch(/in progress/);

    let ran = false;
    await st.runAsync('sim', () => (ran = true));
    expect(ran).toBe(false);

    st.act((lg) => (lg.settings.watchSpeed = 4), { inGame: true });
    expect(l.settings.watchSpeed).toBe(4);

    st.act((lg) => st.endLive(lg), { inGame: true });
    expect(l.live).toBeNull();
    st.act((lg) => signPlayer(lg, lg.players[fa.id]!, asTeamId(0), 1000, 1));
    expect(l.players[fa.id]!.teamId).toBe(0);
  });
});

describe('game in progress toasts', () => {
  it('a refused action does not also announce success', () => {
    const l = testLeague('live-toast');
    setUserTeam(l, asTeamId(0));
    const st = useStore.getState();
    st.setLeague(l, null);
    l.live = { gameId: asGameId(1), v: 1, rng: { seed: 'x', state: [1, 2, 3, 4] }, fields: {} };
    st.act((lg) => lg.players);
    st.notify('Player released.');
    expect(useStore.getState().toast).toMatch(/in progress/);
    l.live = null;
  });
});
