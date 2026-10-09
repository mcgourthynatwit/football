// Football's match engine, layer 2 of 4 (PLAN §16.6 R5): play resolution. Passes (protection, concept, target,
// throw, catch and run after), runs, kicks and tries, built on GameFlow (resolve.ts). An AI or headless game is a
// PlaySim; the interactive layers (coach.ts, moments.ts) extend it.
import { FB } from '../balance';
import { clamp, sigmoid } from '../../../engine/core/rng';
import type { Attr } from '../../../engine/types';
import { callEdge, type DefCall, type OffCall } from './calls';
import type { GamePlan } from '../types';
import { GameFlow, type Concept, type PassStage, type PlayResult, type SimPlayer, type SimTeam } from './resolve';

const S = FB.sim;
const C = S.calls;
const F = S.featured;

export class PlaySim extends GameFlow {
  // What was actually run this snap (the coach layer tracks tendencies from it).
  protected usedOff: OffCall = 'insideRun';
  protected usedBlitz = false;
  protected usedMan = false;
  protected usedPressure = false;

  protected isFeatured(t: SimTeam, p: SimPlayer): boolean {
    return p.id >= 0 && t.plan.featured.includes(p.id);
  }

  /** Defenses roll coverage toward a focal player the more the offense feeds them this game. */
  protected keyPenalty(p: SimPlayer): number {
    const l = this.box.players[p.id];
    const touches = l ? l.tg + l.ra : 0;
    return Math.min(F.keyMax, F.keyPerTouch * Math.max(0, touches - F.keyFreeTouches));
  }

  protected focusOf(def: SimTeam): GamePlan['focus'] {
    if (this.snapDef === 'stackBox') return 'stopRun';
    if (this.snapDef === 'spy') return 'spyQB';
    return def.plan.focus;
  }

  // ---------- hooks for the interactive layers ----------
  /** Kick or go for two after a touchdown (null while waiting on the user). The staff's call by default. */
  protected patChoice(side: 0 | 1, diff: number): boolean | null {
    return this.twoPointAi(diff, this.teams[side].plan);
  }
  /** Calls for a two-point try ('wait' while the user picks); none by default. */
  protected twoPtCalls(_side: 0 | 1): [OffCall, DefCall] | null | 'wait' {
    return null;
  }
  protected afterTwoPt(_side: 0 | 1, _calls: [OffCall, DefCall], _ok: boolean): void {}
  /** A carry the user's player runs himself (moments.ts); undefined when the staff's model resolves it. */
  protected focusCarry(_carrier: SimPlayer, _outside: boolean, _edge: number): PlayResult | null | undefined {
    return undefined;
  }

  // ---------- tries ----------
  protected doPat() {
    const side = this.poss;
    const t = this.teams[side];
    const diff = this.score[side] - this.score[side === 0 ? 1 : 0];
    if (this.patTwo === null) {
      const two = this.patChoice(side, diff);
      if (two === null) return; // waiting on the user
      this.patTwo = two;
    }
    const goForTwo = this.patTwo;
    const calls = goForTwo ? this.twoPtCalls(side) : null;
    if (calls === 'wait') return;
    this.patTwo = null;
    this.endSnap();

    const tb = this.tb(side);
    if (goForTwo) {
      tb.twoAtt++;
      const edge = calls ? callEdge(calls[0], calls[1]) * C.twoPtScale : 0;
      const ok = this.rng.chance(sigmoid(this.twoPtLogit(side) + edge));
      if (ok) {
        tb.twoConv++;
        this.addScore(side, 2, '2-pt conversion good');
      }
      if (this.talk) this.say(`${t.abbrev} goes for two... ${ok ? 'GOOD!' : 'no good.'}`);
      if (calls) this.afterTwoPt(side, calls, ok);
    } else {
      const k = this.first(t, 'K');
      tb.xpa++;
      this.line(k, side).xpa++;
      const p = this.xpProb(t);
      if (this.rng.chance(p)) {
        tb.xpm++;
        this.line(k, side).xpm++;
        this.addScore(side, 1, 'XP good');
        if (this.talk) this.say(`${k.name} extra point is good.`);
      } else if (this.talk) this.say(`${k.name} extra point is NO GOOD.`);
    }
    if (this.checkOtOver()) return;
    this.kicker = side;
    this.phase = 'kickoff';
    if (this.periodEndAfterPat) {
      this.periodEndAfterPat = false;
      this.endPeriod();
    }
  }

  protected twoPtLogit(side: 0 | 1): number {
    const t = this.teams[side];
    const off = this.passComposite(t) + this.R(t, this.first(t, 'QB'), 'awr') * 0.2;
    const dteam = this.teams[side === 0 ? 1 : 0];
    const def = this.coverComposite(dteam) + this.runDefComposite(dteam) * 0.2;
    return S.twoPtBase + (off - def) / 25;
  }

  protected xpProb(t: SimTeam): number {
    return clamp(S.xpProb + (this.R(t, this.first(t, 'K'), 'kac') - 75) * 0.0018 - this.kickWeather(), 0.8, 0.995);
  }

  protected twoPointAi(diff: number, plan: GamePlan): boolean {
    if (this.q < 4) return this.rng.chance(0.02 * plan.aggressiveness);
    return [-2, -5, 1, 5, -10, -13].includes(diff) || (plan.aggressiveness > 0.7 && diff === -8);
  }

