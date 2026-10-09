import { describe, expect, it } from 'vitest';
import { FB } from '../src/sports/football/balance';
import { Rng } from '../src/engine/core/rng';
import { testLeague } from './fixtures';
import { buildSimTeam } from '../src/sports/football/match/build';
import { DEF_CALLS, OFF_CALLS } from '../src/sports/football/match/calls';
import { CoachSim } from '../src/sports/football/match/coach';
import { winProb } from '../src/sports/football/match/wp';
import { asGameId } from '../src/engine/ids';

const lg = testLeague('calls');

function sim(seed: string, opts: { interactive?: boolean; playCalls?: boolean } = {}) {
  const r = new Rng(seed);
  return new CoachSim({
    home: buildSimTeam(lg, lg.teams[0]!, r.fork('h'), { isUser: true, playoff: false }),
    away: buildSimTeam(lg, lg.teams[1]!, r.fork('a'), { isUser: false, playoff: false }),
    rng: r.fork('s'),
    weather: 'clear',
    recordLog: true,
    ...opts,
  });
}

/** A sim parked at a scrimmage down for matchup probes. */
function at(down: number, toGo: number, ballOn: number) {
  const s = sim('probe');
  s.phase = 'scrimmage';
  s.poss = 0;
  s.down = down;
  s.toGo = toGo;
  s.ballOn = ballOn;
  return s;
}

/** Play a whole interactive game, answering every decision with `pick`. */
function coach(seed: string, pick: (s: CoachSim) => string) {
  const s = sim(seed, { interactive: true, playCalls: true });
  const kinds: string[] = [];
  let guard = 0;
  while (!s.isOver() && guard++ < 6000) {
    if (s.pending) {
      kinds.push(s.pending.kind);
      s.decide(pick(s));
    } else s.step();
  }
  return { s, kinds };
}

describe('play-call matrix', () => {
  it('has no dominant call on either side', () => {
    const M = FB.sim.calls.matrix;
    for (const o of OFF_CALLS) expect(DEF_CALLS.some((d) => M[o][d] < 0)).toBe(true);
    for (const d of DEF_CALLS) expect(OFF_CALLS.some((o) => M[o][d] > 0)).toBe(true);
  });

  it('screens beat the blitz and struggle against man', () => {
    const s = at(3, 6, 45);
    expect(s.callMatchup('screen', 'blitz', 3000).succ).toBeGreaterThan(s.callMatchup('screen', 'man', 3000).succ + 0.04);
  });

  it('deep shots die against two-deep and hit against man', () => {
    const s = at(3, 12, 40);
    expect(s.callMatchup('deep', 'man', 3000).yds).toBeGreaterThan(s.callMatchup('deep', 'twoDeep', 3000).yds + 1.5);
  });

  it('inside runs get stuffed by a stacked box and find room against two-deep', () => {
    const s = at(3, 2, 50);
    expect(s.callMatchup('insideRun', 'twoDeep', 3000).succ).toBeGreaterThan(s.callMatchup('insideRun', 'stackBox', 3000).succ + 0.06);
  });

  it('play action punishes a stacked box', () => {
    const s = at(2, 8, 45);
    expect(s.callMatchup('playAction', 'stackBox', 3000).yds).toBeGreaterThan(s.callMatchup('playAction', 'blitz', 3000).yds + 1);
  });

  it('matchup probes never touch the real game', () => {
    const s = at(3, 6, 45);
    const before = JSON.stringify([s.score, s.box, s.log, s.ballOn, s.down]);
    s.callMatchup('deep', 'blitz', 500);
    expect(JSON.stringify([s.score, s.box, s.log, s.ballOn, s.down])).toBe(before);
  });
});

