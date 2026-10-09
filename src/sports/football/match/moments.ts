// Football's match engine, layer 4 of 4 (PLAN §16.6 R5): player-career moments (§13.3). The pure pieces first (how
// well the player reads the field, how a read is shown, how long he has to decide, how a choice is graded against the
// truth), then GameSim: a game that pauses mid-snap for the user's quarterback or running back. Built on CoachSim
// (coach.ts); only a career game constructs it.
import { FB } from '../balance';
import { clamp, sigmoid, type Rng } from '../../../engine/core/rng';
import type { PlayerId } from '../../../engine/ids';
import type { FootballPos } from '../keys';
import { callEdge, DEF_CALLS, DEF_LABEL, OFF_HINT, OFF_LABEL, type DefCall, type OffCall } from './calls';
import { CoachSim, pct, type Decision } from './coach';
import type { Concept, MidSnap, PassStage, PlayResult, SimPlayer } from './resolve';
import type { DecisionKind, MomentKind, MomentRecord } from '../types';

const M = FB.moments;
const S = FB.sim;
const MOMENT_KINDS: ReadonlySet<DecisionKind> = new Set<MomentKind>(['qbAudible', 'qbPocket', 'qbRead', 'rbHole', 'rbContact']);

export type MomentLevel = 'key' | 'more' | 'all';

/** What a game needs to pause for the user's player. `read` is 0–1 read quality. */
export interface Focus {
  playerId: PlayerId;
  read: number;
  level: MomentLevel;
  side: 0 | 1; // his team's side in this game
}

/** Read quality from awareness, film study on this opponent (0–2 levels) and seasons played. */
export function readQuality(awareness: number, filmLevel: number, experience: number): number {
  const base = clamp((awareness - 50) / 45, 0, 1) * 0.75;
  return clamp(base + Math.min(2, filmLevel) * M.filmRead + Math.min(8, experience) * M.expRead, 0, 1);
}

/** Decision clock in seconds for a moment of this kind. */
export function timerSeconds(read: number, kind: keyof typeof M.timerMult): number {
  return Math.round((M.timer.min + (M.timer.max - M.timer.min) * read) * M.timerMult[kind] * 10) / 10;
}

/** Noise on what the player sees, in logit units (openness, lane quality). */
export function openNoiseSd(read: number, hurried: boolean): number {
  return M.readSdMax - (M.readSdMax - M.readSdMin) * read + (hurried ? M.hurrySd : 0);
}
export function laneNoiseSd(read: number): number {
  return M.laneSdMax - (M.laneSdMax - M.laneSdMin) * read;
}

/** Chance the pre-snap look is the defense's real call. Disguise grows with defensive awareness. */
export function lookAccuracy(read: number, defAwareness: number): number {
  const disguise = M.disguise * clamp((defAwareness - 60) / 30, 0, 1);
  return clamp(M.lookBase + M.lookRead * read - disguise, 0.2, 0.97);
}

/** How sure the player feels about the look: from his own read quality, not from whether it's right. */
export function lookConfidence(read: number): string {
  const p = M.lookBase + M.lookRead * read;
  return p >= 0.85 ? 'clear look' : p >= 0.7 ? 'probably' : 'hard to tell';
}

export function openLabel(open: number): string {
  return open >= 1.2 ? 'Wide open' : open >= 0.3 ? 'Open' : open >= -0.6 ? 'Tight window' : 'Covered';
}

export function laneLabel(q: number): string {
  return q >= 1.2 ? 'Open' : q >= 0 ? 'Crease' : q >= -1 ? 'Muddy' : 'Stacked';
}

/** A call-matrix edge in words, as the QB would judge a play against a look. */
export function edgeWord(e: number): string {
  return e >= 0.15 ? 'Favored' : e <= -0.15 ? 'Risky' : 'Even';
}

export function riskLabel(p: number): string {
  return p >= 0.06 ? 'High' : p >= 0.025 ? 'Some' : 'Low';
}

/** A draw from the standard logistic distribution (lane quality, see §13.3). */
export function logistic(rng: Rng): number {
  const u = clamp(rng.next(), 1e-9, 1 - 1e-9);
  return Math.log(u / (1 - u));
}

