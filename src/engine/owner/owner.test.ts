import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config/balance';
import { autoResolveEvents } from '../events/events';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { advance } from '../season/flow';
import { devCoaching, faAppeal } from '../staff/staff';
import type { League } from '../types';
import { progressPlayer } from '../offseason/progression';
import { posOverall } from '../ratings';
import { Rng } from '../core/rng';
import {
  applyOwnerWeek,
  facilityUpkeep,
  borrow,
  forecastGate,
  franchiseValue,
  newOwner,
  openOwnerProjects,
  ownerOf,
  refTicket,
  scaleBackFacility,
  setTicketPrice,
  startOwner,
  startProject,
  sumLines,
  threatenRelocation,
  upgradeFacility,
  upgradeOwnerSave,
} from './owner';
import { football } from '../../sports/football';
import { applyFacilityMedical, facilityBaseline, facilityGrowth, facilityLevel } from '../club/facilities';
import { marketOf } from '../club/market';
import { stayOnJob } from '../modes/mode';
import { asTeamId } from '../ids';

const O = CONFIG.ownerMode;

function ownerLeague(seed = 'owner', team = asTeamId(5)): League {
  const l = testLeague(seed, 'Me', { priorSeason: false });
  setUserTeam(l, team);
  startOwner(l, team);
  return l;
}

/** Advance (auto-resolving every event) until `stop` holds. */
function runUntil(l: League, stop: (l: League) => boolean, max = 80) {
  for (let i = 0; i < max && !stop(l); i++) {
    autoResolveEvents(l);
    const r = advance(l);
    if (!r.ok) break;
  }
}

const toSeasonEnd = (l: League) => runUntil(l, (x) => x.phase === 'seasonEnd' || x.phase === 'fired');

