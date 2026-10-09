// AI front offices acting on their own: trades with each other (§6.6 "AI-AI trades happen at a low
// rate") and replacing starters lost to injury from free agency. Both sides of an AI-AI trade have to
// accept under their OWN perception and mode, so deals happen where reads and needs differ (a rebuilder
// shopping a veteran to a contender for picks), not because either side is handed free value.
import { CONFIG } from '../config/balance';
import type { Rng } from '../core/rng';
import { askingAav, signPlayer } from '../offseason/market';
import { MEDIA, perceivedOverall } from '../perception';
import { minSalary } from '../ratings';
import { evaluateTrade, executeTrade, incomingValue, rosterLimit, rosterSize, tradeWindowOpen, whatWouldItTake, type Asset } from '../trade/trade';
import type { League, Player, Pos, Team, TradedAsset } from '../types';
import { autoDepth, starters } from './depth';
import { blockedPlayers } from './tradeBlock';
import { fmtM } from '../format';
import { indexed, rulesOf, sportOf } from '../sport';
import { onBlock, onIr, releasePlayer, teamPlayers } from '../roster';
import { capSpace, deadMoneyIfReleased } from '../cap';
import type { TeamId } from '../ids';

const M = CONFIG.aiMoves;

const isAi = (l: League, teamId: TeamId | null): teamId is TeamId => teamId !== null && teamId !== l.userTeamId;
const outLong = (p: Player) => (p.injury?.weeks ?? 0) >= M.injuryOutWeeks;
const teamLabel = (t: Team) => `${t.city} ${t.name}`;

/** Per position, the team's weakest starter if it lined up its healthy players by its own read; 0 when it can't field enough. */
function weakestHealthyStarters(l: League, teamId: TeamId, roster: Player[]): Map<Pos, number> {
  const byPos = new Map<Pos, number[]>();
  for (const p of roster) if (!outLong(p)) (byPos.get(p.pos) ?? byPos.set(p.pos, []).get(p.pos)!).push(perceivedOverall(l, teamId, p).mean);
  const sp = sportOf(l);
  return new Map(sp.positions.map((pos) => [pos, (byPos.get(pos) ?? []).sort((a, b) => b - a)[sp.starters[pos] - 1] ?? 0]));
}

function assetText(a: TradedAsset): string {
  return a.kind === 'player' ? `${a.pos} ${a.name}` : `a ${a.season} round ${a.round} pick`;
}