/** Read grade from expected values: good near the best option, bad well below it, null in between. */
export function gradeChoice(chosen: number, best: number, tol: number = M.goodTol, bad: number = M.badGap): boolean | null {
  const gap = best - chosen;
  return gap <= tol ? true : gap >= bad ? false : null;
}

/** Index of the largest value (first on ties). */
export function argmax(xs: readonly number[]): number {
  let b = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i]! > xs[b]!) b = i;
  return b;
}

/** A career game: the focus player's snaps pause for his reads (QB: audible, pocket, progression; RB: hole, contact). */
export class GameSim extends CoachSim {
  /** Player-career focus (§13.3): whose moments pause the game. Null in coach and AI games. */
  focus: Focus | null = null;
  moments: MomentRecord[] = []; // the focus player's moments, graded, for the film review
  // A snap paused mid-play for a moment: plain data so a snapshot taken during the pause resumes it.
  protected mid: MidSnap | null = null;
  protected stage: PassStage | RunStage | null = null;
  protected momentGate: boolean | null = null; // this snap pauses for the focus player (decided once per snap)
  protected momentSnap = false; // ...carried into the play itself
  protected audCalls: [OffCall, DefCall] | null = null; // the OC's call (or the audible) and the defense's real call
  protected audDone = false;
  protected momentChoice: string | null = null;
  protected momentRecord = true;
  protected momentMeta: MomentMeta | null = null;
  protected snapMoments: number[] = [];

  // `focus` is still undefined while the base constructor runs (the coin toss), hence the loose check.
  protected override get talk(): boolean {
    return super.talk || this.focus != null;
  }

  override decide(choice: string, record = true): void {
    if (!this.pending || !MOMENT_KINDS.has(this.pending.kind)) return super.decide(choice, record);
    // Resolved inside the paused snap on the next step (takeMoment).
    this.momentChoice = choice;
    this.momentRecord = record;
    this.pending = null;
  }

  // ---------- the hooks the layers below leave open ----------
  protected override snapCalls(): [OffCall | null, DefCall | null] | null {
    let calls: [OffCall | null, DefCall | null] | null;
    if (this.focus) {
      if (!this.focusPresnap()) return null; // waiting on the QB's read
      calls = this.audDone && this.audCalls ? [this.audCalls[0], this.audCalls[1]] : [null, null];
    } else calls = super.snapCalls();
    if (calls) this.momentSnap = this.momentGate === true;
    return calls;
  }

  protected override resumePaused(): boolean {
    if (!this.mid) return false;
    this.resumeSnap();
    return true;
  }

  protected override holdSnap(snap: MidSnap): void {
    this.mid = snap;
  }

  protected override afterSnap(snap: MidSnap, result: PlayResult): void {
    this.stage = null;
    this.momentSnap = false;
    for (const i of this.snapMoments) this.moments[i]!.outcome = this.lastPlay;
    this.snapMoments = [];
    super.afterSnap(snap, result);
  }

  protected override endSnap() {
    super.endSnap();
    this.momentGate = null;
    this.audCalls = null;
    this.audDone = false;
  }

  protected override passPlay(): PlayResult | null {
    if (this.momentSnap && this.focusIs(this.first(this.off, 'QB'))) return this.focusPass();
    return super.passPlay();
  }

  protected override focusCarry(carrier: SimPlayer, outside: boolean, edge: number): PlayResult | null | undefined {
    return this.momentSnap && this.focusIs(carrier) ? this.focusRun({ carrier, outside, edge }) : undefined;
  }

  /** Continue a snap paused for a player moment once the user has answered. */
  protected resumeSnap() {
    const snap = this.mid!;
    const result = this.stage?.kind === 'run' ? this.focusRun() : this.focusPass();
    if (!result) return;
    this.mid = null;
    this.finishSnap(snap, result);
  }

  /** Throwing it away from inside the pocket: loss of down and yards (player moments only). */
  protected groundingPlay(): PlayResult {
    const tb = this.tb();
    const qb = this.first(this.off, 'QB');
    const loss = Math.min(M.groundingYds, Math.floor(this.ballOn / 2));
    tb.penalties++;
    tb.penYds += loss;
    if (this.talk) this.say(this.prefix() + `${qb.name} throws it away from the pocket — FLAG: intentional grounding, ${loss} yards and loss of down.`);
    return { kind: 'sack', yards: -loss, stops: true, undo: [] };
  }

