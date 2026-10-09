// Baseball players: ratings built around a target overall, handedness, a showcase line (60 time, exit velocity,
// velocity) that follows the ratings, and draft classes of mostly young, raw prospects.
import { CONFIG } from '../../engine/config/balance';
import { BB } from './balance';
import { clamp, type Rng } from '../../engine/core/rng';
import { randomDevCurve, randomMakeup, randomTraits } from '../../engine/makeup';
import { posOverall } from '../../engine/ratings';
import type { NewPlayerOptions, Sport } from '../../engine/sport';
import type { Attr, Player, Pos, Ratings } from '../../engine/types';
import { applyArchetypeTilt, pickArchetype, type Archetype } from '../../engine/archetypes';
import { randomCollege, randomName } from '../../engine/gen/names';
import { asPlayerId } from '../../engine/ids';
import { isPitcher } from './ratings';
import type { BaseballPlayerFields, Hand } from './types';
import type { BaseballAttr, BaseballPos } from './keys';

const G = BB.gen;

export function makeRatings(sport: Sport, rng: Rng, pos: Pos, target: number, archetype?: Archetype): Ratings {
  const w = sport.overallWeights[pos];
  const pitcher = isPitcher(pos);
  const base: Partial<Record<string, number>> = pitcher ? G.pitcherBase : G.hitterBase;
  const r = {} as Ratings;
  for (const a of sport.attrs) {
    if (w[a] !== undefined) r[a] = target + rng.normal(0, G.attrNoise);
    else if (base[a] !== undefined) r[a] = base[a]! + rng.normal(0, G.offNoise);
    else r[a] = target - 10 + rng.normal(0, G.offNoise); // his side of the game, off his position's key attributes
  }
  if (archetype) applyArchetypeTilt(r, archetype);
  for (let i = 0; i < 3; i++) {
    const diff = target - posOverall(sport, r, pos);
    for (const a of Object.keys(w) as Attr[]) r[a] += diff;
  }
  for (const a of sport.attrs) r[a] = clamp(r[a], CONFIG.dev.ratingMin, CONFIG.dev.ratingMax);
  return r;
}

/** Handedness and the showcase line: what a scout's stopwatch and radar gun read off his tools. */
export function makeMeasurables(rng: Rng, pos: Pos, r: Ratings): Omit<BaseballPlayerFields, 'bats' | 'throws'> & { height: number; weight: number } {
  const [hm, hs, wm, ws] = G.body[pos as BaseballPos];
  const height = Math.round(clamp(rng.normal(hm, hs), 66, 82));
  const weight = Math.round(clamp(rng.normal(wm + (height - hm) * 5, ws), 160, 290));
  const rb = r as Record<BaseballAttr, number>;
  const sixty = +(7.6 - (rb.spd - 40) * 0.016 + rng.normal(0, 0.06)).toFixed(2);
  const exitVelo = Math.round(clamp(96 + (rb.pow - 50) * 0.32 + rng.normal(0, 1.5), 85, 122));
  const velo = Math.round(clamp(isPitcher(pos) ? 84 + (rb.vel - 40) * 0.26 + rng.normal(0, 1) : 78 + (rb.arm - 40) * 0.22 + rng.normal(0, 1.5), 70, 104));
  return { height, weight, sixty, exitVelo, velo };
}

function hands(rng: Rng, pos: Pos): { bats: Hand | 'S'; throws: Hand } {
  const throws: Hand = pos === 'C' || pos === '2B' || pos === '3B' || pos === 'SS' ? 'R' : rng.chance(G.lefty.throw) ? 'L' : 'R';
  const bats: Hand | 'S' = rng.chance(G.lefty.switch) ? 'S' : rng.chance(throws === 'L' ? G.lefty.batIfThrowsL : G.lefty.bat) ? 'L' : 'R';
  return { bats, throws };
}

