// Football's match engine, layer 3 of 4 (PLAN §16.6 R5): the head coach's game. Pauses for the user's 4th-down,
// two-point and halftime decisions; key-down play calls with Monte Carlo odds (each option played out on a
// throwaway copy); what each side has shown, and how the user's calls did. Built on PlaySim (plays.ts), so only a
// game the user watches constructs it.
import { FB } from '../balance';
import { sigmoid } from '../../../engine/core/rng';
import { callEdge, callNote, DEF_CALLS, DEF_HINT, DEF_LABEL, isPassCall, OFF_CALLS, OFF_HINT, OFF_LABEL, type DefCall, type OffCall } from './calls';
import { winProb, winProbKickoff, winProbTry, wpText } from './wp';
import type { DecisionKind, DecisionRecord } from '../types';
import type { MatchResult } from '../../../engine/sport';
import { PlaySim } from './plays';
import { emptyTeamBox, type GameInput, type MidSnap, type PlayResult, type SimTeam } from './resolve';

const S = FB.sim;
const C = S.calls;

export interface DecisionOption {
  id: string;
  label: string;
  detail?: string;
  group?: string;
  stats?: { label: string; value: string }[];
  best?: boolean; // highest estimated success among the options
  p?: number; // estimated success probability behind the first stat
  cost?: string; // the tradeoff, for halftime adjustments
}

export interface Decision {
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  recommended: string;
  wp?: number; // user's win probability right now
  scouting?: string; // what the opponent has shown in this situation
  look?: string; // player moments: what the player sees on the field
  timer?: number; // player moments: seconds to decide; the UI answers 'timeout' when it runs out
}

/** What a side's offense has run and seen this game (interactive games only). */
export interface Tend {
  n: Record<OffCall, number>;
  yds: Record<OffCall, number>;
  succ: Record<OffCall, number>;
  plays: number;
  dropbacks: number;
  pressured: number;
  blitzed: number;
  man: number;
}

export interface CallResult {
  userSide: 'off' | 'def';
  off: OffCall;
  def: DefCall;
  text: string;
  good: boolean | null; // from the user's point of view; null for an even matchup
  play: string;
}

export interface Odds {
  succ: number;
  yds: number;
  to: number;
  big: number;
  td: number;
  wp: number;
}

export const zeroCalls = () => Object.fromEntries(OFF_CALLS.map((c) => [c, 0])) as Record<OffCall, number>;
const emptyTend = (): Tend => ({ n: zeroCalls(), yds: zeroCalls(), succ: zeroCalls(), plays: 0, dropbacks: 0, pressured: 0, blitzed: 0, man: 0 });
export const pct = (x: number) => `${Math.round(x * 100)}%`;

export class CoachSim extends PlaySim {
  interactive: boolean;
  callPlays: boolean;
  pending: Decision | null = null;
  forced: string | null = null;
  tend: [Tend, Tend] = [emptyTend(), emptyTend()];
  lastCall: CallResult | null = null;
  decisions: DecisionRecord[] = []; // the user's decisions, with odds and outcomes, for the recap
  // Pending outcomes, as indexes into `decisions` so a snapshot round-trip can't split them from it.
  protected awaiting: { idx: number; choice: string; us: 0 | 1; before: number }[] = [];
  protected halfRecs: number[] = [];
  protected halfScore: [number, number] = [0, 0];
  protected callRec = -1;
  protected callAsked = false;
  protected userCall: string | null = null;
  protected userOffCalls = zeroCalls();
  protected userDefCalls = Object.fromEntries(DEF_CALLS.map((c) => [c, 0])) as Record<DefCall, number>;
  protected oddsSeq = 0;

  constructor(input: GameInput) {
    super(input);
    this.interactive = !!input.interactive;
    this.callPlays = this.interactive && !!input.playCalls;
  }

  protected override get talk(): boolean {
    return this.recordLog || this.interactive;
  }

  override result(): MatchResult {
    return { ...super.result(), decisions: this.decisions };
  }

  override simToEnd(): void {
    let guard = 0;
    while (this.phase !== 'over' && guard++ < 5000) {
      if (this.pending) this.decide(this.pending.recommended, false);
      this.step();
    }
  }

  userSide(): 0 | 1 {
    return this.teams[0].isUser ? 0 : 1;
  }

  // ---------- the hooks GameFlow and PlaySim leave open ----------
  protected override waiting(): boolean {
    return this.pending !== null;
  }

  protected override atHalftime(): boolean {
    if (!this.interactive || !(this.teams[0].isUser || this.teams[1].isUser)) return false;
    this.pending = this.halftimeDecision('off');
    return true;
  }

  protected override afterStep(): void {
    if (!this.pending && this.awaiting.length) this.resolveAwaiting();
  }

  protected override onFinish(): void {
    if (this.halfRecs.length) this.resolveHalftime();
  }

