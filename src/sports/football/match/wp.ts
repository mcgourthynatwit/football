// Win probability: exact recursion over the drives left in the game. Each drive ends in a TD, a made FG or
// nothing, and after a TD the scorer picks kick vs two.
// Scores come in 3s and 7s, so this keeps late one-score leads honestly uncertain where a normal margin model
// (the previous approach) called them near-certain.
import { CONFIG } from '../../../engine/config/balance';
import { registerCache } from '../../../engine/core/cache';

const W = CONFIG.sim.wp;
const M = W.maxMargin;
const SIZE = 2 * M + 1;
const HALF = 1800;

// Abramowitz-Stegun 7.1.26 erf approximation (|error| < 1.5e-7).
function normCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function curve(knots: readonly (readonly [number, number])[], x: number): number {
  const first = knots[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < knots.length; i++) {
    const [x1, y1] = knots[i]!;
    const [x0, y0] = knots[i - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return knots[knots.length - 1]![1];
}

/** Value of `byYard` (knots at own 5, 15, ... 95) at `ballOn`. */
function yardCurve(byYard: readonly number[], ballOn: number): number {
  const x = Math.min(byYard.length - 1, Math.max(0, (ballOn - 5) / 10));
  const i = Math.min(byYard.length - 2, Math.floor(x));
  return byYard[i]! + (byYard[i + 1]! - byYard[i]!) * (x - i);
}

const TG = W.toGoBuckets;
const toGoBucket = (toGo: number) => {
  const i = TG.findIndex((b) => toGo <= b);
  return i < 0 ? TG.length : i;
};

/** P(this drive ends in a TD, a made FG) from the ball on `ballOn` at `down` and `toGo` (down 0 = any down). Fit by tools/fit-wp.ts. */
export function driveOdds(ballOn: number, down = 0, toGo = 10): [number, number] {
  if (down < 1 || down > 4) return [yardCurve(W.tdByYard, ballOn), yardCurve(W.fgByYard, ballOn)];
  const b = toGoBucket(toGo);
  return [yardCurve(W.driveTd[down - 1]![b]!, ballOn), yardCurve(W.driveFg[down - 1]![b]!, ballOn)];
}

/**
 * Expected points of a possession: the field-position line, moved by how much better or worse this down and
 * distance is than a typical snap from there (a 4th-and-long is worth less than a 1st-and-10 at the same spot).
 */
export function expectedPoints(ballOn: number, down = 0, toGo = 10): number {
  const base = W.epBase + W.epPerYard * ballOn;
  if (down < 1) return base;
  const [t, f] = driveOdds(ballOn, down, toGo);
  const [t0, f0] = driveOdds(ballOn);
  return base + (6 + XP) * (t - t0) + 3 * (f - f0);
}

interface Chain {
  /** us[n][d + M]: P(side wins) with n drives left before the chain's end, side's drive next, side leading by d. */
  us: Float64Array[];
  /** them[n][d + M]: same with the opponent's drive next. */
  them: Float64Array[];
}

interface Tables {
  /** Second half (and overtime): the chain ends with the game. */
  h2: Chain;
  /** First half: the chain ends at halftime, valued at the second-half kickoff to side (`recv`) or to the opponent (`kick`). */
  h1: { recv: Chain; kick: Chain };
  /** Drive-odds multiplier from the point spread, for side and opponent. */
  fUs: number;
  fThem: number;
}

const XP = CONFIG.sim.xpProb;
const HALF_DRIVES = curve(W.halfDrives, HALF); // drives after a half's opening kickoff
const MAX_DRIVES = Math.ceil(HALF_DRIVES) + 1;
const cache = new Map<number, Tables>();
registerCache('wp', () => cache.clear());

const at = (t: Float64Array, i: number) => t[i < 0 ? 0 : i >= SIZE ? SIZE - 1 : i]!;

/** Value of a TD by the side that maximizes (sign 1) or the opponent (sign -1), given the table after the try. */
function tdValue(t: Float64Array, i: number, sign: 1 | -1): number {
  const kick = XP * at(t, i + 7 * sign) + (1 - XP) * at(t, i + 6 * sign);
  const two = W.twoPt * at(t, i + 8 * sign) + (1 - W.twoPt) * at(t, i + 6 * sign);
  return sign === 1 ? Math.max(kick, two) : Math.min(kick, two);
}

/** Value of a drive with TD / FG odds (pT, pF) by side (sign 1) or the opponent (sign -1). */
function driveValue(t: Float64Array, i: number, pT: number, pF: number, sign: 1 | -1): number {
  return pT * tdValue(t, i, sign) + pF * at(t, i + 3 * sign) + (1 - pT - pF) * at(t, i);
}

function tables(edge: number): Tables {
  const key = Math.round(edge * 10);
  const hit = cache.get(key);
  if (hit) return hit;
  const e = key / 10;
  // Spread the full-game edge over every drive: side's drives gain edge/2 points in total, the opponent's lose as much.
  const perDrive = (6 + XP) * W.freshTd + 3 * W.freshFg;
  const tilt = e / (W.drivesPerGame * perDrive);
  const fUs = Math.min(1.7, Math.max(0.3, 1 + tilt));
  const fThem = Math.min(1.7, Math.max(0.3, 1 - tilt));
  const tieWp = normCdf((e * Math.sqrt(W.otSecs / 3600)) / W.sdPerGame);
  const end = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) end[i] = i > M ? 1 : i < M ? 0 : tieWp;
  const chain = (last: Float64Array, drives: number): Chain => {
    const us = [last];
    const them = [last];
    for (let n = 1; n <= drives; n++) {
      const u = new Float64Array(SIZE);
      const w = new Float64Array(SIZE);
      // The half's last drive usually starts with little clock left, so it scores less than a fresh one.
      const k = n === 1 ? W.lastDriveOdds : 1;
      for (let i = 0; i < SIZE; i++) {
        u[i] = driveValue(them[n - 1]!, i, W.freshTd * fUs * k, W.freshFg * fUs * k, 1);
        w[i] = driveValue(us[n - 1]!, i, W.freshTd * fThem * k, W.freshFg * fThem * k, -1);
      }
      us.push(u);
      them.push(w);
    }
    return { us, them };
  };
  const h2 = chain(end, MAX_DRIVES);
  // Halftime: possession resets to the second-half receiver, whoever had the ball last. Ignoring that gave the
  // first team with the ball an extra drive (about +5% win probability at the opening kickoff of an even game).
  const kickoff = (recv: boolean) => {
    const v = new Float64Array(SIZE);
    const n0 = Math.floor(HALF_DRIVES);
    const frac = HALF_DRIVES - n0;
    for (let i = 0; i < SIZE; i++) {
      const val = (n: number) => (recv ? driveValue(h2.them[n]!, i, W.freshTd * fUs, W.freshFg * fUs, 1) : driveValue(h2.us[n]!, i, W.freshTd * fThem, W.freshFg * fThem, -1));
      v[i] = (1 - frac) * val(n0) + frac * val(Math.min(MAX_DRIVES, n0 + 1));
    }
    return v;
  };
  const t: Tables = { h2, h1: { recv: chain(kickoff(true), MAX_DRIVES), kick: chain(kickoff(false), MAX_DRIVES) }, fUs, fThem };
  cache.set(key, t);
  return t;
}

/** Drives left in this half after the current one (a leading offense late in the game burns clock). */
function drivesAfter(secsLeft: number, leaderHasBall: boolean): number {
  let half = secsLeft > HALF ? secsLeft - HALF : secsLeft;
  if (leaderHasBall) {
    const [full, gone] = W.leadBurnFade;
    half -= W.leadBurn * clamp01((gone - secsLeft) / (gone - full));
  }
  return curve(W.halfDrives, Math.max(0, half));
}

/** P(side wins) with side on offense at `ballOn`, `down` and `toGo`; `fresh` = a new drive (kickoff) rather than one in progress. */
function offenseWp(lead: number, secsLeft: number, ballOn: number, edge: number, fresh: boolean, down = 0, toGo = 10, recv2H?: boolean): number {
  const lo = Math.floor(lead);
  if (lo !== lead)
    return (
      (lead - lo) * offenseWp(lo + 1, secsLeft, ballOn, edge, fresh, down, toGo, recv2H) + (1 - (lead - lo)) * offenseWp(lo, secsLeft, ballOn, edge, fresh, down, toGo, recv2H)
    );
  // Not knowing who gets the second-half kickoff, it's a coin flip.
  if (recv2H === undefined && secsLeft > HALF)
    return (offenseWp(lead, secsLeft, ballOn, edge, fresh, down, toGo, true) + offenseWp(lead, secsLeft, ballOn, edge, fresh, down, toGo, false)) / 2;
  const tb = tables(edge);
  const secs = Math.max(0, secsLeft);
  const half = secs > HALF ? secs - HALF : secs;
  const toGoal = 100 - ballOn;
  // A drive that the end of the half can cut off scores less.
  const tdClock = clamp01((half - W.tdClockSecs) / Math.max(10, W.tdClockPerYard * toGoal));
  const fgClock = ballOn >= W.fgLine ? 1 : clamp01(half / (W.fgClockPerYard * (W.fgLine - ballOn)));
  const [dT, dF] = fresh ? [W.freshTd, W.freshFg] : driveOdds(ballOn, down, toGo);
  const pT = Math.min(0.98, dT * tdClock * tb.fUs);
  const pF = Math.min(0.98 - pT, dF * fgClock * tb.fUs);
  const c = secs > HALF ? (recv2H ? tb.h1.recv : tb.h1.kick) : tb.h2;
  const n = Math.min(c.them.length - 1, drivesAfter(secs, lead > 0));
  const n0 = Math.floor(n);
  const frac = n - n0;
  const t0 = c.them[n0]!;
  const t1 = c.them[Math.min(c.them.length - 1, n0 + 1)]!;
  const i = lead + M;
  return (1 - frac) * driveValue(t0, i, pT, pF, 1) + frac * driveValue(t1, i, pT, pF, 1);
}

const flip = (b: boolean | undefined) => (b === undefined ? undefined : !b);

/**
 * P(side wins). `lead` is side's score minus the opponent's; `hasBall` says whether side has
 * possession at `ballOn` (yards from the offense's own goal line), facing `down` and `toGo`
 * (down 0 = unknown, any-down odds). `edge` is side's expected full-game margin from team strength (the point spread).
 * `recv2H`: whether side gets the second-half kickoff (first half only; unknown averages both).
 */
export function winProb(lead: number, secsLeft: number, hasBall: boolean, ballOn: number, edge = 0, down = 0, toGo = 10, recv2H?: boolean): number {
  return hasBall ? offenseWp(lead, secsLeft, ballOn, edge, false, down, toGo, recv2H) : 1 - offenseWp(-lead, secsLeft, ballOn, -edge, false, down, toGo, flip(recv2H));
}

/** P(side wins) at a kickoff; `receiving` says whether side gets the ball. */
export function winProbKickoff(lead: number, secsLeft: number, receiving: boolean, edge = 0, recv2H?: boolean): number {
  return receiving ? offenseWp(lead, secsLeft, W.kickoffBall, edge, true, 0, 10, recv2H) : 1 - offenseWp(-lead, secsLeft, W.kickoffBall, -edge, true, 0, 10, flip(recv2H));
}

/** P(side wins) before a try; `lead` already counts the TD. The scorer picks kick or two, then kicks off. */
export function winProbTry(lead: number, secsLeft: number, sideScored: boolean, edge = 0, recv2H?: boolean): number {
  const s = sideScored ? 1 : -1;
  const after = (pts: number) => winProbKickoff(lead + s * pts, secsLeft, !sideScored, edge, recv2H);
  const kick = XP * after(1) + (1 - XP) * after(0);
  const two = W.twoPt * after(2) + (1 - W.twoPt) * after(0);
  return sideScored ? Math.max(kick, two) : Math.min(kick, two);
}

/** Live odds as text: never "0%" or "100%" until the game is decided. */
export function wpText(p: number, final = false): string {
  const r = Math.round(p * 100);
  if (!final && r >= 100) return '>99%';
  if (!final && r <= 0) return '<1%';
  return `${r}%`;
}