  // ---------- composites ----------
  protected passBlockComposite(t: SimTeam): number {
    const ot0 = this.first(t, 'OT', 0),
      ot1 = this.first(t, 'OT', 1);
    const i0 = this.first(t, 'IOL', 0),
      i1 = this.first(t, 'IOL', 1),
      i2 = this.first(t, 'IOL', 2);
    return (this.R(t, ot0, 'pbk') * 1.25 + this.R(t, ot1, 'pbk') * 1.15 + this.R(t, i0, 'pbk') + this.R(t, i1, 'pbk') + this.R(t, i2, 'pbk')) / 5.4;
  }

  protected passRushComposite(t: SimTeam): number {
    const e0 = this.first(t, 'EDGE', 0),
      e1 = this.first(t, 'EDGE', 1);
    const d0 = this.first(t, 'DT', 0),
      d1 = this.first(t, 'DT', 1);
    return (this.R(t, e0, 'prs') * 1.3 + this.R(t, e1, 'prs') * 1.1 + this.R(t, d0, 'prs') * 0.9 + this.R(t, d1, 'prs') * 0.7) / 4;
  }

  protected runBlockComposite(t: SimTeam): number {
    let s = 0;
    for (let i = 0; i < 2; i++) s += this.R(t, this.first(t, 'OT', i), 'rbk');
    for (let i = 0; i < 3; i++) s += this.R(t, this.first(t, 'IOL', i), 'rbk');
    s += this.R(t, this.first(t, 'TE'), 'rbk') * 0.8;
    return s / 5.8;
  }

  protected runDefComposite(t: SimTeam): number {
    const d0 = this.first(t, 'DT', 0),
      d1 = this.first(t, 'DT', 1);
    const e0 = this.first(t, 'EDGE', 0),
      e1 = this.first(t, 'EDGE', 1);
    const l0 = this.first(t, 'LB', 0),
      l1 = this.first(t, 'LB', 1);
    const s0 = this.first(t, 'S', 0);
    const lbv = (p: SimPlayer) => (this.R(t, p, 'rds') + this.R(t, p, 'tkl')) / 2;
    return (
      (this.R(t, d0, 'rds') * 1.2 +
        this.R(t, d1, 'rds') * 1.0 +
        this.R(t, e0, 'rds') * 0.9 +
        this.R(t, e1, 'rds') * 0.8 +
        lbv(l0) * 1.0 +
        lbv(l1) * 0.8 +
        this.R(t, s0, 'tkl') * 0.4) /
      6.1
    );
  }

  protected tackleComposite(t: SimTeam): number {
    const l0 = this.first(t, 'LB', 0),
      s0 = this.first(t, 'S', 0),
      s1 = this.first(t, 'S', 1),
      c0 = this.first(t, 'CB', 0);
    return (this.R(t, l0, 'tkl') + this.R(t, s0, 'tkl') + this.R(t, s1, 'tkl') + this.R(t, c0, 'tkl') * 0.7) / 3.7;
  }

  protected passComposite(t: SimTeam): number {
    const qb = this.first(t, 'QB');
    return (this.R(t, qb, 'sac') + this.R(t, qb, 'mac') + this.R(t, qb, 'awr')) / 3;
  }

  protected coverComposite(t: SimTeam): number {
    let s = 0;
    for (let i = 0; i < 3; i++) s += (this.R(t, this.first(t, 'CB', i), 'mcv') + this.R(t, this.first(t, 'CB', i), 'zcv')) / 2;
    for (let i = 0; i < 2; i++) s += this.R(t, this.first(t, 'S', i), 'zcv');
    return s / 5;
  }

  // ---------- pass ----------
  protected passPlay(): PlayResult | null {
    const s = this.passSetup();
    if (s.pressured) {
      if (this.rng.chance(this.sackChance(s))) return this.sackPlay(s, 3, 11, 0.09);
      const scramP = S.scrambleGivenPressure + (this.R(this.off, this.first(this.off, 'QB'), 'spd') - 70) / 120 - (this.focusOf(this.def) === 'spyQB' ? 0.1 : 0);
      if (this.rng.chance(clamp(scramP, 0.03, 0.6))) return this.scramblePlay(0);
      if (this.rng.chance(S.throwAwayGivenPressure)) return this.throwAwayPlay();
      s.hurried = true;
    }
    const tgt = this.chooseTarget(this.off, this.def, s.concept, s.man, s.blitz);
    return this.throwPlay(s, tgt.p, tgt.def, tgt.open, this.drawAir(s.concept));
  }

