// Baseball's game engine (PLAN §16.6 R7): one plate appearance per step. Each PA resolves in order (hit by pitch,
// walk, strikeout, home run on contact, hit on a ball in play, then what kind), every step a league rate moved in
// logit space by the batter's ratings, the pitcher's (tiring with his pitch count), handedness, the defense, the
// catcher's framing, the staffs and the wind. Runners move on a simple advancement table with speed. Managers steal,
// go to the bullpen by pitch count and leverage, and save their closer for the ninth. A watched game pauses for the
// user's calls (bullpen, steal) when `interactive`.
import { BB } from '../balance';
import { clamp, Rng, sigmoid } from '../../../engine/core/rng';
import type { LiveMatch, MatchResult } from '../../../engine/sport';
import type { LiveGame } from '../../../engine/types';
import type { GameId, PlayerId } from '../../../engine/ids';
import type { BoxScore, DecisionKind, DecisionRecord, StatLine, TeamBox, Weather } from '../types';
import type { BaseballPos } from '../keys';
import type { SimBatter, SimPitcher, SimSide } from './build';

const S = BB.sim;
const SNAPSHOT_VERSION = 1;
const logit = (p: number) => Math.log(p / (1 - p));
// Ratings in tens of points from the league's typical batter, pitcher and fielder (each moves its PA logit from there).
const zb = (x: number) => (x - S.center.bat) / 10;
const zp = (x: number) => (x - S.center.pitch) / 10;
const zf = (x: number) => (x - S.center.field) / 10;

export interface DecisionOption {
  id: string;
  label: string;
  detail?: string;
}

export interface Decision {
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  recommended: string;
}

export interface InjuryEvent {
  pid: PlayerId;
  side: 0 | 1;
  weeks: number;
  desc: string;
}

export interface BaseballInput {
  home: SimSide;
  away: SimSide;
  rng: Rng;
  weather: Weather;
  recordLog?: boolean;
  interactive?: boolean;
}

export function emptyLine(): StatLine {
  return {
    gp: 0,
    pa: 0,
    ab: 0,
    r: 0,
    h: 0,
    d2: 0,
    d3: 0,
    hr: 0,
    rbi: 0,
    bb: 0,
    so: 0,
    hbp: 0,
    sb: 0,
    cs: 0,
    gs: 0,
    w: 0,
    l: 0,
    sv: 0,
    hld: 0,
    outs: 0,
    ha: 0,
    ra: 0,
    er: 0,
    bba: 0,
    ka: 0,
    hra: 0,
    bf: 0,
    pit: 0,
    e: 0,
  };
}

const emptyTeamBox = (): TeamBox => ({ r: 0, h: 0, e: 0, lob: 0, hr: 0, bb: 0, so: 0, sb: 0, pit: 0 });

const INJURIES = ['hamstring strain', 'oblique strain', 'sprained ankle', 'wrist soreness', 'back tightness', 'shoulder inflammation', 'elbow soreness', 'hand contusion'];
const ARM = ['elbow inflammation', 'shoulder fatigue', 'forearm strain', 'torn UCL'];

const NONE = -1; // an empty base

export class BaseballSim implements LiveMatch {
  sides: [SimSide, SimSide]; // home, away (core's order)
  rng: Rng;
  weather: Weather;
  recordLog: boolean;
  interactive: boolean;
  inning = 1;
  half: 0 | 1 = 0; // top: the away side bats
  outs = 0;
  bases: [number, number, number] = [NONE, NONE, NONE];
  score: [number, number] = [0, 0];
  innings: [number[], number[]] = [[], []];
  next: [number, number] = [0, 0]; // each side's spot in its order
  staffs: [SimPitcher[], SimPitcher[]]; // each side's pitchers, in order of appearance (the last is pitching)
  pitches: Record<number, number> = {};
  allowed: Record<number, number> = {}; // runs allowed by pitcher
  enteredLead: Record<number, number> = {}; // his side's lead when he came in
  unearned: number[] = []; // runners aboard on an error
  winP: number = NONE; // pitchers of record
  loseP: number = NONE;
  halfStarted = false;
  over = false;
  log: string[] = [];
  lastPlay = '';
  box: BoxScore;
  injuries: InjuryEvent[] = [];
  decisions: DecisionRecord[] = [];
  pending: Decision | null = null;
  private forced: string | null = null; // the user's answer, applied when the step resumes