  protected focusIs(p: SimPlayer): boolean {
    return this.focus !== null && p.id === this.focus.playerId;
  }

  protected byId(side: 0 | 1, id: number): SimPlayer {
    const t = this.teams[side];
    for (const pos in t.g) for (const p of t.g[pos as FootballPos]) if (p.id === id) return p;
    return this.first(t, 'RB');
  }

  /** Decide once per snap whether it pauses for the focus player; on key snaps a QB reads the defense first. False while waiting. */
  protected focusPresnap(): boolean {
    const f = this.focus!;
    if (this.momentGate === null) {
      const isQb = this.focusIs(this.first(this.off, 'QB'));
      const isRb = !isQb && this.off.g.RB.some((p) => this.focusIs(p));
      const key = this.offenseKey();
      this.momentGate = (isQb || isRb) && (key || f.level === 'all' || (f.level === 'more' && this.rng.chance(M.moreChance)));
      if (this.momentGate && isQb && key) {
        const call = this.pickOffCall(false);
        const truth = this.pickDefCall(false);
        const d = this.audibleDecision(call, truth);
        // He only thinks about checking out of a call when the look seems wrong for it (or now and then).
        if (d.options[0]!.stats![0]!.value === 'Risky' || this.rng.chance(M.audibleChance)) {
          this.audCalls = [call, truth];
          this.pending = d;
          return false;
        }
        this.momentMeta = null;
      }
      return true;
    }
    if (this.audCalls && !this.audDone) {
      const choice = this.takeMoment();
      if (choice !== 'keep' && choice !== 'timeout') this.audCalls[0] = choice as OffCall;
      this.audDone = true;
    }
    return true;
  }

  protected momentBase(kind: MomentKind): Pick<MomentMeta, 'kind' | 'when' | 'situation'> {
    return { kind, when: `${this.qLabel()} ${this.clockStr()}`, situation: `${this.downStr()} at ${this.spot()}` };
  }

  /** The user's answer to the pending moment, recorded with its read grade against the truth. */
  protected takeMoment(): string {
    const choice = this.momentChoice ?? 'timeout';
    this.momentChoice = null;
    const meta = this.momentMeta;
    this.momentMeta = null;
    if (meta && this.momentRecord) {
      const i = meta.ids.indexOf(choice);
      const b = argmax(meta.ev);
      this.moments.push({
        kind: meta.kind,
        when: meta.when,
        situation: meta.situation,
        choice: i >= 0 ? meta.labels[i]! : 'Clock ran out',
        saw: i >= 0 ? meta.seen[i]! : '',
        truth: i >= 0 ? meta.truth[i]! : '',
        best: `${meta.labels[b]!} (${meta.truth[b]!})`,
        good: gradeChoice(i >= 0 ? meta.ev[i]! : meta.timeoutEv, meta.ev[b]!, meta.tol, meta.bad),
        ...(i < 0 ? { timedOut: true } : {}),
      });
      this.snapMoments.push(this.moments.length - 1);
    }
    this.momentRecord = true;
    return choice;
  }

  protected audibleDecision(call: OffCall, truth: DefCall): Decision {
    const read = this.focus!.read;
    const def = this.def;
    const defAwr = (this.R(def, this.first(def, 'S', 0), 'awr') + this.R(def, this.first(def, 'S', 1), 'awr') + this.R(def, this.first(def, 'LB', 0), 'awr')) / 3;
    const look = this.rng.chance(lookAccuracy(read, defAwr)) ? truth : this.rng.pick(DEF_CALLS.filter((d) => d !== truth));
    const alts = (['quick', 'deep', 'playAction', 'screen', 'insideRun'] as const).filter((c) => c !== call).slice(0, 4);
    const calls: OffCall[] = [call, ...alts];
    const ids = ['keep', ...alts];
    const seen = calls.map((c) => callEdge(c, look));
    const trueEdge = calls.map((c) => callEdge(c, truth));
    const labels = calls.map((c, i) => (i === 0 ? `Run it: ${OFF_LABEL[c]}` : `Audible: ${OFF_LABEL[c]}`));
    const best = argmax(seen);
    this.momentMeta = {
      ...this.momentBase('qbAudible'),
      ids,
      labels,
      ev: trueEdge,
      seen: seen.map((e) => `${edgeWord(e)} vs. ${DEF_LABEL[look].toLowerCase()} look`),
      truth: trueEdge.map((e) => `${edgeWord(e)} vs. ${DEF_LABEL[truth].toLowerCase()}`),
      timeoutEv: trueEdge[0]!,
      tol: M.audibleTol,
      bad: M.audibleBad,
    };
    return {
      kind: 'qbAudible',
      prompt: `${this.downStr()} at ${this.spot()}. The call is ${OFF_LABEL[call].toLowerCase()}.`,
      look: `They show ${DEF_LABEL[look].toLowerCase()} (${lookConfidence(read)}).`,
      options: calls.map((c, i) => ({ id: ids[i]!, label: labels[i]!, detail: OFF_HINT[c], stats: [{ label: 'vs. the look', value: edgeWord(seen[i]!) }], best: i === best })),
      recommended: ids[best]!,
      timer: timerSeconds(read, 'qbAudible'),
    };
  }