  /** Coverage, concept and protection for a dropback. */
  protected passSetup(): PassStage {
    const off = this.off;
    const def = this.def;
    const dist = 100 - this.ballOn;
    const called = this.snapDef !== null;
    const blitz = called ? this.snapDef === 'blitz' : this.rng.chance(def.plan.blitzRate);
    const man = called ? this.snapDef !== 'twoDeep' : this.rng.chance(def.plan.manRate);
    const concept = this.snapOff && this.snapOff !== 'insideRun' && this.snapOff !== 'outsideRun' ? this.snapOff : this.pickConcept(off, dist);
    const focus = this.focusOf(def);
    const m = this.mods[this.poss];
    this.usedOff = concept;
    this.usedBlitz = blitz;
    this.usedMan = man;

    // Protection
    let pressureLogit = S.pressureBase + (S.pressureK * (this.passRushComposite(def) - this.passBlockComposite(off))) / S.edgeScale + (blitz ? S.blitzPressure : 0);
    if (concept === 'quick' || concept === 'screen') pressureLogit -= 0.7;
    if (concept === 'deep') pressureLogit += 0.35;
    if (concept === 'playAction') pressureLogit += 0.2;
    if (focus === 'spyQB') pressureLogit -= 0.15;
    if (this.down >= 3 && this.toGo >= 5) pressureLogit += 0.3;
    pressureLogit += m.pressure + (blitz ? m.vsBlitzPressure : 0);
    const pressured = this.rng.chance(sigmoid(pressureLogit));
    this.usedPressure = pressured;
    return { kind: 'pass', concept, blitz, man, pressured, hurried: false, step: 'pocket', cands: [] };
  }

  protected sackChance(s: PassStage): number {
    const qb = this.first(this.off, 'QB');
    return clamp(S.sackGivenPressure - (this.R(this.off, qb, 'awr') - 70) / 250 - (this.R(this.off, qb, 'agi') - 70) / 350 + (s.blitz ? 0.03 : 0), 0.06, 0.45);
  }

  protected drawAir(concept: Concept): number {
    const dist = 100 - this.ballOn;
    let air = Math.round(this.rng.normal(S.airMean[concept], S.airSd[concept]));
    if (concept === 'deep' && dist <= 30) air = Math.min(air, dist);
    air = Math.min(air, dist);
    if (concept === 'screen') air = Math.min(air, 1);
    return air;
  }

  protected sackPlay(s: PassStage, lossMin: number, lossMax: number, stripP: number): PlayResult {
    const def = this.def;
    const oi = this.poss;
    const di = this.defIdx;
    const tb = this.tb();
    const qb = this.first(this.off, 'QB');
    const undo: (() => void)[] = [];
    const loss = Math.min(this.rng.int(lossMin, lossMax), this.ballOn);
    const sacker = this.pickSacker(def, s.blitz);
    const l = this.line(qb, oi);
    const sl = this.line(sacker, di);
    l.sk++;
    sl.sacks++;
    sl.tkl++;
    tb.sacked++;
    undo.push(() => {
      l.sk--;
      sl.sacks--;
      sl.tkl--;
      tb.sacked--;
    });
    tb.yards -= loss;
    undo.push(() => (tb.yards += loss));
    if (this.rng.chance(stripP)) {
      // strip sack
      sl.ff++;
      if (this.rng.chance(0.5)) {
        tb.turnovers++;
        tb.fumLost++;
        l.fum++;
        if (this.talk) this.say(this.prefix() + `${qb.name} SACKED by ${sacker.name} — FUMBLE! Recovered by ${def.abbrev}!`);
        this.injuryCheck([qb, sacker], [oi, di]);
        if (this.down === 3) tb.thirdAtt++;
        this.changePossession(100 - (this.ballOn - loss), 'Fumble');
        return { kind: 'turnover', yards: -loss, stops: true, undo };
      }
    }
    if (this.talk) this.say(this.prefix() + `${qb.name} sacked by ${sacker.name} for a loss of ${loss}.`);
    this.injuryCheck([qb, sacker], [oi, di]);
    return { kind: 'sack', yards: -loss, stops: false, undo };
  }

  /** The QB runs: under pressure, or by choice (`meanAdj` < 0 when he tucks it before the rush opens lanes). */
  protected scramblePlay(meanAdj: number): PlayResult {
    const def = this.def;
    const oi = this.poss;
    const di = this.defIdx;
    const tb = this.tb();
    const qb = this.first(this.off, 'QB');
    const undo: (() => void)[] = [];
    const dist = 100 - this.ballOn;
    let y = Math.round(this.rng.normal(S.scrambleMean + (this.R(this.off, qb, 'spd') - 70) / 8 + meanAdj, 4));
    if (this.rng.chance(0.03)) y += Math.round(this.rng.expo(15));
    y = clamp(y, -2, dist);
    const l = this.line(qb, oi);
    l.ra++;
    l.ry += y;
    tb.rushAtt++;
    tb.rushYds += y;
    tb.yards += y;
    undo.push(() => {
      l.ra--;
      l.ry -= y;
      tb.rushAtt--;
      tb.rushYds -= y;
      tb.yards -= y;
    });
    if (y >= dist) {
      l.rtd++;
      if (this.talk) this.say(this.prefix() + `${qb.name} scrambles ${y} yards — TOUCHDOWN!`);
      if (this.down === 3) {
        tb.thirdAtt++;
        tb.thirdConv++;
      }
      if (this.down === 4) tb.fourthConv++;
      if (this.drive?.rz) tb.rzTd++;
      this.scoreTd(oi, `${qb.name} ${y}-yd run`);
      return { kind: 'td', yards: y, stops: true, undo };
    }
    const tk = this.pickTackler(def, y);
    this.line(tk, di).tkl++;
    if (this.talk) this.say(this.prefix() + `${qb.name} scrambles for ${y} yard${y === 1 ? '' : 's'}.`);
    this.injuryCheck([qb, tk], [oi, di]);
    return { kind: 'run', yards: y, stops: this.lateWindow() && this.rng.chance(0.4), undo };
  }

