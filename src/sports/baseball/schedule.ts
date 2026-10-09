// The 162-game schedule: 54 rounds of three-game series, two a week (days 1–3 and 4–6), each round a pairing of
// every club. A club plays each division rival in five series, the rest of its league in two, and the other league in
// one series against fourteen of its fifteen clubs (which one it skips rotates by season). Rounds are found one at a
// time by randomized backtracking, with restarts.
import { CONFIG } from '../../engine/config/balance';
import type { Rng } from '../../engine/core/rng';
import type { Game, League } from '../../engine/types';
import { asGameId, type TeamId } from '../../engine/ids';

const SERIES = { division: 5, league: 2, inter: 1 }; // series against each such opponent
const GAMES_PER_SERIES = 3;

/** Series still owed between every pair of clubs (symmetric). */
function seriesCounts(l: League): number[][] {
  const n = l.teams.length;
  const c = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const y = (((l.season - CONFIG.league.startSeason) % 15) + 15) % 15;
  const byLeague: TeamId[][] = [[], []];
  for (const t of l.teams) byLeague[t.conf]!.push(t.id);
  for (const a of l.teams)
    for (const b of l.teams) {
      if (a.id >= b.id) continue;
      let k = 0;
      if (a.conf === b.conf) k = a.div === b.div ? SERIES.division : SERIES.league;
      else {
        const [x, z] = a.conf === 0 ? [a, b] : [b, a];
        const skip = byLeague[1]![(byLeague[0]!.indexOf(x.id) + y) % byLeague[1]!.length];
        k = z.id === skip ? 0 : SERIES.inter;
      }
      c[a.id]![b.id] = k;
      c[b.id]![a.id] = k;
    }
  return c;
}

/** One perfect pairing from the series still owed, or null. Most-constrained club first; likeliest partners first. */
function round(c: number[][], rng: Rng): [number, number][] | null {
  const n = c.length;
  const free = new Set<number>(Array.from({ length: n }, (_, i) => i));
  const out: [number, number][] = [];
  let steps = 0;
  const go = (): boolean => {
    if (!free.size) return true;
    if (++steps > 4000) return false;
    let a = -1;
    let best = Infinity;
    for (const i of free) {
      let k = 0;
      for (const j of free) if (j !== i && c[i]![j]! > 0) k++;
      if (k < best) [a, best] = [i, k];
    }
    if (best === 0) return false;
    const partners = rng.shuffle([...free].filter((j) => j !== a && c[a]![j]! > 0)).sort((x, y) => c[a]![y]! - c[a]![x]!);
    free.delete(a);
    for (const b of partners) {
      free.delete(b);
      out.push([a, b]);
      if (go()) return true;
      out.pop();
      free.add(b);
    }
    free.add(a);
    return false;
  };
  return go() ? out : null;
}

export function makeSchedule(l: League, rng: Rng): Game[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const r = rng.fork('attempt', attempt);
    const c = seriesCounts(l);
    const rounds: [number, number][][] = [];
    const total = c[0]!.reduce((s, x) => s + x, 0);
    for (let i = 0; i < total; i++) {
      const pairs = round(c, r.fork('round', i));
      if (!pairs) break;
      for (const [a, b] of pairs) {
        c[a]![b]!--;
        c[b]![a]!--;
      }
      rounds.push(pairs);
    }
    if (rounds.length < total) continue;
    // Home field: alternate within each pairing (each club hosts its share), then by fewer home series so far.
    const hosts = Array.from({ length: l.teams.length }, () => new Array<number>(l.teams.length).fill(0));
    const homeSeries = new Array<number>(l.teams.length).fill(0);
    const games: Game[] = [];
    let id = l.nextGameId;
    rounds.forEach((pairs, ri) => {
      const week = Math.floor(ri / 2) + 1;
      const firstDay = ri % 2 === 0 ? 1 : 4;
      for (const [a, b] of pairs) {
        const aHosts = hosts[a]![b]! !== hosts[b]![a]! ? hosts[a]![b]! < hosts[b]![a]! : homeSeries[a]! <= homeSeries[b]!;
        const [home, away] = aHosts ? [a, b] : [b, a];
        hosts[home]![away]!++;
        homeSeries[home]!++;
        for (let d = 0; d < GAMES_PER_SERIES; d++)
          games.push({ id: asGameId(id++), season: l.season, week, day: firstDay + d, home: home as TeamId, away: away as TeamId, played: false });
      }
    });
    l.nextGameId = id;
    return games;
  }
  throw new Error('Could not build a baseball schedule');
}