  protected pocketOdds(s: PassStage) {
    const qb = this.first(this.off, 'QB');
    const sackP = this.sackChance(s);
    const spd = this.R(this.off, qb, 'spd');
    const scrMult = M.scrambleSackMax - (M.scrambleSackMax - M.scrambleSackMin) * clamp((spd - 60) / 35, 0, 1);
    const lane = clamp(M.laneBase + (spd - 70) * M.laneSpd + (this.R(this.off, qb, 'agi') - 70) * M.laneAgi, 0.15, 0.9);
    const scrMean = S.scrambleMean + (spd - 70) / 8 - (100 - this.ballOn <= 10 ? M.tuckRedZone : 0);
    return { climb: sackP * M.climbSack, scramble: sackP * scrMult, lane, scrMean, scrEv: lane * scrMean + (1 - lane) * M.noLaneMean };
  }

  protected pocketDecision(s: PassStage): Decision {
    const o = this.pocketOdds(s);
    const eatMean = (M.eatLoss[0] + M.eatLoss[1]) / 2;
    const ids = ['climb', 'scramble', 'away', 'eat'];
    const labels = ['Step up and throw', 'Take off', 'Throw it away', 'Take the sack'];
    const ev = [
      (1 - o.climb) * M.hurriedEv - o.climb * M.sackYds,
      (1 - o.scramble) * o.scrEv - o.scramble * M.sackYds,
      -M.groundingChance * M.groundingYds,
      -eatMean - M.eatStrip * 0.5 * M.intYds,
    ];
    const seen = [
      `Sack risk ${pct(o.climb)}`,
      `Sack risk ${pct(o.scramble)}, lane ${pct(o.lane)}`,
      `Grounding risk ${pct(M.groundingChance)}`,
      `Lose ${M.eatLoss[0]}–${M.eatLoss[1]} yds`,
    ];
    const best = argmax(ev);
    this.momentMeta = {
      ...this.momentBase('qbPocket'),
      ids,
      labels,
      ev,
      seen,
      truth: ev.map((e) => `${e >= 0 ? '+' : ''}${e.toFixed(1)} yds expected`),
      timeoutEv: -M.sackYds - M.holdStrip * 0.5 * M.intYds,
      tol: M.goodTol,
      bad: M.badGap,
    };
    return {
      kind: 'qbPocket',
      prompt: `${this.downStr()} at ${this.spot()}. Pressure!`,
      look: s.blitz ? 'They sent the blitz and the pocket is collapsing.' : 'The rush is getting home.',
      options: [
        { id: 'climb', label: labels[0]!, detail: 'Slide up and find a target on the move', stats: [{ label: 'Sack risk', value: pct(o.climb) }] },
        {
          id: 'scramble',
          label: labels[1]!,
          detail: "Escape and run, if there's a lane",
          stats: [
            { label: 'Sack risk', value: pct(o.scramble) },
            { label: 'Lane', value: pct(o.lane) },
          ],
        },
        { id: 'away', label: labels[2]!, detail: 'Live for the next down', stats: [{ label: 'Grounding risk', value: pct(M.groundingChance) }] },
        { id: 'eat', label: labels[3]!, detail: 'Go down and protect the ball', stats: [{ label: 'Loss', value: `${M.eatLoss[0]}–${M.eatLoss[1]} yds` }] },
      ].map((opt, i) => ({ ...opt, best: i === best })),
      recommended: ids[best]!,
      timer: timerSeconds(this.focus!.read, 'qbPocket'),
    };
  }

