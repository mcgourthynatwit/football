// Sim many full seasons headless and watch for drift in talent, ages, rosters and cap.
import '../src/sports';
import { starters } from '../src/engine/ai/depth';
import { generateLeague, setUserTeam } from '../src/engine/gen/league';
import { posOverall } from '../src/engine/ratings';
import { advance } from '../src/engine/season/flow';
import type { League } from '../src/engine/types';
import { POSITIONS } from '../src/sports/football/keys';
import { football } from '../src/sports/football';
import { FACILITY_IDS, facilityLevel } from '../src/engine/club/facilities';
import { teamPlayers } from '../src/engine/roster';
import { payroll } from '../src/engine/cap';
import { asTeamId } from '../src/engine/ids';
import { coachOf } from '../src/engine/modes/mode';

const args = process.argv.slice(2);
const n = Number(args[args.indexOf('--seasons') + 1] || 10);
const lg = generateLeague(String(args[args.indexOf('--seed') + 1] || 'longevity'));
setUserTeam(lg, asTeamId(0));

export function snapshot(l: League) {
  let sOvr = 0,
    sN = 0,
    stars = 0,
    ageSum = 0,
    ageN = 0,
    rosterMin = 99,
    rosterMax = 0,
    capUse = 0;
  for (const t of l.teams) {
    const r = teamPlayers(l, t.id);
    rosterMin = Math.min(rosterMin, r.length);
    rosterMax = Math.max(rosterMax, r.length);
    capUse += payroll(l, t.id) / l.cap;
    for (const p of r) {
      ageSum += p.age;
      ageN++;
      if (posOverall(football, p.ratings, p.pos) >= 90) stars++;
    }
    for (const pos of POSITIONS)
      for (const id of starters(football, t, pos)) {
        sOvr += posOverall(football, l.players[id]!.ratings, pos);
        sN++;
      }
  }
  const fa = Object.values(l.players).filter((p) => p.status === 'fa').length;
  return {
    season: l.season,
    starterOvr: +(sOvr / sN).toFixed(1),
    stars90: stars,
    avgAge: +(ageSum / ageN).toFixed(1),
    rosterMin,
    rosterMax,
    capUse: +((capUse / l.teams.length) * 100).toFixed(1),
    fa,
    players: Object.keys(l.players).length,
  };
}

const t0 = Date.now();
console.table([snapshot(lg)]);
const rows = [];
for (let s = 0; s < n; s++) {
  const startHist = lg.history.length;
  for (let i = 0; i < 200 && lg.history.length === startHist; i++) {
    const r = advance(lg);
    if (!r.ok) {
      console.log('blocked:', r.message);
      process.exit(1);
    }
  }
  if (lg.phase === 'fired') {
    lg.phase = 'seasonEnd';
    coachOf(lg).trust = 50;
  }
  // run the offseason up to the next regular season
  for (let i = 0; i < 40 && lg.phase !== 'regular'; i++) {
    lg.events = [];
    const r = advance(lg);
    if (!r.ok) {
      console.log('blocked:', r.message);
      process.exit(1);
    }
  }
  const h = lg.history.at(-1)!;
  rows.push({ ...snapshot(lg), champ: lg.teams[h.champion]!.abbrev, mvp: h.mvp !== undefined ? lg.players[h.mvp]?.last : '' });
}
console.table(rows);
// Facilities (§14.3a) vs results: do well-equipped clubs win more, and by how much?
const tiers = new Map<string, { w: number; g: number; teams: number; titles: number }>();
for (const t of lg.teams) {
  const lvl = FACILITY_IDS.reduce((sum, id) => sum + facilityLevel(lg, t.id, id), 0) / FACILITY_IDS.length;
  const key = lvl < 1.5 ? 'low (<1.5)' : lvl <= 2.5 ? 'mid (1.5–2.5)' : 'high (>2.5)';
  const row = tiers.get(key) ?? { w: 0, g: 0, teams: 0, titles: 0 };
  const recent = t.history.slice(-n);
  for (const h of recent) {
    row.w += h.w + 0.5 * h.t;
    row.g += h.w + h.l + h.t;
    if (h.result === 'Champion') row.titles++;
  }
  row.teams++;
  tiers.set(key, row);
}
console.table([...tiers].map(([tier, r]) => ({ tier, teams: r.teams, winPct: +(r.w / r.g).toFixed(3), titles: r.titles })));
console.log(`${n} seasons in ${((Date.now() - t0) / 1000).toFixed(1)}s; JSON size ${(JSON.stringify(lg).length / 1e6).toFixed(2)} MB`);