  constructor(input: BaseballInput) {
    this.sides = [input.home, input.away];
    this.rng = input.rng;
    this.weather = input.weather;
    this.recordLog = !!input.recordLog;
    this.interactive = !!input.interactive;
    this.staffs = [[input.home.starter], [input.away.starter]];
    this.box = {
      teams: [emptyTeamBox(), emptyTeamBox()],
      innings: [[], []],
      players: {},
      order: [input.home.lineup.map((b) => b.id), input.away.lineup.map((b) => b.id)],
      pitchers: [[input.home.starter.id], [input.away.starter.id]],
      decisions: { w: null, l: null, sv: null },
      scoring: [],
      injuries: [],
    };
    for (const side of [0, 1] as const) {
      for (const b of this.sides[side].lineup) this.line(b.id, side, b.name, b.pos).gp = 1;
      const sp = this.sides[side].starter;
      const l = this.line(sp.id, side, sp.name, 'SP');
      l.gp = 1;
      l.gs = 1;
      this.enteredLead[sp.id] = 0;
    }
  }

  // ---------- helpers ----------
  private get bi(): 0 | 1 {
    return this.half === 0 ? 1 : 0;
  }
  private get fi(): 0 | 1 {
    return this.half === 0 ? 0 : 1;
  }
  private pitcher(side: 0 | 1): SimPitcher {
    return this.staffs[side].at(-1)!;
  }
  private line(id: number, side: 0 | 1, name = '', pos: BaseballPos = 'DH'): StatLine & { side: 0 | 1; name: string; pos: BaseballPos } {
    return (this.box.players[id] ??= { ...emptyLine(), side, name, pos });
  }
  private batterById(side: 0 | 1, id: number): SimBatter | undefined {
    return this.sides[side].lineup.find((b) => b.id === id);
  }
  private say(text: string) {
    this.lastPlay = text;
    if (this.recordLog) this.log.push(text);
  }
  private get where(): string {
    return `${this.half === 0 ? 'T' : 'B'}${this.inning}`;
  }

  clockLabel(): string {
    return this.over ? 'Final' : `${this.half === 0 ? 'Top' : 'Bot'} ${this.inning}, ${this.outs} out`;
  }

  isOver(): boolean {
    return this.over;
  }

  /** The matchup now, for the live view: who's up, who's pitching and his pitch count. */
  situation(): { batting: 0 | 1; batter: { id: PlayerId; name: string }; pitcher: { id: PlayerId; name: string }; pitches: number } {
    const b = this.bi;
    const order = this.sides[b].lineup;
    const p = this.pitcher(this.fi);
    return { batting: b, batter: order[this.next[b] % order.length]!, pitcher: p, pitches: this.pitches[p.id] ?? 0 };
  }

  userSide(): 0 | 1 {
    return this.sides[0].isUser ? 0 : 1;
  }

  result(): MatchResult {
    return { score: this.score, ot: this.inning > 9, box: this.box, log: this.log, decisions: this.decisions, injuries: this.injuries };
  }

  simToEnd(): void {
    for (let guard = 0; !this.over && guard < 2000; guard++) {
      if (this.pending) this.decide(this.pending.recommended, false);
      this.step();
    }
  }

  snapshot(gameId: GameId): LiveGame {
    const { rng, ...fields } = this as unknown as Record<string, unknown> & { rng: Rng };
    return { gameId, v: SNAPSHOT_VERSION, rng: { seed: rng.seed, state: rng.state() }, fields: structuredClone(fields) };
  }

  restore(snap: LiveGame): boolean {
    if (snap.v !== SNAPSHOT_VERSION) return false;
    Object.assign(this, structuredClone(snap.fields));
    this.rng = Rng.fromState(snap.rng.seed, snap.rng.state);
    return true;
  }

  /** The user's answer to the pending call; `record` false when the staff decides for him (sim to end). */
  decide(choice: string, record = true): void {
    const d = this.pending;
    if (!d) return;
    if (record)
      this.decisions.push({
        kind: d.kind,
        when: `${this.where}, ${this.outs} out`,
        situation: d.prompt,
        choice: d.options.find((o) => o.id === choice)?.label ?? choice,
        staff: d.options.find((o) => o.id === d.recommended)?.label ?? d.recommended,
        followedStaff: choice === d.recommended,
      });
    this.forced = choice;
    this.pending = null;
  }