  /** A dropback where the focus QB makes the pocket and read decisions. Null while paused. */
  protected focusPass(): PlayResult | null {
    const s = this.stage?.kind === 'pass' ? this.stage : null;
    if (!s) {
      const st = this.passSetup();
      this.stage = st;
      if (st.pressured) {
        this.pending = this.pocketDecision(st);
        return null;
      }
      return this.readStep(st);
    }
    if (s.step === 'pocket') {
      const o = this.pocketOdds(s);
      const choice = this.takeMoment();
      if (choice === 'timeout') return this.sackPlay(s, 3, 11, M.holdStrip);
      if (choice === 'eat') return this.sackPlay(s, M.eatLoss[0], M.eatLoss[1], M.eatStrip);
      if (choice === 'away') return this.rng.chance(M.groundingChance) ? this.groundingPlay() : this.throwAwayPlay();
      if (choice === 'scramble') {
        if (this.rng.chance(o.scramble)) return this.sackPlay(s, 3, 11, 0.09);
        return this.scramblePlay(
          this.rng.chance(o.lane)
            ? o.scrMean - S.scrambleMean - (this.R(this.off, this.first(this.off, 'QB'), 'spd') - 70) / 8
            : M.noLaneMean - S.scrambleMean - (this.R(this.off, this.first(this.off, 'QB'), 'spd') - 70) / 8,
        );
      }
      if (this.rng.chance(o.climb)) return this.sackPlay(s, 3, 11, 0.09);
      s.hurried = true;
      return this.readStep(s);
    }
    const choice = this.takeMoment();
    if (choice === 'timeout') return this.sackPlay(s, 3, 11, M.holdStrip);
    if (choice === 'away') return this.rng.chance(M.groundingChance) ? this.groundingPlay() : this.throwAwayPlay();
    if (choice === 'run') return this.rng.chance(M.tuckSack) ? this.sackPlay(s, 1, 5, 0.09) : this.scramblePlay(-this.tuckPenalty());
    const c = s.cands[Number(choice.slice(1))] ?? s.cands[0]!;
    return this.throwPlay(s, this.byId(this.poss, c.pid), this.byId(this.defIdx, c.did), c.open, c.air);
  }

  /** Yards off the scramble mean for a QB who tucks it before the rush opens lanes (more inside the 10). */
  protected tuckPenalty(): number {
    return M.tuckPenalty + (100 - this.ballOn <= 10 ? M.tuckRedZone : 0);
  }

  /** Progression: the concept's top three routes, then the back as the checkdown. Pauses for the read. */
  protected readStep(s: PassStage): null {
    s.step = 'read';
    const f = this.targetField(this.off, this.def, s.concept, s.man, s.blitz);
    const byShare = [0, 1, 2, 3, 4].sort((a, b) => f[b]!.base - f[a]!.base);
    const order = byShare.slice(0, 3);
    order.push(order.includes(4) ? byShare[3]! : 4);
    const sd = openNoiseSd(this.focus!.read, s.hurried);
    s.cands = order.map((i) => {
      const c = f[i]!;
      const open = c.open + this.rng.normal(M.readRollMean, M.readSpread); // where the coverage rolled this snap
      const seen = open + this.rng.normal(0, sd);
      const air =
        i === 4 && s.concept !== 'screen' ? Math.max(0, Math.min(100 - this.ballOn, Math.round(this.rng.normal(M.checkdownAir[0], M.checkdownAir[1])))) : this.drawAir(s.concept);
      return { pid: c.p.id, did: c.d.id, open, seen, air };
    });
    this.pending = this.readDecision(s);
    return null;
  }

