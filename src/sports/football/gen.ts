import { CONFIG } from '../../engine/config/balance';
import { FB } from './balance';
import { clamp, type Rng } from '../../engine/core/rng';
import { randomDevCurve, randomMakeup, randomTraits } from '../../engine/makeup';
import { posOverall } from '../../engine/ratings';
import type { NewPlayerOptions, Sport } from '../../engine/sport';
import type { Attr, Player, Pos, Ratings } from '../../engine/types';
import { applyArchetypeTilt, pickArchetype, type Archetype } from '../../engine/archetypes';
import { randomCollege, randomName } from '../../engine/gen/names';
import type { Drills } from './types';
import { asPlayerId } from '../../engine/ids';

// Typical values for attributes that are NOT key to a position.
const BASE: Record<Pos, Partial<Record<Attr, number>>> = {
  QB: { str: 55, tkl: 25, cth: 40, btk: 45, bsc: 60 },
  RB: { rte: 55, pbk: 45, rbk: 40, thp: 30 },
  WR: { btk: 50, bsc: 60, rbk: 40, tkl: 30 },
  TE: { agi: 60, elu: 45, bsc: 60 },
  OT: { spd: 48, cth: 20, tkl: 30 },
  IOL: { spd: 45, cth: 20, tkl: 30 },
  EDGE: { awr: 60, mcv: 30, zcv: 35, bsc: 30 },
  DT: { spd: 55, agi: 55, zcv: 25, mcv: 20 },
  LB: { str: 68, agi: 65, cth: 45 },
  CB: { str: 50, cth: 55, rds: 40, prs: 30 },
  S: { str: 58, agi: 68, cth: 55, prs: 35 },
  K: { spd: 50, str: 40, agi: 50, awr: 60 },
  P: { spd: 50, str: 45, agi: 50, awr: 60 },
};

export const BODY: Record<Pos, [number, number, number, number]> = {
  // height mean, sd, weight mean, sd
  QB: [75, 1.8, 222, 11],
  RB: [70.5, 1.8, 212, 11],
  WR: [73, 2.4, 200, 12],
  TE: [76.5, 1.4, 250, 9],
  OT: [77.5, 1.2, 315, 11],
  IOL: [75.5, 1.2, 312, 11],
  EDGE: [76, 1.4, 262, 12],
  DT: [75, 1.4, 305, 15],
  LB: [74, 1.4, 238, 9],
  CB: [71.5, 1.7, 193, 8],
  S: [72.5, 1.4, 205, 8],
  K: [72.5, 2, 195, 12],
  P: [74, 2, 210, 12],
};

export function makeRatings(sport: Sport, rng: Rng, pos: Pos, target: number, archetype?: Archetype): Ratings {
  const w = sport.overallWeights[pos];
  const base = BASE[pos];
  const r = {} as Ratings;
  const noise = CONFIG.gen.attrNoise;
  for (const a of sport.attrs) {
    if (w[a] !== undefined) r[a] = target + rng.normal(0, noise);
    else r[a] = (base[a] ?? 32) + rng.normal(0, 9);
  }
  if (archetype) applyArchetypeTilt(r, archetype);
  // Shift key attributes so the overall lands on target.
  for (let i = 0; i < 3; i++) {
    const diff = target - posOverall(sport, r, pos);
    for (const a of Object.keys(w) as Attr[]) r[a] += diff;
  }
  for (const a of sport.attrs) r[a] = clamp(r[a], CONFIG.dev.ratingMin, CONFIG.dev.ratingMax);
  return r;
}

export function makeMeasurables(rng: Rng, pos: Pos, r: Ratings) {
  const [hm, hs, wm, ws] = BODY[pos];
  const height = Math.round(clamp(rng.normal(hm, hs), 66, 81));
  const weight = Math.round(clamp(rng.normal(wm + (height - hm) * 5, ws), 165, 360));
  const forty = +(4.25 + (99 - r.spd) * 0.0115 + Math.max(0, weight - 245) * 0.0022 + rng.normal(0, 0.03)).toFixed(2);
  const bench = Math.round(clamp(6 + (r.str - 40) * 0.45 + rng.normal(0, 2), 3, 45));
  const vertical = +clamp(24 + ((r.agi + r.spd) / 2 - 40) * 0.24 + rng.normal(0, 1.8) - Math.max(0, weight - 260) * 0.03, 20, 46).toFixed(1);
  return { height, weight, forty, bench, vertical };
}

const eighth = (x: number) => Math.round(x * 8) / 8;

export function makeDrills(rng: Rng, r: Ratings, height: number, weight: number, forty: number): Drills {
  const D = FB.gen.drills;
  const tall = height - 74;
  const ath = (r.spd + r.agi) / 2 - 40;
  return {
    arm: eighth(clamp(D.arm.base + tall * D.arm.perHeight + rng.normal(0, D.arm.sd), D.arm.min, D.arm.max)),
    hand: eighth(clamp(D.hand.base + tall * D.hand.perHeight + rng.normal(0, D.hand.sd), D.hand.min, D.hand.max)),
    tenSplit: +(forty * D.tenSplitShare + rng.normal(0, D.tenSplitSd)).toFixed(2),
    broad: Math.round(clamp(D.broad.base + ath * D.broad.perAth - Math.max(0, weight - 250) * D.broad.perLb + rng.normal(0, D.broad.sd), D.broad.min, D.broad.max)),
    cone: +clamp(D.cone.base - (r.agi - 40) * D.cone.perAgi + Math.max(0, weight - 230) * D.cone.perLb + rng.normal(0, D.cone.sd), D.cone.min, D.cone.max).toFixed(2),
    shuttle: +clamp(
      D.shuttle.base - (r.agi - 40) * D.shuttle.perAgi + Math.max(0, weight - 230) * D.shuttle.perLb + rng.normal(0, D.shuttle.sd),
      D.shuttle.min,
      D.shuttle.max,
    ).toFixed(2),
  };
}

