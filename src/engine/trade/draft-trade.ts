// Draft-day pick trades from the draft room: the user moves up into an AI team's slot or down out of
// their own. The AI prices both through evaluateTrade, so it clears the same margin as in the trade center.
import { CONFIG } from '../config/balance';
import { withRosterSnapshot } from '../contracts';
import { currentDraftSeason, pickUsed } from '../offseason/draft';
import type { DraftPick, League } from '../types';
import { evaluateTrade, executeTrade, pickValue, whatWouldItTake, type Asset, type TradeEval } from './trade';

export interface PickDeal {
  teamId: number; // the AI partner
  give: DraftPick[]; // the user sends
  get: DraftPick[]; // the user receives
  valueGive: number; // the user's own chart read of each side
  valueGet: number;
}

const asPick = (pk: DraftPick): Asset => ({ kind: 'pick', id: pk.id });
const slot = (pk: DraftPick) => pk.overall ?? pk.round * 1000;

/** A team's unspent picks, this draft first in order, then future years. */
export function livePicks(league: League, teamId: number): DraftPick[] {
  const from = currentDraftSeason(league);
  return league.picks.filter((pk) => pk.owner === teamId && pk.season >= from && !pickUsed(league, pk)).sort((a, b) => a.season - b.season || slot(a) - slot(b));
}

/** Picks still to be made in the draft under way, in order. */
export function remainingDraftPicks(league: League): DraftPick[] {
  const d = league.draft;
  if (!d) return [];
  const byId = new Map(league.picks.map((pk) => [pk.id, pk]));
  return d.order.slice(d.index).flatMap((id) => byId.get(id) ?? []);
}

function deal(league: League, teamId: number, give: DraftPick[], get: DraftPick[]): PickDeal {
  const me = league.userTeamId;
  const sum = (ps: DraftPick[]) => ps.reduce((s, pk) => s + pickValue(league, pk, me), 0);
  return { teamId, give, get, valueGive: sum(give), valueGet: sum(get) };
}

/**
 * AI-owned picks the user can move up to (the one on the clock first, up to the user's next pick), each with
 * the cheapest package of the user's own picks the owner would take. No players: this is pick-for-pick.
 */
export function tradeUpOffers(league: League): { target: DraftPick; deal: PickDeal | null; reason?: string }[] {
  const me = league.userTeamId;
  const upcoming = remainingDraftPicks(league);
  const mine = upcoming.findIndex((pk) => pk.owner === me);
  const ahead = (mine >= 0 ? upcoming.slice(0, mine) : upcoming).slice(0, CONFIG.draftTrade.upLookahead);
  const byId = new Map(league.picks.map((pk) => [pk.id, pk]));
  // Rosters don't change while pricing, so every evaluateTrade shares one per-team index.
  return withRosterSnapshot(league, () =>
    ahead.map((target) => {
      const res = whatWouldItTake(league, target.owner, me, [asPick(target)], [], { exclude: (a) => a.kind === 'player' });
      if (!res.assets) return { target, deal: null, reason: res.reason };
      const give = res.assets.flatMap((a) => byId.get(a.id) ?? []).sort((a, b) => a.season - b.season || slot(a) - slot(b));
      return { target, deal: deal(league, target.owner, give, [target]) };
    }),
  );
}

/**
 * Offers for one of the user's picks in this draft, one per later pick in slots `from`..`to`: that pick's owner
 * sends it, then adds its most valuable remaining picks while it still clears its margin. A null deal means the
 * slot alone is already worth too much to the owner (too close to yours). Slot order.
 */
export function tradeDownOffers(league: League, pickId: number, from: number, to: number): { target: DraftPick; deal: PickDeal | null }[] {
  const me = league.userTeamId;
  const mine = league.picks.find((pk) => pk.id === pickId);
  if (!mine || mine.owner !== me || pickUsed(league, mine) || mine.overall === undefined || mine.season !== league.draft?.season) return [];
  const lo = Math.max(from, mine.overall + 1);
  const hi = Math.min(to, lo + CONFIG.draftTrade.downMaxSpan - 1);
  const targets = remainingDraftPicks(league).filter((pk) => pk.owner !== me && pk.overall! >= lo && pk.overall! <= hi);
  return withRosterSnapshot(league, () =>
    targets.map((base) => {
      const t = base.owner;
      const accepts = (gives: DraftPick[]) => evaluateTrade(league, t, me, [asPick(mine)], gives.map(asPick)).accept;
      const send = [base];
      if (!accepts(send)) return { target: base, deal: null };
      const extras = livePicks(league, t)
        .filter((pk) => pk !== base && slot(pk) > mine.overall!)
        .sort((a, b) => pickValue(league, b, t) - pickValue(league, a, t));
      for (const pk of extras) {
        if (send.length >= CONFIG.draftTrade.maxPackage) break;
        if (accepts([...send, pk])) send.push(pk);
      }
      send.sort((a, b) => a.season - b.season || slot(a) - slot(b));
      return { target: base, deal: deal(league, t, [mine], send) };
    }),
  );
}

export function pickName(league: League, pk: DraftPick): string {
  const via = pk.originalTeam !== pk.owner ? ` (${league.teams[pk.originalTeam]!.abbrev})` : '';
  return pk.overall !== undefined && league.draft?.season === pk.season ? `#${pk.overall}${via}` : `${pk.season} R${pk.round}${via}`;
}

/** Re-checks the deal with the AI (the board may have moved) and makes it. */
export function applyPickDeal(league: League, d: PickDeal): TradeEval {
  const ev = evaluateTrade(league, d.teamId, league.userTeamId, d.give.map(asPick), d.get.map(asPick));
  if (!ev.accept) return ev;
  const names = (ps: DraftPick[]) => ps.map((pk) => pickName(league, pk)).join(', ');
  const text = `Draft-day trade with the ${league.teams[d.teamId]!.name}: sent ${names(d.give)}; received ${names(d.get)}.`;
  executeTrade(league, league.userTeamId, d.teamId, d.give.map(asPick), d.get.map(asPick));
  league.news.unshift({ season: league.season, week: league.week, kind: 'transaction', icon: 'trade', text });
  return ev;
}
