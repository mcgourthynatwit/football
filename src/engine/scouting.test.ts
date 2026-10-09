import { describe, expect, it } from 'vitest';
import { CONFIG } from './config/balance';
import { invalidateCaches } from './core/cache';
import { setUserTeam } from './gen/league';
import { testLeague } from '../../test/fixtures';
import { consensusBoard, projectedDraftOrder, projectedPicks } from './offseason/draft';
import { applyAutoScout, autoScoutSettings, pickInRange, setAutoScout, userPickWindows } from './scouting';
import { advance } from './season/flow';
import { computeStandings, pct } from './season/standings';
import type { League } from './types';
import { facilityScoutPoints } from './club/facilities';
import { teamPlayers } from './roster';
import { capSpace, draftYearCapSpace } from './cap';
import { intelFor, intelOf } from './intel';
import { rulesOf } from './sport';
import { asTeamId } from './ids';

function league(seed: string): League {
  invalidateCaches(); // perception caches key on player id, not league
  const lg = testLeague(seed);
  setUserTeam(lg, asTeamId(5));
  return lg;
}

function playWeeks(lg: League, weeks: number) {
  for (let i = 0; i < weeks; i++) {
    lg.events = [];
    expect(advance(lg).ok).toBe(true);
  }
}

const spentOn = (lg: League) =>
  consensusBoard(lg)
    .map((p, i) => ({ rank: i + 1, pts: intelOf(lg, p.id).points }))
    .filter((x) => x.pts > 0);

describe('projected draft order', () => {
  it('uses the preseason read before any games, then live standings worst-first', () => {
    const lg = league('proj-order');
    expect(lg.phase).toBe('preseason');
    const pre = projectedDraftOrder(lg);
    expect(pre.basis).toBe('projection');
    expect(new Set(pre.order).size).toBe(lg.teams.length);

    playWeeks(lg, 7);
    const { order, basis } = projectedDraftOrder(lg);
    expect(basis).toBe('standings');
    const st = computeStandings(lg);
    const pcts = order.map((id) => pct(st[id]!.w, st[id]!.l, st[id]!.t));
    for (let i = 1; i < pcts.length; i++) expect(pcts[i]!).toBeGreaterThanOrEqual(pcts[i - 1]!);
  });

  it("places each of the user's picks in its round and follows traded picks", () => {
    const lg = league('proj-picks');
    playWeeks(lg, 5);
    const n = lg.teams.length;
    const mine = projectedPicks(lg, lg.userTeamId);
    // The team may have dealt picks in the simulated prior season, before the user took over.
    const owned = lg.picks
      .filter((pk) => pk.season === lg.draftClassSeason && pk.owner === lg.userTeamId)
      .map((pk) => pk.round)
      .sort((a, b) => a - b);
    expect(owned.length).toBeGreaterThan(0);
    expect(mine.map((x) => x.pick.round)).toEqual(owned);
    for (const { pick, overall } of mine) {
      expect(overall).toBeGreaterThan((pick.round - 1) * n);
      expect(overall).toBeLessThanOrEqual(pick.round * n);
    }
    const theirs = lg.picks.find((pk) => pk.season === lg.draftClassSeason && pk.round === 1 && pk.owner !== lg.userTeamId)!;
    theirs.owner = lg.userTeamId;
    const after = projectedPicks(lg, lg.userTeamId);
    expect(after).toHaveLength(owned.length + 1);
    expect(after.filter((x) => x.pick.round === 1).map((x) => x.pick.originalTeam)).toContain(theirs.originalTeam);
  });
});

describe('projected slot ranges and cap', () => {
  it('brackets the projected slot and narrows as the season plays out', () => {
    const lg = league('proj-swing');
    const width = () => projectedPicks(lg, lg.userTeamId).reduce((s, x) => s + x.worst - x.best, 0);
    const check = () => {
      for (const x of projectedPicks(lg, lg.userTeamId)) {
        expect(x.best).toBeLessThanOrEqual(x.overall);
        expect(x.worst).toBeGreaterThanOrEqual(x.overall);
      }
    };
    check();
    playWeeks(lg, 4);
    check();
    const early = width();
    playWeeks(lg, 13);
    check();
    expect(width()).toBeLessThan(early);
  });

  it("projects next season's cap room from contracts that run past this season", () => {
    const lg = league('proj-cap');
    const team = lg.teams[lg.userTeamId]!;
    expect(lg.draftClassSeason).toBe(lg.season + 1);
    const committed = teamPlayers(lg, team.id)
      .filter((p) => p.contract && p.contract.yearsLeft >= 2)
      .reduce((s, p) => s + p.contract!.salary + p.contract!.proration, 0);
    expect(draftYearCapSpace(lg, team)).toBe(Math.round(lg.cap * (1 + rulesOf(lg).capGrowth)) - committed);
    lg.draftClassSeason = lg.season;
    expect(draftYearCapSpace(lg, team)).toBe(capSpace(lg, team));
  });
});

