// AI trade valuation. Every team values assets through its OWN perception, is wary of players it
// knows little about (lower confidence bound), and demands to win the deal by a margin.
import { CONFIG } from '../config/balance';
import { registerCache } from '../core/cache';
import { perceivedOverall, perceivedPotential } from '../perception';
import { computeStandings, pct } from '../season/standings';
import { marketValue } from '../ratings';
import type { DraftPick, League, Player, Pos, TradedAsset } from '../types';
import { currentDraftSeason, pickUsed } from '../offseason/draft';
import { fixDepth, perceivedStrength } from '../ai/depth';
import { capIndex, rulesOf, sportOf } from '../sport';
import { onBlock, onIr, teamPlayers, transferPlayer } from '../roster';
import { capHit, capSpace, deadMoneyIfReleased } from '../cap';
import type { Money, PickId, PlayerId, TeamId } from '../ids';

const rankCache = new Map<string, number[]>();
registerCache('trade-rank', () => rankCache.clear());

/** 0 = best team in the league, as seen by `viewer` (record first, then perceived roster). */
export function perceivedStrengthRank(league: League, teamId: TeamId, viewer: TeamId): number {
  const key = `${league.id}:${league.season}:${league.phase}:${league.week}:${viewer}`;
  let order = rankCache.get(key);
  if (!order) {
    const st = computeStandings(league);
    const score = league.teams.map((t) => {
      const s = st[t.id]!;
      const gp = s.w + s.l + s.t;
      const str = perceivedStrength(league, t, viewer);
      return { id: t.id, v: gp > 0 ? pct(s.w, s.l, s.t) * Math.min(1, gp / T.rankGames) * T.rankWinPts + str * (1 - Math.min(1, gp / T.rankGames) * T.rankRosterKeep) : str };
    });
    order = score.sort((a, b) => b.v - a.v).map((x) => x.id);
    if (rankCache.size > 200) rankCache.clear();
    rankCache.set(key, order);
  }
  return order.indexOf(teamId);
}

const T = CONFIG.trade;

/** `retain`: share of this season's base salary the sending team keeps (see `retainedSalary`). */
export type Asset = { kind: 'player'; id: PlayerId; retain?: Money } | { kind: 'pick'; id: PickId };

/**
 * Salary retention, the way it's done in the real league: before the trade the sending team converts part
 * of this season's base into a bonus it pays itself, so it lands on its cap as dead money right away and the
 * new team carries only the rest. Future seasons are untouched. Returns the retained $K.
 */
export function retainedSalary(league: League, a: Asset): number {
  if (a.kind !== 'player' || !a.retain) return 0;
  const c = league.players[a.id]?.contract;
  if (!c || c.yearsLeft <= 0) return 0;
  return Math.round(Math.max(0, c.salary - c.baseCut) * Math.min(1, Math.max(0, a.retain)));
}

export function pickSlotValue(overall: number): number {
  return T.pickTop * Math.exp(-T.pickDecay * (overall - 1)) + T.pickFloor;
}

export function projectedOverall(league: League, pick: DraftPick, viewer: TeamId): number {
  if (pick.overall !== undefined) return pick.overall;
  const rank = perceivedStrengthRank(league, pick.originalTeam, viewer); // 0 = best
  const n = league.teams.length;
  const slot = n - rank; // the best team picks last in the round
  return (pick.round - 1) * n + slot;
}

export function pickValue(league: League, pick: DraftPick, valuer: TeamId): number {
  const draftYear = currentDraftSeason(league);
  const yearsOut = Math.max(0, pick.season - draftYear);
  // Future picks regress toward the middle of the round.
  const proj = projectedOverall(league, pick, valuer);
  const n = league.teams.length;
  const slot = yearsOut === 0 ? proj : (pick.round - 1) * n + n / 2 + (proj - (pick.round - 1) * n - n / 2) * T.futureRegress;
  let v = pickSlotValue(slot) * Math.pow(T.futureDiscount, yearsOut);
  const mode = league.teams[valuer]!.mode;
  if (mode === 'rebuild') v *= T.pickMode.rebuild;
  if (mode === 'contend') v *= T.pickMode.contend;
  return v;
}