  protected throwAwayPlay(): PlayResult {
    const tb = this.tb();
    const qb = this.first(this.off, 'QB');
    const undo: (() => void)[] = [];
    const l = this.line(qb, this.poss);
    l.pa++;
    tb.passAtt++;
    undo.push(() => {
      l.pa--;
      tb.passAtt--;
    });
    if (this.talk) this.say(this.prefix() + `${qb.name} under pressure, throws it away.`);
    return { kind: 'incomplete', yards: 0, stops: true, undo, air: 0 };
  }

  protected throwLogit(s: PassStage, rcv: SimPlayer, open: number, air: number): number {
    const off = this.off;
    const qb = this.first(off, 'QB');
    const dist = 100 - this.ballOn;
    const concept = s.concept;
    const m = this.mods[this.poss];
    const accAttr: Attr = air < 8 ? 'sac' : air < 18 ? 'mac' : 'dac';
    let acc = this.R(off, qb, accAttr);
    if (accAttr === 'dac') acc = acc * 0.75 + this.R(off, qb, 'thp') * 0.25;
    let logit =
      S.compBase[concept] +
      (S.accK * (acc - 70)) / 10 +
      S.openK * open +
      (S.catchK * (this.R(off, rcv, 'cth') - 70)) / 10 -
      (s.hurried ? S.hurryPenalty : 0) -
      0.03 * (air - S.airMean[concept]);
    if (this.down >= 3 && this.toGo >= 4) logit -= 0.18;
    if (dist <= 10) logit -= 0.6;
    else if (dist <= 20) logit -= 0.2;
    if (this.weather === 'rain') logit -= 0.15;
    if (this.weather === 'snow') logit -= 0.25;
    if (this.weather === 'wind' && air >= 15) logit -= 0.35;
    if (concept === 'screen' && s.blitz) logit += 0.3;
    if (concept === 'playAction' && this.focusOf(this.def) === 'stopRun') logit += 0.35;
    logit += m.passEdge + (air >= 16 ? m.deepEdge : m.shortEdge) + (s.blitz ? m.vsBlitz : 0);
    if (this.snapOff && this.snapDef) logit += callEdge(concept, this.snapDef);
    return logit;
  }

  /** Interception chance given an incompletion. */
  protected intChance(s: PassStage, cov: SimPlayer | null, open: number): number {
    const qb = this.first(this.off, 'QB');
    const def = this.def;
    return (
      S.intGivenInc[s.concept] *
      Math.exp(-0.3 * open) *
      Math.exp((-0.25 * (this.R(this.off, qb, 'awr') - 70)) / 10) *
      (s.hurried ? 1.35 : 1) *
      (1 + ((cov ? (this.R(def, cov, 'mcv') + this.R(def, cov, 'zcv')) / 2 : 65) - 70) / 60)
    );
  }