  protected override snapCalls(): [OffCall | null, DefCall | null] | null {
    if (!this.callPlays || !this.isKeyDown()) return super.snapCalls();
    if (!this.callAsked) {
      this.callAsked = true;
      this.pending = this.callDecision(this.off.isUser, false);
      return null;
    }
    return this.resolveCalls(this.off.isUser, false);
  }

  protected override afterSnap(snap: MidSnap, result: PlayResult): void {
    if (!this.interactive) return;
    const { oi, startDown, startToGo, pass, offCall, defCall } = snap;
    this.track(oi, startDown, startToGo, pass, result);
    if (offCall && defCall) {
      const need = startDown === 1 ? startToGo * 0.4 : startDown === 2 ? startToGo * 0.6 : startToGo;
      this.noteCall(oi, offCall, defCall, result.kind === 'td' || (result.kind !== 'turnover' && result.yards >= need));
    }
  }

  protected override endSnap() {
    super.endSnap();
    this.callAsked = false;
    this.userCall = null;
  }

  protected override patChoice(side: 0 | 1, diff: number): boolean | null {
    const t = this.teams[side];
    const ai = this.twoPointAi(diff, t.plan);
    if (this.forced) {
      const two = this.forced === 'two';
      this.forced = null;
      return two;
    }
    if (this.interactive && t.isUser && this.q >= 4) {
      this.pending = this.twoPointDecision(side, diff, ai);
      return null;
    }
    return ai;
  }

  protected override twoPtCalls(side: 0 | 1): [OffCall, DefCall] | null | 'wait' {
    if (!this.callPlays || !(this.teams[0].isUser || this.teams[1].isUser)) return null;
    const userOff = this.teams[side].isUser;
    if (!this.callAsked) {
      this.callAsked = true;
      this.pending = this.callDecision(userOff, true);
      return 'wait';
    }
    return this.resolveCalls(userOff, true);
  }

  protected override afterTwoPt(side: 0 | 1, calls: [OffCall, DefCall], ok: boolean): void {
    if (this.interactive) this.noteCall(side, calls[0], calls[1], ok);
  }

  // ---------- decisions ----------
  /** Answer the pending decision. `record` = false for decisions made on the user's behalf (sim to end). */
  decide(choice: string, record = true): void {
    if (!this.pending) return;
    const kind = this.pending.kind;
    if (record) this.recordDecision(this.pending, choice);
    this.pending = null;
    if (kind === 'halftimeOff') {
      this.applyHalftime(choice);
      this.pending = this.halftimeDecision('def');
    } else if (kind === 'halftimeDef') this.applyHalftime(choice);
    else if (kind === 'offCall' || kind === 'defCall') {
      this.userCall = choice;
      if (kind === 'offCall' && choice in this.userOffCalls) this.userOffCalls[choice as OffCall]++;
      if (kind === 'defCall' && choice in this.userDefCalls) this.userDefCalls[choice as DefCall]++;
    } else this.forced = choice;
  }

  protected recordDecision(d: Decision, choice: string) {
    const opt = d.options.find((o) => o.id === choice);
    const staff = d.options.find((o) => o.id === d.recommended);
    const rec: DecisionRecord = {
      kind: d.kind,
      when: `${this.qLabel()} ${this.clockStr()}`,
      situation: d.prompt.replace(/, (?:Q\d|\d?OT) \d+:\d{2}/, ''), // the clock is already in `when`
      choice: opt?.label ?? choice,
      staff: staff?.label ?? d.recommended,
      followedStaff: choice === d.recommended,
      best: !!opt?.best,
      stats: opt?.stats ?? [],
      staffStats: staff?.stats ?? [],
      p: opt?.p,
    };
    if (opt?.cost) rec.note = opt.detail;
    this.decisions.push(rec);
    const us = this.userSide();
    if (d.kind === 'halftimeOff' || d.kind === 'halftimeDef') {
      this.halfRecs.push(this.decisions.length - 1);
      this.halfScore = [this.score[0], this.score[1]];
    } else if (d.kind === 'offCall' || d.kind === 'defCall') this.callRec = this.decisions.length - 1;
    else this.awaiting.push({ idx: this.decisions.length - 1, choice, us, before: this.score[us] });
  }

  // 4th-down and PAT decisions resolve on the snap after them (a play call may come in between).
  protected resolveAwaiting() {
    for (const a of this.awaiting) {
      const rec = this.decisions[a.idx]!;
      const gained = this.score[a.us] - a.before;
      rec.outcome = this.lastPlay;
      if (rec.kind === 'fourth') {
        if (a.choice === 'go') rec.success = gained >= 6 || (this.poss === a.us && this.phase === 'scrimmage' && this.down === 1);
        else if (a.choice === 'fg') rec.success = gained === 3;
        else rec.success = null;
      } else rec.success = gained === (a.choice === 'two' ? 2 : 1);
    }
    this.awaiting = [];
  }

