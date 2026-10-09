import { describe, expect, it } from 'vitest';
import { runDraftUntilUser, setupDraft } from '../offseason/draft';
import { setUserTeam } from '../gen/league';
import { testLeague } from '../../../test/fixtures';
import { executeTrade, tradeCapImpact, type Asset } from './trade';
import { teamPlayers } from '../roster';
import { capHit, capSpace } from '../cap';
import { asTeamId, PlayerId } from '../ids';
import type { TeamId } from '../ids';

const P = (id: PlayerId, retain?: number): Asset => ({ kind: 'player', id, ...(retain ? { retain } : {}) });

describe('tradeCapImpact', () => {
  it('predicts both teams’ post-trade cap space exactly, including accelerated proration', () => {
    const lg = testLeague('cap-impact');
    setUserTeam(lg, asTeamId(0));
    const byHit = (t: TeamId) => teamPlayers(lg, t).filter((p) => p.contract && p.contract.proration > 0);
    const give = byHit(asTeamId(0))
      .slice(0, 2)
      .map((p, i) => P(p.id, i === 0 ? 0.5 : undefined)); // one with half this season's salary retained
    const get = byHit(asTeamId(7))
      .slice(0, 1)
      .map((p) => P(p.id));
    const a = tradeCapImpact(lg, asTeamId(0), give, get);
    const b = tradeCapImpact(lg, asTeamId(7), get, give);
    expect(a.dead).toBeGreaterThan(0);
    expect(a.retained).toBeGreaterThan(0);
    for (const x of [a, b]) expect(x.before + x.sent - x.dead - x.retained - x.taken).toBe(x.after);
    // Next-season commitments, as draftYearCapSpace counts them.
    const nextCommitted = (t: TeamId) => teamPlayers(lg, t).reduce((s, p) => s + (p.contract && p.contract.yearsLeft >= 2 ? p.contract.salary + p.contract.proration : 0), 0);
    const nextBefore = [nextCommitted(asTeamId(0)), nextCommitted(asTeamId(7))];
    executeTrade(lg, asTeamId(0), asTeamId(7), give, get);
    expect(capSpace(lg, lg.teams[0]!)).toBe(a.after);
    expect(capSpace(lg, lg.teams[7]!)).toBe(b.after);
    expect(nextBefore[0]! - nextCommitted(asTeamId(0))).toBe(a.nextYear);
    expect(nextBefore[1]! - nextCommitted(asTeamId(7))).toBe(b.nextYear);
  });
});

describe('trade history', () => {
  it('snapshots both sides as they stood, and stamps who a traded pick became at the draft', () => {
    const lg = testLeague('trade-history');
    setUserTeam(lg, asTeamId(0));
    const sender = teamPlayers(lg, asTeamId(0)).find((p) => p.contract && p.contract.salary > 0)!;
    const receiver = teamPlayers(lg, asTeamId(7))[0]!;
    const pick = lg.picks.find((pk) => pk.owner === 0 && pk.season === lg.season && pk.round === 1)!;
    const hit = capHit(sender.contract);
    executeTrade(lg, asTeamId(0), asTeamId(7), [P(sender.id, 0.5), { kind: 'pick', id: pick.id }], [P(receiver.id)]);
    const t = lg.trades!.at(-1);
    expect(t!.teams).toEqual([0, 7]);
    expect(t!.sent[1].map((a) => a.id)).toEqual([receiver.id]);
    const [pl, pk] = t!.sent[0];
    expect(pl).toMatchObject({ kind: 'player', id: sender.id, name: `${sender.first} ${sender.last}`, capHit: hit });
    expect(pl!.kind === 'player' && pl!.retained).toBeGreaterThan(0);
    expect(pk).toMatchObject({ kind: 'pick', id: pick.id, round: 1, originalTeam: 0 });
    expect(pk!.kind === 'pick' && pk!.playerId).toBeUndefined();

    setupDraft(lg);
    runDraftUntilUser(lg, true);
    const sel = lg.draft!.log.find((x) => x.pickId === pick.id)!;
    expect(sel.teamId).toBe(7);
    expect(pk).toMatchObject({ overall: pick.overall, playerId: sel.playerId });
  });
});