describe('coached games', () => {
  it('ask for key-down calls, two halftime adjustments, and finish', () => {
    const { s, kinds } = coach('flow', (x) => x.pending!.recommended);
    expect(s.isOver()).toBe(true);
    expect(kinds.filter((k) => k === 'offCall').length).toBeGreaterThan(8);
    expect(kinds.filter((k) => k === 'defCall').length).toBeGreaterThan(5);
    const h = kinds.indexOf('halftimeOff');
    expect(h).toBeGreaterThanOrEqual(0);
    expect(kinds[h + 1]).toBe('halftimeDef');
  });

  it('every call option carries odds, and one is flagged best', () => {
    const s = sim('odds', { interactive: true, playCalls: true });
    let guard = 0;
    while (!(s.pending && s.pending.kind === 'offCall') && guard++ < 3000) {
      if (s.pending) s.decide(s.pending.recommended);
      else s.step();
    }
    const d = s.pending!;
    expect(d.options.length).toBe(OFF_CALLS.length + 1);
    for (const o of d.options) expect(o.stats?.length).toBeGreaterThan(0);
    expect(d.options.filter((o) => o.best).length).toBeGreaterThanOrEqual(1);
    expect(d.wp).toBeGreaterThan(0);
    expect(d.wp).toBeLessThan(1);
  });

  it('is deterministic for the same seed and the same decisions', () => {
    const pickBest = (x: CoachSim) => x.pending!.options.find((o) => o.best)?.id ?? x.pending!.recommended;
    const a = coach('det', pickBest).s;
    const b = coach('det', pickBest).s;
    expect(a.score).toEqual(b.score);
    expect(a.log).toEqual(b.log);
  });

  it('records each decision with the staff pick, the odds shown and the outcome', () => {
    const { s, kinds } = coach('recap', (x) => x.pending!.options[0]!.id);
    expect(s.decisions.length).toBe(kinds.length);
    for (const r of s.decisions) {
      expect(r.staff).toBeTruthy();
      expect(r.outcome).toBeTruthy();
      if (r.kind === 'offCall' || r.kind === 'defCall') {
        expect(r.ran).toMatch(/ vs\. /);
        expect(typeof r.success).toBe('boolean');
        expect(r.p).toBeGreaterThanOrEqual(0);
      }
    }
    expect(s.decisions.some((r) => r.kind === 'halftimeOff' && /after halftime/.test(r.outcome!))).toBe(true);
  });

  it('does not record decisions made on the user\'s behalf', () => {
    const s = sim('auto', { interactive: true, playCalls: true });
    s.simToEnd();
    expect(s.decisions).toEqual([]);
  });

  it('shown call odds match what actually happens', () => {
    let p = 0;
    let won = 0;
    let n = 0;
    for (let i = 0; i < 16; i++) {
      for (const r of coach(`honest${i}`, (x) => x.pending!.recommended).s.decisions) {
        if ((r.kind !== 'offCall' && r.kind !== 'defCall') || typeof r.success !== 'boolean') continue;
        p += r.p!;
        won += r.success ? 1 : 0;
        n++;
      }
    }
    expect(n).toBeGreaterThan(400);
    expect(Math.abs(won / n - p / n)).toBeLessThan(0.05);
  });

  it('a snapshot resumes the exact same game, even through JSON', () => {
    const pick = (x: CoachSim) => x.pending!.options.find((o) => o.best)?.id ?? x.pending!.recommended;
    const run = (s: CoachSim, until: number) => {
      let g = 0;
      while (!s.isOver() && g++ < until) {
        if (s.pending) s.decide(pick(s));
        else s.step();
      }
    };
    const straight = sim('resume', { interactive: true, playCalls: true });
    run(straight, 9000);

    const first = sim('resume', { interactive: true, playCalls: true });
    run(first, 140); // stop mid-game, possibly with a decision pending
    const snap = JSON.parse(JSON.stringify(first.snapshot(asGameId(1))));
    const resumed = sim('resume', { interactive: true, playCalls: true });
    expect(resumed.restore(snap)).toBe(true);
    run(resumed, 9000);

    expect(resumed.score).toEqual(straight.score);
    expect(resumed.log).toEqual(straight.log);
    expect(resumed.decisions).toEqual(straight.decisions);
  });

  it('rejects a snapshot from another format version', () => {
    const s = sim('ver', { interactive: true });
    const snap = { ...s.snapshot(asGameId(1)), v: -1 };
    expect(sim('ver', { interactive: true }).restore(snap)).toBe(false);
  });

  it('headless games never pause or track tendencies', () => {
    const s = sim('headless');
    s.simToEnd();
    expect(s.pending).toBeNull();
    expect(s.tend[0].plays + s.tend[1].plays).toBe(0);
  });
});

describe('win probability', () => {
  it('rises with the lead, field position and a shrinking clock when ahead', () => {
    expect(winProb(7, 1800, true, 25)).toBeGreaterThan(winProb(0, 1800, true, 25));
    expect(winProb(0, 1800, true, 80)).toBeGreaterThan(winProb(0, 1800, true, 20));
    expect(winProb(3, 60, false, 25)).toBeGreaterThan(winProb(3, 1800, false, 25));
    expect(winProb(0, 3600, false, 25)).toBeGreaterThan(0.4);
    expect(winProb(0, 3600, false, 25)).toBeLessThan(0.6);
  });
});