  // ---------- the game ----------
  /** One plate appearance (or the pause before it). False once the game is over. */
  step(): boolean {
    if (this.over) return false;
    if (this.pending) return true;
    if (!this.halfStarted) {
      if (!this.startHalf()) return true; // paused for the user's bullpen call
    }
    if (!this.maybeSteal()) return true; // paused for the user's steal call
    const runs = this.score[0] + this.score[1];
    if (this.outs < 3) this.plateAppearance();
    if (this.score[0] + this.score[1] > runs) this.box.scoring.push(`${this.lastPlay.replace(/!$/, '')}: ${this.scoreText()}`);
    // Walk-off: the home side takes the lead in the ninth or later.
    if (this.half === 1 && this.inning >= 9 && this.score[0] > this.score[1]) this.finish(true);
    else if (this.outs >= 3) this.endHalf();
    return !this.over;
  }

  /** A new half-inning: the fielding manager's pitching decision, and the runner on second in extra innings. */
  private startHalf(): boolean {
    const f = this.fi;
    const call = this.pitchingCall(f);
    if (call) {
      const side = this.sides[f];
      if (this.interactive && side.isUser && this.pitcher(f).starter && this.forced === null) {
        this.pending = {
          kind: 'bullpen',
          prompt: `${this.where}: ${this.pitcher(f).name} is at ${this.pitches[this.pitcher(f).id] ?? 0} pitches. ${this.scoreText()}`,
          options: [
            { id: 'stay', label: 'Leave him in', detail: 'He knows the lineup by now; every pitch past 90 costs a little.' },
            { id: 'pull', label: 'Go to the bullpen', detail: `${call.name} warms up.` },
          ],
          recommended: 'pull',
        };
        return false;
      }
      const choice = this.forced ?? 'pull';
      this.forced = null;
      if (choice === 'pull') this.bringIn(f, call);
    } else this.forced = null;
    this.halfStarted = true;
    if (this.inning > 9 && S.ghostRunner) {
      const order = this.sides[this.bi].lineup;
      const prev = order[(this.next[this.bi] + order.length - 1) % order.length]!;
      this.bases[1] = prev.id;
      this.unearned.push(prev.id); // the automatic runner's run isn't charged as earned
    }
    return true;
  }

  /** The reliever the fielding manager wants now, or null to stay with his pitcher. */
  private pitchingCall(f: 0 | 1): SimPitcher | null {
    const cur = this.pitcher(f);
    const side = this.sides[f];
    const pc = this.pitches[cur.id] ?? 0;
    const lead = this.score[f] - this.score[f === 0 ? 1 : 0];
    const late = this.inning >= 9 && lead > 0 && lead <= S.closerLead;
    const closer = side.pen[0];
    const closerFree = !!closer && closer.rested && !this.staffs[f].includes(closer);
    if (cur.starter) {
      const tilt = side.plan.bullpen === 'quick' ? -S.hookTilt : side.plan.bullpen === 'long' ? S.hookTilt : 0;
      const hook = side.plan.hook + S.hookSta * (cur.sta - S.center.pitch) + tilt;
      const shelled = (this.allowed[cur.id] ?? 0) >= S.hookEarly && this.inning >= S.hookEarlyInning;
      if (pc < hook && !shelled && !(late && closerFree)) return null;
    } else if (pc < S.relieverPitches * S.relieverHook && !(late && closerFree && cur !== closer)) return null;
    return this.reliever(f);
  }

  private reliever(f: 0 | 1): SimPitcher | null {
    const side = this.sides[f];
    const used = new Set(this.staffs[f].map((p) => p.id));
    const fresh = side.pen.filter((p) => !used.has(p.id));
    if (!fresh.length) return null;
    const rested = fresh.filter((p) => p.rested);
    const pool = rested.length ? rested : fresh;
    const lead = this.score[f] - this.score[f === 0 ? 1 : 0];
    const [closer, setup1, setup2] = side.pen;
    if (this.inning >= 9 && lead > 0 && lead <= S.closerLead && closer && pool.includes(closer)) return closer;
    if (this.inning >= 8 && Math.abs(lead) <= S.closerLead) {
      const s = [setup1, setup2].find((p) => p && pool.includes(p));
      if (s) return s;
    }
    const middle = pool.filter((p) => p !== closer && p !== setup1);
    return middle.length ? middle[this.rng.int(0, middle.length - 1)]! : pool[0]!;
  }