  protected readDecision(s: PassStage): Decision {
    const qb = this.first(this.off, 'QB');
    const yac = S.yacMean[s.concept];
    const evOf = (rcv: SimPlayer, cov: SimPlayer, open: number, air: number) => {
      const p = sigmoid(this.throwLogit(s, rcv, open, air));
      const int = (1 - p) * this.intChance(s, cov, open);
      return { p, int, ev: p * (air + yac) - int * M.intYds };
    };
    const rows = s.cands.map((c) => {
      const rcv = this.byId(this.poss, c.pid);
      const cov = this.byId(this.defIdx, c.did);
      return { rcv, c, seen: evOf(rcv, cov, c.seen, c.air), truth: evOf(rcv, cov, c.open, c.air) };
    });
    const runMean = (1 - M.tuckSack) * (S.scrambleMean + (this.R(this.off, qb, 'spd') - 70) / 8 - this.tuckPenalty()) - M.tuckSack * 3;
    const awayEv = -M.groundingChance * M.groundingYds;
    const ids = [...rows.map((_, i) => `t${i}`), 'away', 'run'];
    const labels = [...rows.map((r) => `${r.rcv.name} (${r.rcv.pos})`), 'Throw it away', 'Tuck and run'];
    const seenEv = [...rows.map((r) => r.seen.ev), awayEv, runMean];
    const best = argmax(seenEv);
    this.momentMeta = {
      ...this.momentBase('qbRead'),
      ids,
      labels,
      ev: [...rows.map((r) => r.truth.ev), awayEv, runMean],
      seen: [...rows.map((r) => `${openLabel(r.c.seen)}, ~${pct(r.seen.p)}`), `Grounding risk ${pct(M.groundingChance)}`, `~${Math.round(runMean)} yds`],
      truth: [...rows.map((r) => `${openLabel(r.c.open)}, ${pct(r.truth.p)}`), `Grounding risk ${pct(M.groundingChance)}`, `~${Math.round(runMean)} yds`],
      timeoutEv: -M.sackYds,
      tol: M.goodTol,
      bad: M.badGap,
    };
    const label: Record<Concept, string> = { quick: 'Quick game', medium: 'Intermediate routes', deep: 'Shot play', screen: 'Screen', playAction: 'Play action' };
    return {
      kind: 'qbRead',
      prompt: `${this.downStr()} at ${this.spot()}. ${label[s.concept]}${s.hurried ? ', on the move' : ''}.`,
      look: s.hurried ? 'You escaped the rush. Find someone, fast.' : 'Work the progression.',
      options: [
        ...rows.map((r, i) => ({
          id: `t${i}`,
          label: labels[i]!,
          detail: `${r.c.air} yds · ${openLabel(r.c.seen)}${r.rcv.pos === 'RB' && i === rows.length - 1 ? ' · checkdown' : ''}`,
          stats: [
            { label: 'Completion', value: `~${pct(r.seen.p)}` },
            { label: 'Pick risk', value: riskLabel(r.seen.int) },
          ],
          best: i === best,
        })),
        { id: 'away', label: 'Throw it away', detail: 'Live for the next down', stats: [{ label: 'Grounding risk', value: pct(M.groundingChance) }], best: best === rows.length },
        {
          id: 'run',
          label: 'Tuck and run',
          detail: 'Nobody open? Take what the defense gives',
          stats: [{ label: 'Avg gain', value: `~${Math.round(runMean)} yds` }],
          best: best === rows.length + 1,
        },
      ],
      recommended: ids[best]!,
      timer: Math.round(timerSeconds(this.focus!.read, 'qbRead') * (s.hurried ? 0.7 : 1) * 10) / 10,
    };
  }