export function potentialFor(rng: Rng, ovr: number, age: number): number {
  let room = 0;
  if (age <= 24) room = Math.max(0, rng.normal(6 + (24 - age) * 2.2, 4.5));
  else if (age <= 27) room = Math.max(0, rng.normal(1.5, 2));
  return clamp(ovr + room, ovr, 99);
}

export function createPlayer(sport: Sport, rng: Rng, id: number, pos: Pos, target: number, age: number, opts: NewPlayerOptions = {}): Player {
  // The style comes from its own substream so adding archetypes didn't reshuffle every generated league.
  const ratings = makeRatings(sport, rng, pos, clamp(target, 25, 99), pickArchetype(sport, rng.fork('arch', id), pos));
  const ovr = posOverall(sport, ratings, pos);
  const name = randomName(rng);
  const college = randomCollege(rng);
  const m = makeMeasurables(rng, pos, ratings);
  const prefsRaw = [rng.float(0.2, 1), rng.float(0.1, 1), rng.float(0.1, 1)];
  const sum = prefsRaw[0]! + prefsRaw[1]! + prefsRaw[2]!;
  return {
    id: asPlayerId(id),
    first: name.first,
    last: name.last,
    pos,
    age,
    college: college.name,
    smallSchool: college.small,
    ...m,
    measured: opts.status !== 'prospect',
    // Own substream so adding drills didn't reshuffle every generated league.
    drills: makeDrills(rng.fork('drills', id), ratings, m.height, m.weight, m.forty),
    ratings,
    potential: opts.potential ?? potentialFor(rng, ovr, age),
    // Own substreams so adding makeup and development curves didn't reshuffle every generated league.
    traits: { ...randomTraits(rng), ...randomMakeup(rng.fork('makeup', id)) },
    dev: randomDevCurve(rng.fork('devcurve', id)),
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
    learned: [],
  };
}

// Relative prospect counts by position per draft class.
const CLASS_MIX: Record<Pos, number> = { QB: 12, RB: 20, WR: 38, TE: 16, OT: 22, IOL: 28, EDGE: 26, DT: 24, LB: 26, CB: 32, S: 24, K: 5, P: 5 };

/** `strength` shifts the whole class in overall points (league setting, see GenTuning.draftStrength). */
export function generateDraftClass(sport: Sport, rng: Rng, startId: number, strength = 0): Player[] {
  const G = CONFIG.gen;
  const n = G.draftClassSize;
  const positions = Object.keys(CLASS_MIX) as Pos[];
  const weights = positions.map((p) => CLASS_MIX[p]);
  // Deep and shallow years by position.
  const depth: Partial<Record<Pos, number>> = {};
  for (const p of positions) depth[p] = rng.normal(0, 3.2);
  const out: Player[] = [];
  for (let i = 0; i < n; i++) {
    const pos = rng.weighted(positions, weights);
    const specialist = pos === 'K' || pos === 'P';
    let q = 83 - 35 * Math.pow(i / n, 0.72) + rng.normal(0, 4) + (depth[pos] ?? 0) + strength;
    if (specialist) q -= 6;
    if (i < G.blueChipTop && rng.chance(G.blueChipChance)) q += rng.float(G.blueChipMin, G.blueChipMax);
    const age = rng.weighted([21, 22, 23, 24], [3, 5, 3, 1]);
    const pot = clamp(q + rng.normal(0, 3), 40, 99);
    const gap = clamp(rng.normal(13 + (22 - age) * 2, 4), 3, 28);
    const ovr = clamp(pot - gap, 32, 85);
    const p = createPlayer(sport, rng, startId + i, pos, ovr, age, { potential: pot, experience: 0, status: 'prospect' });
    p.potential = Math.max(pot, posOverall(sport, p.ratings, pos));
    // A few prospects are badly misread by everyone: these become the busts and late-round gems (§4.2).
    const tail = rng.chance(p.smallSchool ? G.illusionTailChanceSmallSchool : G.illusionTailChance);
    p.illusion = rng.normal(0, tail ? G.illusionTailSd : p.smallSchool ? G.illusionSdSmallSchool : G.illusionSd);
    // College listings flatter.
    p.measured = false;
    p.draft = null;
    out.push(p);
  }
  // Rarely, a once-in-a-lifetime phenom tops the class. Own substream, so other classes are unchanged.
  const ph = rng.fork('phenom');
  if (ph.chance(G.phenomChance)) {
    const pos = ph.weighted(
      positions.filter((x) => x !== 'K' && x !== 'P'),
      positions.filter((x) => x !== 'K' && x !== 'P').map((x) => CLASS_MIX[x]),
    );
    const p = createPlayer(sport, ph, startId, pos, ph.float(G.phenomOvr[0], G.phenomOvr[1]), 21, { potential: G.phenomPot, experience: 0, status: 'prospect' });
    // A freak athlete too, so the combine backs up the tape (the lifetime tier needs both).
    for (const k of sport.physical) p.ratings[k] = clamp(p.ratings[k] + G.phenomAthletic, CONFIG.dev.ratingMin, CONFIG.dev.ratingMax);
    const m = makeMeasurables(ph.fork('measurables'), pos, p.ratings);
    Object.assign(p, m);
    p.drills = makeDrills(ph.fork('drills'), p.ratings, m.height, m.weight, m.forty);
    p.potential = Math.max(G.phenomPot, posOverall(sport, p.ratings, pos));
    p.illusion = Math.abs(ph.normal(0, G.illusionSd)); // his tape is exactly what it looks like
    p.measured = false;
    out[0] = p;
  }
  return out;
}