  protected resolveHalftime() {
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const [f1, a1] = [this.halfScore[us], this.halfScore[them]];
    const [f2, a2] = [this.score[us] - f1, this.score[them] - a1];
    for (const r of this.halfRecs.map((i) => this.decisions[i]!)) {
      if (r.kind === 'halftimeOff') {
        r.outcome = `Scored ${f2} after halftime (${f1} before)`;
        r.success = r.choice === 'Stay the course' ? null : f2 >= f1;
      } else {
        r.outcome = `Allowed ${a2} after halftime (${a1} before)`;
        r.success = r.choice === 'No change' ? null : a2 <= a1;
      }
    }
  }

  protected override fourthDownChoice(): 'go' | 'fg' | 'punt' | null {
    if (this.forced) {
      const f = this.forced as 'go' | 'fg' | 'punt';
      this.forced = null;
      return f;
    }
    const ai = this.fourthDownAi();
    const off = this.off;
    if (this.interactive && off.isUser) {
      const dist = 100 - this.ballOn;
      const leverage = (this.toGo <= 3 && this.ballOn >= 30) || this.ballOn >= 55 || (this.q >= 4 && this.diff <= 0);
      if (leverage) {
        const fgDist = dist + 17;
        const us = this.poss;
        const lead = this.diff;
        const secs = Math.max(0, this.secsLeft() - S.wp.snapSecs);
        const go = this.monteCarlo(true, 'auto', this.scratch());
        const opts: DecisionOption[] = [
          {
            id: 'go',
            label: `Go for it (${this.toGo} to go)`,
            p: go.succ,
            stats: [
              { label: 'Convert', value: pct(go.succ) },
              { label: 'Win', value: wpText(go.wp) },
            ],
          },
        ];
        const wps = [go.wp];
        if (fgDist <= this.maxFg(off) + 4) {
          const p = this.fgProb(fgDist);
          const missBall = Math.max(20, 100 - (this.ballOn - 7));
          const w =
            p * winProbKickoff(lead + 3, secs, false, this.edge(us), this.recv2H(us)) + (1 - p) * winProb(lead, secs, false, missBall, this.edge(us), 1, 10, this.recv2H(us));
          opts.push({
            id: 'fg',
            label: `Kick a ${fgDist}-yard field goal`,
            p,
            stats: [
              { label: 'Make', value: pct(p) },
              { label: 'Win', value: wpText(w) },
            ],
          });
          wps.push(w);
        }
        if (dist > 30) {
          const w = winProb(lead, secs, false, 100 - Math.min(this.ballOn + S.wp.puntNet, 80), this.edge(us), 1, 10, this.recv2H(us));
          opts.push({ id: 'punt', label: 'Punt', stats: [{ label: 'Win', value: wpText(w) }] });
          wps.push(w);
        }
        const bestWp = Math.max(...wps);
        opts.forEach((o, i) => (o.best = wps[i] === bestWp));
        this.pending = {
          kind: 'fourth',
          prompt: `4th & ${this.toGo} at the ${this.spot()}, ${this.qLabel()} ${this.clockStr()}. ${this.scoreStr()}.`,
          options: opts,
          recommended: opts.some((o) => o.id === ai) ? ai : 'go',
          wp: this.winProbFor(us),
        };
        return null;
      }
    }
    return ai;
  }

  protected twoPointDecision(side: 0 | 1, diff: number, ai: boolean): Decision {
    const t = this.teams[side];
    const secs = this.secsLeft();
    const xp = this.xpProb(t);
    const two = this.callPlays ? this.twoPtOdds(true, 'auto') : sigmoid(this.twoPtLogit(side));
    const e = this.edge(side);
    const r2 = this.recv2H(side);
    const wpKick = xp * winProbKickoff(diff + 1, secs, false, e, r2) + (1 - xp) * winProbKickoff(diff, secs, false, e, r2);
    const wpTwo = two * winProbKickoff(diff + 2, secs, false, e, r2) + (1 - two) * winProbKickoff(diff, secs, false, e, r2);
    return {
      kind: 'twoPoint',
      prompt: `Touchdown! You ${diff > 0 ? `lead by ${diff}` : diff < 0 ? `trail by ${-diff}` : 'are tied'} with ${this.clockStr()} left. Kick or go for two?`,
      options: [
        {
          id: 'kick',
          label: 'Kick the extra point',
          p: xp,
          stats: [
            { label: 'Make', value: pct(xp) },
            { label: 'Win', value: wpText(wpKick) },
          ],
          best: wpKick >= wpTwo,
        },
        {
          id: 'two',
          label: 'Go for two',
          p: two,
          stats: [
            { label: 'Convert', value: pct(two) },
            { label: 'Win', value: wpText(wpTwo) },
          ],
          best: wpTwo > wpKick,
        },
      ],
      recommended: ai ? 'two' : 'kick',
      wp: this.winProbFor(side),
    };
  }

