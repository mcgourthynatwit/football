import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config/balance';
import { posOverall } from '../ratings';
import { acquisition, departures, draftClass, finalStandings } from '../season/recap';
import { NO_USER, type League } from '../types';
import { defaultTuning, generateLeague, setUserTeam, type GenTuning } from './league';
import { football } from '../../sports/football';
import { teamPlayers } from '../roster';
import { payroll } from '../cap';
import { intelOf } from '../intel';
import { rulesOf } from '../sport';
import { asTeamId } from '../ids';
import { coachOf } from '../modes/mode';

describe('generated prior season', () => {
  const lg = generateLeague('prior-season');
  const start = CONFIG.league.startSeason;

  it('opens in the start season preseason with no team chosen yet', () => {
    expect(lg.season).toBe(start);
    expect(lg.phase).toBe('preseason');
    expect(lg.userTeamId).toBe(NO_USER);
    expect(lg.games).toHaveLength(272);
    expect(lg.games.every((g) => !g.played)).toBe(true);
  });

  it('records final standings, a full bracket and awards for the season before', () => {
    expect(lg.history).toHaveLength(1);
    const h = lg.history[0]!;
    expect(h.season).toBe(start - 1);
    expect(h.userTeam).toBe(NO_USER);
    expect(h.playoffs).toHaveLength(13);
    const final = h.playoffs!.find((g) => g.round === 4)!;
    expect([final.home, final.away].sort()).toEqual([h.champion, h.runnerUp].sort());
    expect(h.mvp).toBeDefined();
    for (const t of lg.teams) {
      const r = t.history[0]!;
      expect(r.season).toBe(start - 1);
      expect(r.w + r.l + r.t).toBe(17);
    }
    expect(lg.lastStandings).toHaveLength(32);
  });

  it('ran a full draft and free agency, and every roster is a legal 53', () => {
    const rookies = Object.values(lg.players).filter((p) => p.draft?.season === start);
    expect(rookies).toHaveLength(224);
    for (const p of rookies) expect(p.contract?.rookie || p.status !== 'active').toBe(true);
    const signed = Object.values(lg.players).filter((p) => p.status === 'active' && p.contract?.signedSeason === start && !p.contract.rookie);
    expect(signed.length).toBeGreaterThan(50);
    for (const t of lg.teams) expect(teamPlayers(lg, t.id).length).toBeLessThanOrEqual(rulesOf(lg).rosterMax);
    expect(lg.scoutPoints).toBe(0);
    expect(lg.events).toHaveLength(0);
    expect(
      Object.values(lg.players)
        .filter((p) => p.status === 'prospect')
        .every((p) => intelOf(lg, p.id).points === 0),
    ).toBe(true);
  });

  it('recaps the season before: standings, the draft, and how each roster was built', () => {
    const table = finalStandings(lg, start - 1);
    expect(table.flat(2)).toHaveLength(32);
    expect(table.flat(2).filter((r) => r.seed !== undefined)).toHaveLength(14);
    const cls = draftClass(lg, start);
    expect(cls.map((p) => p.draft!.pick)).toEqual(cls.map((_, i) => i + 1));
    const hows = new Set<string>();
    for (const t of lg.teams)
      for (const p of teamPlayers(lg, t.id)) {
        const a = acquisition(lg, p);
        hows.add(a.how);
        if (a.how === 'draft') expect(p.draft!.season).toBe(start);
        if (a.how === 'fa' || a.how === 'resign') expect(p.contract!.signedSeason).toBe(start);
      }
    expect([...hows].sort()).toEqual(expect.arrayContaining(['draft', 'fa', 'original', 'resign']));
    const gone = lg.teams.flatMap((t) => departures(lg, t.id));
    expect(gone.length).toBeGreaterThan(100);
    for (const d of gone) expect(d.p.teamId === null || d.p.teamId !== d.p.stats[start - 1]!.teamId).toBe(true);
  });

  it('is deterministic for a seed', () => {
    const again = JSON.stringify(generateLeague('prior-season'));
    expect(again === JSON.stringify(lg)).toBe(true);
  });

  it('picking a team sets the owner goal without regenerating the season', () => {
    const l = generateLeague('prior-pick');
    const prospects = Object.values(l.players).filter((p) => p.status === 'prospect').length;
    const games = JSON.stringify(l.games);
    setUserTeam(l, asTeamId(7));
    expect(l.userTeamId).toBe(7);
    expect(coachOf(l).goal.text).not.toBe('');
    expect(Object.values(l.players).filter((p) => p.status === 'prospect').length).toBe(prospects);
    expect(JSON.stringify(l.games)).toBe(games);
    expect(l.teams[7]!.block).toEqual({});
  });
});

describe('generation tuning', () => {
  const starterOvrs = (lg: League) =>
    lg.teams.map((t) => {
      const s = teamPlayers(lg, t.id).filter((p) => t.depth[p.pos]?.slice(0, football.starters[p.pos]).includes(p.id));
      return s.reduce((a, p) => a + posOverall(football, p.ratings, p.pos), 0) / s.length;
    });
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
  const gen = (tuning: Partial<GenTuning>, seed = 'tune') => generateLeague(seed, 'x', { priorSeason: false, tuning });

  it('default tuning matches no tuning, and a tuned league is deterministic', () => {
    expect(JSON.stringify(gen(defaultTuning()))).toBe(JSON.stringify(generateLeague('tune', 'x', { priorSeason: false })));
    expect(JSON.stringify(gen({ talentShift: 3, teamTalentSd: 5 }))).toBe(JSON.stringify(gen({ talentShift: 3, teamTalentSd: 5 })));
  });

  it('talent shift, parity, age and cap fill move the rosters the right way', () => {
    const base = gen({});
    expect(mean(starterOvrs(gen({ talentShift: 3 })))).toBeGreaterThan(mean(starterOvrs(base)) + 1.5);
    expect(sd(starterOvrs(gen({ teamTalentSd: 5 })))).toBeGreaterThan(sd(starterOvrs(gen({ teamTalentSd: 0.5 }))));
    const ages = (lg: League) =>
      mean(
        Object.values(lg.players)
          .filter((p) => p.teamId !== null)
          .map((p) => p.age),
      );
    expect(ages(gen({ ageShift: 2 }))).toBeGreaterThan(ages(gen({ ageShift: -2 })) + 2);
    const pay = (lg: League) => mean(lg.teams.map((t) => payroll(lg, t.id)));
    expect(pay(gen({ capFill: [0.7, 0.82] }))).toBeLessThan(pay(gen({ capFill: [0.94, 0.99] })));
  });

  it('draft strength persists and shifts the class drafted before the user arrives', () => {
    const prospects = (lg: League) => Object.values(lg.players).filter((p) => p.status === 'prospect');
    const pot = (lg: League) => mean(prospects(lg).map((p) => p.potential));
    const base = gen({});
    const loaded = gen({ draftStrength: 6 });
    expect(base.settings.draftStrength).toBe(0);
    expect(loaded.settings.draftStrength).toBe(6);
    expect(pot(loaded)).toBeGreaterThan(pot(base) + 4);
    expect(pot(gen({ draftStrength: -3 }))).toBeLessThan(pot(base) - 2);
  });
});
