// 17-game schedule using the real rotation formula, then week assignment with byes
// via per-week perfect matchings (randomized backtracking with restarts).
import { CONFIG } from '../../engine/config/balance';
import type { Rng } from '../../engine/core/rng';
import type { Game, League } from '../../engine/types';
import { rulesOf } from '../../engine/sport';
import { asGameId, TeamId } from '../../engine/ids';

type Pair = [TeamId, TeamId]; // [home, away]

function divisionTeams(league: League): TeamId[][][] {
  // [conf][div] → team ids ordered by last season's division finish (or id order)
  const out: TeamId[][][] = [
    [[], [], [], []],
    [[], [], [], []],
  ];
  for (const t of league.teams) out[t.conf]![t.div]!.push(t.id);
  if (league.lastStandings) {
    const rank = new Map(league.lastStandings.map((id, i) => [id, i]));
    for (const c of out) for (const d of c) d.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  }
  return out;
}

export function matchups(league: League): Pair[] {
  // Rotation year, kept non-negative for the generated season before startSeason (all rotations repeat within 12 = lcm(2, 3, 4)).
  const y = (((league.season - CONFIG.league.startSeason) % 12) + 12) % 12;
  const D = divisionTeams(league);
  const games: Pair[] = [];
  const intraRot = [
    [
      [0, 1],
      [2, 3],
    ],
    [
      [0, 2],
      [1, 3],
    ],
    [
      [0, 3],
      [1, 2],
    ],
  ][y % 3]!;
  const partner = (d: number) => {
    for (const [a, b] of intraRot) {
      if (a === d) return b!;
      if (b === d) return a!;
    }
    return -1;
  };
  for (const c of [0, 1]) {
    // Division home-and-home
    for (const div of D[c]!) {
      for (let i = 0; i < div.length; i++)
        for (let j = i + 1; j < div.length; j++) {
          games.push([div[i]!, div[j]!], [div[j]!, div[i]!]);
        }
    }
    // Rotating intra-conference division (4 games)
    for (const [a, b] of intraRot) {
      const da = D[c]![a!]!,
        db = D[c]![b!]!;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) games.push((i + j) % 2 === 0 ? [da[i]!, db[j]!] : [db[j]!, da[i]!]);
    }
    // Same-place games vs the two remaining intra-conference divisions
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        if (partner(a) === b) continue;
        for (let k = 0; k < 4; k++) {
          const ta = D[c]![a]![k]!,
            tb = D[c]![b]![k]!;
          games.push((k + y + a) % 2 === 0 ? [ta, tb] : [tb, ta]);
        }
      }
  }
  // Inter-conference rotation (4 games) and 17th same-place game
  for (let d = 0; d < 4; d++) {
    const da = D[0]![d]!,
      db = D[1]![(d + y) % 4]!;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) games.push((i + j + y) % 2 === 0 ? [da[i]!, db[j]!] : [db[j]!, da[i]!]);
    const dc = D[1]![(d + y + 2) % 4]!;
    for (let k = 0; k < 4; k++) games.push(y % 2 === 0 ? [da[k]!, dc[k]!] : [dc[k]!, da[k]!]);
  }
  balanceHome(league, games);
  return games;
}

/** Flip non-division games until every team has 8 or 9 home games. */
function balanceHome(league: League, games: Pair[]) {
  const home = new Array<number>(league.teams.length).fill(0);
  for (const [h] of games) home[h]!++;
  const sameDiv = (a: number, b: number) => league.teams[a]!.conf === league.teams[b]!.conf && league.teams[a]!.div === league.teams[b]!.div;
  for (let iter = 0; iter < 2000; iter++) {
    const bad = home.findIndex((h) => h > 9 || h < 8);
    if (bad < 0) return;
    const tooMany = home[bad]! > 9;
    let fixed = false;
    for (const g of games) {
      const [h, a] = g;
      if (sameDiv(h, a)) continue;
      if (tooMany && h === bad && home[a]! <= 8) {
        g[0] = a;
        g[1] = h;
        home[h]!--;
        home[a]!++;
        fixed = true;
        break;
      }
      if (!tooMany && a === bad && home[h]! >= 9) {
        g[0] = a;
        g[1] = h;
        home[h]!--;
        home[a]!++;
        fixed = true;
        break;
      }
    }
    if (!fixed) {
      // relax: flip with any partner to keep progressing
      for (const g of games) {
        const [h, a] = g;
        if (sameDiv(h, a)) continue;
        if ((tooMany && h === bad) || (!tooMany && a === bad)) {
          g[0] = a;
          g[1] = h;
          home[h]!--;
          home[a]!++;
          break;
        }
      }
    }
  }
}

export function makeSchedule(league: League, rng: Rng): Game[] {
  const pairs = matchups(league);
  const weeks = rulesOf(league).regularWeeks;
  for (let attempt = 0; attempt < 400; attempt++) {
    const r = rng.fork('attempt', attempt);
    const result = tryAssign(pairs, weeks, league.teams.length, r);
    if (result) {
      return result.map(([h, a, w]) => ({
        id: asGameId(league.nextGameId++),
        season: league.season,
        week: w,
        home: h,
        away: a,
        played: false,
      }));
    }
  }
  throw new Error('schedule generation failed');
}

function tryAssign(pairs: Pair[], weeks: number, nTeams: number, rng: Rng): [TeamId, TeamId, number][] | null {
  // Byes: weeks 5–14, six weeks with 4 teams and four weeks with 2.
  const byeWeek = new Array<number>(nTeams).fill(0);
  const sizes = rng.shuffle([4, 4, 4, 4, 4, 4, 2, 2, 2, 2]);
  const order = rng.shuffle([...Array(nTeams).keys()]);
  let idx = 0;
  sizes.forEach((sz, i) => {
    for (let k = 0; k < sz; k++) byeWeek[order[idx++]!] = 5 + i;
  });
  const remaining = pairs.map((p, i) => ({ h: p[0], a: p[1], i, used: false }));
  rng.shuffle(remaining);
  const out: [TeamId, TeamId, number][] = [];
  for (let w = 1; w <= weeks; w++) {
    const avail = new Set<number>();
    for (let t = 0; t < nTeams; t++) if (byeWeek[t] !== w) avail.add(t);
    const chosen: typeof remaining = [];
    let steps = 0;
    const solve = (): boolean => {
      if (avail.size === 0) return true;
      if (++steps > 4000) return false;
      // MRV: team with fewest options
      let best = -1;
      let bestOpts: typeof remaining = [];
      for (const t of avail) {
        const opts = remaining.filter((g) => !g.used && ((g.h === t && avail.has(g.a)) || (g.a === t && avail.has(g.h))));
        if (best === -1 || opts.length < bestOpts.length) {
          best = t;
          bestOpts = opts;
          if (opts.length === 0) return false;
        }
      }
      for (const g of bestOpts) {
        g.used = true;
        avail.delete(g.h);
        avail.delete(g.a);
        chosen.push(g);
        if (solve()) return true;
        chosen.pop();
        g.used = false;
        avail.add(g.h);
        avail.add(g.a);
      }
      return false;
    };
    if (!solve()) return null;
    for (const g of chosen) out.push([g.h, g.a, w]);
  }
  return out;
}