  /** A carry where the focus back reads the blocks, then maybe meets a tackler. Null while paused. */
  protected focusRun(init?: { carrier: SimPlayer; outside: boolean; edge: number }): PlayResult | null {
    const off = this.off;
    const def = this.def;
    const s0 = this.stage?.kind === 'run' ? this.stage : null;
    if (!s0) {
      const c = init!.carrier;
      const edge = init!.edge;
      const bounce = edge + M.bounceBase + (M.bounceSpdK * (this.R(off, c, 'spd') - 75)) / S.edgeScale;
      const cut = edge + M.cutBase + (M.cutAwrK * (this.R(off, c, 'awr') - 70)) / S.edgeScale;
      const sd = laneNoiseSd(this.focus!.read);
      // Lane quality: stuffed when below 0. A shared blocking outcome plus each lane's own, so the lanes are
      // correlated (a whipped line clogs everything) and the called hole keeps about the normal stuff chance.
      const shared = logistic(this.rng);
      const lanes = [edge, bounce, cut].map((e) => {
        const q = S.runStuffK * e - S.runStuffBase + M.laneShared * shared + M.laneOwn * logistic(this.rng);
        return { edge: e, q, seen: q + this.rng.normal(0, sd) };
      });
      const st: RunStage = { kind: 'run', step: 'hole', carrier: c.id, outside: init!.outside, lanes, y: 0, tackler: -1 };
      this.stage = st;
      this.pending = this.holeDecision(st);
      return null;
    }
    const s = s0;
    const carrier = this.byId(this.poss, s.carrier);
    const dist = 100 - this.ballOn;
    if (s.step === 'hole') {
      const choice = this.takeMoment();
      const i = choice.startsWith('lane') ? Number(choice.slice(4)) : 0;
      const lane = s.lanes[i] ?? s.lanes[0]!;
      const stuff = lane.q < 0;
      let y: number;
      if (stuff) y = i === 1 ? -this.rng.int(M.bounceFail[0], M.bounceFail[1]) : -this.rng.int(0, 3);
      else {
        y = Math.max(1, Math.round(this.rng.normal(S.runMean + S.runEdgeK * lane.edge, S.runSd)));
        if (this.rng.chance(S.runBreakBase + (S.runBreakSpdK * (this.R(off, carrier, 'spd') - 75)) / 10)) y += Math.round(this.rng.expo(S.runBreakMean));
      }
      if (dist <= 3 && !stuff) y = Math.max(y, this.rng.chance(0.36 + lane.edge * 0.1 - 0.08 * (dist - 1)) ? dist : y);
      if (!stuff && y >= 3 && y < dist && this.rng.chance(M.contactChance)) {
        const tk = this.pickTackler(def, y);
        s.step = 'contact';
        s.y = y;
        s.tackler = tk.id;
        this.pending = this.contactDecision(s, carrier, tk);
        return null;
      }
      return this.runFinish(carrier, y, s.outside, 1, null, null);
    }
    const choice = this.takeMoment();
    const tk = this.byId(this.defIdx, s.tackler);
    const o = this.contactOdds(carrier, tk);
    let y = s.y;
    if (choice === 'truck') {
      y += this.rng.chance(o.truck) ? this.rng.int(M.truckYds[0], M.truckYds[1]) : -M.truckFail;
      return this.runFinish(carrier, Math.max(1, y), s.outside, M.truckFumble, tk, null);
    }
    if (choice === 'juke') {
      if (this.rng.chance(o.juke)) return this.runFinish(carrier, y + Math.round(this.rng.expo(M.jukeGain)), s.outside, 1, null, null);
      return this.runFinish(carrier, Math.max(1, y - this.rng.int(M.jukeMiss[0], M.jukeMiss[1])), s.outside, 1, tk, null);
    }
    return this.runFinish(carrier, Math.max(1, y - M.secureCost), s.outside, M.secureFumble, tk, choice === 'out' ? true : choice === 'in' ? false : null);
  }

  protected holeDecision(s: RunStage): Decision {
    const lanes = s.lanes;
    const evOf = (i: number, q: number) => (q < 0 ? (i === 1 ? -(M.bounceFail[0] + M.bounceFail[1]) / 2 : -1.5) : S.runMean + S.runEdgeK * lanes[i]!.edge);
    const ids = ['lane0', 'lane1', 'lane2'];
    const labels = ['Hit the called hole', s.outside ? 'Take it wider' : 'Bounce it outside', 'Cut it back'];
    const seenEv = lanes.map((l, i) => evOf(i, l.seen));
    const best = argmax(seenEv);
    this.momentMeta = {
      ...this.momentBase('rbHole'),
      ids,
      labels,
      ev: lanes.map((l, i) => evOf(i, l.q)),
      seen: lanes.map((l) => laneLabel(l.seen)),
      truth: lanes.map((l) => `${laneLabel(l.q)}${l.q < 0 ? ', stuffed' : ''}`),
      timeoutEv: evOf(0, lanes[0]!.q),
      tol: M.goodTol,
      bad: M.badGap,
    };
    const details = [s.outside ? 'Stretch to the edge as called' : 'Downhill, as called', 'Speed to the edge, big loss if it closes', 'Back against the flow: vision'];
    return {
      kind: 'rbHole',
      prompt: `${this.downStr()} at ${this.spot()}. Handoff, ${s.outside ? 'outside zone' : 'inside zone'}.`,
      look: 'Read the blocks.',
      options: lanes.map((l, i) => ({ id: ids[i]!, label: labels[i]!, detail: details[i], stats: [{ label: 'Looks', value: laneLabel(l.seen) }], best: i === best })),
      recommended: ids[best]!,
      timer: timerSeconds(this.focus!.read, 'rbHole'),
    };
  }