  protected throwPlay(s: PassStage, rcv: SimPlayer, cov: SimPlayer | null, open: number, air: number): PlayResult {
    const off = this.off;
    const def = this.def;
    const oi = this.poss;
    const di = this.defIdx;
    const tb = this.tb();
    const qb = this.first(off, 'QB');
    const undo: (() => void)[] = [];
    const dist = 100 - this.ballOn;
    const concept = s.concept;
    const wasThird = this.down === 3;
    const wasFourth = this.down === 4;
    const complete = this.rng.chance(sigmoid(this.throwLogit(s, rcv, open, air)));
    const ql = this.line(qb, oi);
    const rl = this.line(rcv, oi);
    ql.pa++;
    rl.tg++;
    tb.passAtt++;
    undo.push(() => {
      ql.pa--;
      rl.tg--;
      tb.passAtt--;
    });
    const dir = this.rng.pick(['left', 'middle', 'right']);
    const depth = air >= 16 ? 'deep' : 'short';

    if (!complete) {
      const intP = this.intChance(s, cov, open);
      if (this.rng.chance(intP)) {
        const picker = cov && this.rng.chance(0.7) ? cov : this.first(def, 'S', this.rng.int(0, 1));
        ql.pint++;
        this.line(picker, di).dint++;
        tb.turnovers++;
        tb.ints++;
        const spot = this.ballOn + Math.max(0, air);
        let ret = Math.max(0, Math.round(this.rng.normal(8, 8)));
        const pick6 = this.rng.chance(0.06);
        if (pick6) ret = spot;
        if (this.talk)
          this.say(this.prefix() + `${qb.name} pass ${depth} ${dir} intended for ${rcv.name} — INTERCEPTED by ${picker.name}!${pick6 ? ' Returned for a TOUCHDOWN!' : ''}`);
        if (wasThird) tb.thirdAtt++;
        if (pick6) {
          this.endDrive('Interception');
          this.poss = di;
          this.otPoss[di] = this.q >= 5 ? true : this.otPoss[di];
          this.scoreTd(di, `${picker.name} INT return`);
        } else {
          this.changePossession(clamp(100 - spot + ret, 1, 99), 'Interception');
        }
        return { kind: 'turnover', yards: 0, stops: true, undo };
      }
      if (cov && this.rng.chance(0.35)) {
        const dl = this.line(cov, di);
        dl.pd++;
        undo.push(() => dl.pd--);
      }
      if (this.talk) this.say(this.prefix() + `${qb.name} pass ${depth} ${dir} to ${rcv.name} — incomplete.`);
      return { kind: 'incomplete', yards: 0, stops: true, undo, air };
    }

    // Complete: yards after catch
    const yacSkill = this.R(off, rcv, 'elu') * 0.35 + this.R(off, rcv, 'btk') * 0.25 + this.R(off, rcv, 'spd') * 0.4;
    let yac = Math.max(0, Math.round(this.rng.normal(S.yacMean[concept] + (0.9 * (yacSkill - this.tackleComposite(def))) / 10 + (concept === 'screen' && s.blitz ? 3 : 0), 3)));
    if (this.rng.chance(S.yacBreakP * (1 + (this.R(off, rcv, 'spd') - 75) / 40))) yac += Math.round(this.rng.expo(S.yacBreakMean));
    if (dist <= 12) yac = Math.round(yac * 0.45);
    let gain = air + yac;
    if (gain > dist) gain = dist;
    ql.pc++;
    ql.py += gain;
    rl.rec++;
    rl.recy += gain;
    tb.passCmp++;
    tb.passYds += gain;
    tb.yards += gain;
    undo.push(() => {
      ql.pc--;
      ql.py -= gain;
      rl.rec--;
      rl.recy -= gain;
      tb.passCmp--;
      tb.passYds -= gain;
      tb.yards -= gain;
    });
    // fumble after catch
    if (gain < dist && this.rng.chance(S.fumbleRate * 0.5 * this.fumbleMult(off, rcv))) {
      const tk = this.pickTackler(def, gain);
      this.line(tk, di).ff++;
      this.line(tk, di).tkl++;
      if (this.rng.chance(S.fumbleLostShare)) {
        rl.fum++;
        tb.turnovers++;
        tb.fumLost++;
        if (this.talk) this.say(this.prefix() + `${qb.name} to ${rcv.name} for ${gain} — FUMBLE forced by ${tk.name}, ${def.abbrev} recovers!`);
        if (wasThird) tb.thirdAtt++;
        this.changePossession(100 - (this.ballOn + gain), 'Fumble');
        return { kind: 'turnover', yards: gain, stops: true, undo };
      }
    }
    if (gain >= dist) {
      ql.ptd++;
      rl.rectd++;
      if (wasThird) {
        tb.thirdAtt++;
        tb.thirdConv++;
      }
      if (wasFourth) tb.fourthConv++;
      if (this.drive?.rz) tb.rzTd++;
      if (this.drive) this.drive.yards += gain;
      if (this.talk) this.say(this.prefix() + `${qb.name} pass ${depth} ${dir} to ${rcv.name}, ${gain} yards — TOUCHDOWN!`);
      this.injuryCheck([rcv], [oi]);
      this.scoreTd(oi, `${rcv.name} ${gain}-yd pass from ${qb.name}`);
      return { kind: 'td', yards: gain, stops: true, undo };
    }
    const tk = cov && this.rng.chance(0.55) ? cov : this.pickTackler(def, gain);
    this.line(tk, di).tkl++;
    if (this.talk) this.say(this.prefix() + `${qb.name} pass ${depth} ${dir} to ${rcv.name} for ${gain} yard${gain === 1 ? '' : 's'}.`);
    this.injuryCheck([rcv, tk], [oi, di]);
    const oob = this.rng.chance(this.tempo(oi) === 'hurry' ? 0.38 : 0.2);
    return { kind: 'complete', yards: gain, stops: oob && this.lateWindow(), undo };
  }

  protected pickConcept(off: SimTeam, dist: number): Concept {
    const w = this.conceptWeights(off, dist, this.down, this.toGo);
    const keys = Object.keys(w) as Concept[];
    return this.rng.weighted(
      keys,
      keys.map((k) => w[k]),
    );
  }

  protected conceptWeights(off: SimTeam, dist: number, down: number, toGo: number): Record<Concept, number> {
    const c = off.plan.concepts;
    const aggr = off.plan.aggressiveness;
    const w: Record<Concept, number> = {
      quick: c.quick,
      medium: c.medium,
      deep: c.deep * (0.6 + aggr * 0.8),
      screen: c.screen,
      playAction: c.playAction * (0.5 + (1 - off.plan.passRate)),
    };
    if (down >= 3 && toGo >= 8) {
      w.quick *= 0.4;
      w.screen *= 0.4;
      w.medium *= 1.8;
      w.deep *= 1.4;
      w.playAction *= 0.4;
    } else if (toGo <= 3) {
      w.quick *= 1.8;
      w.deep *= 0.5;
    }
    if (dist <= 20) {
      w.deep = 0;
      w.playAction *= 0.6;
    }
    if (this.clock <= 8 && (this.q === 2 || this.q >= 4)) {
      w.quick = 0;
      w.screen = 0;
      w.deep *= 5;
    }
    return w;
  }

  protected chooseTarget(off: SimTeam, def: SimTeam, concept: Concept, man: boolean, blitz: boolean): { p: SimPlayer; open: number; def: SimPlayer | null } {
    const f = this.targetField(off, def, concept, man, blitz);
    const idx = this.rng.weighted(
      [0, 1, 2, 3, 4],
      f.map((c) => c.w),
    );
    const c = f[idx]!;
    return { p: c.p, open: c.open, def: c.d };
  }