  private bringIn(f: 0 | 1, p: SimPitcher) {
    const out = this.pitcher(f);
    this.staffs[f].push(p);
    this.box.pitchers[f].push(p.id);
    this.line(p.id, f, p.name, 'RP').gp = 1;
    this.enteredLead[p.id] = this.score[f] - this.score[f === 0 ? 1 : 0];
    this.say(`   ${this.sides[f].abbrev} pitching change: ${p.name} replaces ${out.name}.`);
  }

  /** Before the pitch: a runner alone on first may go. False while waiting on the user's call. */
  private maybeSteal(): boolean {
    if (this.outs >= 2 || this.bases[0] === NONE || this.bases[1] !== NONE) return true;
    const b = this.bi;
    const runner = this.batterById(b, this.bases[0]);
    if (!runner) return true;
    const side = this.sides[b];
    const tries = (S.steal.attempt + S.steal.attemptSpd * zb(runner.spd)) * side.plan.steal * S.stealAggression;
    if (tries <= 0) return true;
    const fld = this.sides[this.fi];
    const p = this.pitcher(this.fi);
    const success = clamp(S.steal.success + S.steal.spd * zb(runner.spd) - S.steal.arm * zf(fld.catcherArm) - S.steal.hold * zp(p.hld), S.stealSafe[0], S.stealSafe[1]);
    let go: boolean;
    if (this.forced !== null) {
      go = this.forced === 'send';
      this.forced = null;
    } else {
      const wants = this.rng.chance(clamp(tries, 0, S.stealMaxTry));
      if (!wants) return true;
      if (this.interactive && side.isUser) {
        this.pending = {
          kind: 'steal',
          prompt: `${this.where}, ${this.outs} out: ${runner.name} on first. ${Math.round(success * 100)}% to make it.`,
          options: [
            { id: 'send', label: 'Send him', detail: `${Math.round(success * 100)}% safe` },
            { id: 'hold', label: 'Hold him' },
          ],
          recommended: success >= S.stealBreakEven ? 'send' : 'hold',
        };
        return false;
      }
      go = true;
    }
    if (!go) return true;
    const rl = this.line(runner.id, b);
    if (this.rng.chance(success)) {
      rl.sb++;
      this.box.teams[b].sb++;
      this.bases = [NONE, runner.id, this.bases[2]];
      this.say(`${this.where} · ${runner.name} steals second.`);
    } else {
      rl.cs++;
      this.bases[0] = NONE;
      this.out(1);
      this.say(`${this.where} · ${runner.name} caught stealing.`);
    }
    return true;
  }