export function playerValue(league: League, valuer: TeamId, p: Player, incoming: boolean, retained = 0): number {
  const team = league.teams[valuer]!;
  const est = perceivedOverall(league, valuer, p);
  const ovr = incoming ? est.mean - CONFIG.perception.lcbZ * est.sd : est.mean;
  const pot = perceivedPotential(league, valuer, p).mean - (incoming ? CONFIG.perception.lcbZ * est.sd : 0);
  const youth = p.age <= T.youthMaxAge ? (team.mode === 'rebuild' ? T.youth.rebuild : T.youth.other) : 0;
  const eff = ovr + Math.max(0, pot - ovr) * youth;
  let v = Math.pow(Math.max(0, eff - CONFIG.replacement.value), T.exp) * sportOf(league).value[p.pos];
  const age = T.ageMult.find(([min]) => p.age >= min);
  if (age) v *= team.mode === 'contend' ? age[1] : age[2];
  if (team.mode === 'rebuild' && p.age >= T.rebuildVetAge) v *= T.rebuildVet;
  if (team.mode === 'contend' && p.age <= T.contendRawAge && eff < T.contendRawOvr) v *= T.contendRaw;
  // Contract surplus over the next few years.
  if (p.contract) {
    const yrs = Math.min(T.surplusYears, p.contract.yearsLeft);
    const hit = incoming ? p.contract.salary - p.contract.baseCut : capHit(p.contract);
    v += ((marketValue(league, eff, p.pos, p.age) - hit) / capIndex(league)) * yrs * T.contractK;
    // Salary the old team keeps is one season of cap relief, valued like any other surplus.
    if (incoming) v += (retained / capIndex(league)) * T.contractK;
  }
  if (p.injury && p.injury.weeks >= T.injuryWeeks) v *= team.mode === 'contend' ? T.injury.contend : T.injury.other;
  // Wouldn't start for us → worth less to us.
  if (incoming && !wouldStart(league, valuer, p)) v *= T.backupDiscount;
  return v;
}

/** Whether `teamId` sees `p` as at least as good as its weakest starter at his position. */
export function wouldStart(league: League, teamId: TeamId, p: Player): boolean {
  const mates = teamPlayers(league, teamId)
    .filter((x) => x.pos === p.pos && x.id !== p.id)
    .map((x) => perceivedOverall(league, teamId, x).mean)
    .sort((a, b) => b - a);
  const weakestStarter = mates[sportOf(league).starters[p.pos] - 1];
  return weakestStarter === undefined || perceivedOverall(league, teamId, p).mean >= weakestStarter - T.startMargin;
}

export function assetValue(league: League, valuer: TeamId, a: Asset, incoming: boolean): number {
  if (a.kind === 'pick') {
    const pk = league.picks.find((p) => p.id === a.id);
    return pk ? pickValue(league, pk, valuer) : 0;
  }
  const p = league.players[a.id];
  return p ? playerValue(league, valuer, p, incoming, incoming ? retainedSalary(league, a) : 0) : 0;
}

export interface TradeEval {
  accept: boolean;
  valueIn: number; // what the AI thinks it receives
  valueOut: number; // what the AI thinks it gives up (incl. roster-spot cost)
  needed: number; // valueIn required to accept (valueOut plus the AI's margin)
  reason: string;
  /** Why it's rejected: a hard rule (cap, roster, window…) or not enough value. */
  blockedBy: 'rule' | 'value' | null;
}

/** Players a team is actively shopping come a little cheaper. */
export const BLOCK_DISCOUNT = T.blockDiscount;

/** Value of an asset the AI would RECEIVE (its view, uncertainty-discounted). */
export function incomingValue(league: League, aiTeam: TeamId, a: Asset): number {
  return assetValue(league, aiTeam, a, true);
}

/** Value of an asset the AI would GIVE UP (its view, block discount applied). */
export function outgoingValue(league: League, aiTeam: TeamId, a: Asset): number {
  const v = assetValue(league, aiTeam, a, false);
  // Only discount real value: shopping a negative-value contract shouldn't make it harder to dump.
  return a.kind === 'player' && onBlock(league, league.players[a.id]!) && v > 0 ? v * BLOCK_DISCOUNT : v;
}

function assetOwner(league: League, a: Asset): number | null {
  if (a.kind === 'pick') return league.picks.find((p) => p.id === a.id)?.owner ?? null;
  return league.players[a.id]?.teamId ?? null;
}

export function tradeWindowOpen(league: League): boolean {
  if (league.phase === 'regular') return league.week <= rulesOf(league).tradeDeadlineWeek;
  return league.phase === 'resign' || league.phase === 'freeAgency' || league.phase === 'draft' || league.phase === 'preseason';
}

/** Cap change for a team if it sends `out` and receives `inn`. Positive = more space. */
function capDelta(league: League, out: Asset[], inn: Asset[]): number {
  let d = 0;
  for (const a of out)
    if (a.kind === 'player') {
      const p = league.players[a.id]!;
      const c = p.contract;
      if (c) d += capHit(c) - c.proration * c.yearsLeft - retainedSalary(league, a); // base leaves, remaining proration and retained salary accelerate
    }
  for (const a of inn)
    if (a.kind === 'player') {
      const c = league.players[a.id]!.contract;
      if (c) d -= c.salary - c.baseCut - retainedSalary(league, a);
    }
  return d;
}