  /** Every eligible target this snap: true openness, the QB's natural pull toward him (`w`), and the route's share (`base`). */
  protected targetField(off: SimTeam, def: SimTeam, concept: Concept, man: boolean, blitz: boolean): { p: SimPlayer; d: SimPlayer; open: number; w: number; base: number }[] {
    const qb = this.first(off, 'QB');
    const wr0 = this.first(off, 'WR', 0),
      wr1 = this.first(off, 'WR', 1),
      wr2 = this.first(off, 'WR', 2);
    const te = this.first(off, 'TE'),
      rb = this.first(off, 'RB');
    const cb0 = this.first(def, 'CB', 0),
      cb1 = this.first(def, 'CB', 1),
      cb2 = this.first(def, 'CB', 2);
    const lb0 = this.first(def, 'LB', 0),
      lb1 = this.first(def, 'LB', 1),
      s1 = this.first(def, 'S', 1);
    const recv = (p: SimPlayer) => this.R(off, p, 'rte') * 0.42 + this.R(off, p, 'spd') * 0.33 + this.R(off, p, 'agi') * 0.1 + this.R(off, p, 'awr') * 0.15;
    const cov = (p: SimPlayer) =>
      man
        ? this.R(def, p, 'mcv') * 0.6 + this.R(def, p, 'spd') * 0.3 + this.R(def, p, 'agi') * 0.1
        : this.R(def, p, 'zcv') * 0.6 + this.R(def, p, 'awr') * 0.3 + this.R(def, p, 'spd') * 0.1;
    const cands: { p: SimPlayer; d: SimPlayer; share: number; dScore: number }[] = [
      { p: wr0, d: cb0, share: 0.25, dScore: cov(cb0) },
      { p: wr1, d: cb1, share: 0.19, dScore: cov(cb1) },
      { p: wr2, d: cb2, share: 0.13, dScore: cov(cb2) },
      { p: te, d: this.rng.chance(0.5) ? lb0 : s1, share: 0.18, dScore: (cov(lb0) + cov(s1)) / 2 },
      { p: rb, d: lb1, share: 0.12, dScore: cov(lb1) },
    ];
    const mult: Record<Concept, number[]> = {
      quick: [1, 1, 1.1, 1, 1.1],
      medium: [1.1, 1.1, 1, 1.1, 0.5],
      deep: [1.4, 1.3, 1, 0.6, 0.15],
      screen: [0.6, 0.5, 1.4, 0.5, 3.2],
      playAction: [1.1, 1.1, 0.9, 1.3, 0.4],
    };
    const sel = 0.5 + (this.R(off, qb, 'awr') - 50) / 60;
    return cands.map((c, i) => {
      let open = (recv(c.p) - c.dScore) / S.edgeScale + this.rng.normal(0, 0.55);
      if (this.focusOf(def) === 'doubleWR1') open += i === 0 ? -1.3 : 0.25;
      if (!man && concept === 'deep') open -= 0.3;
      if (!man && concept === 'quick') open += 0.2;
      if (man && concept === 'deep') open += 0.15;
      if (blitz && concept === 'deep') open += 0.45;
      // Focal point: more looks, and the QB will throw into tighter coverage.
      const feat = this.isFeatured(off, c.p);
      if (feat) open -= this.keyPenalty(c.p);
      const base = c.share * (feat ? F.targetMult : 1) * (mult[concept][i] ?? 1);
      return { p: c.p, d: c.d, open, base, w: base * Math.exp(sel * (feat && open < 0 ? F.forceSel : 1) * open) };
    });
  }

  protected pickSacker(def: SimTeam, blitz: boolean): SimPlayer {
    const cand = [this.first(def, 'EDGE', 0), this.first(def, 'EDGE', 1), this.first(def, 'DT', 0), this.first(def, 'DT', 1), this.first(def, 'LB', 0)];
    const w = cand.map((p, i) => Math.pow(this.R(def, p, 'prs') / 60, 3) * [1.4, 1.1, 0.8, 0.6, blitz ? 0.9 : 0.12][i]!);
    return this.rng.weighted(cand, w);
  }

  protected pickTackler(def: SimTeam, gain: number): SimPlayer {
    const dl = [this.first(def, 'DT', 0), this.first(def, 'DT', 1), this.first(def, 'EDGE', 0), this.first(def, 'EDGE', 1)];
    const lb = [this.first(def, 'LB', 0), this.first(def, 'LB', 1)];
    const db = [this.first(def, 'S', 0), this.first(def, 'S', 1), this.first(def, 'CB', 0), this.first(def, 'CB', 1)];
    const all = [...dl, ...lb, ...db];
    const w =
      gain <= 2
        ? [1, 0.9, 0.9, 0.8, 1.6, 1.2, 0.3, 0.3, 0.15, 0.15]
        : gain <= 9
          ? [0.35, 0.3, 0.3, 0.3, 2, 1.5, 0.8, 0.8, 0.6, 0.6]
          : [0.05, 0.05, 0.1, 0.1, 0.8, 0.6, 1.5, 1.4, 1.1, 1.1];
    return this.rng.weighted(
      all,
      w.map((x, i) => x * (0.6 + this.R(def, all[i]!, 'tkl') / 100)),
    );
  }