  private plateAppearance() {
    const b = this.bi;
    const f = this.fi;
    const bat = this.sides[b];
    const fld = this.sides[f];
    const order = bat.lineup;
    const batter = order[this.next[b] % order.length]!;
    this.next[b] = (this.next[b] + 1) % order.length;
    const p = this.pitcher(f);
    const pc = this.pitches[p.id] ?? 0;
    const tired = Math.max(0, pc - S.tiredFrom) * S.tiredPerPitch + (p.rested ? 0 : S.tiredUnrested);
    const platoon = batter.bats === 'S' || batter.bats !== p.throws ? S.platoon : 0;
    const edge = bat.bat - fld.pitch + (b === 0 ? S.homeEdge : 0) + tired;
    const wind = this.weather === 'windOut' ? S.hr.wind : this.weather === 'windIn' ? -S.hr.wind : 0;
    const bl = this.line(batter.id, b);
    const pl = this.line(p.id, f);
    bl.pa++;
    pl.bf++;
    const r = this.rng;
    let pitches = S.pitchesPerPa + r.normal(0, S.pitchSd);
    if (r.chance(S.hbp)) {
      bl.hbp++;
      this.walk(batter, 'is hit by a pitch');
      return this.pitched(p, pitches);
    }
    if (r.chance(sigmoid(logit(S.walk) + S.k.eye * zb(batter.eye) - S.k.ctl * zp(p.ctl) - S.k.frame * zf(fld.frame) + edge))) {
      bl.bb++;
      pl.bba++;
      this.box.teams[b].bb++;
      this.walk(batter, 'walks');
      return this.pitched(p, pitches + S.pitchesExtra.walk);
    }
    bl.ab++;
    const kLogit =
      logit(S.strikeout) -
      S.so.avk * zb(batter.avk) -
      S.so.con * zb(batter.con) +
      S.so.stf * zp(p.stf) +
      S.so.vel * zp(p.vel) +
      S.so.frame * zf(fld.frame) -
      edge -
      platoon * S.platoonK;
    if (r.chance(sigmoid(kLogit))) {
      bl.so++;
      pl.ka++;
      this.box.teams[b].so++;
      this.say(`${this.where} · ${batter.name} strikes out.`);
      this.out(1);
      return this.pitched(p, pitches + S.pitchesExtra.strikeout);
    }
    pitches += S.pitchesExtra.contact;
    if (r.chance(sigmoid(logit(S.homer) + S.hr.pow * zb(batter.pow) - S.hr.mov * zp(p.mov) - S.hr.stf * zp(p.stf) + wind + edge + platoon))) {
      bl.h++;
      bl.hr++;
      pl.ha++;
      pl.hra++;
      this.box.teams[b].h++;
      this.box.teams[b].hr++;
      const runs = this.bases.filter((x) => x !== NONE).length + 1;
      this.say(`${this.where} · ${batter.name} homers${runs > 1 ? `, ${runs} runs score` : ''}!`);
      for (const id of this.bases) if (id !== NONE) this.score1(id, batter.id);
      this.bases = [NONE, NONE, NONE];
      this.score1(batter.id, batter.id);
      return this.pitched(p, pitches);
    }
    // A ball in play.
    const hitP = sigmoid(
      logit(S.babip) + S.bip.con * zb(batter.con) - S.bip.mov * zp(p.mov) - S.bip.stf * zp(p.stf) - S.bip.def * zf(fld.defense) + S.bip.spd * zb(batter.spd) + edge + platoon,
    );
    if (r.chance(hitP)) {
      bl.h++;
      pl.ha++;
      this.box.teams[b].h++;
      const dbl = S.double * Math.exp(S.xbh.pow * zb(batter.pow));
      const tpl = S.triple * Math.exp(S.xbh.spd * zb(batter.spd));
      const u = r.next();
      if (u < tpl) {
        bl.d3++;
        this.say(`${this.where} · ${batter.name} triples.`);
        for (const id of this.bases) if (id !== NONE) this.score1(id, batter.id);
        this.bases = [NONE, NONE, batter.id];
      } else if (u < tpl + dbl) {
        bl.d2++;
        this.say(`${this.where} · ${batter.name} doubles.`);
        const [first, second, third] = this.bases;
        if (third !== NONE) this.score1(third, batter.id);
        if (second !== NONE) this.score1(second, batter.id);
        let onThird = NONE;
        if (first !== NONE) {
          const runner = this.batterById(b, first);
          if (r.chance(S.extraBase.firstHomeOnDouble + S.extraBase.spd * zb(runner?.spd ?? S.center.bat))) this.score1(first, batter.id);
          else onThird = first;
        }
        this.bases = [NONE, batter.id, onThird];
      } else {
        this.say(`${this.where} · ${batter.name} singles.`);
        const [first, second, third] = this.bases;
        if (third !== NONE) this.score1(third, batter.id);
        let onThird = NONE;
        let onSecond = NONE;
        if (second !== NONE) {
          const runner = this.batterById(b, second);
          if (r.chance(S.extraBase.secondHome + S.extraBase.spd * zb(runner?.spd ?? S.center.bat))) this.score1(second, batter.id);
          else onThird = second;
        }
        if (first !== NONE) {
          const runner = this.batterById(b, first);
          if (onThird === NONE && r.chance(S.extraBase.firstToThird + S.extraBase.spd * zb(runner?.spd ?? S.center.bat))) onThird = first;
          else onSecond = first;
        }
        this.bases = [batter.id, onSecond, onThird];
      }
      return this.pitched(p, pitches);
    }
    // An error, or an out.
    if (r.chance(S.error * Math.exp(-S.errorFld * zf(fld.defense)))) {
      this.box.teams[f].e++;
      this.creditError(f);
      this.say(`${this.where} · ${batter.name} reaches on an error.`);
      this.unearned.push(batter.id);
      const [first, second, third] = this.bases;
      if (third !== NONE) this.score1(third, NONE);
      this.bases = [batter.id, first, second];
      return this.pitched(p, pitches);
    }
    const ground = r.chance(clamp(S.groundShare + S.groundMov * zp(p.mov), S.groundRange[0], S.groundRange[1]));
    if (ground) {
      if (this.bases[0] !== NONE && this.outs < 2 && r.chance(S.dp)) {
        this.say(`${this.where} · ${batter.name} grounds into a double play.`);
        const [, second, third] = this.bases;
        this.bases = [NONE, NONE, NONE];
        this.out(2);
        if (this.outs < 3) {
          // The inning goes on: a runner on third scores (no RBI on a double play), one on second moves up.
          if (third !== NONE) this.score1(third, NONE);
          this.bases[2] = second;
        }
        return this.pitched(p, pitches);
      }
      this.say(`${this.where} · ${batter.name} grounds out.`);
      const [first, second, third] = this.bases;
      this.out(1);
      if (this.outs < 3) {
        // Runners behind a forced runner move up; a runner on third scores when forced, else by chance.
        const loaded = first !== NONE && second !== NONE && third !== NONE;
        if (third !== NONE && (loaded || r.chance(S.groundScore))) {
          this.score1(third, batter.id);
          this.bases = [NONE, first, second];
        } else if (third !== NONE)
          this.bases = [NONE, first !== NONE ? first : second, third]; // never both: that's loaded
        else this.bases = [NONE, first, second];
      }
      return this.pitched(p, pitches);
    }
    this.say(`${this.where} · ${batter.name} flies out.`);
    const third = this.bases[2];
    const second = this.bases[1];
    this.out(1);
    if (this.outs < 3) {
      if (third !== NONE && r.chance(S.sacFly)) {
        bl.ab--; // a sacrifice fly isn't an at-bat
        this.bases[2] = NONE;
        this.score1(third, batter.id);
      }
      if (second !== NONE && this.bases[2] === NONE && r.chance(S.tagUp)) this.bases = [this.bases[0], NONE, second];
    }
    this.pitched(p, pitches);
  }