export interface CapImpact {
  before: number; // cap space now, $K
  after: number; // cap space once the trade executes, $K (before + sent - dead - taken)
  sent: number; // this-year cap hits of outgoing players, $K
  dead: number; // their remaining proration, accelerated onto this year, $K
  retained: number; // this-season salary kept on outgoing players, also dead money this year, $K
  taken: number; // this-year hits of incoming players (base only; their proration stays behind), $K
  nextYear: number; // change in next season's commitments, $K; positive = more room (base cuts reset at rollover)
}

/** Cap effect for `teamId` sending `out` and receiving `inn` — `after` (before + sent - dead - retained - taken) is the same math the cap rule checks. */
export function tradeCapImpact(league: League, teamId: TeamId, out: Asset[], inn: Asset[]): CapImpact {
  const before = capSpace(league, league.teams[teamId]!);
  let sent = 0;
  let dead = 0;
  let retained = 0;
  let taken = 0;
  let nextYear = 0;
  for (const a of out) {
    const c = a.kind === 'player' ? league.players[a.id]!.contract : null;
    if (!c) continue;
    sent += capHit(c);
    dead += deadMoneyIfReleased(league, c);
    retained += retainedSalary(league, a);
    if (c.yearsLeft >= 2) nextYear += c.salary + c.proration;
  }
  for (const a of inn) {
    const c = a.kind === 'player' ? league.players[a.id]!.contract : null;
    if (!c) continue;
    taken += c.salary - c.baseCut - retainedSalary(league, a);
    if (c.yearsLeft >= 2) nextYear -= c.salary;
  }
  return { before, after: before + capDelta(league, out, inn), sent, dead, retained, taken, nextYear };
}

/** Evaluate from the AI team's side: it receives `aiGets`, sends `aiGives`. Values are always computed. */
export function evaluateTrade(league: League, aiTeam: TeamId, otherTeam: TeamId, aiGets: Asset[], aiGives: Asset[]): TradeEval {
  const inPlayers = aiGets.filter((a) => a.kind === 'player').length;
  const outPlayers = aiGives.filter((a) => a.kind === 'player').length;
  const valueIn = aiGets.reduce((s, a) => s + incomingValue(league, aiTeam, a), 0);
  const valueOut = aiGives.reduce((s, a) => s + outgoingValue(league, aiTeam, a), 0) + Math.max(0, inPlayers - outPlayers) * T.rosterSpotCost;
  const needed = valueOut * (1 + T.margin) + (valueOut > 0 ? T.fixedMargin : 0);
  const rule = (reason: string): TradeEval => ({ accept: false, valueIn, valueOut, needed, reason, blockedBy: 'rule' });

  if (!tradeWindowOpen(league)) return rule('The trade window is closed.');
  if (!aiGets.length && !aiGives.length) return rule('Empty trade.');
  for (const a of aiGets) if (assetOwner(league, a) !== otherTeam) return rule('Asset not owned by the proposing team.');
  for (const a of aiGives) if (assetOwner(league, a) !== aiTeam) return rule('Asset not owned by the receiving team.');
  const spent = (a: Asset) =>
    a.kind === 'pick' &&
    pickUsed(
      league,
      league.picks.find((p) => p.id === a.id)!,
    );
  if ([...aiGets, ...aiGives].some(spent)) return rule('That pick has already been used.');
  if ([...aiGets, ...aiGives].some((a) => a.kind === 'pick' && league.picks.find((p) => p.id === a.id)!.balance)) return rule("Competitive-balance picks can't be traded.");
  for (const a of aiGives) if (a.kind === 'player' && a.retain) return rule("They won't retain salary on players they send.");
  const shares: readonly number[] = T.retainShares;
  for (const a of aiGets) if (a.kind === 'player' && a.retain && (!shares.includes(a.retain) || !league.players[a.id]!.contract)) return rule('Invalid salary retention.');
  const max = rosterLimit(league);
  // In season, IR players count on neither side of the limit.
  const counted = (as: Asset[]) => as.filter((a) => a.kind === 'player' && !(inSeason(league) && onIr(league, league.players[a.id]!))).length;
  const net = counted(aiGets) - counted(aiGives);
  if (rosterSize(league, aiTeam) + net > max && net > 0) return rule(`That would put them over the ${max}-man roster limit.`);
  if (rosterSize(league, otherTeam) - net > max && net < 0) return rule(`That would put you over the ${max}-man roster limit.`);
  if (capSpace(league, league.teams[aiTeam]!) + capDelta(league, aiGives, aiGets) < 0) return rule("They can't fit the incoming salary under the cap.");
  if (capSpace(league, league.teams[otherTeam]!) + capDelta(league, aiGets, aiGives) < 0) return rule("You can't fit the incoming salary under the cap.");
  // Don't gut a room the sport says needs depth (football: two quarterbacks).
  for (const [pos, min] of Object.entries(sportOf(league).minOnRoster) as [Pos, number][]) {
    const have = teamPlayers(league, aiTeam).filter((p) => p.pos === pos).length;
    const out = aiGives.filter((a) => a.kind === 'player' && league.players[a.id]!.pos === pos).length;
    const inn = aiGets.filter((a) => a.kind === 'player' && league.players[a.id]!.pos === pos).length;
    if (have - out + inn < min) return rule(`They won't leave themselves without a backup ${pos}.`);
  }

  if (valueIn < needed) {
    const gap = needed - valueIn;
    const reason =
      gap > needed * T.farGap ? "Not even close. They're insulted." : gap > needed * T.nearGap ? 'They want significantly more.' : "Close — they'd need a little more.";
    return { accept: false, valueIn, valueOut, needed, reason, blockedBy: 'value' };
  }
  return { accept: true, valueIn, valueOut, needed, reason: 'Deal!', blockedBy: null };
}