  protected fumbleMult(t: SimTeam, p: SimPlayer): number {
    let m = 1 + (70 - this.R(t, p, 'bsc')) / 40;
    if (this.weather === 'rain') m *= 1.4;
    if (this.weather === 'snow') m *= 1.7;
    return clamp(m, 0.3, 3);
  }

  // ---------- run ----------
  protected runPlay(): PlayResult | null {
    const off = this.off;
    const def = this.def;
    const dist = 100 - this.ballOn;
    const rb1 = this.first(off, 'RB', 0);
    const rb2 = off.g.RB[1];
    const qb = this.first(off, 'QB');
    const f1 = this.isFeatured(off, rb1);
    const f2 = !!rb2 && this.isFeatured(off, rb2);
    const rb2Share = f1 === f2 ? F.rb2Share : f1 ? F.rb2ShareRb1Featured : F.rb2ShareRb2Featured;
    let carrier = rb2 && rb2.id >= 0 && this.rng.chance(rb2Share) ? rb2 : rb1;
    const qbRun = this.R(off, qb, 'spd') >= 78 && this.rng.chance(0.1 + (this.R(off, qb, 'spd') - 78) / 100);
    if (qbRun) carrier = qb;
    const outside = this.snapOff ? this.snapOff === 'outsideRun' : this.rng.chance(off.plan.runMix.outside / (off.plan.runMix.inside + off.plan.runMix.outside));
    const focus = this.focusOf(def);
    this.usedOff = outside ? 'outsideRun' : 'insideRun';
    this.usedBlitz = this.snapDef === 'blitz';
    this.usedMan = false;
    this.usedPressure = false;

    const skill = this.R(off, carrier, 'elu') * 0.3 + this.R(off, carrier, 'btk') * 0.3 + this.R(off, carrier, 'spd') * 0.25 + this.R(off, carrier, 'agi') * 0.15;
    let edge = (this.runBlockComposite(off) - this.runDefComposite(def)) / S.edgeScale + ((skill - 72) / S.edgeScale) * 0.6;
    if (outside) edge += ((this.R(off, carrier, 'spd') - 75) / S.edgeScale) * 0.3 - 0.05;
    if (focus === 'stopRun') edge -= 0.55;
    if (focus === 'doubleWR1') edge += 0.2;
    if (this.isFeatured(off, carrier)) edge -= this.keyPenalty(carrier) * F.keyRunScale;
    if (def.plan.blitzRate > 0.35) edge += 0.08;
    if (this.toGo <= 2 && this.down >= 3) edge += 0.25; // short-yardage push
    if (dist <= 10)
      edge -= 0.62; // compressed field
    else if (dist <= 20) edge -= 0.2;
    edge += this.mods[this.poss].runEdge;
    if (this.snapOff && this.snapDef) edge += callEdge(this.usedOff, this.snapDef) * C.runScale;
    const taken = this.focusCarry(carrier, outside, edge);
    if (taken !== undefined) return taken;
    const stuff = this.rng.chance(sigmoid(S.runStuffBase - S.runStuffK * edge));
    let y: number;
    if (stuff) y = -this.rng.int(0, 3);
    else {
      y = Math.max(1, Math.round(this.rng.normal(S.runMean + S.runEdgeK * edge, S.runSd)));
      if (this.rng.chance(S.runBreakBase + (S.runBreakSpdK * (this.R(off, carrier, 'spd') - 75)) / 10)) y += Math.round(this.rng.expo(S.runBreakMean));
    }
    if (dist <= 3 && !stuff) y = Math.max(y, this.rng.chance(0.36 + edge * 0.1 - 0.08 * (dist - 1)) ? dist : y);
    return this.runFinish(carrier, y, outside, 1, null, null);
  }