  // ---------- play calls ----------
  /** Key downs: the user calls 3rd/4th downs, red zone and two-minute snaps on offense, 3rd/4th downs on defense. */
  protected isKeyDown(): boolean {
    if (this.off.isUser) return this.offenseKey();
    return this.def.isUser && this.down >= 3;
  }

  /** 3rd/4th down, the red zone, and the two-minute drill (4th quarter only in a one-score game). */
  protected offenseKey(): boolean {
    const late = this.clock <= C.twoMinute && (this.q === 2 || (this.q >= 4 && Math.abs(this.diff) <= C.twoMinuteMaxMargin));
    return this.down >= 3 || this.ballOn >= C.redZone || late;
  }

  protected resolveCalls(userOff: boolean, twoPt: boolean): [OffCall, DefCall] {
    const uc = this.userCall ?? 'auto';
    if (userOff) {
      const o = uc === 'auto' ? this.pickOffCall(false, twoPt) : (uc as OffCall);
      return [o, this.pickDefCall(true, twoPt)];
    }
    const d = uc === 'auto' ? this.pickDefCall(false, twoPt) : (uc as DefCall);
    return [this.pickOffCall(true, twoPt), d];
  }

  // Share of each call in the user's history, relative to uniform (0 = no lean).
  protected userLean<K extends string>(counts: Record<K, number>, keys: readonly K[]): Record<K, number> {
    const total = keys.reduce((a, k) => a + counts[k], 0) + C.adaptPrior * keys.length;
    return Object.fromEntries(keys.map((k) => [k, (counts[k] + C.adaptPrior) / total - 1 / keys.length])) as Record<K, number>;
  }

  /** The offense's call distribution: the game plan's run/pass and concept mix, optionally countering the user's defense. */
  protected offWeights(adapt: boolean, twoPt: boolean): number[] {
    const off = this.off;
    const dist = twoPt ? 2 : 100 - this.ballOn;
    const p = twoPt ? C.twoPtPass : this.passProbability();
    const w = this.conceptWeights(off, dist, twoPt ? 4 : this.down, twoPt ? 2 : this.toGo);
    const sum = w.quick + w.medium + w.deep + w.screen + w.playAction;
    const outside = off.plan.runMix.outside / (off.plan.runMix.inside + off.plan.runMix.outside);
    const lean = adapt ? this.userLean(this.userDefCalls, DEF_CALLS) : null;
    return OFF_CALLS.map((c) => {
      let v = c === 'insideRun' ? (1 - p) * (1 - outside) : c === 'outsideRun' ? (1 - p) * outside : (p * w[c]) / sum;
      if (lean) v *= Math.exp(C.adaptK * DEF_CALLS.reduce((a, d) => a + lean[d] * callEdge(c, d), 0));
      return v;
    });
  }

  /** The defense's call distribution from its plan and the situation, optionally countering the user's offense. */
  protected defWeights(adapt: boolean, twoPt: boolean): number[] {
    const A = C.ai;
    const plan = this.def.plan;
    const toGo = twoPt ? 2 : this.toGo;
    const dist = twoPt ? 2 : 100 - this.ballOn;
    const qbSpd = this.R(this.off, this.first(this.off, 'QB'), 'spd');
    const rest = 1 - plan.blitzRate;
    const w: Record<DefCall, number> = {
      blitz: plan.blitzRate,
      man: rest * A.coverShare * plan.manRate,
      twoDeep: rest * A.coverShare * (1 - plan.manRate),
      stackBox: A.stackBase * (plan.focus === 'stopRun' ? A.focusBoost : 1) * (toGo <= 2 ? A.stackShortYardage : 1),
      spy: A.spyBase * (plan.focus === 'spyQB' ? A.focusBoost : 1) * (qbSpd >= A.spyFastSpeed ? A.spyFastQb : 1),
    };
    if (toGo >= 7) {
      w.twoDeep *= A.longTwoDeep;
      w.blitz *= A.longBlitz;
    }
    if (dist <= 20) {
      w.twoDeep *= A.redZoneTwoDeep;
      w.man *= A.redZoneMan;
    }
    const lean = adapt ? this.userLean(this.userOffCalls, OFF_CALLS) : null;
    return DEF_CALLS.map((d) => (lean ? w[d] * Math.exp(-C.adaptK * OFF_CALLS.reduce((a, o) => a + lean[o] * callEdge(o, d), 0)) : w[d]));
  }

  protected pickOffCall(adapt: boolean, twoPt = false): OffCall {
    return this.rng.weighted(OFF_CALLS, this.offWeights(adapt, twoPt));
  }

  protected pickDefCall(adapt: boolean, twoPt = false): DefCall {
    return this.rng.weighted(DEF_CALLS, this.defWeights(adapt, twoPt));
  }

