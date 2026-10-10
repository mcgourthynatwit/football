// The farm system (club/farm.ts, PLAN §16.6 R7): levels, the ETA, everyday playing time, the cost of rushing a
// prospect, user call-ups and send-downs, and the rankings.
import { describe, expect, it } from 'vitest';
import { testLeague } from '../../../test/fixtures';
import {
  applyMinorDeal,
  minorDealProblem,
  applyCallUp,
  applySendDown,
  eta,
  farmLevel,
  farmRankings,
  isProspect,
  rushedBy,
  setFarmPriority,
  topProspects,
} from '../../engine/club/farm';
import { Rng } from '../../engine/core/rng';
import { setUserTeam } from '../../engine/gen/league';
import { asTeamId } from '../../engine/ids';
import { progressPlayer } from '../../engine/offseason/progression';
import { posOverall } from '../../engine/ratings';
import { callUp, farmPlayers, rosterLimit, rosterSize, rosterChanged, teamPlayers } from '../../engine/roster';
import { rulesOf, sportOf } from '../../engine/sport';
import type { Player } from '../../engine/types';
import { farmSeason } from './farm';
import { askingAav } from '../../engine/offseason/market';
import { perceivedOverall } from '../../engine/perception';
import { bbLine } from './types';

const league = () => testLeague('bb-farm', 'You', { sport: 'baseball', priorSeason: false });

