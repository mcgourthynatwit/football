import { CONFIG } from '../config/balance';
import { rosterChanged } from '../contracts';
import { clamp, sigmoid, type Rng } from '../core/rng';
import { keyAttrs, PHYSICAL, posOverall } from '../ratings';
import { competeDev, peakAgeOf, retireAgeOf } from '../makeup';
import type { League, Player } from '../types';

const D = CONFIG.dev;
const SD = CONFIG.staff.dev;

/** What the coaching staff adds: development edge (0 = typical staff) and scheme fit. */
export interface DevCoaching {
  edge: number;
  fit: -1 | 0 | 1;
}

/** Annual development along his hidden curve (peak age, growth, decline). `mentor` is extra growth rate from a veteran leader. Returns the change in overall. */
export function progressPlayer(p: Player, rng: Rng, gamesPlayed: number, coaching: DevCoaching = { edge: 0, fit: 0 }, mentor = 0): number {
  const before = posOverall(p.ratings, p.pos);
  const peak = peakAgeOf(p);
  let delta: number;
  let declining = false;
  if (p.age < peak) {
    const room = Math.max(0, p.potential - before);
    const rate =
      D.growthRate +
      (D.workEthicGrowth * (p.traits.workEthic - 50)) / 100 +
      (p.traits.coachability - 50) / 400 +
      D.playingTimeBonus * Math.min(1, gamesPlayed / 12) +
      SD.growthK * coaching.edge +
      (coaching.fit > 0 ? SD.fit : coaching.fit < 0 ? SD.misfit : 0) +
      mentor;
    delta = room * clamp(rate * p.dev.growth, 0.05, 0.7) + rng.normal(0, D.growthNoise);
  } else if (p.age <= peak + 2) {
    delta = rng.normal(-0.3 + (p.traits.workEthic - 50) / 100, D.plateauNoise) + SD.vetK * coaching.edge + SD.fitVet * coaching.fit + competeDev(p);
  } else {
    declining = true;
    delta =
      -(D.declineBase + D.declinePerYear * (p.age - peak - 2)) * p.dev.decline +
      rng.normal(0, 1.8) +
      (p.traits.workEthic - 50) / 60 +
      SD.vetK * coaching.edge +
      SD.fitVet * coaching.fit +
      competeDev(p);
  }
  for (const a of keyAttrs(p.pos)) {
    const mult = declining && PHYSICAL.includes(a) ? D.physicalDeclineMult : 1;
    p.ratings[a] = clamp(p.ratings[a] + delta * mult + rng.normal(0, D.attrNoise), 15, 99);
  }
  if (declining) for (const a of PHYSICAL) if (!keyAttrs(p.pos).includes(a)) p.ratings[a] = clamp(p.ratings[a] + delta, 15, 99);
  const after = posOverall(p.ratings, p.pos);
  if (p.age + 1 >= peak) p.potential = after;
  else p.potential = clamp(p.potential + rng.normal(0, 1), after, 99);
  return after - before;
}

export function retirementChance(p: Player): number {
  if (p.age >= 40) return 1;
  const ovr = posOverall(p.ratings, p.pos);
  let x = (p.age - retireAgeOf(p)) * 0.9 + (62 - ovr) / 6 - 1.2;
  if (p.status === 'fa') x += 1.2;
  if (p.injury && p.injury.weeks >= 10 && p.age >= 30) x += 0.8;
  return sigmoid(x);
}

export function retire(league: League, p: Player) {
  const team = p.teamId === null ? null : league.teams[p.teamId];
  if (team) {
    for (const pos in team.depth) {
      const arr = team.depth[pos as keyof typeof team.depth];
      const i = arr.indexOf(p.id);
      if (i >= 0) arr.splice(i, 1);
    }
  }
  p.status = 'retired';
  p.teamId = null;
  rosterChanged(league);
  p.contract = null;
  p.injury = null;
  p.retiredSeason = league.season;
}