  /**
   * Book a carry: stats, touchdown, tackle, fumble. `fumMult` scales fumble risk, `tackler` is who met him
   * (else one is picked), and `stops` overrides the out-of-bounds roll (player moments).
   */
  protected runFinish(carrier: SimPlayer, yards: number, outside: boolean, fumMult: number, tackler: SimPlayer | null, stops: boolean | null): PlayResult {
    const off = this.off;
    const def = this.def;
    const oi = this.poss;
    const di = this.defIdx;
    const tb = this.tb();
    const undo: (() => void)[] = [];
    const dist = 100 - this.ballOn;
    const wasThird = this.down === 3;
    const wasFourth = this.down === 4;
    let y = Math.min(yards, dist);
    y = Math.max(y, -this.ballOn);
    const l = this.line(carrier, oi);
    l.ra++;
    l.ry += y;
    tb.rushAtt++;
    tb.rushYds += y;
    tb.yards += y;
    undo.push(() => {
      l.ra--;
      l.ry -= y;
      tb.rushAtt--;
      tb.rushYds -= y;
      tb.yards -= y;
    });
    const dirTxt = outside ? this.rng.pick(['left end', 'right end', 'off tackle']) : this.rng.pick(['up the middle', 'left guard', 'right guard']);
    if (y >= dist) {
      l.rtd++;
      if (wasThird) {
        tb.thirdAtt++;
        tb.thirdConv++;
      }
      if (wasFourth) tb.fourthConv++;
      if (this.drive?.rz) tb.rzTd++;
      if (this.drive) this.drive.yards += y;
      if (this.talk) this.say(this.prefix() + `${carrier.name} runs ${dirTxt} for ${y} yard${y === 1 ? '' : 's'} — TOUCHDOWN!`);
      this.injuryCheck([carrier], [oi]);
      this.scoreTd(oi, `${carrier.name} ${y}-yd run`);
      return { kind: 'td', yards: y, stops: true, undo };
    }
    const tk = tackler ?? this.pickTackler(def, y);
    const tl = this.line(tk, di);
    tl.tkl++;
    undo.push(() => tl.tkl--);
    if (this.rng.chance(S.fumbleRate * this.fumbleMult(off, carrier) * fumMult)) {
      tl.ff++;
      if (this.rng.chance(S.fumbleLostShare)) {
        l.fum++;
        tb.turnovers++;
        tb.fumLost++;
        if (this.talk) this.say(this.prefix() + `${carrier.name} runs ${dirTxt} for ${y} — FUMBLES! ${tk.name} forces it, ${def.abbrev} recovers.`);
        this.injuryCheck([carrier, tk], [oi, di]);
        if (wasThird) tb.thirdAtt++;
        this.changePossession(100 - (this.ballOn + y), 'Fumble');
        return { kind: 'turnover', yards: y, stops: true, undo };
      }
    }
    if (this.talk) this.say(this.prefix() + `${carrier.name} runs ${dirTxt} for ${y === 0 ? 'no gain' : `${y} yard${Math.abs(y) === 1 ? '' : 's'}`}${y < 0 ? ' (loss)' : ''}.`);
    this.injuryCheck([carrier, tk], [oi, di]);
    if (stops !== null) return { kind: 'run', yards: y, stops, undo };
    const oob = this.rng.chance(outside ? 0.2 : 0.06);
    return { kind: 'run', yards: y, stops: oob && this.lateWindow(), undo };
  }

  // ---------- kicking ----------
  protected fieldGoal() {
    const off = this.off;
    const oi = this.poss;
    const k = this.first(off, 'K');
    const fgDist = 100 - this.ballOn + 17;
    const tb = this.tb();
    tb.fga++;
    const kl = this.line(k, oi);
    kl.fga++;
    if (this.drive) this.drive.plays++;
    if (this.down === 4 && this.drive) void 0;
    const good = this.rng.chance(this.fgProb(fgDist));
    this.consume(5);
    if (good) {
      tb.fgm++;
      kl.fgm++;
      if (this.talk) this.say(this.prefix() + `${k.name} ${fgDist}-yard field goal is GOOD.`);
      this.addScore(oi, 3, `${k.name} ${fgDist}-yd FG`);
      this.endDrive('Field goal');
      if (this.checkOtOver()) return;
      if (this.q >= 5 && this.otPoss[0] && this.otPoss[1]) {
        this.finish();
        return;
      }
      this.kicker = oi;
      this.phase = 'kickoff';
      this.clockRunning = false;
      if (this.clock <= 0) this.endPeriod();
      return;
    }
    if (this.talk) this.say(this.prefix() + `${k.name} ${fgDist}-yard field goal is NO GOOD.`);
    const newBall = Math.max(20, 100 - (this.ballOn - 7));
    this.changePossession(newBall, 'Missed FG');
    if (this.clock <= 0 && this.phase !== 'over') this.endPeriod();
  }

  protected punt() {
    const off = this.off;
    const oi = this.poss;
    const p = this.first(off, 'P');
    const tb = this.tb();
    tb.punts++;
    const pl = this.line(p, oi);
    const dist = 100 - this.ballOn;
    if (this.drive) this.drive.plays++;
    let gross = Math.round(this.rng.normal(S.puntGross + (this.R(off, p, 'kpw') - 70) / 5, 5));
    if (this.weather === 'wind') gross -= 4;
    if (dist < 50 && this.rng.chance(0.75)) gross = Math.min(gross, dist - this.rng.int(3, 16));
    pl.pun++;
    pl.puny += Math.min(gross, dist);
    this.consume(8);
    let recvBall: number;
    let txt: string;
    if (gross >= dist) {
      recvBall = 20;
      txt = `${p.name} punts ${dist} yards into the end zone. Touchback.`;
    } else {
      const landing = this.ballOn + gross;
      const fair = this.rng.chance(landing >= 88 ? 0.75 : S.puntFairCatch);
      let ret = fair ? 0 : Math.max(0, Math.round(this.rng.normal(S.puntReturnMean, 6)));
      if (!fair && this.rng.chance(0.012)) ret = 100;
      recvBall = 100 - landing + ret;
      if (recvBall >= 100) {
        if (this.talk) this.say(this.prefix() + `${p.name} punts ${gross} yards — RETURNED FOR A TOUCHDOWN!`);
        this.endDrive('Punt');
        const di = this.defIdx;
        this.poss = di;
        if (this.q >= 5) this.otPoss[di] = true;
        this.scoreTd(di, 'Punt return TD');
        return;
      }
      txt = `${p.name} punts ${gross} yards, ${fair ? 'fair catch' : `returned ${ret} yards`} at the ${this.spot(recvBall, this.defIdx)}.`;
    }
    if (this.talk) this.say(this.prefix() + txt);
    this.changePossession(recvBall, 'Punt');
    if (this.clock <= 0 && this.phase !== 'over') this.endPeriod();
  }
}
