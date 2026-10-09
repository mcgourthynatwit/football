import { registerCache } from '../core/cache';
import { hashUniform } from '../core/rng';
import type { League } from '../types';

export interface Standing {
  teamId: number;
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  divW: number;
  divL: number;
  divT: number;
  confW: number;
  confL: number;
  confT: number;
  streak: string;
  last5: string;
}

export const pct = (w: number, l: number, t: number) => (w + l + t === 0 ? 0 : (w + t * 0.5) / (w + l + t));

let standingsCache: { key: string; val: Record<number, Standing> } | null = null;
registerCache('standings', () => (standingsCache = null));

export function computeStandings(league: League): Record<number, Standing> {
  let played = 0;
  for (const g of league.games) if (g.played) played++;
  const key = `${league.id}|${league.season}|${league.userTeamId}|${league.games.length}|${played}`;
  if (standingsCache && standingsCache.key === key) return standingsCache.val;
  const val = computeStandingsUncached(league);
  standingsCache = { key, val };
  return val;
}

function computeStandingsUncached(league: League): Record<number, Standing> {
  const s: Record<number, Standing> = {};
  for (const t of league.teams)
    s[t.id] = { teamId: t.id, w: 0, l: 0, t: 0, pf: 0, pa: 0, divW: 0, divL: 0, divT: 0, confW: 0, confL: 0, confT: 0, streak: '', last5: '' };
  const results: Record<number, string[]> = {};
  for (const g of league.games) {
    if (!g.played || !g.score || g.playoffRound) continue;
    const [hs, as] = g.score;
    const H = s[g.home]!;
    const A = s[g.away]!;
    H.pf += hs;
    H.pa += as;
    A.pf += as;
    A.pa += hs;
    const th = league.teams[g.home]!;
    const ta = league.teams[g.away]!;
    const sameDiv = th.conf === ta.conf && th.div === ta.div;
    const sameConf = th.conf === ta.conf;
    const rec = (X: Standing, r: 'w' | 'l' | 't') => {
      X[r]++;
      if (sameDiv) X[(r === 'w' ? 'divW' : r === 'l' ? 'divL' : 'divT') as 'divW']++;
      if (sameConf) X[(r === 'w' ? 'confW' : r === 'l' ? 'confL' : 'confT') as 'confW']++;
      (results[X.teamId] ??= []).push(r.toUpperCase());
    };
    if (hs > as) {
      rec(H, 'w');
      rec(A, 'l');
    } else if (as > hs) {
      rec(A, 'w');
      rec(H, 'l');
    } else {
      rec(H, 't');
      rec(A, 't');
    }
  }
  for (const id in s) {
    const r = results[id] ?? [];
    s[id]!.last5 = r.slice(-5).join('');
    if (r.length) {
      const last = r[r.length - 1]!;
      let n = 0;
      for (let i = r.length - 1; i >= 0 && r[i] === last; i--) n++;
      s[id]!.streak = `${last}${n}`;
    }
  }
  return s;
}

function h2hPct(league: League, team: number, group: Set<number>): number {
  let w = 0,
    l = 0,
    t = 0;
  for (const g of league.games) {
    if (!g.played || !g.score || g.playoffRound) continue;
    const opp = g.home === team ? g.away : g.away === team ? g.home : -1;
    if (opp < 0 || !group.has(opp)) continue;
    const my = g.home === team ? g.score[0] : g.score[1];
    const their = g.home === team ? g.score[1] : g.score[0];
    if (my > their) w++;
    else if (my < their) l++;
    else t++;
  }
  return w + l + t === 0 ? 0.5 : pct(w, l, t);
}

/** Sort teams: win %, head-to-head, division %, conference %, point diff, seeded coin flip. */
export function rankTeams(league: League, ids: number[], st: Record<number, Standing>): number[] {
  const byPct = (id: number) => pct(st[id]!.w, st[id]!.l, st[id]!.t);
  const sorted = [...ids].sort((a, b) => byPct(b) - byPct(a));
  // Group ties and apply tiebreakers within each group
  const out: number[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i + 1;
    while (j < sorted.length && Math.abs(byPct(sorted[j]!) - byPct(sorted[i]!)) < 1e-9) j++;
    const group = sorted.slice(i, j);
    if (group.length > 1) {
      const gs = new Set(group);
      const sameDiv = group.every((id) => league.teams[id]!.div === league.teams[group[0]!]!.div && league.teams[id]!.conf === league.teams[group[0]!]!.conf);
      group.sort((a, b) => {
        const A = st[a]!,
          B = st[b]!;
        const h = h2hPct(league, b, gs) - h2hPct(league, a, gs);
        if (Math.abs(h) > 1e-9) return h;
        if (sameDiv) {
          const d = pct(B.divW, B.divL, B.divT) - pct(A.divW, A.divL, A.divT);
          if (Math.abs(d) > 1e-9) return d;
        }
        const c = pct(B.confW, B.confL, B.confT) - pct(A.confW, A.confL, A.confT);
        if (Math.abs(c) > 1e-9) return c;
        const pd = B.pf - B.pa - (A.pf - A.pa);
        if (pd !== 0) return pd;
        return hashUniform(league.seed, league.season, 'coin', a) - hashUniform(league.seed, league.season, 'coin', b);
      });
    }
    out.push(...group);
    i = j;
  }
  return out;
}

export function divisionOrder(league: League, conf: number, div: number, st: Record<number, Standing>): number[] {
  return rankTeams(
    league,
    league.teams.filter((t) => t.conf === conf && t.div === div).map((t) => t.id),
    st,
  );
}

/** Seeds 1–7 for a conference: 4 division winners then 3 wild cards. */
export function playoffSeeds(league: League, conf: number, st: Record<number, Standing>): number[] {
  const winners: number[] = [];
  const rest: number[] = [];
  for (let d = 0; d < 4; d++) {
    const o = divisionOrder(league, conf, d, st);
    winners.push(o[0]!);
    rest.push(...o.slice(1));
  }
  const seededWinners = rankTeams(league, winners, st);
  const wc = rankTeams(league, rest, st).slice(0, 3);
  return [...seededWinners, ...wc];
}

export function recordStr(s: Standing): string {
  return `${s.w}-${s.l}${s.t ? `-${s.t}` : ''}`;
}
