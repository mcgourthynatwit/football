// Club market size (PLAN §16.10): a stable per-franchise multiplier on local revenue (gate, merch, sponsors, local
// media). Every sport uses it; each sport decides how much it reaches payroll and facilities.
import { CONFIG } from '../config/balance';
import { clamp, hashNormal } from '../core/rng';
import type { League } from '../types';
import type { TeamId } from '../ids';

const M = CONFIG.clubMarket;

export type MarketTier = 'small' | 'mid' | 'large';
export const MARKET_TIER_LABEL: Record<MarketTier, string> = { small: 'Small market', mid: 'Mid market', large: 'Large market' };

/** A franchise's market multiplier, stable for the league (a hash of seed and team). */
export function marketOf(l: League, teamId: TeamId): number {
  const [lo, hi] = M.range;
  return Math.round(clamp(1 + hashNormal(l.seed, 'market', teamId) * M.sd, lo, hi) * 100) / 100;
}

export function marketTier(market: number): MarketTier {
  return market < M.tiers.small ? 'small' : market >= M.tiers.large ? 'large' : 'mid';
}

/** Where a multiplier sits in the market range, 0 (smallest) to 1 (biggest): stadium size and suites scale on it. */
export const marketT = (market: number) => (market - M.range[0]) / (M.range[1] - M.range[0]);