describe('baseball farm', () => {
  it('starts every club with a farm spread across the levels, and ranks prospects and farms', () => {
    const l = league();
    const farm = rulesOf(l).farm!;
    const levels = new Set<number>();
    for (const t of l.teams) {
      const f = farmPlayers(l, t.id);
      expect(f.length).toBe(farm.max - rulesOf(l).draftRounds);
      for (const p of f) levels.add(farmLevel(l, t.id, p));
    }
    expect(levels.size).toBe(farm.levels.length);
    const top = topProspects(l);
    expect(top.length).toBe(100);
    expect(top.every((r) => isProspect(l, r.p))).toBe(true);
    expect(top[0]!.score).toBeGreaterThanOrEqual(top[99]!.score);
    const farms = farmRankings(l);
    expect(farms.map((r) => r.rank)).toEqual(l.teams.map((_, i) => i + 1));
  });

  it('projects nearer ETAs for prospects closer to ready', () => {
    const l = league();
    const t = l.teams[0]!;
    const years = (p: Player) => {
      const e = eta(l, t.id, p);
      return e === 'ready' ? 0 : e ? e[0] - l.season : 99;
    };
    const f = farmPlayers(l, t.id).sort((a, b) => farmLevel(l, t.id, b) - farmLevel(l, t.id, a));
    const hi = f.filter((p) => farmLevel(l, t.id, p) >= 2);
    const lo = f.filter((p) => farmLevel(l, t.id, p) === 0);
    const mean = (ps: Player[]) => ps.reduce((s, p) => s + Math.min(7, years(p)), 0) / Math.max(1, ps.length);
    expect(hi.length && lo.length).toBeTruthy();
    expect(mean(hi)).toBeLessThan(mean(lo));
  });

  it('plays a priority prospect more, which grows him faster on average', () => {
    const l = league();
    const sp = sportOf(l);
    const p = farmPlayers(l, l.teams[0]!.id).find((x) => x.pos !== 'SP' && x.pos !== 'RP' && x.age <= 21)!;
    const full = bbLine(farmSeason(l, p, 1, 1, new Rng('a')) as never);
    const part = bbLine(farmSeason(l, p, 1, rulesOf(l).farm!.share.normal, new Rng('a')) as never);
    expect(full.pa).toBeGreaterThan(part.pa);
    let gainFull = 0;
    let gainPart = 0;
    for (let i = 0; i < 200; i++) {
      const a = structuredClone(p);
      const b = structuredClone(p);
      gainFull += progressPlayer(sp, a, new Rng(`d${i}`), sp.stats.playingShare(p.pos, full as never));
      gainPart += progressPlayer(sp, b, new Rng(`d${i}`), sp.stats.playingShare(p.pos, part as never));
    }
    expect(gainFull).toBeGreaterThan(gainPart);
  });

  it('caps everyday prospects, and only farm players qualify', () => {
    const l = league();
    const t = l.teams[0]!;
    const f = farmPlayers(l, t.id);
    const max = rulesOf(l).farm!.priorityMax;
    for (let i = 0; i < max; i++) expect(setFarmPriority(l, t, f[i]!.id, true)).toBeNull();
    expect(setFarmPriority(l, t, f[max]!.id, true)).toMatch(/prioritize/);
    expect(setFarmPriority(l, t, f[0]!.id, false)).toBeNull();
    expect(t.farmPriority.length).toBe(max - 1);
  });

  it('a raw prospect on the active roster is rushed; one near ready is not', () => {
    const l = league();
    const sp = sportOf(l);
    const t = l.teams[0]!;
    const f = farmPlayers(l, t.id).sort((a, b) => posOverall(sp, a.ratings, a.pos) - posOverall(sp, b.ratings, b.pos));
    const raw = f[0]!;
    expect(rushedBy(l, raw, posOverall(sp, raw.ratings, raw.pos))).toBe(0); // in the farm, he's where he belongs
    raw.status = 'active';
    rosterChanged(l);
    if (raw.age < sp.peakAge[raw.pos] + raw.dev.peak) expect(rushedBy(l, raw, posOverall(sp, raw.ratings, raw.pos))).toBeGreaterThan(0);
    const vet = teamPlayers(l, t.id).find((p) => p.age >= 30)!;
    expect(rushedBy(l, vet, posOverall(sp, vet.ratings, vet.pos))).toBe(0);
  });

  it('calls up only into an open roster spot, and sends down only young players into an open farm spot', () => {
    const l = league();
    setUserTeam(l, asTeamId(2));
    const t = l.teams[2]!;
    const farm = rulesOf(l).farm!;
    const prospect = farmPlayers(l, t.id)[0]!;
    l.phase = 'regular'; // in season: the 26-man limit
    for (const p of farmPlayers(l, t.id)) {
      if (rosterSize(l, t.id) >= rosterLimit(l)) break;
      if (p !== prospect) callUp(l, p); // fills the active roster
    }
    expect(rosterSize(l, t.id)).toBe(rosterLimit(l));
    expect(applyCallUp(l, prospect)).toMatch(/full/);
    const old = teamPlayers(l, t.id).find((p) => p.age > farm.optionAge)!;
    expect(applySendDown(l, old)).toMatch(/option age/);
    const young = teamPlayers(l, t.id).find((p) => p.age <= farm.optionAge)!;
    expect(applySendDown(l, young)).toBeNull();
    expect(young.status).toBe('farm');
    expect(applyCallUp(l, prospect)).toBeNull();
    expect(prospect.status).toBe('active');
  });

  it('signs a raw free agent to a minor-league deal into the farm, but not a ready one', () => {
    const l = league();
    const t = l.teams[1]!;
    const farm = rulesOf(l).farm!;
    while (farmPlayers(l, t.id).length >= farm.max) farmPlayers(l, t.id)[0]!.status = 'retired';
    rosterChanged(l);
    const fas = Object.values(l.players).filter((p) => p.status === 'fa');
    const raw = fas.find((p) => !minorDealProblem(l, t.id, p))!;
    expect(raw).toBeDefined();
    expect(applyMinorDeal(l, t.id, raw)).toBeNull();
    expect(raw.status).toBe('farm');
    expect(raw.teamId).toBe(t.id);
    const ready = fas.find((p) => p.status === 'fa' && perceivedOverall(l, t.id, p).mean >= farm.ready);
    if (ready) expect(minorDealProblem(l, t.id, ready)).toMatch(/big-league/);
  });

  it('an unproven free agent asks far less than a proven one with the same read', () => {
    const l = league();
    const p = Object.values(l.players)
      .filter((x) => x.status === 'fa' && x.experience >= rulesOf(l).proven.years)
      .sort((a, b) => askingAav(l, b) - askingAav(l, a))[0]!;
    const vet = askingAav(l, p);
    const rookie = askingAav(l, { ...p, experience: 0 });
    expect(rookie).toBeLessThan(vet);
  });
});
