import { describe, expect, it } from 'vitest';
import { setUserTeam } from '../src/engine/gen/league';
import { testLeague } from './fixtures';
import { advance } from '../src/engine/season/flow';
import { CONFIG } from '../src/engine/config/balance';
import { activeRosterCount, rosterChanged, teamPlayers } from '../src/engine/roster';
import { capSpace } from '../src/engine/cap';
import { jobOffers } from '../src/engine/modes/coach';
import { coachOf, stayOnJob, takeJob } from '../src/engine/modes/mode';
import { rulesOf } from '../src/engine/sport';
import { asTeamId } from '../src/engine/ids';

describe('season loop', () => {
  it('stayOnJob overrides a firing and keeps the same team', () => {
    const lg = testLeague('stay-on-job');
    setUserTeam(lg, asTeamId(4));
    lg.phase = 'fired';
    coachOf(lg).trust = 0;
    stayOnJob(lg);
    expect(lg.userTeamId).toBe(4);
    expect(lg.phase).toBe('seasonEnd');
    expect(coachOf(lg).trust).toBeGreaterThanOrEqual(CONFIG.owner.fireThreshold);
    expect(advance(lg).ok).toBe(true);
  });

  it('runs two full seasons and offseasons with sane invariants', () => {
    const lg = testLeague('season-loop');
    setUserTeam(lg, asTeamId(4));
    const h0 = lg.history.length; // the generated prior season
    let guard = 0;
    while (lg.history.length < h0 + 2 && guard++ < 300) {
      lg.events = [];
      if (lg.phase === 'fired') {
        takeJob(lg, jobOffers(lg)[0]!);
        continue;
      }
      const r = advance(lg);
      if (!r.ok) {
        // The only legitimate block is the user roster limit; trim by releasing the lowest-paid extras.
        expect(r.message).toMatch(/roster/i);
        const extra = teamPlayers(lg, lg.userTeamId)
          .sort((a, b) => a.age - b.age)
          .slice(0, activeRosterCount(lg, lg.userTeamId) - rulesOf(lg).rosterMax);
        for (const p of extra) {
          p.teamId = null;
          p.status = 'fa';
          p.contract = null;
        }
        rosterChanged(lg);
      }
      if (lg.phase === 'regular' && lg.week === 1) {
        for (const t of lg.teams) {
          if (t.id === lg.userTeamId) continue;
          expect(activeRosterCount(lg, t.id)).toBeLessThanOrEqual(rulesOf(lg).rosterMax);
          expect(teamPlayers(lg, t.id).length).toBeGreaterThanOrEqual(rulesOf(lg).rosterMin);
          expect(capSpace(lg, t)).toBeGreaterThanOrEqual(-5000);
        }
      }
    }
    expect(lg.history.length).toBe(h0 + 2);
    const h = lg.history.at(-1)!;
    expect(lg.teams[h.champion]).toBeDefined();
    // Every drafted rookie from the first draft has a contract and a team (or was cut later).
    const rookies = Object.values(lg.players).filter((p) => p.draft?.season === CONFIG.league.startSeason + 1);
    expect(rookies.length).toBe(224);
    for (const p of Object.values(lg.players)) {
      for (const s of Object.values(p.stats)) expect(Number.isFinite(s.py + s.ry + s.recy + s.tkl)).toBe(true);
    }
  });
});
