import { describe, expect, it } from 'vitest';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { currentPick, runDraftUntilUser, setupDraft, simOnePick } from '../offseason/draft';
import type { League } from '../types';
import { applyPickDeal, remainingDraftPicks, tradeDownOffers, tradeUpOffers } from './draft-trade';
import { evaluateTrade, pickValue, teamAssets } from './trade';
import { asTeamId } from '../ids';

function draftLeague(seed: string): League {
  const lg = testLeague(seed);
  setUserTeam(lg, asTeamId(0));
  // These tests are about pick value, not the cap: make sure a first-round rookie deal always fits.
  lg.teams[0]!.capBonus = 60_000;
  lg.phase = 'draft';
  setupDraft(lg);
  return lg;
}

describe('draft-day pick trades', () => {
  const lg = draftLeague('draft-trades');

  it('sims exactly one pick at a time', () => {
    const l = draftLeague('draft-sim-one');
    const first = currentPick(l)!;
    simOnePick(l);
    expect(l.draft!.index).toBe(1);
    expect(l.draft!.log[0]!.pickId).toBe(first.id);
    expect(l.draft!.log[0]!.teamId).toBe(first.owner);
  });

  it('trading up for the pick on the clock puts the user on the clock, and the owner clears its margin', () => {
    runDraftUntilUser(lg);
    while (currentPick(lg)!.owner === 0) simOnePick(lg); // want an AI team on the clock
    const offers = tradeUpOffers(lg);
    expect(offers[0]!.target.id).toBe(currentPick(lg)!.id);
    const deal = offers.find((o) => o.deal)?.deal;
    expect(deal).toBeTruthy();
    for (const pk of deal!.give) expect(pk.owner).toBe(0);
    const ev = applyPickDeal(lg, deal!);
    expect(ev.accept).toBe(true);
    expect(ev.valueIn).toBeGreaterThanOrEqual(ev.needed);
    if (offers[0]!.deal === deal) expect(currentPick(lg)!.owner).toBe(0);
    for (const pk of deal!.give) expect(pk.owner).toBe(deal!.teamId);
  });

  it('trade-down offers send a later pick in this draft and each clears the AI margin', () => {
    const l = draftLeague('draft-trade-down');
    runDraftUntilUser(l);
    const mine = currentPick(l)!;
    expect(mine.owner).toBe(0);
    const rows = tradeDownOffers(l, mine.id, mine.overall! + 3, mine.overall! + 6);
    // One row per other team's pick in the chosen slots, in order, each deal built around that pick.
    expect(rows.map((r) => r.target.overall)).toEqual(
      remainingDraftPicks(l)
        .filter((pk) => pk.owner !== 0 && pk.overall! >= mine.overall! + 3 && pk.overall! <= mine.overall! + 6)
        .map((pk) => pk.overall),
    );
    for (const r of rows) if (r.deal) expect(r.deal.get).toContain(r.target);
    const offers = rows.flatMap((o) => (o.deal ? [o.deal] : []));
    expect(offers.length).toBeGreaterThan(0);
    for (const d of offers) {
      expect(d.give.map((pk) => pk.id)).toEqual([mine.id]);
      expect(d.get.some((pk) => pk.season === mine.season && pk.overall! > mine.overall!)).toBe(true);
      const ev = evaluateTrade(
        l,
        d.teamId,
        asTeamId(0),
        [{ kind: 'pick', id: mine.id }],
        d.get.map((pk) => ({ kind: 'pick' as const, id: pk.id })),
      );
      expect(ev.accept).toBe(true);
    }
    const best = offers[0]!;
    applyPickDeal(l, best);
    expect(currentPick(l)!.owner).toBe(best.teamId);
  });

  it('a round trip down and back up loses value in the user’s own view', () => {
    const l = draftLeague('draft-round-trip');
    runDraftUntilUser(l);
    const mine = currentPick(l)!;
    const before = teamAssets(l, asTeamId(0)).reduce(
      (s, a) =>
        s +
        (a.kind === 'pick'
          ? pickValue(
              l,
              l.picks.find((p) => p.id === a.id)!,
              asTeamId(0),
            )
          : 0),
      0,
    );
    const down = tradeDownOffers(l, mine.id, mine.overall! + 1, mine.overall! + 8).find((o) => o.deal)!.deal!;
    applyPickDeal(l, down);
    const back = tradeUpOffers(l).find((o) => o.target.id === mine.id)?.deal;
    if (back) applyPickDeal(l, back);
    const after = teamAssets(l, asTeamId(0)).reduce(
      (s, a) =>
        s +
        (a.kind === 'pick'
          ? pickValue(
              l,
              l.picks.find((p) => p.id === a.id)!,
              asTeamId(0),
            )
          : 0),
      0,
    );
    expect(after).toBeLessThan(before);
  });

  it('spent picks are off the table', () => {
    const l = draftLeague('draft-spent');
    const first = currentPick(l)!;
    simOnePick(l);
    expect(teamAssets(l, first.owner).some((a) => a.kind === 'pick' && a.id === first.id)).toBe(false);
    expect(remainingDraftPicks(l).some((pk) => pk.id === first.id)).toBe(false);
    const other = asTeamId(first.owner === 0 ? 1 : 0);
    const their = teamAssets(l, other).find((a) => a.kind === 'pick')!;
    const ev = evaluateTrade(l, first.owner, other, [their], [{ kind: 'pick', id: first.id }]);
    expect(ev.accept).toBe(false);
    expect(ev.reason).toMatch(/already been used/);
  });
});