  private walk(batter: SimBatter, what: string) {
    this.say(`${this.where} · ${batter.name} ${what}.`);
    const [first, second, third] = this.bases;
    if (first !== NONE && second !== NONE && third !== NONE) this.score1(third, batter.id);
    if (first === NONE) this.bases[0] = batter.id;
    else if (second === NONE) this.bases = [batter.id, first, third];
    else this.bases = [batter.id, first, second];
  }

  private pitched(p: SimPitcher, n: number) {
    const k = Math.max(1, Math.round(n));
    this.pitches[p.id] = (this.pitches[p.id] ?? 0) + k;
    this.line(p.id, this.fi).pit += k;
    this.box.teams[this.fi].pit += k;
    // A tiring starter or a reliever past his outing can come out mid-inning.
    if (this.outs < 3 && !(this.interactive && this.sides[this.fi].isUser)) {
      const pc = this.pitches[p.id]!;
      const side = this.sides[this.fi];
      const limit = p.starter ? side.plan.hook + S.hookSta * (p.sta - S.center.pitch) + 15 : S.relieverPitches * 1.6;
      if (pc >= limit) {
        const rp = this.reliever(this.fi);
        if (rp) this.bringIn(this.fi, rp);
      }
    }
  }

  private out(n: number) {
    const p = this.pitcher(this.fi);
    const k = Math.min(n, 3 - this.outs);
    this.outs += k;
    this.line(p.id, this.fi).outs += k;
  }

  /** A run scores; `rbiBy` gets the RBI (none on an error or double play). */
  private score1(runner: number, rbiBy: number) {
    const b = this.bi;
    const f = this.fi;
    this.score[b]++;
    this.box.teams[b].r++;
    this.line(runner, b).r++;
    if (rbiBy !== NONE) this.line(rbiBy, b).rbi++;
    const p = this.pitcher(f);
    const pl = this.line(p.id, f);
    pl.ra++;
    this.allowed[p.id] = (this.allowed[p.id] ?? 0) + 1;
    const ui = this.unearned.indexOf(runner);
    if (ui >= 0) this.unearned.splice(ui, 1);
    else pl.er++;
    const lead = this.score[b] - this.score[f];
    if (lead === 1) {
      // The lead changed hands: these are the pitchers of record until it changes again.
      this.winP = this.pitcher(b).id;
      this.loseP = p.id;
    }
  }