describe('auto scouting', () => {
  it('fills defaults for saves that predate the setting', () => {
    const lg = league('as-defaults');
    delete lg.settings.autoScout;
    expect(autoScoutSettings(lg)).toEqual(CONFIG.scouting.defaults);
    setAutoScout(lg, { reserve: 0 });
    expect(autoScoutSettings(lg)).toEqual({ ...CONFIG.scouting.defaults, reserve: 0 });
  });

  it('spends exactly the points above the reserve, deterministically', () => {
    const run = () => {
      const lg = league('as-spend');
      lg.scoutPoints = 60;
      setAutoScout(lg, { reserve: 10 });
      const r = applyAutoScout(lg);
      return { lg, r, spread: spentOn(lg) };
    };
    const a = run();
    const b = run();
    expect(a.r.points).toBe(50);
    expect(a.lg.scoutPoints).toBe(10);
    expect(a.spread).toEqual(b.spread);
    expect(Math.max(...a.spread.map((x) => x.pts))).toBeLessThanOrEqual(CONFIG.scouting.maxPerProspect);
    expect(applyAutoScout(a.lg).points).toBe(0);
  });

  it("'range' focus scouts around the user's projected picks; 'top' scouts the top of the board", () => {
    const focused = (focus: 'range' | 'top') => {
      const lg = league('as-focus');
      playWeeks(lg, 6);
      lg.scoutPoints = 80;
      for (const p of Object.values(lg.players)) intelFor(lg, p.id).points = 0;
      setAutoScout(lg, { focus, reserve: 0, interviews: false });
      applyAutoScout(lg);
      const windows = userPickWindows(lg);
      const spread = spentOn(lg);
      const total = spread.reduce((s, x) => s + x.pts, 0);
      const inRange = spread.filter((x) => pickInRange(windows, x.rank)).reduce((s, x) => s + x.pts, 0);
      const top32 = spread.filter((x) => x.rank <= 32).reduce((s, x) => s + x.pts, 0);
      return { inRange: inRange / total, top32: top32 / total };
    };
    const range = focused('range');
    const top = focused('top');
    expect(range.inRange).toBeGreaterThan(0.8);
    expect(range.inRange).toBeGreaterThan(top.inRange);
    expect(top.top32).toBeGreaterThan(range.top32);
  });

  it('gives targets extra looks and interviews well-scouted prospects', () => {
    const lg = league('as-target');
    const deep = consensusBoard(lg)[220]!;
    intelFor(lg, deep.id).tag = 'Target';
    lg.scoutPoints = 120; // enough for some prospect to clear interviewMinScout before the budget runs out
    setAutoScout(lg, { reserve: 0, interviews: true });
    const r = applyAutoScout(lg);
    expect(intelOf(lg, deep.id).points).toBeGreaterThan(0);
    expect(r.interviews).toBeGreaterThan(0);
    for (const p of consensusBoard(lg)) if (intelOf(lg, p.id).interviewed) expect(intelOf(lg, p.id).points).toBeGreaterThanOrEqual(CONFIG.scouting.interviewMinScout);
  });

  it('runs weekly in the season only when enabled', () => {
    const on = league('as-weekly');
    setAutoScout(on, { enabled: true, reserve: 10 });
    const off = league('as-weekly');
    setAutoScout(off, { enabled: false });
    playWeeks(on, 5);
    playWeeks(off, 5);
    expect(on.scoutPoints).toBeLessThanOrEqual(10);
    // The club's scouting department adds (or, below average, takes away) points every week.
    expect(off.scoutPoints).toBe(4 * Math.max(0, CONFIG.league.scoutPointsPerWeek + facilityScoutPoints(off)));
    expect(spentOn(on).length).toBeGreaterThan(0);
    expect(spentOn(off)).toHaveLength(0);
  });
});
