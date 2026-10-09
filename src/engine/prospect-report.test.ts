import { describe, expect, it } from 'vitest';
import { CONFIG } from './config/balance';
import { invalidateCaches } from './core/cache';
import { Rng } from './core/rng';
import { setUserTeam } from './gen/league';
import { testLeague } from '../../test/fixtures';
import { generateDraftClass } from '../sports/football/gen';
import { consensusBoard } from './offseason/draft';
import { MEDIA } from './perception';
import { projectedRound, projectionTier, scoutingNotes, tierFor } from './prospect-report';
import { athleticScore } from '../sports/football/combine';
import { posOverall } from './ratings';
import { football } from '../sports/football';
import { asTeamId } from './ids';

describe('projection tiers', () => {
  it('are ordered best-first and cap specialists', () => {
    const mins = CONFIG.prospects.tiers.map((t) => t.min);
    expect([...mins].sort((a, b) => b - a)).toEqual(mins);
    expect(tierFor(99).id).toBe('lifetime');
    expect(tierFor(96.5).id).toBe('generational');
    expect(tierFor(99, true).id).toBe('elite');
    expect(tierFor(10).id).toBe('longshot');
    expect(projectedRound(4, 32)).toBe('Top 10');
    expect(projectedRound(40, 32)).toBe('Round 2');
    expect(projectedRound(260, 32)).toBe('Undrafted');
  });

  // The consensus label tracks true potential on average, stays rare at the top, and still misses:
  // some hyped prospects are busts and some late-board prospects are gems.
  it('are rare at the top, track potential, and leave room for busts and gems', () => {
    const lg = testLeague('tiers', 'x', { priorSeason: false });
    const classes = 15;
    const byTier = new Map<string, number[]>();
    let generational = 0;
    let lifetime = 0;
    let top = 0;
    let busts = 0;
    let gems = 0;
    for (let c = 0; c < classes; c++) {
      for (const p of Object.values(lg.players)) if (p.status === 'prospect') delete lg.players[p.id];
      invalidateCaches();
      for (const p of generateDraftClass(football, new Rng(`tiers-${c}`), 1_000_000 + c * 1000)) lg.players[p.id] = p;
      consensusBoard(lg).forEach((p, i) => {
        const t = projectionTier(lg, MEDIA, p);
        byTier.set(t.id, [...(byTier.get(t.id) ?? []), p.potential]);
        if (t.id === 'generational') generational++;
        if (t.id === 'lifetime') lifetime++;
        if (t.rank <= 2) top++;
        if (t.rank <= 3 && p.potential < 75) busts++;
        if (i >= 96 && i < 224 && p.potential >= 80) gems++;
      });
    }
    expect(lifetime).toBe(0); // unmeasured: the tape alone never earns it
    expect(generational / classes).toBeGreaterThan(0.05);
    expect(generational / classes).toBeLessThan(0.8);
    expect(top / classes).toBeGreaterThan(1);
    expect(top / classes).toBeLessThan(4.5);
    const mean = (id: string) => {
      const a = byTier.get(id) ?? [];
      return a.reduce((s, x) => s + x, 0) / a.length;
    };
    const order = ['elite', 'quality', 'starter', 'rotational', 'backup'];
    for (let i = 1; i < order.length; i++) expect(mean(order[i - 1]!)).toBeGreaterThan(mean(order[i]!));
    expect(busts).toBeGreaterThan(0);
    expect(gems).toBeGreaterThan(classes);
  });

  it('writes notes from perception, deterministically', () => {
    const lg = testLeague('notes', 'x', { priorSeason: false });
    setUserTeam(lg, asTeamId(0));
    const board = consensusBoard(lg);
    const a = board.slice(0, 40).map((p) => scoutingNotes(lg, lg.userTeamId, p));
    invalidateCaches();
    expect(board.slice(0, 40).map((p) => scoutingNotes(lg, lg.userTeamId, p))).toEqual(a);
    expect(a.flat().length).toBeGreaterThan(40);
    expect(a.flat().some((n) => n.tone === 'good')).toBe(true);
    expect(a.flat().some((n) => n.tone === 'bad')).toBe(true);
  });

  // Once-in-a-lifetime is the phenom tier: very rare, and only once the combine backs up the tape.
  it('reserves once-in-a-lifetime for measured phenoms', () => {
    const lg = testLeague('lifetime', 'x', { priorSeason: false });
    let phenom = null;
    for (let c = 0; c < 400 && !phenom; c++) {
      const cls = generateDraftClass(football, new Rng(`life-${c}`), 2_000_000 + c * 1000);
      if (cls[0]!.potential >= CONFIG.gen.phenomPot && cls[0]!.age === 21 && posOverall(football, cls[0]!.ratings, cls[0]!.pos) >= CONFIG.gen.phenomOvr[0]) {
        phenom = cls;
        for (const p of cls) lg.players[p.id] = p;
      }
    }
    expect(phenom).not.toBeNull();
    const p = phenom![0]!;
    invalidateCaches();
    expect(projectionTier(lg, MEDIA, p).id).not.toBe('lifetime');
    for (const x of phenom!) x.measured = true;
    invalidateCaches();
    expect(athleticScore(lg, p)!).toBeGreaterThanOrEqual(CONFIG.prospects.lifetimeAthletic - 1.5);
    expect(['lifetime', 'generational', 'all-pro']).toContain(projectionTier(lg, MEDIA, p).id);
  });
});