  protected contactOdds(carrier: SimPlayer, tk: SimPlayer) {
    const off = this.off;
    const def = this.def;
    const power = this.R(off, carrier, 'str') * 0.5 + this.R(off, carrier, 'btk') * 0.5;
    const shake = this.R(off, carrier, 'elu') * 0.6 + this.R(off, carrier, 'agi') * 0.4;
    const pursuit = this.R(def, tk, 'tkl') * 0.6 + this.R(def, tk, 'spd') * 0.4;
    return {
      truck: sigmoid(M.truckBase + (M.truckK * (power - this.R(def, tk, 'tkl'))) / S.edgeScale),
      juke: sigmoid(M.jukeBase + (M.jukeK * (shake - pursuit)) / S.edgeScale),
      fumble: S.fumbleRate * this.fumbleMult(off, carrier),
    };
  }

  protected contactDecision(s: RunStage, carrier: SimPlayer, tk: SimPlayer): Decision {
    const o = this.contactOdds(carrier, tk);
    const late = this.lateWindow();
    const fumCost = o.fumble * S.fumbleLostShare * M.intYds;
    const ids = ['truck', 'juke', ...(late ? ['out', 'in'] : ['secure'])];
    const labels = ['Lower the shoulder', 'Make him miss', ...(late ? ['Get out of bounds', 'Stay in bounds'] : ['Protect the ball'])];
    const safe = -M.secureCost - fumCost * M.secureFumble;
    const ev = [
      o.truck * ((M.truckYds[0] + M.truckYds[1]) / 2) - (1 - o.truck) * M.truckFail - fumCost * M.truckFumble,
      o.juke * M.jukeGain - (1 - o.juke) * ((M.jukeMiss[0] + M.jukeMiss[1]) / 2) - fumCost,
      ...(late ? [safe, safe] : [safe]),
    ];
    const seen = [`Success ~${pct(o.truck)}`, `Success ~${pct(o.juke)}`, ...(late ? ['Stops the clock', 'Clock keeps running'] : ['Go down, keep the ball'])];
    const best = argmax(ev);
    this.momentMeta = {
      ...this.momentBase('rbContact'),
      ids,
      labels,
      ev,
      seen,
      truth: ev.map((e) => `${e >= 0 ? '+' : ''}${e.toFixed(1)} yds expected`),
      timeoutEv: safe,
      tol: M.goodTol,
      bad: M.badGap,
    };
    const details = [
      'Run through him: strength and break-tackle',
      'Elusiveness: a shot at a big gain',
      ...(late ? ['Stop the clock', 'Keep the clock running'] : ['Secure it and go down']),
    ];
    return {
      kind: 'rbContact',
      prompt: `${this.downStr()} at ${this.spot()}. ${carrier.name} is through for ${s.y}.`,
      look: `${tk.name} (${tk.pos}) squares up.`,
      options: ids.map((id, i) => ({
        id,
        label: labels[i]!,
        detail: details[i],
        stats: i < 2 ? [{ label: 'Success', value: `~${pct(i === 0 ? o.truck : o.juke)}` }] : [],
        best: i === best,
      })),
      recommended: ids[best]!,
      timer: timerSeconds(this.focus!.read, 'rbContact'),
    };
  }
}

/** A focus carry: the three lanes (true and perceived quality), then the tackler at the second level. */
interface RunStage {
  kind: 'run';
  step: 'hole' | 'contact';
  carrier: number;
  outside: boolean;
  lanes: { edge: number; q: number; seen: number }[];
  y: number;
  tackler: number;
}

/** Per-option truth behind a pending moment, for the read grade and the film review. */
interface MomentMeta {
  kind: MomentKind;
  when: string;
  situation: string;
  ids: string[];
  labels: string[];
  ev: number[]; // expected value by the truth (yards; call-matrix edge for audibles)
  seen: string[];
  truth: string[];
  timeoutEv: number;
  tol: number;
  bad: number;
}