const inSeason = (league: League) => league.phase === 'regular' || league.phase === 'playoffs';

/** The count the roster limit applies to: active players in season (IR excluded), everyone in the offseason. */
export function rosterSize(league: League, teamId: TeamId): number {
  const r = teamPlayers(league, teamId);
  return inSeason(league) ? r.filter((p) => !onIr(league, p)).length : r.length;
}

export function rosterLimit(league: League): number {
  const L = rulesOf(league);
  return inSeason(league) ? L.rosterMax : L.offseasonRosterMax;
}

export function executeTrade(league: League, teamA: TeamId, teamB: TeamId, aGives: Asset[], bGives: Asset[]) {
  // Snapshot before anything moves: retention and cap hits read the pre-trade contracts.
  league.trades.push({
    season: league.season,
    phase: league.phase,
    week: league.week,
    teams: [teamA, teamB],
    sent: [aGives.flatMap((a) => snapshotAsset(league, a)), bGives.flatMap((a) => snapshotAsset(league, a))],
  });
  for (const a of aGives) moveAsset(league, a, teamB);
  for (const a of bGives) moveAsset(league, a, teamA);
  fixDepth(league, league.teams[teamA]!);
  fixDepth(league, league.teams[teamB]!);
}

function snapshotAsset(league: League, a: Asset): TradedAsset[] {
  if (a.kind === 'pick') {
    const pk = league.picks.find((p) => p.id === a.id);
    return pk ? [{ kind: 'pick', id: pk.id, season: pk.season, round: pk.round, originalTeam: pk.originalTeam, ...(pk.overall !== undefined ? { overall: pk.overall } : {}) }] : [];
  }
  const p = league.players[a.id];
  if (!p) return [];
  const c = p.contract;
  return [{ kind: 'player', id: p.id, name: `${p.first} ${p.last}`, pos: p.pos, age: p.age, capHit: capHit(c), yearsLeft: c?.yearsLeft ?? 0, retained: retainedSalary(league, a) }];
}

function moveAsset(league: League, a: Asset, to: TeamId) {
  if (a.kind === 'pick') {
    const pk = league.picks.find((p) => p.id === a.id);
    if (pk) pk.owner = to;
  } else {
    const p = league.players[a.id];
    if (!p) return;
    const retained = retainedSalary(league, a);
    if (retained > 0 && p.teamId !== null && p.contract) {
      league.teams[p.teamId]!.deadCap += retained;
      p.contract.baseCut += retained; // cleared at the rollover like a restructure's
    }
    transferPlayer(league, p, to);
  }
}

export function teamAssets(league: League, teamId: TeamId): Asset[] {
  const out: Asset[] = teamPlayers(league, teamId).map((p) => ({ kind: 'player' as const, id: p.id }));
  for (const pk of league.picks) if (pk.owner === teamId && pk.season >= currentDraftSeason(league) && !pickUsed(league, pk)) out.push({ kind: 'pick', id: pk.id });
  return out;
}

/**
 * Smallest set of the other team's assets that would make the AI accept, or why none exists.
 * `exclude` keeps assets off the table and `maxAssets` caps the package (an AI buyer protecting its starters).
 */
