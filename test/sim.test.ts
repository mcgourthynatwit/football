import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/core/rng';
import { trueStrength } from '../src/engine/ai/depth';
import { testLeague } from './fixtures';
import { buildSimTeam } from '../src/sports/football/match/build';
import { runCalibration } from '../src/sports/football/calibration';
import { PlaySim } from '../src/sports/football/match/plays';
import { CoachSim } from '../src/sports/football/match/coach';
import { createSim } from '../src/sports/football/match';
import { GameSim } from '../src/sports/football/match/moments';
import { football } from '../src/sports/football';
import { ATTRS } from '../src/sports/football/keys';
import { asPlayerId, type PlayerId } from '../src/engine/ids';

function play(seed: string) {
  const lg = testLeague('det');
  const r = new Rng(seed);
  const sim = new PlaySim({
    home: buildSimTeam(lg, lg.teams[0]!, r.fork('h'), {
      isUser: false,
      playoff: false,
    }),
    away: buildSimTeam(lg, lg.teams[1]!, r.fork('a'), {
      isUser: false,
      playoff: false,
    }),
    rng: r.fork('s'),
    weather: 'clear',
    recordLog: true,
  });
  sim.simToEnd();
  return sim;
}

describe('game sim', () => {
  it('a background game is headless: no coach layer, no moments; the same game watched plays out identically', () => {
    const lg = testLeague('layers');
    lg.userTeamId = lg.teams[0]!.id;
    const g = lg.games.find((x) => x.home === lg.userTeamId || x.away === lg.userTeamId)!;
    const bg = football.match.create(lg, g, { recordLog: true }) as PlaySim;
    expect(bg).toBeInstanceOf(PlaySim);
    expect(bg).not.toBeInstanceOf(CoachSim);
    expect(bg).not.toBeInstanceOf(GameSim);
    // Watched with the decisions off, the coach layer draws nothing extra: same score, same box, same log.
    const watched = createSim(lg, g, { interactive: false, recordLog: true });
    bg.simToEnd();
    watched.simToEnd();
    expect(watched.result()).toEqual({ ...bg.result(), decisions: [] });
  });

  it('is reproducible from a seed', () => {
    const a = play('x');
    const b = play('x');
    expect(a.score).toEqual(b.score);
    expect(a.log).toEqual(b.log);
    expect(play('y').log).not.toEqual(a.log);
  });

  it('box score is internally consistent', () => {
    for (const s of ['1', '2', '3', '4', '5']) {
      const sim = play(s);
      for (const side of [0, 1] as const) {
        const tb = sim.box.teams[side];
        expect(tb.yards).toBe(tb.passYds + tb.rushYds - 0 - sackYards(sim, side));
        let pts = 0;
        for (const q of sim.qScores[side]) pts += q;
        expect(pts).toBeLessThanOrEqual(sim.score[side]);
        expect(tb.passCmp).toBeLessThanOrEqual(tb.passAtt);
      }
    }
  });

  it('stays inside real-league statistical bands (smoke calibration)', () => {
    const r = runCalibration(1500, 'smoke');
    expect(r.failures).toEqual([]);
  });

  it('talent matters: a much stronger roster wins most games but not all', () => {
    const lg = testLeague('talent');
    // Two clubs of about equal strength, so the edge below is the whole difference.
    const bySt = [...lg.teams].sort((a, b) => trueStrength(lg, a) - trueStrength(lg, b));
    const [strong, weak] = [bySt[15]!, bySt[16]!];
    for (const id in lg.players) {
      const p = lg.players[id]!;
      if (p.teamId === strong.id) for (const k of ATTRS) p.ratings[k] += 2.5;
      if (p.teamId === weak.id) for (const k of ATTRS) p.ratings[k] -= 2.5;
    }
    let wins = 0;
    const N = 300;
    for (let i = 0; i < N; i++) {
      const r = new Rng(`t${i}`);
      const home = i % 2 === 0;
      const sim = new PlaySim({
        home: buildSimTeam(lg, home ? strong : weak, r.fork('h'), {
          isUser: false,
          playoff: false,
        }),
        away: buildSimTeam(lg, home ? weak : strong, r.fork('a'), {
          isUser: false,
          playoff: false,
        }),
        rng: r.fork('s'),
        weather: 'clear',
      });
      sim.simToEnd();
      const s = home ? sim.score[0] - sim.score[1] : sim.score[1] - sim.score[0];
      if (s > 0) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.72);
    expect(wins / N).toBeLessThan(0.995);
  });
});

describe('focal points', () => {
  // Sum one team's stat lines for the given players over N games with an optional featured list.
  function usage(featured: PlayerId[], ids: PlayerId[], n = 400) {
    const lg = testLeague('focal');
    const team = lg.teams[0]!;
    team.plan = { ...team.plan, featured };
    let teamTg = 0;
    const tot = ids.map(() => ({ tg: 0, rec: 0, ra: 0 }));
    for (let i = 0; i < n; i++) {
      const r = new Rng(`f${i}`);
      const sim = new PlaySim({
        home: buildSimTeam(lg, team, r.fork('h'), {
          isUser: false,
          playoff: false,
        }),
        away: buildSimTeam(lg, lg.teams[1]!, r.fork('a'), {
          isUser: false,
          playoff: false,
        }),
        rng: r.fork('s'),
        weather: 'clear',
      });
      sim.simToEnd();
      for (const line of Object.values(sim.box.players)) if (line.side === 0) teamTg += line.tg;
      ids.forEach((id, k) => {
        const line = sim.box.players[id];
        if (!line) return;
        tot[k]!.tg += line.tg;
        tot[k]!.rec += line.rec;
        tot[k]!.ra += line.ra;
      });
    }
    return { teamTg, tot };
  }

  it('featuring a receiver shifts targets to them and lowers their catch rate', () => {
    const [wr1, wr2] = testLeague('focal').teams[0]!.depth.WR as [PlayerId, PlayerId];
    let bRec = 0,
      bTg = 0,
      fRec = 0,
      fTg = 0;
    for (const id of [wr1, wr2]) {
      const base = usage([], [id], 1000);
      const feat = usage([id], [id], 1000);
      const b = base.tot[0]!;
      const f = feat.tot[0]!;
      expect(f.tg / feat.teamTg).toBeGreaterThan((b.tg / base.teamTg) * 1.3);
      bRec += b.rec;
      bTg += b.tg;
      fRec += f.rec;
      fTg += f.tg;
    }
    // Forcing the ball into coverage costs efficiency.
    expect(fRec / fTg).toBeLessThan(bRec / bTg - 0.005);
  });

  it('featuring an RB moves carries toward them', () => {
    const [rb1, rb2] = testLeague('focal').teams[0]!.depth.RB as [PlayerId, PlayerId];
    const base = usage([], [rb1, rb2]).tot;
    const f2 = usage([rb2], [rb1, rb2]).tot;
    const f1 = usage([rb1], [rb1, rb2]).tot;
    const share = (t: typeof base) => t[1]!.ra / (t[0]!.ra + t[1]!.ra);
    expect(share(f2)).toBeGreaterThan(share(base) + 0.15);
    expect(share(f1)).toBeLessThan(share(base) - 0.1);
  });

  it('ignores featured players who are not dressed', () => {
    const a = usage([], [], 20);
    const b = usage([asPlayerId(999999)], [], 20);
    expect(b.teamTg).toBe(a.teamTg);
  });
});

function sackYards(sim: PlaySim, side: 0 | 1): number {
  const tb = sim.box.teams[side];
  return tb.passYds + tb.rushYds - tb.yards;
}
