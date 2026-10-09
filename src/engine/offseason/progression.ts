import { CONFIG } from '../config/balance';
import { rosterChanged } from '../contracts';
import { clamp, sigmoid, type Rng } from '../core/rng';
import { keyAttrs, posOverall } from '../ratings';
import type { Sport } from '../sport';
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
export function progressPlayer(sport: Sport, p: Player, rng: Rng, gamesPlayed: number, coaching: DevCoaching = { edge: 0, fit: 0 }, mentor = 0): number {
  const before = posOverall(sport, p.ratings, p.pos);
  const peak = peakAgeOf(sport, p);
  let delta: number;
  let declining = false;
  if (p.age < peak) {
    const room = Math.max(0, p.potential - before);
    const rate =
      D.growthRate +
      (D.workEthicGrowth * (p.traits.workEthic - 50)) / 100 +
      (p.traits.coachability - 50) / D.coachabilityPer +
      D.playingTimeBonus * Math.min(1, gamesPlayed / D.fullTimeGames) +
      SD.growthK * coaching.edge +
      (coaching.fit > 0 ? SD.fit : coaching.fit < 0 ? SD.misfit : 0) +
      mentor;
    delta = room * clamp(rate * p.dev.growth, D.rateRange[0], D.rateRange[1]) + rng.normal(0, D.growthNoise);
  } else if (p.age <= peak + D.plateauYears) {
    delta = rng.normal(D.plateauDrift + (p.traits.workEthic - 50) / 100, D.plateauNoise) + SD.vetK * coaching.edge + SD.fitVet * coaching.fit + competeDev(p);
  } else {
    declining = true;
    delta =
      -(D.declineBase + D.declinePerYear * (p.age - peak - D.plateauYears)) * p.dev.decline +
      rng.normal(0, D.declineNoise) +
      (p.traits.workEthic - 50) / D.declineWorkEthicPer +
      SD.vetK * coaching.edge +
      SD.fitVet * coaching.fit +
      competeDev(p);
  }
  for (const a of keyAttrs(sport, p.pos)) {
    const mult = declining && sport.physical.includes(a) ? D.physicalDeclineMult : 1;
    p.ratings[a] = clamp(p.ratings[a] + delta * mult + rng.normal(0, D.attrNoise), D.ratingMin, D.ratingMax);
  }
  if (declining) for (const a of sport.physical) if (!keyAttrs(sport, p.pos).includes(a)) p.ratings[a] = clamp(p.ratings[a] + delta, D.ratingMin, D.ratingMax);
  const after = posOverall(sport, p.ratings, p.pos);
  if (p.age + 1 >= peak) p.potential = after;
  else p.potential = clamp(p.potential + rng.normal(0, D.potentialNoise), after, D.ratingMax);
  return after - before;
}

export function retirementChance(sport: Sport, p: Player): number {
  const R = CONFIG.retire;
  if (p.age >= R.forcedAge) return 1;
  const ovr = posOverall(sport, p.ratings, p.pos);
  let x = (p.age - retireAgeOf(sport, p)) * R.ageK + (R.ovrPivot - ovr) / R.ovrPer + R.base;
  if (p.status === 'fa') x += R.faBump;
  if (p.injury && p.injury.weeks >= R.injuryWeeks && p.age >= R.injuryAge) x += R.injuryBump;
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