describe('owner mode', () => {
  it('starts with the user team, a market, a stadium and the previous owner’s sponsors', () => {
    const l = ownerLeague();
    const o = ownerOf(l)!;
    expect(l.mode).toBe('owner');
    expect(o.teamId).toBe(l.userTeamId);
    expect(o.market).toBeGreaterThanOrEqual(CONFIG.clubMarket.range[0]);
    expect(o.market).toBeLessThanOrEqual(CONFIG.clubMarket.range[1]);
    expect(o.stadium.capacity).toBeGreaterThanOrEqual(O.stadium.capacity[0]);
    expect(o.sponsors.map((s) => s.kind).sort()).toEqual(['naming', 'patch', 'pouring']);
    expect(o.prices.ticket).toBe(refTicket(l, o.market));
  });

  it('a clean season keeps the books exact, in integer $K, and makes a modest profit', () => {
    const l = ownerLeague();
    const o = ownerOf(l)!;
    const cash0 = o.cash;
    toSeasonEnd(l);
    const h = o.history.at(-1)!;
    expect(h).toBeDefined();
    for (const v of [...Object.values(h.rev), ...Object.values(h.cost), o.cash]) expect(Number.isInteger(v)).toBe(true);
    // Every dollar in or out went through the ledger (no borrowing happened).
    expect(o.debt).toBe(0);
    expect(o.cash - cash0).toBe(sumLines(h.rev) - sumLines(h.cost));
    expect(h.profit).toBe(sumLines(h.rev) - sumLines(h.cost));
    // Payroll is the biggest cost, media the biggest revenue; a typical club clears a profit but not a fortune.
    expect(h.cost.players).toBeGreaterThanOrEqual(Math.round(l.cap * O.salaryFloor) - 1);
    expect(h.rev.media).toBe(Math.max(...Object.values(h.rev).map((x) => x ?? 0)));
    expect(h.profit).toBeGreaterThan(-60_000);
    expect(h.profit).toBeLessThan(120_000);
    expect(o.gates.length).toBeGreaterThanOrEqual(8);
    expect(h.value).toBeGreaterThan(0);
    // Coach-mode events voiced by the owner never fire when you are the owner.
    const events = l.news.filter((n) => n.kind === 'event').map((n) => n.text);
    expect(events.some((t) => t.startsWith('The Owner Has Thoughts') || t.startsWith('Summoned Upstairs'))).toBe(false);
  });

  it('is deterministic: the same seed and choices give the same books', () => {
    const a = ownerLeague('det');
    const b = ownerLeague('det');
    for (const l of [a, b]) {
      setTicketPrice(l, 150);
      runUntil(l, (x) => x.phase === 'regular' && x.week >= 8);
    }
    expect(a.owner!.gates).toEqual(b.owner!.gates);
    expect(a.owner!.rev).toEqual(b.owner!.rev);
    expect(a.owner!.cost).toEqual(b.owner!.cost);
    expect(a.owner!.cash).toBe(b.owner!.cash);
    expect(a.coach.fans).toBe(b.coach.fans);
  });

  it('coach mode never touches the owner books', () => {
    const l = testLeague('coach', 'Me', { priorSeason: false });
    setUserTeam(l, asTeamId(3));
    runUntil(l, (x) => x.phase === 'regular' && x.week >= 3);
    expect(l.owner).toBeUndefined();
    expect(ownerOf(l)).toBeNull();
    applyOwnerWeek(l); // a no-op without an owner
    expect(l.owner).toBeUndefined();
  });

  it('ticket demand falls with price, and gouging past a sellout loses gate money', () => {
    const l = ownerLeague();
    const o = ownerOf(l)!;
    const ref = refTicket(l, o.market);
    const at = (m: number) => forecastGate(l, o, { ticket: Math.round(ref * m) });
    const prices = [0.7, 0.9, 1, 1.2, 1.5, 2];
    for (let i = 1; i < prices.length; i++) expect(at(prices[i]!).demand).toBeLessThan(at(prices[i - 1]!).demand);
    expect(at(2).net).toBeLessThan(at(1).net);
    expect(at(0.7).attendance).toBe(o.stadium.capacity);
  });

  it('pricing above the fair price costs fans at home games', () => {
    const cheap = ownerLeague('fans');
    const dear = ownerLeague('fans');
    setTicketPrice(dear, refTicket(dear, dear.owner!.market) * 1.6);
    for (const l of [cheap, dear]) runUntil(l, (x) => x.phase === 'regular' && x.week >= 10);
    expect(dear.coach.fans).toBeLessThan(cheap.coach.fans);
    const avg = (l: League) => l.owner!.gates.reduce((s, g) => s + g.attendance, 0) / l.owner!.gates.length;
    expect(avg(dear)).toBeLessThan(avg(cheap));
  });

  it('pays the salary floor shortfall when player spending comes in low', () => {
    const l = ownerLeague('floor');
    for (const id in l.players) {
      const p = l.players[id]!;
      if (p.teamId === l.userTeamId && p.contract) p.contract = { ...p.contract, salary: 100, proration: 0 };
    }
    toSeasonEnd(l);
    expect(l.owner!.history.at(-1)!.cost.players).toBe(Math.round(l.cap * O.salaryFloor));
  });

  it('older saves lose the off-book schemes: money folds into "other", heat and scheme state go', () => {
    const l = ownerLeague('legacy');
    const o = ownerOf(l)!;
    const legacy = o as unknown as Record<string, unknown>;
    Object.assign(legacy, { heat: 40, schemes: ['skim'], unlocked: ['intel'], take: { skim: 900 }, strikes: 2, forced: 'banned' });
    (o.budgets as Record<string, number>).legal = 2;
    (o.suppliers as Record<string, string>).merch = 'sweatshop';
    (o.rev as Record<string, number>).dark = 700;
    o.rev.other = 100;
    (o.cost as Record<string, number>).fines = 300;
    (o.cost as Record<string, number>).offbook = 50;
    o.history.push({ season: 1999, rev: { dark: 10 } as never, cost: { fines: 5 } as never, profit: 5, value: 1, attendance: 1, fans: 50, heat: 12 } as never);
    (o.sponsors[0] as unknown as Record<string, unknown>).shady = true;
    l.events.push({ uid: l.nextEventId++, defId: 'ow_probe', title: 't', icon: 'shield', body: '', choices: [], ctx: {} });
    upgradeOwnerSave(l);
    for (const f of ['heat', 'schemes', 'unlocked', 'take', 'strikes']) expect(legacy[f]).toBeUndefined();
    expect(o.forced).toBe('insolvent');
    expect(o.budgets).not.toHaveProperty('legal');
    expect(o.suppliers.merch).toBe('discount');
    expect(o.rev).toEqual(expect.objectContaining({ other: 800 }));
    expect(o.rev).not.toHaveProperty('dark');
    expect(o.cost.other).toBe(350);
    expect(o.history.at(-1)!.rev.other).toBe(10);
    expect(o.history.at(-1)!.cost.other).toBe(5);
    expect(o.history.at(-1)).not.toHaveProperty('heat');
    expect(o.sponsors[0]).not.toHaveProperty('shady');
    expect(l.events.some((e) => e.defId === 'ow_probe')).toBe(false);
  });

  it('every club has facilities: a stable hidden level around average, higher in big markets', () => {
    const l = testLeague('fac', 'Me', { priorSeason: false });
    const F = CONFIG.facilities;
    const levels = l.teams.flatMap((t) => (['training', 'medical', 'players', 'scouting'] as const).map((id) => ({ t: t.id, lvl: facilityLevel(l, t.id, id) })));
    for (const x of levels) expect(x.lvl).toBeGreaterThanOrEqual(0);
    for (const x of levels) expect(x.lvl).toBeLessThanOrEqual(F.maxLevel);
    const mean = levels.reduce((s, x) => s + x.lvl, 0) / levels.length;
    expect(Math.abs(mean - F.neutral)).toBeLessThan(0.5);
    const byMarket = [...l.teams].sort((a, b) => marketOf(l, a.id) - marketOf(l, b.id));
    const avg = (ts: typeof l.teams) => levels.filter((x) => ts.some((t) => t.id === x.t)).reduce((s, x) => s + x.lvl, 0) / (ts.length * 4);
    expect(avg(byMarket.slice(-8))).toBeGreaterThan(avg(byMarket.slice(0, 8)));
    expect(facilityLevel(l, asTeamId(3), 'training')).toBe(facilityBaseline(l, asTeamId(3), 'training'));
  });

  it('a new owner inherits the club’s facilities; upgrades are paid up front and open with the preseason', () => {
    const l = ownerLeague('upg');
    const o = ownerOf(l)!;
    expect(o.facilities.training).toBe(facilityBaseline(l, o.teamId, 'training'));
    o.facilities.training = 1;
    o.cash = 1_000_000;
    const cash = o.cash;
    const upkeep = facilityUpkeep(l, o);
    expect(upgradeFacility(l, 'training')).toBeNull();
    expect(upgradeFacility(l, 'training')).not.toBeNull(); // one level at a time
    expect(o.cash).toBeLessThan(cash);
    expect(o.facilities.training).toBe(1);
    expect(scaleBackFacility(l, 'training')).not.toBeNull(); // not mid-build
    l.season++;
    openOwnerProjects(l);
    expect(o.facilities.training).toBe(2);
    expect(facilityUpkeep(l, o)).toBeGreaterThan(upkeep);
    expect(scaleBackFacility(l, 'training')).toBeNull();
    expect(o.facilities.training).toBe(1);
    o.facilities.training = CONFIG.facilities.maxLevel;
    expect(upgradeFacility(l, 'training')).not.toBeNull();
  });

  it('better facilities mean faster development, a happier and more attractive club, and quicker recoveries', () => {
    const l = ownerLeague('eff');
    const o = ownerOf(l)!;
    const p = Object.values(l.players).find((x) => x.teamId === o.teamId && x.status === 'active')!;
    const fa = Object.values(l.players).find((x) => x.status === 'fa') ?? p;
    const at = (id: 'training' | 'players', lvl: number) => {
      o.facilities[id] = lvl;
      return id === 'training' ? devCoaching(l, p).edge : faAppeal(l, fa, o.teamId);
    };
    expect(at('training', 5)).toBeGreaterThan(at('training', 2));
    expect(at('training', 2)).toBeGreaterThan(at('training', 0));
    expect(at('players', 5)).toBeGreaterThan(at('players', 0));
    // Sports medicine: the same injuries, over the same weeks, heal faster at level 5 than at level 0.
    const weeksOut = (lvl: number) => {
      const x = ownerLeague('med');
      x.owner!.facilities.medical = lvl;
      const hurt = Object.values(x.players).filter((q) => q.teamId === x.owner!.teamId && q.status === 'active');
      for (const q of hurt) q.injury = { weeks: 8, desc: 'sprain', fresh: false };
      for (let w = 0; w < 6; w++) {
        x.week = w + 1;
        applyFacilityMedical(x);
      }
      return hurt.reduce((s, q) => s + (q.injury?.weeks ?? 0), 0);
    };
    expect(weeksOut(5)).toBeLessThan(weeksOut(2));
    expect(weeksOut(2)).toBeLessThan(weeksOut(0));
  });

  it('a top training center builds a clearly better young roster over three seasons than a bare one', () => {
    const l = ownerLeague('grow');
    const o = ownerOf(l)!;
    const young = Object.values(l.players).filter((p) => p.status === 'active' && p.age <= 23);
    const gain = (lvl: number) => {
      o.facilities.training = lvl;
      let d = 0;
      for (const p0 of young) {
        const p = structuredClone(p0);
        p.teamId = o.teamId;
        const before = posOverall(football, p.ratings, p.pos);
        for (let y = 0; y < 3; y++) {
          progressPlayer(football, p, new Rng('grow').fork(p.id, y), 14, devCoaching(l, p), facilityGrowth(l, o.teamId));
          p.age++;
        }
        d += posOverall(football, p.ratings, p.pos) - before;
      }
      return d / young.length;
    };
    // Same players, same luck: only the facility differs. Top vs bottom should be several overall points.
    expect(gain(5) - gain(2)).toBeGreaterThan(2);
    expect(gain(2) - gain(0)).toBeGreaterThan(1.5);
  });

  it('older saves get facilities from their old budgets and training complex', () => {
    const l = ownerLeague('legacy-fac');
    const o = ownerOf(l)!;
    const base = facilityBaseline(l, o.teamId, 'medical');
    delete (o as unknown as Record<string, unknown>).facilities;
    Object.assign(o.budgets, { medical: 3, facilities: 0, scouting: 1 });
    (o.stadium as unknown as Record<string, unknown>).complex = true;
    upgradeOwnerSave(l);
    expect(o.facilities.medical).toBe(Math.min(CONFIG.facilities.maxLevel, base + 2 + 1));
    expect(o.facilities.training).toBe(Math.min(CONFIG.facilities.maxLevel, facilityBaseline(l, o.teamId, 'training') + 1));
    expect(o.facilities.players).toBe(Math.max(0, facilityBaseline(l, o.teamId, 'players') - 1));
    expect(o.budgets).toEqual({ marketing: 1 });
    expect(o.stadium).not.toHaveProperty('complex');
  });

  it('insolvency forces a sale at season’s end; a bailout keeps the club', () => {
    const l = ownerLeague('broke');
    const o = ownerOf(l)!;
    o.cash = -5_000_000;
    toSeasonEnd(l);
    expect(o.forced).toBe('insolvent');
    expect(l.phase).toBe('fired');
    stayOnJob(l);
    expect(l.phase).toBe('seasonEnd');
    expect(o.forced).toBeUndefined();
    expect(o.cash).toBeGreaterThan(0);
  });

  it('borrowing is capped by the credit line', () => {
    const l = ownerLeague();
    const o = ownerOf(l)!;
    const limit = Math.round(franchiseValue(l, o) * O.creditLtv);
    for (let i = 0; i < 100; i++) borrow(l, 50_000);
    expect(o.debt).toBeLessThanOrEqual(limit + 1);
    expect(borrow(l, 1_000)).not.toBeNull();
  });

  it('projects are paid up front and open the next season; relocation threats have a cooldown', () => {
    const l = ownerLeague('build');
    const o = ownerOf(l)!;
    o.cash = 1_000_000;
    const seats = o.stadium.capacity;
    expect(startProject(l, 'seats')).toBeNull();
    expect(startProject(l, 'seats')).not.toBeNull();
    expect(o.stadium.capacity).toBe(seats);
    expect(l.phase).toBe('preseason');
    expect(threatenRelocation(l).ok).toBe(true);
    expect(threatenRelocation(l).ok).toBe(false); // cooldown
    runUntil(l, (x) => x.phase === 'regular');
    expect(threatenRelocation(l).ok).toBe(false); // in-season
    openOwnerProjects(l);
    expect(o.stadium.capacity).toBe(seats); // not this season
    l.season++;
    openOwnerProjects(l);
    expect(o.stadium.capacity).toBe(seats + O.projects.seats.seats);
    expect(o.projects).toEqual([]);
  });

  it('a preview owner state leaves the league untouched', () => {
    const l = testLeague('preview', 'Me', { priorSeason: false });
    const before = JSON.stringify(l);
    newOwner(l, asTeamId(4));
    expect(JSON.stringify(l)).toBe(before);
  });
});