function potentialFor(rng: Rng, ovr: number, age: number): number {
  let room = 0;
  if (age <= 24) room = Math.max(0, rng.normal(7 + (24 - age) * 2.4, 4.5));
  else if (age <= 27) room = Math.max(0, rng.normal(1.5, 2));
  return clamp(ovr + room, ovr, 99);
}

/**
 * One player from one stream, drawn in this order: archetype, ratings, name, college, hands, measurables, prefs,
 * potential (unless given), core traits, makeup traits, development curve, morale.
 */
export function createPlayer(sport: Sport, rng: Rng, id: number, pos: Pos, target: number, age: number, opts: NewPlayerOptions = {}): Player {
  const archetype = pickArchetype(sport, rng, pos);
  const ratings = makeRatings(sport, rng, pos, clamp(target, 25, 99), archetype);
  const ovr = posOverall(sport, ratings, pos);
  const name = randomName(rng);
  const college = randomCollege(rng);
  const h = hands(rng, pos);
  const m = makeMeasurables(rng, pos, ratings);
  const prefsRaw = [rng.float(0.2, 1), rng.float(0.1, 1), rng.float(0.1, 1)];
  const sum = prefsRaw[0]! + prefsRaw[1]! + prefsRaw[2]!;
  const potential = opts.potential ?? potentialFor(rng, ovr, age);
  const traits = { ...randomTraits(rng), ...randomMakeup(rng) };
  const dev = randomDevCurve(rng);
  const p: Player & BaseballPlayerFields = {
    id: asPlayerId(id),
    first: name.first,
    last: name.last,
    pos,
    age,
    college: college.name,
    smallSchool: college.small,
    ...m,
    ...h,
    measured: opts.status !== 'prospect',
    ratings,
    potential,
    traits,
    dev,
    prefs: { money: prefsRaw[0]! / sum, winning: prefsRaw[1]! / sum, role: prefsRaw[2]! / sum },
    illusion: 0,
    teamId: opts.teamId ?? null,
    status: opts.status ?? 'active',
    contract: null,
    injury: null,
    suspension: 0,
    morale: Math.round(clamp(rng.normal(65, 12), 20, 95)),
    moodLog: [],
    moodMemory: 0,
    experience: opts.experience ?? Math.max(0, age - 22),
    yearsWithTeam: 0,
    draft: null,
    stats: {},
    awards: [],
    minors: {},
  };
  return p;
}

/** A draft class: high schoolers and college players, mostly years away. `strength` shifts the class (league setting). */
export function generateDraftClass(sport: Sport, rng: Rng, startId: number, strength = 0): Player[] {
  const C = CONFIG.gen;
  const positions = Object.keys(G.classMix) as Pos[];
  const weights = positions.map((p) => G.classMix[p]!);
  const out: Player[] = [];
  for (let i = 0; i < G.draftClassSize; i++) {
    const pos = rng.weighted(positions, weights);
    let pot = G.classTop - G.classSpan * Math.pow(i / G.draftClassSize, G.classCurve) + rng.normal(0, G.classNoise) + strength;
    if (i < C.blueChipTop && rng.chance(C.blueChipChance)) pot += rng.float(C.blueChipMin, C.blueChipMax);
    pot = clamp(pot, 40, 99);
    const age = rng.weighted(G.classAges, G.classAgeWeights);
    const gap = clamp(rng.normal(G.classGap + (21 - age) * G.classGapPerYear, 4), 4, 32);
    const p = createPlayer(sport, rng, startId + i, pos, clamp(pot - gap, 30, 80), age, { potential: pot, experience: 0, status: 'prospect' });
    p.potential = Math.max(pot, posOverall(sport, p.ratings, pos));
    const tail = rng.chance(p.smallSchool ? C.illusionTailChanceSmallSchool : C.illusionTailChance);
    p.illusion = rng.normal(0, tail ? C.illusionTailSd : p.smallSchool ? C.illusionSdSmallSchool : C.illusionSd);
    p.draft = null;
    out.push(p);
  }
  return out;
}
