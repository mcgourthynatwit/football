import { describe, expect, it } from 'vitest';
import { testLeague } from '../../../test/fixtures';
import { clubRevenue } from '../owner/owner';
import { marketOf, marketTier } from './market';

describe('club market (§16.10)', () => {
  const l = testLeague('market-tiers');

  it('buckets every club into a tier, with all three in use', () => {
    const tiers = l.teams.map((t) => marketTier(marketOf(l, t.id)));
    for (const tier of ['small', 'mid', 'large'] as const) expect(tiers.filter((x) => x === tier).length).toBeGreaterThan(l.teams.length / 8);
  });

  it('gives bigger markets more revenue', () => {
    const byMarket = [...l.teams].sort((a, b) => marketOf(l, a.id) - marketOf(l, b.id));
    const rev = (ids: typeof byMarket) => ids.reduce((s, t) => s + clubRevenue(l, t.id), 0) / ids.length;
    expect(rev(byMarket.slice(-8))).toBeGreaterThan(rev(byMarket.slice(0, 8)) * 1.1);
  });
});