export function whatWouldItTake(
  league: League,
  aiTeam: TeamId,
  otherTeam: TeamId,
  aiGives: Asset[],
  alreadyOffered: Asset[],
  opts: { exclude?: (a: Asset) => boolean; maxAssets?: number } = {},
): { assets: Asset[] | null; reason?: string } {
  const offered = [...alreadyOffered];
  const pool = teamAssets(league, otherTeam)
    .filter((a) => !offered.some((o) => o.kind === a.kind && o.id === a.id) && !opts.exclude?.(a))
    .map((a) => ({ a, v: assetValue(league, aiTeam, a, true) }))
    .filter((x) => x.v > 1)
    .sort((x, y) => x.v - y.v);
  let last: TradeEval | null = null;
  for (let i = 0; i < T.counterSteps; i++) {
    const ev = evaluateTrade(league, aiTeam, otherTeam, offered, aiGives);
    last = ev;
    if (ev.accept) return { assets: offered };
    if (ev.blockedBy === 'rule') return { assets: null, reason: ev.reason };
    const gap = ev.needed - ev.valueIn;
    if (!pool.length || offered.length >= (opts.maxAssets ?? Infinity)) break;
    const idx = pool.findIndex((x) => x.v >= gap);
    const pickIdx = idx >= 0 ? idx : pool.length - 1;
    offered.push(pool[pickIdx]!.a);
    pool.splice(pickIdx, 1);
  }
  const final = evaluateTrade(league, aiTeam, otherTeam, offered, aiGives);
  if (final.accept) return { assets: offered };
  return { assets: null, reason: final.valueIn > 0 && final.needed > final.valueIn ? 'Nothing on your roster is worth enough to them.' : (last?.reason ?? final.reason) };
}

export interface TradeInterest {
  teamId: TeamId;
  value: number; // what the team would pay for him, in trade-value points (its own view, as in the builder)
  starter: boolean; // he'd start for them
  capAfter: number; // their cap room after taking on his salary, $K
  /** Smallest retain share that fits him under their cap: 0 = fits as is, null = doesn't fit even fully retained. */
  retainNeeded: number | null;
  rosterFull: boolean; // at the roster limit: a deal has to send a player back
}

/** The teams that value `playerId` most, best first. Only teams that see positive value are listed. */
export function tradeInterest(league: League, playerId: PlayerId, limit: number): TradeInterest[] {
  const p = league.players[playerId];
  if (!p || p.teamId === null) return [];
  const owner = p.teamId;
  const asset: Asset = { kind: 'player', id: playerId };
  const out: TradeInterest[] = [];
  for (const t of league.teams) {
    if (t.id === owner) continue;
    const value = incomingValue(league, t.id, asset);
    if (value <= 0) continue;
    const capAfter = tradeCapImpact(league, t.id, [], [asset]).after;
    const retainNeeded = capAfter >= 0 ? 0 : (T.retainShares.find((r) => tradeCapImpact(league, t.id, [], [{ ...asset, retain: r }]).after >= 0) ?? null);
    const rosterFull = rosterSize(league, t.id) >= rosterLimit(league);
    out.push({ teamId: t.id, value, starter: wouldStart(league, t.id, p), capAfter, retainNeeded, rosterFull });
  }
  return out.sort((a, b) => b.value - a.value || a.teamId - b.teamId).slice(0, limit);
}

export interface BestTradeValue {
  teamId: TeamId; // the team that values him most
  value: number; // in trade-value points (the top row of `tradeInterest`, without the cap/roster checks)
}

const bestValueCache = new Map<string, Map<number, BestTradeValue>>();
registerCache('trade-best-value', () => bestValueCache.clear());

/**
 * Every active player on `teamId` → the highest trade value any other team puts on him (absent when nobody sees
 * positive value). Built once per roster and cached until the league next changes.
 */
export function rosterBestTradeValues(league: League, teamId: TeamId): Map<number, BestTradeValue> {
  const key = `${league.id}:${teamId}`;
  const hit = bestValueCache.get(key);
  if (hit) return hit;
  const out = new Map<number, BestTradeValue>();
  for (const p of teamPlayers(league, teamId)) {
    const asset: Asset = { kind: 'player', id: p.id };
    for (const t of league.teams) {
      if (t.id === teamId) continue;
      const value = incomingValue(league, t.id, asset);
      if (value > 0 && value > (out.get(p.id)?.value ?? 0)) out.set(p.id, { teamId: t.id, value });
    }
  }
  bestValueCache.set(key, out);
  return out;
}