/** Buyers call about block players who'd start for them; the seller names its price from the buyer's non-starters and picks. Returns headlines. */
export function applyAiTrades(l: League, rng: Rng): string[] {
  const out: string[] = [];
  // Draft-phase picks are being spent as we go; AI draft-day trades are their own feature.
  if (!tradeWindowOpen(l) || l.phase === 'draft') return out;
  const teams = l.teams.filter((t) => isAi(l, t.id));
  const dealt = new Set<number>(); // one deal per team per step
  const block = blockedPlayers(l);
  const weakest = new Map<number, Map<Pos, number>>(); // per buyer; dropped for both teams after a deal
  const weakestFor = (teamId: TeamId) => weakest.get(teamId) ?? weakest.set(teamId, weakestHealthyStarters(l, teamId, teamPlayers(l, teamId))).get(teamId)!;
  const moved = new Set(l.trades.filter((t) => t.season === l.season).flatMap((t) => t.sent.flat().map((a) => (a.kind === 'player' ? a.id : -1)))); // no flipping a player twice a season
  for (let i = 0; i < M.tradeAttempts && out.length < M.maxTradesPerStep; i++) {
    const buyer = rng.pick(teams);
    if (dealt.has(buyer.id) || !rng.chance(M.tradeChance)) continue;
    const deal = (() => {
      const bar = weakestFor(buyer.id);
      const targets = block
        .filter((p): p is Player & { teamId: TeamId } => onBlock(l, p) && isAi(l, p.teamId) && p.teamId !== buyer.id && !dealt.has(p.teamId) && !moved.has(p.id) && !outLong(p))
        .filter((p) => perceivedOverall(l, buyer.id, p).mean - bar.get(p.pos)! >= M.minUpgrade) // cheap cut before the full valuation
        .map((p) => ({ p, v: incomingValue(l, buyer.id, { kind: 'player', id: p.id }) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v || a.p.id - b.p.id)
        .slice(0, M.targetsConsidered);
      if (!targets.length) return null;
      const { p } = rng.pick(targets);
      const seller = p.teamId;
      const want: Asset = { kind: 'player', id: p.id };
      const sp = sportOf(l);
      const keep = new Set(sp.positions.flatMap((pos) => starters(sp, buyer, pos)));
      // A full roster has to send a body back: the backup the seller likes best.
      const full = rosterSize(l, buyer.id) >= rosterLimit(l);
      const throwIn = full
        ? surplusBackups(l, buyer)
            .map((b) => ({ b, v: incomingValue(l, seller, { kind: 'player', id: b.id }) }))
            .sort((x, y) => y.v - x.v || x.b.id - y.b.id)[0]?.b
        : undefined;
      if (full && !throwIn) return null;
      const offered: Asset[] = throwIn ? [{ kind: 'player', id: throwIn.id }] : [];
      const ask = whatWouldItTake(l, seller, buyer.id, [want], offered, { exclude: (a) => a.kind === 'player' && keep.has(a.id), maxAssets: M.maxPackage });
      if (!ask.assets?.length || !evaluateTrade(l, buyer.id, seller, [want], ask.assets).accept) return null;
      return { seller, want, assets: ask.assets };
    })();
    if (!deal) continue;
    const { seller, want, assets } = deal;
    executeTrade(l, seller, buyer.id, [want], assets);
    autoDepth(l, l.teams[seller]!);
    autoDepth(l, buyer);
    dealt.add(buyer.id).add(seller);
    weakest.delete(buyer.id);
    weakest.delete(seller);
    const rec = l.trades.at(-1)!;
    out.push(`The ${teamLabel(l.teams[seller]!)} trade ${rec.sent[0].map(assetText).join(', ')} to the ${teamLabel(buyer)} for ${rec.sent[1].map(assetText).join(', ')}.`);
  }
  return out;
}

/** Healthy non-starters at positions the team carries more than its template of: the players it can spare. */
function surplusBackups(l: League, team: Team): Player[] {
  const roster = teamPlayers(l, team.id);
  const counts = new Map<Pos, number>();
  for (const p of roster) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  const sp = sportOf(l);
  const firstTeam = new Set(sp.positions.flatMap((pos) => starters(sp, team, pos)));
  return roster.filter((p) => !outLong(p) && !firstTeam.has(p.id) && (counts.get(p.pos) ?? 0) > sp.rosterTemplate[p.pos]);
}

/** Release the team's least valuable spare backup (with little dead money) to open a roster spot. */
function openRosterSpot(l: League, team: Team): boolean {
  const cut = surplusBackups(l, team)
    .filter((p) => deadMoneyIfReleased(l, p.contract) <= indexed(l, M.capReserve))
    .map((p) => ({ p, v: perceivedOverall(l, team.id, p).mean }))
    .sort((a, b) => a.v - b.v || a.p.id - b.p.id)[0];
  if (!cut) return false;
  releasePlayer(l, cut.p);
  return true;
}

/**
 * When one of a team's starters (by its own full-strength read) will miss real time, it signs the best
 * free agent it sees at that spot if he clearly beats who'd play instead. One-year deals at a discount:
 * whoever is still unsigned mid-season has no leverage. Returns headlines for notable signings.
 */
export function applyInjurySignings(l: League): string[] {
  const out: string[] = [];
  const sp = sportOf(l);
  const fas = Object.values(l.players).filter((p) => p.status === 'fa');
  for (const team of l.teams) {
    if (!isAi(l, team.id)) continue;
    let roster = teamPlayers(l, team.id);
    if (!roster.some(outLong)) continue; // the common case: nobody out long
    let active = roster.filter((p) => !onIr(l, p)).length;
    let changed = false;
    for (const pos of sp.positions) {
      const lineup = roster
        .filter((p) => p.pos === pos)
        .sort((a, b) => perceivedOverall(l, team.id, b).mean - perceivedOverall(l, team.id, a).mean || a.id - b.id)
        .slice(0, sp.starters[pos]);
      if (lineup.length >= sp.starters[pos] && !lineup.some(outLong)) continue;
      const bar =
        weakestHealthyStarters(
          l,
          team.id,
          roster.filter((p) => p.pos === pos),
        ).get(pos)! + M.signUpgrade;
      const best = fas
        .filter((p) => p.status === 'fa' && p.pos === pos)
        .map((p) => ({ p, e: perceivedOverall(l, team.id, p).mean }))
        .filter((x) => x.e >= bar)
        .sort((a, b) => b.e - a.e || a.p.id - b.p.id)[0];
      if (!best) continue;
      const aav = Math.max(minSalary(l, best.p.experience), Math.round((askingAav(l, best.p) * M.signDiscount) / 5) * 5);
      if (capSpace(l, team) - aav < indexed(l, M.capReserve)) continue;
      if (active < rulesOf(l).rosterMax) active++;
      else if (!openRosterSpot(l, team)) continue;
      signPlayer(l, best.p, team.id, aav, 1);
      roster = teamPlayers(l, team.id);
      changed = true;
      if (perceivedOverall(l, MEDIA, best.p).mean >= M.notableOvr)
        out.push(`The ${teamLabel(team)} sign ${pos} ${best.p.first} ${best.p.last} (1 yr, ${fmtM(aav)}) to cover an injured starter.`);
    }
    if (changed) autoDepth(l, team);
  }
  return out;
}
