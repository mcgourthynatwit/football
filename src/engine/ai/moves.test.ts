import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config/balance';
import { Rng } from '../core/rng';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { askingAav } from '../offseason/market';
import { perceivedOverall } from '../perception';
import { rosterLimit, rosterSize } from '../trade/trade';
import type { League } from '../types';
import { applyAiTrades, applyInjurySignings } from './moves';
import { refreshTradeBlocks } from './tradeBlock';
import { activeRosterCount, releasePlayer, teamPlayers } from '../roster';
import { capSpace } from '../cap';
import { rulesOf } from '../sport';
import { asTeamId } from '../ids';

const USER = asTeamId(0);

function league(seed: string): League {
  const lg = testLeague(seed);
  setUserTeam(lg, USER); // preseason: trade window open
  refreshTradeBlocks(lg);
  return lg;
}

/** Run AI trade steps until some trades happen (or give up). */
function tradeSteps(lg: League, steps: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) out.push(...applyAiTrades(lg, new Rng(lg.seed).fork('ai-trades-test', i)));
  return out;
}

describe('AI-AI trades', () => {
  it('happen between AI teams only, stay within the roster and cap rules, and land in trade history', () => {
    const lg = league('ai-trades');
    const before = lg.trades!.length; // the generated prior seasons already had some
    const headlines = tradeSteps(lg, 12);
    const made = lg.trades!.slice(before);
    expect(headlines.length).toBeGreaterThan(0);
    expect(made.length).toBe(headlines.length);
    for (const t of made) {
      expect(t.teams).not.toContain(USER);
      expect(t.sent[0].length).toBe(1); // the seller sends the one player the buyer called about
      expect(t.sent[1].length).toBeGreaterThan(0);
      expect(t.sent[1].length).toBeLessThanOrEqual(CONFIG.aiMoves.maxPackage);
      for (const id of t.teams) {
        expect(rosterSize(lg, id)).toBeLessThanOrEqual(rosterLimit(lg));
        expect(capSpace(lg, lg.teams[id]!)).toBeGreaterThanOrEqual(0);
      }
    }
    // Nobody is flipped twice in one season.
    const moved = lg
      .trades!.filter((t) => t.season === lg.season)
      .flatMap((t) =>
        t.sent
          .flat()
          .filter((a) => a.kind === 'player')
          .map((a) => a.id),
      );
    expect(new Set(moved).size).toBe(moved.length);
  });

  it('is deterministic for the same league and stream', () => {
    const a = league('ai-trades-det');
    const b = league('ai-trades-det');
    tradeSteps(a, 6);
    tradeSteps(b, 6);
    expect(JSON.stringify(a.trades)).toBe(JSON.stringify(b.trades));
  });

  it('respects the trade deadline', () => {
    const lg = league('ai-trades-deadline');
    lg.phase = 'regular';
    lg.week = rulesOf(lg).tradeDeadlineWeek + 1;
    const before = lg.trades!.length;
    expect(tradeSteps(lg, 6)).toEqual([]);
    expect(lg.trades!.length).toBe(before);
  });
});

describe('AI in-season injury signings', () => {
  const AI = asTeamId(5);

  function setup() {
    const lg = league('injury-signings');
    lg.phase = 'regular';
    lg.week = 3;
    lg.cap += 100_000; // isolate the logic from whether the salary fits
    for (const p of Object.values(lg.players)) p.injury = null;
    const wrs = teamPlayers(lg, AI)
      .filter((p) => p.pos === 'WR')
      .sort((a, b) => perceivedOverall(lg, AI, b).mean - perceivedOverall(lg, AI, a).mean);
    // A free agent the team rates above every WR it has: the best WR on any other club (not the user's), released.
    const fa = lg.teams
      .filter((t) => t.id !== AI && t.id !== USER)
      .flatMap((t) => teamPlayers(lg, t.id))
      .filter((p) => p.pos === 'WR')
      .sort((a, b) => perceivedOverall(lg, AI, b).mean - perceivedOverall(lg, AI, a).mean)[0]!;
    releasePlayer(lg, fa);
    return { lg, star: wrs[0]!, fa };
  }

  it('replaces a starter out long-term with the best free agent it sees, on a discounted one-year deal', () => {
    const { lg, star, fa } = setup();
    expect(perceivedOverall(lg, AI, fa).mean).toBeGreaterThan(perceivedOverall(lg, AI, star).mean);
    star.injury = { weeks: CONFIG.aiMoves.injuryOutWeeks + 4, desc: 'torn hamstring', fresh: false };
    const ask = askingAav(lg, fa);
    applyInjurySignings(lg);
    expect(fa.teamId).toBe(AI);
    expect(fa.contract!.yearsLeft).toBe(1);
    expect(fa.contract!.salary + fa.contract!.proration).toBeLessThan(ask);
    expect(activeRosterCount(lg, AI)).toBeLessThanOrEqual(rulesOf(lg).rosterMax);
  });

  it('stands pat when its starters are healthy, and never acts for the user', () => {
    const { lg, fa } = setup();
    applyInjurySignings(lg);
    expect(fa.status).toBe('fa');
    // Same injury on the user's side: no signing on the user's behalf.
    const userWr = teamPlayers(lg, USER).find((p) => p.pos === 'WR')!;
    userWr.injury = { weeks: 10, desc: 'broken foot', fresh: false };
    applyInjurySignings(lg);
    expect(fa.status).toBe('fa');
  });
});