  /** A throwaway copy for odds estimates: own RNG stream, no log, no injuries, never touches this game. */
  protected scratch(): CoachSim {
    const s = Object.create(CoachSim.prototype) as CoachSim;
    Object.assign(s, this);
    s.rng = this.rng.fork('odds', this.oddsSeq++);
    s.oddsMode = true;
    s.recordLog = false;
    s.interactive = false;
    s.callPlays = false;
    s.pending = null;
    s.forced = null;
    s.log = [];
    s.injuries = [];
    s.box = {
      teams: [emptyTeamBox(), emptyTeamBox()],
      quarters: [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
      players: {},
      drives: [],
      scoring: [],
      injuries: [],
    };
    const copyTeam = (t: SimTeam): SimTeam => ({ ...t, g: Object.fromEntries(Object.entries(t.g).map(([k, v]) => [k, v.slice()])) as SimTeam['g'] });
    s.teams = [copyTeam(this.teams[0]), copyTeam(this.teams[1])];
    return s;
  }

  protected resetScratch(s: CoachSim) {
    s.q = this.q;
    s.clock = this.clock;
    s.poss = this.poss;
    s.ballOn = this.ballOn;
    s.down = this.down;
    s.toGo = this.toGo;
    s.phase = this.phase;
    s.kicker = this.kicker;
    s.ot = this.ot;
    s.clockRunning = this.clockRunning;
    s.twoMinWarned = this.twoMinWarned;
    s.score = [this.score[0], this.score[1]];
    s.qScores = [[...this.qScores[0]], [...this.qScores[1]]];
    s.timeouts = [this.timeouts[0], this.timeouts[1]];
    s.otPoss = [this.otPoss[0], this.otPoss[1]];
    s.drive = this.drive ? { ...this.drive } : null;
  }

  /** Estimated outcome of one option (a user call or 'auto'), from the offense's point of view. */
  protected monteCarlo(userOff: boolean, opt: string, s: CoachSim): Odds {
    const N = C.oddsTrials;
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const { down, toGo, ballOn } = this;
    const need = down === 1 ? toGo * 0.4 : down === 2 ? toGo * 0.6 : toGo;
    const secs = Math.max(0, this.secsLeft() - S.wp.snapSecs);
    const o: Odds = { succ: 0, yds: 0, to: 0, big: 0, td: 0, wp: 0 };
    for (let i = 0; i < N; i++) {
      this.resetScratch(s);
      const oc = userOff && opt !== 'auto' ? (opt as OffCall) : s.pickOffCall(!userOff);
      const dc = !userOff && opt !== 'auto' ? (opt as DefCall) : s.pickDefCall(userOff);
      s.snapOff = oc;
      s.snapDef = dc;
      const r = (isPassCall(oc) ? s.passPlay() : s.runPlay())!; // a scratch sim is a CoachSim, whose plays never pause
      const td = r.kind === 'td' && s.poss === this.poss;
      const yds = r.kind === 'turnover' ? 0 : td ? 100 - ballOn : r.yards;
      if (td || (r.kind !== 'turnover' && yds >= need)) o.succ++;
      if (r.kind === 'turnover') o.to++;
      if (td) o.td++;
      if (yds >= C.bigPlay) o.big++;
      o.yds += yds;
      // Win probability of the resulting state.
      const lead = s.score[us] - s.score[them];
      if (s.phase === 'over') o.wp += lead > 0 ? 1 : lead < 0 ? 0 : 0.5;
      else if (s.phase === 'pat') o.wp += winProbTry(lead, secs, s.poss === us, this.edge(us), this.recv2H(us));
      else if (r.kind === 'turnover') o.wp += winProb(lead, secs, s.poss === us, s.ballOn, this.edge(us), 1, Math.min(10, 100 - s.ballOn), this.recv2H(us));
      else if (yds >= toGo) o.wp += winProb(lead, secs, this.poss === us, ballOn + yds, this.edge(us), 1, Math.min(10, 100 - (ballOn + yds)), this.recv2H(us));
      else if (down < 4) o.wp += winProb(lead, secs, this.poss === us, ballOn + yds, this.edge(us), down + 1, toGo - yds, this.recv2H(us));
      else o.wp += winProb(lead, secs, this.poss !== us, 100 - (ballOn + yds), this.edge(us), 1, Math.min(10, ballOn + yds), this.recv2H(us));
    }
    return { succ: o.succ / N, yds: o.yds / N, to: o.to / N, big: o.big / N, td: o.td / N, wp: o.wp / N };
  }

  /** Outcome of a fixed offense call vs a fixed defense call from the current spot (tests and tools). */
  callMatchup(o: OffCall, d: DefCall, trials: number): { succ: number; yds: number; to: number } {
    const s = this.scratch();
    const { down, toGo } = this;
    const need = down === 1 ? toGo * 0.4 : down === 2 ? toGo * 0.6 : toGo;
    let succ = 0;
    let yds = 0;
    let to = 0;
    for (let i = 0; i < trials; i++) {
      this.resetScratch(s);
      s.snapOff = o;
      s.snapDef = d;
      const r = (isPassCall(o) ? s.passPlay() : s.runPlay())!;
      const y = r.kind === 'turnover' ? 0 : r.kind === 'td' ? 100 - this.ballOn : r.yards;
      if (r.kind === 'td' || (r.kind !== 'turnover' && y >= need)) succ++;
      if (r.kind === 'turnover') to++;
      yds += y;
    }
    return { succ: succ / trials, yds: yds / trials, to: to / trials };
  }

  /** Two-point odds are closed-form: average the conversion logit over the other side's call mix. */
  protected twoPtOdds(userOff: boolean, opt: string): number {
    const side = this.poss;
    const base = this.twoPtLogit(side);
    const ow = this.offWeights(!userOff, true);
    const dw = this.defWeights(userOff, true);
    const on = ow.reduce((a, b) => a + b, 0);
    const dn = dw.reduce((a, b) => a + b, 0);
    let p = 0;
    OFF_CALLS.forEach((o, i) => {
      if (userOff && opt !== 'auto' && o !== opt) return;
      const wo = userOff && opt !== 'auto' ? 1 : ow[i]! / on;
      DEF_CALLS.forEach((d, j) => {
        if (!userOff && opt !== 'auto' && d !== opt) return;
        const wd = !userOff && opt !== 'auto' ? 1 : dw[j]! / dn;
        p += wo * wd * sigmoid(base + callEdge(o, d) * C.twoPtScale);
      });
    });
    return p;
  }

  protected callDecision(userOff: boolean, twoPt: boolean): Decision {
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const lead = this.score[us] - this.score[them];
    const leadTxt = lead > 0 ? `You lead by ${lead}` : lead < 0 ? `You trail by ${-lead}` : 'Tied';
    const situation = twoPt ? 'Two-point try' : `${['1st', '2nd', '3rd', '4th'][this.down - 1]} & ${this.ballOn + this.toGo >= 100 ? 'Goal' : this.toGo} at the ${this.spot()}`;
    const options: DecisionOption[] = [];
    const scores: number[] = [];
    const s = twoPt ? null : this.scratch();
    const ids: string[] = userOff ? OFF_CALLS.filter((c) => !(twoPt && c === 'deep')) : [...DEF_CALLS];
    for (const id of [...ids, 'auto']) {
      const auto = id === 'auto';
      const label = auto ? "Coordinator's call" : userOff ? OFF_LABEL[id as OffCall] : DEF_LABEL[id as DefCall];
      const detail = auto ? 'Let the staff pick from the game plan' : userOff ? OFF_HINT[id as OffCall] : DEF_HINT[id as DefCall];
      const group = auto ? undefined : userOff ? (isPassCall(id as OffCall) ? 'Pass' : 'Run') : undefined;
      let stats: DecisionOption['stats'];
      let score: number;
      if (twoPt) {
        const p = this.twoPtOdds(userOff, id);
        score = userOff ? p : 1 - p;
        stats = [{ label: userOff ? 'Convert' : 'Stop', value: pct(score) }];
      } else {
        const o = this.monteCarlo(userOff, id, s!);
        const third = this.down >= 3;
        if (userOff) {
          score = o.succ;
          stats = [
            { label: third ? 'Convert' : 'Success', value: pct(o.succ) },
            { label: 'Avg', value: `${o.yds.toFixed(1)} yds` },
            this.ballOn >= C.redZone ? { label: 'TD', value: pct(o.td) } : { label: 'Big play', value: pct(o.big) },
            { label: 'Turnover', value: pct(o.to) },
          ];
        } else {
          score = 1 - o.succ;
          stats = [
            { label: 'Stop', value: pct(1 - o.succ) },
            { label: 'Avg allowed', value: `${o.yds.toFixed(1)} yds` },
            { label: 'Big play', value: pct(o.big) },
            { label: 'Takeaway', value: pct(o.to) },
          ];
        }
      }
      options.push({ id, label, detail, group, stats, p: score });
      scores.push(score);
    }
    const best = Math.max(...scores.slice(0, -1));
    options.forEach((o, i) => (o.best = o.id !== 'auto' && scores[i] === best));
    return {
      kind: userOff ? 'offCall' : 'defCall',
      prompt: `${situation}, ${this.qLabel()} ${this.clockStr()}. ${leadTxt}.`,
      options,
      recommended: 'auto',
      wp: this.winProbFor(us),
      scouting: this.scoutingLine(userOff),
    };
  }

  /** One line on what the opponent has shown this game, to help read the call. */
  protected scoutingLine(userOff: boolean): string | undefined {
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    if (userOff) {
      const t = this.tend[us];
      if (t.dropbacks < 4) return undefined;
      return `Their defense so far: blitzed on ${pct(t.blitzed / t.dropbacks)} of dropbacks, man coverage on ${pct(t.man / t.dropbacks)}, pressure on ${pct(t.pressured / t.dropbacks)}.`;
    }
    const t = this.tend[them];
    if (t.plays < 6) return undefined;
    const runs = t.n.insideRun + t.n.outsideRun;
    const top = OFF_CALLS.filter((c) => t.n[c] >= 2).sort((a, b) => t.yds[b] / t.n[b] - t.yds[a] / t.n[a])[0];
    return `Their offense so far: ${pct(1 - runs / t.plays)} pass${top ? `; best at ${OFF_LABEL[top].toLowerCase()} (${(t.yds[top] / t.n[top]).toFixed(1)} yds a play)` : ''}.`;
  }

  /** `offenseWon`: the play succeeded for the offense (converted, or a successful down). */
  protected noteCall(oi: 0 | 1, o: OffCall, d: DefCall, offenseWon: boolean) {
    const n = callNote(o, d);
    const userOff = this.teams[oi].isUser;
    const good = n.good === null ? null : userOff ? n.good : !n.good;
    const userWon = userOff ? offenseWon : !offenseWon;
    const text = n.text + (good === true && !userWon ? " Right call; it didn't work out." : good === false && userWon ? ' Got away with it.' : '');
    this.lastCall = { userSide: userOff ? 'off' : 'def', off: o, def: d, text, good, play: this.lastPlay };
    const rec = this.decisions[this.callRec];
    if (rec) {
      rec.ran = `${OFF_LABEL[o]} vs. ${DEF_LABEL[d].toLowerCase()}`;
      rec.outcome = this.lastPlay;
      rec.note = text;
      rec.success = userWon;
      this.callRec = -1;
    }
    if (this.talk) this.say('   ' + text);
  }

  protected track(oi: 0 | 1, down: number, toGo: number, pass: boolean, r: PlayResult) {
    const t = this.tend[oi];
    const c = this.usedOff;
    const need = down === 1 ? toGo * 0.4 : down === 2 ? toGo * 0.6 : toGo;
    t.plays++;
    t.n[c]++;
    t.yds[c] += r.kind === 'turnover' ? 0 : r.yards;
    if (r.kind === 'td' || (r.kind !== 'turnover' && r.yards >= need)) t.succ[c]++;
    if (pass) {
      t.dropbacks++;
      if (this.usedBlitz) t.blitzed++;
      if (this.usedMan) t.man++;
      if (this.usedPressure) t.pressured++;
    }
  }

  // ---------- halftime ----------
  protected halftimeDecision(stage: 'off' | 'def'): Decision {
    const H = S.halftime;
    const T = H.thresholds;
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const lead = this.score[us] - this.score[them];
    const cands: (DecisionOption & { score: number })[] = [];
    const add = (id: string, label: string, detail: string, cost: string, score: number) => cands.push({ id, label, detail, cost, score });
    if (stage === 'off') {
      const tb = this.box.teams[us];
      const t = this.tend[us];
      const pressRate = t.pressured / Math.max(1, t.dropbacks);
      const blitzRate = t.blitzed / Math.max(1, t.dropbacks);
      const ypc = tb.rushYds / Math.max(1, tb.rushAtt);
      const ypa = tb.passYds / Math.max(1, tb.passAtt);
      if (tb.sacked >= T.sacks || pressRate >= T.pressureRate)
        add('protect', 'Keep extra blockers in', `Sacked ${tb.sacked}x, pressured on ${pct(pressRate)} of dropbacks`, 'Fewer receivers in routes', 3 + pressRate);
      if (blitzRate >= T.blitzRate) add('hot', 'Install blitz beaters', `They've blitzed on ${pct(blitzRate)} of dropbacks`, 'Shorter drops, fewer deep shots', 2.5 + blitzRate);
      if (ypc >= T.ypc) add('run', 'Lean on the run', `Averaging ${ypc.toFixed(1)} yds a carry`, 'Fewer passes', 2 + ypc / 10);
      if (ypa >= T.ypaGood || ypc < T.ypcBad) add('pass', 'Open it up', `${ypa.toFixed(1)} yds a pass, ${ypc.toFixed(1)} a carry`, 'Run game loses its bite', 2 + ypa / 20);
      if (lead < 0) add('fiery', 'Fiery speech', `Down ${-lead} at the half`, 'Little effect if the game is close', lead <= -7 ? 2.8 : 1.5);
      if (!cands.some((c) => c.id === 'run')) add('run', 'Lean on the run', `${ypc.toFixed(1)} yds a carry so far`, 'Fewer passes', 0.5);
      if (!cands.some((c) => c.id === 'pass')) add('pass', 'Open it up', `${ypa.toFixed(1)} yds a pass so far`, 'Run game loses its bite', 0.4);
    } else {
      const tb = this.box.teams[them];
      const t = this.tend[them];
      const ypc = tb.rushYds / Math.max(1, tb.rushAtt);
      const ypa = tb.passYds / Math.max(1, tb.passAtt);
      const wr1 = this.teams[them].g.WR[0];
      const wr1Yds = wr1 ? (this.box.players[wr1.id]?.recy ?? 0) : 0;
      const qb = this.teams[them].g.QB[0];
      const qbRush = qb ? (this.box.players[qb.id]?.ry ?? 0) : 0;
      const ourPress = t.pressured / Math.max(1, t.dropbacks);
      if (ypc >= T.ypc) add('stopRun', 'Commit to stopping the run', `They're averaging ${ypc.toFixed(1)} yds a carry`, 'Softer against the pass', 2 + ypc / 10);
      if (ypa >= T.oppYpa) add('takeDeep', 'Take away the deep ball', `${ypa.toFixed(1)} yds a pass attempt`, 'Concede the short stuff', 2 + ypa / 20);
      if (wr1 && wr1Yds >= T.wr1Yds && this.teams[us].plan.focus !== 'doubleWR1')
        add('double', `Double ${wr1.name}`, `${wr1Yds} receiving yds in the first half`, 'Other receivers and the run get easier', 2.5 + wr1Yds / 100);
      if (qb && qbRush >= T.qbRushYds && this.teams[us].plan.focus !== 'spyQB') add('spy', `Spy ${qb.name}`, `${qbRush} rushing yds from the QB`, 'Slightly less pass rush', 2.2);
      if (ourPress < T.pressureLow) add('heat', 'Turn up the heat', `Pressure on just ${pct(ourPress)} of their dropbacks`, 'More one-on-one coverage behind it', 1.8);
      if (!cands.some((c) => c.id === 'stopRun')) add('stopRun', 'Commit to stopping the run', `${ypc.toFixed(1)} yds a carry allowed`, 'Softer against the pass', 0.5);
      if (!cands.some((c) => c.id === 'takeDeep')) add('takeDeep', 'Take away the deep ball', `${ypa.toFixed(1)} yds a pass allowed`, 'Concede the short stuff', 0.4);
    }
    cands.sort((a, b) => b.score - a.score);
    const picks: DecisionOption[] = cands.slice(0, 4).map(({ score: _s, ...o }) => o);
    picks.push(
      stage === 'off'
        ? { id: 'calm', label: 'Stay the course', detail: 'Calm, steady adjustments', cost: 'Small lift only' }
        : { id: 'none', label: 'No change', detail: 'Keep the current plan', cost: '' },
    );
    const leadTxt = lead > 0 ? `You lead by ${lead}.` : lead < 0 ? `You trail by ${-lead}.` : 'All square.';
    return {
      kind: stage === 'off' ? 'halftimeOff' : 'halftimeDef',
      prompt: stage === 'off' ? `Halftime. ${leadTxt} First, the offense: what's the adjustment?` : 'And on defense?',
      options: picks,
      recommended: picks[0]!.id,
      wp: this.winProbFor(us),
    };
  }

  protected applyHalftime(choice: string) {
    const H = S.halftime;
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const t = this.teams[us];
    const mU = this.mods[us];
    const mT = this.mods[them];
    const lead = this.score[us] - this.score[them];
    const labels: Record<string, string> = {
      protect: 'extra blockers in protection',
      hot: 'blitz beaters installed',
      run: 'lean on the run',
      pass: 'open it up',
      fiery: 'fiery speech',
      calm: 'calm adjustments',
      stopRun: 'commit to stopping the run',
      takeDeep: 'take away the deep ball',
      double: 'double the top receiver',
      spy: 'spy the quarterback',
      heat: 'turn up the heat',
    };
    switch (choice) {
      case 'protect':
        mU.pressure += H.protectPressure;
        mU.passEdge += H.protectPassEdge;
        break;
      case 'hot':
        mU.vsBlitz += H.blitzAnswer;
        mU.vsBlitzPressure += H.blitzAnswerPressure;
        mU.deepEdge += H.blitzAnswerDeep;
        break;
      case 'run':
        mU.passRate += H.runPassRate;
        mU.runEdge += H.runEdge;
        break;
      case 'pass':
        mU.passRate += H.passPassRate;
        mU.passEdge += H.passEdge;
        mU.runEdge += H.passRunEdge;
        break;
      case 'fiery':
        t.boost += lead <= -7 ? H.fiery[0] : lead < 0 ? H.fiery[1] : H.fiery[2];
        break;
      case 'calm':
        t.boost += H.calm;
        break;
      case 'stopRun':
        mT.runEdge += H.stopRunEdge;
        mT.passEdge += H.stopRunPassEdge;
        break;
      case 'takeDeep':
        mT.deepEdge += H.deepEdge;
        mT.shortEdge += H.deepShortEdge;
        break;
      case 'double':
        t.plan.focus = 'doubleWR1';
        break;
      case 'spy':
        t.plan.focus = 'spyQB';
        break;
      case 'heat':
        t.plan.blitzRate = Math.min(0.6, t.plan.blitzRate + H.heatBlitz);
        break;
    }
    if (labels[choice]) this.say(`Halftime adjustment (${t.abbrev}): ${labels[choice]}.`);
  }
}