  private creditError(f: 0 | 1) {
    const fielders = this.sides[f].lineup.filter((x) => x.pos !== 'DH');
    const w = fielders.map((x) => (x.pos === 'SS' ? 3 : x.pos === '3B' || x.pos === '2B' ? 2.4 : x.pos === '1B' || x.pos === 'C' ? 1 : 1.4));
    const who = this.rng.weighted(fielders, w);
    this.line(who.id, f).e++;
  }

  private endHalf() {
    const b = this.bi;
    this.box.teams[b].lob += this.bases.filter((x) => x !== NONE).length;
    const runs = this.box.teams[b].r - this.innings[b].reduce((s, x) => s + x, 0);
    this.innings[b].push(runs);
    this.bases = [NONE, NONE, NONE];
    this.unearned = [];
    this.outs = 0;
    this.halfStarted = false;
    if (this.half === 0) {
      // Top of the ninth or later with the home side ahead: no need for the bottom.
      if (this.inning >= 9 && this.score[0] > this.score[1]) return this.finish(false);
      this.half = 1;
      return;
    }
    if (this.inning >= 9 && this.score[0] !== this.score[1]) return this.finish(false);
    this.half = 0;
    this.inning++;
  }

  private finish(walkOff: boolean) {
    this.over = true;
    if (walkOff) this.innings[0].push(this.box.teams[0].r - this.innings[0].reduce((s, x) => s + x, 0));
    this.box.innings = this.innings;
    const won: 0 | 1 = this.score[0] > this.score[1] ? 0 : 1;
    const lost: 0 | 1 = won === 0 ? 1 : 0;
    // The win: the winning side's pitcher of record, unless he's a starter who didn't go five; then its first reliever.
    let w = this.winP;
    const starter = this.staffs[won][0]!;
    if (w === starter.id && (this.line(w, won).outs < 15 || this.staffs[won].length === 0)) w = this.staffs[won][1]?.id ?? w;
    if (w === NONE || !this.staffs[won].some((p) => p.id === w)) w = this.staffs[won][0]!.id;
    const l = this.staffs[lost].some((p) => p.id === this.loseP) ? this.loseP : this.staffs[lost].at(-1)!.id;
    this.line(w, won).w++;
    this.line(l, lost).l++;
    const last = this.staffs[won].at(-1)!;
    let sv: number | null = null;
    if (last.id !== w && (this.enteredLead[last.id] ?? 0) > 0 && (this.enteredLead[last.id] ?? 0) <= S.closerLead) {
      sv = last.id;
      this.line(sv, won).sv++;
    }
    this.box.decisions = { w: w as PlayerId, l: l as PlayerId, sv: sv as PlayerId | null };
    this.injuryCheck();
    this.say(`FINAL: ${this.scoreText()}${this.inning > 9 ? ` (${this.inning})` : ''}`);
  }

  private injuryCheck() {
    const I = S.injury;
    for (const side of [0, 1] as const) {
      if (!this.rng.chance(I.perGame)) continue;
      const hitters = this.sides[side].lineup;
      const arms = this.staffs[side];
      const pickArm = this.rng.chance((I.pitcher * arms.length) / (I.pitcher * arms.length + hitters.length));
      const who = pickArm ? this.rng.pick(arms) : this.rng.pick(hitters);
      const weeks = this.rng.pick(I.weeks);
      if (weeks <= 0) continue;
      const desc = pickArm ? this.rng.pick(ARM) : this.rng.pick(INJURIES);
      this.injuries.push({ pid: who.id, side, weeks, desc });
      this.box.injuries.push(`${who.name} (${this.sides[side].abbrev}): ${desc}, ${weeks >= 20 ? 'out for the season' : `about ${weeks} wk`}.`);
    }
  }

  scoreText(): string {
    return `${this.sides[1].abbrev} ${this.score[1]}, ${this.sides[0].abbrev} ${this.score[0]}`;
  }
}
