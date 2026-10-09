// Football's match engine, layer 1 of 4 (PLAN §16.6 R5): game state and flow. The clock, drives, possession, kickoffs,
// scoring, penalties, injuries and win probability, around the play resolution in plays.ts. Every game runs on this;
// AI and headless games stop at PlaySim (plays.ts). The interactive layers (coach.ts: the user's decisions, calls
// and odds; moments.ts: a career player's moments) override the hooks below. A hook's default draws nothing from
// the RNG, so a headless game resolves exactly as it would with the layers above it switched off.
import { FB } from '../balance';
import { clamp, Rng, sigmoid } from '../../../engine/core/rng';
import { ATTRS, type FootballPos } from '../keys';
import type { Attr, LiveGame, Ratings, Traits } from '../../../engine/types';
import { isPassCall, type DefCall, type OffCall } from './calls';
import { expectedPoints, winProb, winProbKickoff, winProbTry } from './wp';
import type { SimCoaching } from './coaching';
import type { BoxScore, DriveSummary, GamePlan, StatLine, TeamBox, Weather } from '../types';
import type { LiveMatch, MatchResult } from '../../../engine/sport';
import { asPlayerId, type GameId, type PlayerId, type TeamId } from '../../../engine/ids';

const S = FB.sim;
const SNAPSHOT_VERSION = 1; // bump when the sim's field meanings change

export interface SimPlayer {
  id: PlayerId; // negative for a stand-in when a position is empty
  name: string;
  pos: FootballPos;
  r: Ratings;
  t: Traits;
}

export interface SimTeam {
  teamId: TeamId;
  abbrev: string;
  name: string;
  isUser: boolean;
  plan: GamePlan;
  g: Record<FootballPos, SimPlayer[]>;
  boost: number; // team-wide rating modifier (home, chemistry, halftime, events)
  coaching?: SimCoaching; // the coaching staff's edges and discipline (absent: a typical staff)
}

/** Per-side modifiers from halftime adjustments; each applies to that side's offense. */
export interface SideMods {
  passRate: number;
  passEdge: number;
  deepEdge: number;
  shortEdge: number;
  runEdge: number;
  pressure: number;
  vsBlitz: number;
  vsBlitzPressure: number;
}

const emptyMods = (): SideMods => ({ passRate: 0, passEdge: 0, deepEdge: 0, shortEdge: 0, runEdge: 0, pressure: 0, vsBlitz: 0, vsBlitzPressure: 0 });

export interface InjuryEvent {
  pid: PlayerId;
  side: 0 | 1;
  weeks: number;
  desc: string;
}

export type Concept = 'quick' | 'medium' | 'deep' | 'screen' | 'playAction';

export function emptyLine(): StatLine {
  return {
    gp: 0,
    pa: 0,
    pc: 0,
    py: 0,
    ptd: 0,
    pint: 0,
    sk: 0,
    ra: 0,
    ry: 0,
    rtd: 0,
    fum: 0,
    tg: 0,
    rec: 0,
    recy: 0,
    rectd: 0,
    tkl: 0,
    sacks: 0,
    dint: 0,
    pd: 0,
    ff: 0,
    fgm: 0,
    fga: 0,
    xpm: 0,
    xpa: 0,
    pun: 0,
    puny: 0,
  };
}

export function emptyTeamBox(): TeamBox {
  return {
    plays: 0,
    yards: 0,
    passYds: 0,
    rushYds: 0,
    firstDowns: 0,
    turnovers: 0,
    penalties: 0,
    penYds: 0,
    top: 0,
    thirdAtt: 0,
    thirdConv: 0,
    fourthAtt: 0,
    fourthConv: 0,
    sacked: 0,
    passAtt: 0,
    passCmp: 0,
    rushAtt: 0,
    ints: 0,
    fumLost: 0,
    rzAtt: 0,
    rzTd: 0,
    fga: 0,
    fgm: 0,
    punts: 0,
    xpa: 0,
    xpm: 0,
    twoAtt: 0,
    twoConv: 0,
  };
}

const INJURIES: [string, number, number][] = [
  // desc, min weeks, max weeks
  ['ankle sprain', 1, 3],
  ['hamstring strain', 1, 4],
  ['knee sprain', 2, 6],
  ['concussion', 1, 2],
  ['shoulder injury', 1, 5],
  ['high ankle sprain', 3, 7],
  ['broken hand', 3, 6],
  ['torn ACL', 17, 17],
  ['torn Achilles', 17, 17],
  ['groin strain', 1, 3],
  ['rib injury', 1, 3],
  ['back spasms', 0, 1],
  ['turf toe', 2, 6],
  ['MCL sprain', 3, 8],
  ['pectoral tear', 12, 17],
];

export interface GameInput {
  home: SimTeam;
  away: SimTeam;
  rng: Rng;
  weather: Weather;
  neutral?: boolean;
  playoff?: boolean;
  recordLog?: boolean;
  interactive?: boolean;
  playCalls?: boolean; // with interactive: user calls plays on key downs
}

export abstract class GameFlow implements LiveMatch {
  teams: [SimTeam, SimTeam];
  rng: Rng;
  q = 1;
  clock = 900;
  poss: 0 | 1 = 0;
  ballOn = 25;
  down = 1;
  toGo = 10;
  score: [number, number] = [0, 0];
  qScores: [number[], number[]] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  timeouts: [number, number] = [3, 3];
  phase: 'kickoff' | 'scrimmage' | 'pat' | 'over' = 'kickoff';
  kicker: 0 | 1 = 0;
  openingReceiver: 0 | 1;
  clockRunning = false;
  twoMinWarned = false;
  log: string[] = [];
  recordLog: boolean;
  box: BoxScore;
  weather: Weather;
  playoff: boolean;
  ot = false;
  /** Home team's expected full-game margin from team strength (the spread); 0 = even. Shifts win probabilities only. */
  linePrior = 0;
  otPoss: [boolean, boolean] = [false, false];
  halftimePending = false;
  injuries: InjuryEvent[] = [];
  lastPlay = '';
  mods: [SideMods, SideMods] = [emptyMods(), emptyMods()];
  protected drive: { team: 0 | 1; q: number; start: string; plays: number; yards: number; rz: boolean } | null = null;
  protected periodEndAfterPat = false;
  protected dummyId = -1;
  // Snap staging, so a pause for a decision resumes the same snap instead of re-running the pre-snap.
  protected presnapDone = false;
  protected fourthGo = false;
  protected patTwo: boolean | null = null;
  // Calls in effect for this snap (called plays only).
  protected snapOff: OffCall | null = null;
  protected snapDef: DefCall | null = null;
  protected oddsMode = false; // a throwaway copy estimating odds (coach.ts): no injuries

  constructor(input: GameInput) {
    this.teams = [input.home, input.away];
    this.rng = input.rng;
    this.weather = input.weather;
    this.playoff = !!input.playoff;
    this.recordLog = !!input.recordLog;
    if (!input.neutral) input.home.boost += S.homeBonus;
    // Coaching edges ride on the per-side modifiers (each applies to that side's offense).
    for (const side of [0, 1] as const) {
      const us = this.teams[side].coaching;
      const them = this.teams[side === 0 ? 1 : 0].coaching;
      const m = this.mods[side];
      m.passEdge += (us?.pass ?? 0) - (them?.passD ?? 0);
      m.runEdge += (us?.run ?? 0) - (them?.runD ?? 0);
      m.pressure += (them?.rush ?? 0) - (us?.protect ?? 0);
    }
    this.box = {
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
    for (const side of [0, 1] as const) {
      for (const pos in this.teams[side].g) {
        for (const p of this.teams[side].g[pos as FootballPos]) if (p.id >= 0) this.line(p, side);
      }
    }
    this.openingReceiver = this.rng.chance(0.5) ? 0 : 1;
    this.kicker = this.openingReceiver === 0 ? 1 : 0;
    // The layers above aren't built yet, so this reads the input: an interactive game talks from the toss.
    if (input.recordLog || input.interactive) this.say(`Coin toss: ${this.teams[this.openingReceiver].abbrev} will receive.`);
  }

  // ---------- helpers ----------
  get off(): SimTeam {
    return this.teams[this.poss];
  }

  get def(): SimTeam {
    return this.teams[this.poss === 0 ? 1 : 0];
  }

  protected get defIdx(): 0 | 1 {
    return this.poss === 0 ? 1 : 0;
  }

  /** Penalty-rate multiplier from the head coach's discipline. */
  protected disc(t: SimTeam): number {
    return t.coaching?.discipline ?? 1;
  }

  protected R(t: SimTeam, p: SimPlayer, a: Attr): number {
    return p.r[a] + t.boost;
  }

  protected first(t: SimTeam, pos: FootballPos, i = 0): SimPlayer {
    const arr = t.g[pos];
    return arr[Math.min(i, arr.length - 1)] ?? this.dummy(t, pos);
  }

  protected dummy(t: SimTeam, pos: FootballPos): SimPlayer {
    const r = {} as Ratings;
    for (const k of ATTRS) r[k] = 40;
    const d: SimPlayer = {
      id: asPlayerId(this.dummyId--),
      name: 'Replacement',
      pos,
      r,
      t: { workEthic: 50, injuryProne: 0, consistency: 50, clutch: 50, coachability: 50, character: 50, leadership: 50, ego: 50, loyalty: 50, toughness: 50, competitiveness: 50 },
    };
    t.g[pos].push(d);
    return d;
  }

  protected line(p: SimPlayer, side: 0 | 1): StatLine {
    if (p.id < 0) return emptyLine();
    let l = this.box.players[p.id];
    if (!l) {
      l = { ...emptyLine(), side, name: p.name, pos: p.pos };
      l.gp = 1;
      this.box.players[p.id] = l;
    }
    return l;
  }

  /** Play-by-play text is built only when something reads it: a recorded log (layers above add their readers). */
  protected get talk(): boolean {
    return this.recordLog;
  }

  protected say(text: string) {
    if (!text.startsWith('   ')) this.lastPlay = text; // indented lines are asides (injuries, call notes)
    if (this.recordLog) this.log.push(text);
  }

  protected clockStr(): string {
    const m = Math.floor(this.clock / 60);
    const s = Math.floor(this.clock % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  protected qLabel(): string {
    return this.q <= 4 ? `Q${this.q}` : this.q === 5 ? 'OT' : `${this.q - 4}OT`;
  }

  spot(ballOn = this.ballOn, side = this.poss): string {
    if (ballOn === 50) return '50';
    const own = this.teams[side].abbrev;
    const opp = this.teams[side === 0 ? 1 : 0].abbrev;
    return ballOn < 50 ? `${own} ${Math.round(ballOn)}` : `${opp} ${Math.round(100 - ballOn)}`;
  }

  protected downStr(): string {
    const d = ['1st', '2nd', '3rd', '4th'][this.down - 1];
    const tg = this.ballOn + this.toGo >= 100 ? 'Goal' : String(this.toGo);
    return `${d} & ${tg}`;
  }

  protected prefix(): string {
    return `${this.qLabel()} ${this.clockStr()} · ${this.off.abbrev} ${this.downStr()} at ${this.spot()} — `;
  }

  get diff(): number {
    return this.score[this.poss] - this.score[this.defIdx];
  }

  protected tb(side: 0 | 1 = this.poss): TeamBox {
    return this.box.teams[side];
  }

  /** The finished game as core books it. */
  result(): MatchResult {
    return { score: this.score, ot: this.ot, box: this.box, log: this.log, decisions: [], injuries: this.injuries };
  }

  // ---------- main loop ----------
  simToEnd(): void {
    for (let guard = 0; this.phase !== 'over' && guard < 5000; guard++) this.step();
  }

  /** Everything needed to resume this game later: plain-data fields plus the RNG's exact state. */
  snapshot(gameId: GameId): LiveGame {
    const { rng, ...fields } = this as unknown as Record<string, unknown> & { rng: Rng };
    return { gameId, v: SNAPSHOT_VERSION, rng: { seed: rng.seed, state: rng.state() }, fields: structuredClone(fields) };
  }

  /**
   * Resume from a snapshot onto a sim freshly built for the same game, so any field added since the
   * snapshot keeps its default. Returns false (and leaves this sim untouched) on a version mismatch.
   */
  restore(snap: LiveGame): boolean {
    if (snap.v !== SNAPSHOT_VERSION) return false;
    Object.assign(this, structuredClone(snap.fields));
    this.rng = Rng.fromState(snap.rng.seed, snap.rng.state);
    return true;
  }

  isOver(): boolean {
    return this.phase === 'over';
  }

  /** "Q3 4:12", "OT 8:00". */
  clockLabel(): string {
    return `${this.q <= 4 ? `Q${this.q}` : 'OT'} ${this.clockStr()}`;
  }

  /** Advance one play. Returns false once the game is over. */
  step(): boolean {
    if (this.phase === 'over') return false;
    if (this.waiting()) return true;
    if (this.halftimePending) {
      this.halftimePending = false;
      if (this.atHalftime()) return true;
    }
    if (this.phase === 'kickoff') this.doKickoff(false);
    else if (this.phase === 'pat') this.doPat();
    else this.doScrimmage();
    this.afterStep();
    return !this.isOver();
  }

  // ---------- hooks for the interactive layers (coach.ts, moments.ts); headless games take these defaults ----------
  /** Paused on a decision the user hasn't answered. */
  protected waiting(): boolean {
    return false;
  }
  /** Halftime: true if the game pauses for adjustments. */
  protected atHalftime(): boolean {
    return false;
  }
  /** After each step (outcomes of decisions that resolve on the next snap). */
  protected afterStep(): void {}
  /** The game ended. */
  protected onFinish(): void {}
  /** The calls in effect for this snap (null, null: the staffs run their game plans). Null while waiting on a decision. */
  protected snapCalls(): [OffCall | null, DefCall | null] | null {
    return [null, null];
  }
  /** A snap paused mid-play (a player moment) resumes here; false when nothing is paused. */
  protected resumePaused(): boolean {
    return false;
  }
  /** Keep a snap that paused mid-play. Headless plays never pause. */
  protected holdSnap(_snap: MidSnap): void {}
  /** After a snap's play, before its yardage is booked (call notes, tendencies, moment outcomes). */
  protected afterSnap(_snap: MidSnap, _result: PlayResult): void {}

  // ---------- plays (plays.ts) ----------
  protected abstract doPat(): void;
  protected abstract passPlay(): PlayResult | null;
  protected abstract runPlay(): PlayResult | null;
  protected abstract fieldGoal(): void;
  protected abstract punt(): void;

  // ---------- clock ----------
  protected lateWindow(): boolean {
    return (this.q === 2 && this.clock <= 120) || (this.q >= 4 && this.clock <= 300);
  }

  /** Consume game time. Returns true if the period ended. */
  protected consume(t: number): boolean {
    if ((this.q === 2 || this.q === 4) && !this.twoMinWarned && this.clock > 120 && this.clock - t <= 120) {
      this.addTop(this.clock - 120);
      this.clock = 120;
      this.twoMinWarned = true;
      this.clockRunning = false;
      if (this.talk) this.say(`Two-minute warning.`);
      return false;
    }
    const used = Math.min(this.clock, t);
    this.addTop(used);
    this.clock -= used;
    if (this.clock <= 0) {
      this.clock = 0;
      return true;
    }
    return false;
  }

  protected addTop(t: number) {
    if (this.phase === 'scrimmage') this.tb().top += t;
  }

  protected endPeriod(): void {
    this.clockRunning = false;
    const q = this.q;
    if (q === 1 || q === 3) {
      this.q++;
      this.clock = 900;
      if (this.talk) this.say(`End of ${q === 1 ? '1st' : '3rd'} quarter. ${this.scoreStr()}`);
      return;
    }
    if (q === 2) {
      this.endDrive('End of half');
      if (this.talk) this.say(`Halftime. ${this.scoreStr()}`);
      this.q = 3;
      this.clock = 900;
      this.timeouts = [3, 3];
      this.twoMinWarned = false;
      this.kicker = this.openingReceiver;
      this.phase = 'kickoff';
      this.halftimePending = true;
      return;
    }
    // end of regulation / OT period
    if (this.score[0] !== this.score[1]) return this.finish();
    if (q === 4) {
      this.endDrive('End of regulation');
      this.q = 5;
      this.ot = true;
      this.clock = this.playoff ? 900 : 600;
      this.timeouts = [2, 2];
      this.twoMinWarned = true;
      const rec = this.rng.chance(0.5) ? 0 : 1;
      this.kicker = rec === 0 ? 1 : 0;
      this.phase = 'kickoff';
      if (this.talk) this.say(`End of regulation, tied ${this.score[0]}-${this.score[1]}. Overtime! ${this.teams[rec].abbrev} wins the toss.`);
      return;
    }
    if (this.playoff) {
      this.q++;
      this.clock = 900;
      if (this.talk) this.say(`End of overtime period — still tied. Another period.`);
      return;
    }
    this.endDrive('End of game');
    this.finish();
  }

  protected finish() {
    this.phase = 'over';
    this.onFinish();
    this.endDrive('End of game');
    this.box.quarters = this.qScores;
    if (this.talk) this.say(`FINAL: ${this.scoreStr()}${this.ot ? ' (OT)' : ''}`);
  }

  scoreStr(): string {
    return `${this.teams[1].abbrev} ${this.score[1]}, ${this.teams[0].abbrev} ${this.score[0]}`;
  }

  // ---------- drives & possession ----------
  protected startDrive(side: 0 | 1, ballOn: number) {
    this.poss = side;
    this.ballOn = ballOn;
    this.down = 1;
    this.toGo = Math.min(10, 100 - ballOn);
    this.phase = 'scrimmage';
    this.drive = { team: side, q: this.q, start: this.spot(ballOn, side), plays: 0, yards: 0, rz: false };
    if (this.q >= 5) this.otPoss[side] = true;
  }

  protected endDrive(result: string) {
    if (!this.drive) return;
    const d: DriveSummary = {
      team: this.drive.team,
      q: this.drive.q,
      start: this.drive.start,
      plays: this.drive.plays,
      yards: this.drive.yards,
      result,
    };
    this.box.drives.push(d);
    this.drive = null;
  }

  protected changePossession(newBallOnForNewOffense: number, result: string) {
    this.endDrive(result);
    this.clockRunning = false;
    const side = this.defIdx;
    if (this.checkOtOver()) return;
    this.startDrive(side, clamp(newBallOnForNewOffense, 1, 99));
  }

  protected checkOtOver(): boolean {
    if (this.q >= 5 && this.otPoss[0] && this.otPoss[1] && this.score[0] !== this.score[1]) {
      this.finish();
      return true;
    }
    return false;
  }

  protected addScore(side: 0 | 1, pts: number, desc: string) {
    this.score[side] += pts;
    const qi = Math.min(this.q, 4) - 1;
    (this.qScores[side] as number[])[qi]! += pts;
    this.box.scoring.push(`${this.qLabel()} ${this.clockStr()} ${this.teams[side].abbrev} — ${desc} (${this.scoreStr()})`);
  }

  // ---------- kickoff ----------
  protected doKickoff(afterSafety: boolean) {
    const kick = this.kicker;
    const rec: 0 | 1 = kick === 0 ? 1 : 0;
    const kt = this.teams[kick];
    const lead = this.score[kick] - this.score[rec];
    this.clockRunning = false;
    if (!afterSafety && this.q >= 4 && this.clock <= 180 && lead < 0 && lead >= -16) {
      // onside
      if (this.rng.chance(S.onsideSuccess)) {
        if (this.talk) this.say(`${this.qLabel()} ${this.clockStr()} · ${kt.abbrev} ONSIDE KICK — recovered by ${kt.abbrev}!`);
        this.consume(3);
        this.startDrive(kick, 45);
      } else {
        if (this.talk) this.say(`${this.qLabel()} ${this.clockStr()} · ${kt.abbrev} onside kick recovered by ${this.teams[rec].abbrev}.`);
        this.consume(3);
        this.startDrive(rec, 55);
      }
      return;
    }
    if (afterSafety) {
      this.startDrive(rec, clamp(Math.round(this.rng.normal(38, 6)), 25, 55));
      if (this.talk) this.say(`Free kick after safety; ${this.teams[rec].abbrev} starts at ${this.spot()}.`);
      return;
    }
    if (this.rng.chance(S.kickoffTouchback)) {
      this.startDrive(rec, 30);
      if (this.talk) this.say(`${this.qLabel()} ${this.clockStr()} · ${kt.abbrev} kicks off — touchback.`);
      return;
    }
    if (this.rng.chance(S.kickoffReturnTd)) {
      const ret = this.first(this.teams[rec], 'WR', 3);
      if (this.talk) this.say(`${this.qLabel()} ${this.clockStr()} · KICKOFF RETURN TOUCHDOWN! ${ret.name} takes it all the way!`);
      this.consume(12);
      this.poss = rec;
      this.drive = null;
      if (this.q >= 5) this.otPoss[rec] = true;
      this.scoreTd(rec, `${ret.name} kickoff return TD`);
      return;
    }
    const start = clamp(Math.round(this.rng.normal(S.kickoffReturnMean, 7)), 8, 60);
    this.consume(6);
    this.startDrive(rec, start);
    if (this.talk) this.say(`${this.qLabel()} ${this.clockStr()} · ${kt.abbrev} kicks off, returned to the ${this.spot()}.`);
    if (this.clock <= 0) this.endPeriod();
  }

  // ---------- scoring ----------
  protected scoreTd(side: 0 | 1, desc: string) {
    this.addScore(side, 6, desc);
    this.endDrive('Touchdown');
    this.clockRunning = false;
    this.poss = side;
    // In OT, a TD wins unless the other side hasn't possessed (then they get a chance).
    if (this.q >= 5 && this.otPoss[0] && this.otPoss[1] && this.score[side] > this.score[side === 0 ? 1 : 0]) {
      this.finish();
      return;
    }
    this.phase = 'pat';
  }

  // ---------- scrimmage ----------
  protected doScrimmage() {
    if (this.resumePaused()) return;
    const off = this.off;
    const diff = this.diff;
    if (!this.presnapDone) {
      // Kneel-downs to close a half/game.
      if (this.shouldKneel()) {
        if (this.clockRunning && this.consume(this.runoff())) return this.endPeriod();
        this.kneel();
        return;
      }
      // Timeouts before the snap when the clock is running.
      if (this.clockRunning) {
        if (this.defenseWantsTimeout()) {
          this.timeouts[this.defIdx]--;
          this.clockRunning = false;
          if (this.talk) this.say(`${this.def.abbrev} calls timeout (${this.timeouts[this.defIdx]} left).`);
        } else if (this.offenseWantsTimeout()) {
          this.timeouts[this.poss]--;
          this.clockRunning = false;
          if (this.talk) this.say(`${off.abbrev} calls timeout (${this.timeouts[this.poss]} left).`);
        } else if (this.consume(this.runoff())) {
          return this.endPeriod();
        }
        if (this.phase !== 'scrimmage') return;
      }

      // End-of-half/game field goal on any down.
      const fgDist = 100 - this.ballOn + 17;
      const inRange = fgDist <= this.maxFg(off);
      if (inRange && this.clock <= 5 && (this.q === 2 || (this.q >= 4 && diff >= -3 && diff <= 0))) {
        this.fieldGoal();
        return;
      }

      // pre-snap penalties
      const pre = (S.preSnapFoul + (this.poss === 1 ? S.roadFalseStartExtra : 0)) * ((this.disc(this.off) + this.disc(this.def)) / 2);
      if (this.rng.chance(pre)) {
        this.preSnapPenalty();
        return;
      }
      this.presnapDone = true;
    }

    if (this.down === 4 && !this.fourthGo) {
      const choice = this.fourthDownChoice();
      if (choice === null) return; // waiting on user
      if (choice === 'punt') {
        this.endSnap();
        return this.punt();
      }
      if (choice === 'fg') {
        this.endSnap();
        return this.fieldGoal();
      }
      this.fourthGo = true;
      this.tb().fourthAtt++;
    }

    const calls = this.snapCalls();
    if (!calls) return; // waiting on a decision
    const [offCall, defCall] = calls;
    this.endSnap();

    const pass = offCall ? isPassCall(offCall) : this.rng.chance(this.passProbability());
    const snap: MidSnap = { startBall: this.ballOn, startDown: this.down, startToGo: this.toGo, oi: this.poss, pass, offCall, defCall };
    if (this.drive) this.drive.plays++;
    this.tb().plays++;
    this.snapOff = offCall;
    this.snapDef = defCall;
    const result = pass ? this.passPlay() : this.runPlay();
    if (!result) return this.holdSnap(snap); // paused mid-play
    this.finishSnap(snap, result);
  }

  protected finishSnap(snap: MidSnap, result: PlayResult) {
    const { startBall, startDown, startToGo, pass } = snap;
    const wasThird = startDown === 3;
    const wasFourth = startDown === 4;
    this.snapOff = null;
    this.snapDef = null;
    this.afterSnap(snap, result);
    if (result.kind === 'td' || result.kind === 'turnover' || this.phase !== 'scrimmage') {
      // scored or turned over inside the play
      if (this.phase !== 'over') this.afterPlayClock(true);
      return;
    }
    // post-play penalties may alter result
    const pen = this.postPlayPenalty(result, startBall, pass);
    let gained = result.yards;
    if (pen === 'offHold') {
      this.ballOn = startBall;
      this.down = startDown;
      this.toGo = startToGo;
      const back = Math.min(10, Math.floor(this.ballOn / 2));
      this.ballOn -= back;
      this.toGo += back;
      this.afterPlayClock(true);
      return;
    }
    if (pen === 'defAuto') {
      this.afterPlayClock(true);
      return;
    }

    this.ballOn = startBall;
    this.advanceBall(gained, wasThird, wasFourth, result.kind);
    if (this.phase === 'scrimmage') this.afterPlayClock(result.stops);
  }

  protected runoff(): number {
    const t = this.tempo(this.poss);
    return Math.max(4, this.rng.normal(S.runoff[t], S.runoffSd));
  }

  protected tempo(side: 0 | 1): 'slow' | 'normal' | 'hurry' {
    const d = this.score[side] - this.score[side === 0 ? 1 : 0];
    if ((this.q === 2 && this.clock <= 120) || (this.q >= 4 && d < 0 && this.clock <= 300) || (this.q >= 4 && d < -8 && this.clock <= 600)) return 'hurry';
    if (this.q >= 4 && d > 0) return 'slow';
    if (this.q === 3 && d > 14) return 'slow';
    return this.teams[side].plan.tempo;
  }

  protected afterPlayClock(stops: boolean) {
    const ended = this.consume(this.rng.normal(S.playTime, 1.2));
    this.clockRunning = !stops;
    if (ended) {
      if (this.phase === 'pat') this.periodEndAfterPat = true;
      else this.endPeriod();
    }
  }

  protected shouldKneel(): boolean {
    const d = this.diff;
    if (d <= 0) return false;
    if (this.q === 2 && this.clock <= 35 && this.ballOn < 45 && this.clockRunning) return true;
    if (this.q < 4 || this.q >= 5) return false;
    const defTo = this.timeouts[this.defIdx];
    const kneels = 4 - this.down + 1;
    let burn = 0;
    let to = defTo;
    for (let i = 0; i < kneels; i++) {
      if (i === 0 && !this.clockRunning) {
        burn += 2;
        continue;
      }
      if (to > 0) {
        to--;
        burn += 2;
      } else burn += 40;
    }
    return this.clock <= burn && d > 0;
  }

  protected kneel() {
    if (this.talk) this.say(this.prefix() + `${this.first(this.off, 'QB').name} kneels.`);
    if (this.drive) this.drive.plays++;
    this.ballOn = Math.max(1, this.ballOn - 1);
    this.down++;
    this.toGo++;
    if (this.down > 4) {
      this.changePossession(100 - this.ballOn, 'Downs');
      return;
    }
    this.afterPlayClock(false);
  }

  protected defenseWantsTimeout(): boolean {
    const di = this.defIdx;
    if (this.timeouts[di] <= 0) return false;
    const d = this.score[di] - this.score[this.poss];
    if (this.q >= 4 && this.q < 5 && d <= 0 && this.clock <= 150) return true;
    if (this.q === 2 && this.clock <= 110 && this.ballOn <= 35 && this.down >= 3) return true;
    return false;
  }

  protected offenseWantsTimeout(): boolean {
    if (this.timeouts[this.poss] <= 0) return false;
    const d = this.diff;
    if (this.q >= 4 && d <= 0 && this.clock <= 90) return true;
    if (this.q === 2 && this.clock <= 50 && this.ballOn >= 40) return true;
    return false;
  }

  maxFg(t: SimTeam): number {
    const k = this.first(t, 'K');
    let m = 49 + (this.R(t, k, 'kpw') - 60) / 3;
    if (this.weather === 'wind' || this.weather === 'snow') m -= 5;
    return Math.min(64, m);
  }

  protected kickWeather(): number {
    return this.weather === 'wind' ? 0.04 : this.weather === 'snow' ? 0.03 : this.weather === 'rain' ? 0.01 : 0;
  }

  protected fourthDownAi(): 'go' | 'fg' | 'punt' {
    const off = this.off;
    const dist = 100 - this.ballOn;
    const fgDist = dist + 17;
    const maxFg = this.maxFg(off);
    const d = this.diff;
    const aggr =
      S.fourthDown[off.plan.fourthDown === 'aggressive' ? 'aggressive' : off.plan.fourthDown === 'conservative' ? 'conservative' : 'normal'] + (off.plan.aggressiveness - 0.5);
    const late = this.q >= 4;
    if (late && d < 0) {
      const desperate = this.clock <= 120 || (d < -3 && this.clock <= 270) || (d < -8 && this.clock <= 450) || (d < -16 && this.clock <= 600);
      if (desperate) {
        if (d >= -3 && fgDist <= maxFg && this.clock <= 30) return 'fg';
        return 'go';
      }
      if (d >= -3 && fgDist <= maxFg && this.toGo > 2) return 'fg';
    }
    if (this.q >= 5 && d <= 0 && this.otPoss[0] && this.otPoss[1]) return fgDist <= maxFg ? 'fg' : 'go';
    if (late && d > 0 && this.clock <= 240) {
      return fgDist <= maxFg ? 'fg' : 'punt';
    }
    let go = false;
    if (this.toGo <= 1 && this.ballOn >= 42 - aggr * 12) go = true;
    else if (this.toGo <= 2 && this.ballOn >= 55 - aggr * 12) go = true;
    else if (this.toGo <= 4 && this.ballOn >= 60 && fgDist > maxFg - 2 && aggr >= 0) go = true;
    else if (this.toGo <= 6 && this.ballOn >= 58 && fgDist > maxFg && aggr > 0.7) go = true;
    if (go) return 'go';
    if (fgDist <= maxFg) return 'fg';
    return 'punt';
  }

  /** The 4th-down call: the staff's (AI) unless a layer above asks the user. Null while waiting on a decision. */
  protected fourthDownChoice(): 'go' | 'fg' | 'punt' | null {
    return this.fourthDownAi();
  }

  protected passProbability(): number {
    const off = this.off;
    const ps = S.sitPass;
    let p = off.plan.passRate + this.mods[this.poss].passRate;
    const d = this.diff;
    if (this.down === 3 || this.down === 4) {
      if (this.toGo >= 7) p += ps.thirdLong;
      else if (this.toGo <= 2) p += ps.thirdShort;
      else p += 0.12;
    } else if (this.down === 2 && this.toGo >= 8) p += ps.secondLong;
    else if (this.down === 1) p += ps.firstDown;
    if (this.q >= 3 && d <= -9) p += ps.trailBig;
    if (this.q >= 4 && d < 0 && this.clock <= 300) p += ps.trailLate;
    if (this.q >= 4 && d > 0 && this.clock <= 420) p += ps.leadLate;
    if (this.q >= 4 && d >= 14) p += ps.leadLate * 0.6;
    if (this.q === 2 && this.clock <= 120) p += ps.twoMinute;
    if (100 - this.ballOn <= 3 && this.toGo <= 3) p += ps.goalLine;
    return clamp(p, 0.08, 0.95);
  }

  protected preSnapPenalty() {
    if (this.rng.chance(0.55)) {
      const y = Math.min(5, Math.floor(this.ballOn / 2));
      this.ballOn -= y;
      this.toGo += y;
      this.tb().penalties++;
      this.tb().penYds += y;
      if (this.talk) this.say(this.prefix() + `FALSE START on ${this.off.abbrev}, ${y} yards.`);
    } else {
      const y = Math.min(5, Math.floor((100 - this.ballOn) / 2));
      this.ballOn += y;
      this.toGo -= y;
      this.tb(this.defIdx).penalties++;
      this.tb(this.defIdx).penYds += y;
      if (this.talk) this.say(this.prefix() + `OFFSIDE on ${this.def.abbrev}, ${y} yards.`);
      if (this.toGo <= 0) {
        this.down = 1;
        this.toGo = Math.min(10, 100 - this.ballOn);
        this.tb().firstDowns++;
      }
    }
  }

  protected postPlayPenalty(result: PlayResult, startBall: number, pass: boolean): 'offHold' | 'defAuto' | null {
    const tb = this.tb();
    const dtb = this.tb(this.defIdx);
    if (result.kind !== 'incomplete' && result.kind !== 'sack' && result.yards > 0 && this.rng.chance(S.holdingFoul * this.disc(this.off))) {
      tb.penalties++;
      tb.penYds += 10;
      this.undoStats(result);
      if (this.talk) this.say(`   ↳ FLAG: Holding on ${this.off.abbrev}. Play nullified.`);
      return 'offHold';
    }
    if (pass && (result.kind === 'incomplete' || result.kind === 'sack')) {
      if (result.kind === 'incomplete' && this.rng.chance(S.dpiFoul * this.disc(this.def))) {
        const y = clamp(Math.max(1, Math.round(result.air ?? 10)), 1, 99 - startBall);
        dtb.penalties++;
        dtb.penYds += y;
        this.ballOn = startBall + y;
        this.down = 1;
        this.toGo = Math.min(10, 100 - this.ballOn);
        tb.firstDowns++;
        if (this.talk) this.say(`   ↳ FLAG: Pass interference on ${this.def.abbrev}, ${y} yards. Automatic first down.`);
        return 'defAuto';
      }
      if (this.rng.chance((S.defHoldFoul + (result.kind === 'sack' ? 0.01 : 0)) * this.disc(this.def))) {
        if (result.kind === 'sack') this.undoStats(result);
        const y = Math.min(5, 99 - startBall);
        dtb.penalties++;
        dtb.penYds += y;
        this.ballOn = startBall + y;
        this.down = 1;
        this.toGo = Math.min(10, 100 - this.ballOn);
        tb.firstDowns++;
        if (this.talk) this.say(`   ↳ FLAG: Defensive holding on ${this.def.abbrev}. 5 yards, automatic first down.`);
        return 'defAuto';
      }
    }
    if (pass && this.rng.chance(S.roughFoul * this.disc(this.def))) {
      const newBall = Math.min(99, startBall + Math.max(0, result.yards) + 15);
      const y = newBall - startBall - Math.max(0, result.yards);
      dtb.penalties++;
      dtb.penYds += y;
      this.ballOn = newBall;
      this.down = 1;
      this.toGo = Math.min(10, 100 - this.ballOn);
      tb.firstDowns++;
      if (this.talk) this.say(`   ↳ FLAG: Roughing the passer on ${this.def.abbrev}. 15 yards added.`);
      return 'defAuto';
    }
    return null;
  }

  protected undoStats(r: PlayResult) {
    for (const u of r.undo) u();
  }

  protected advanceBall(yards: number, wasThird: boolean, wasFourth: boolean, kind: PlayResult['kind']) {
    const tb = this.tb();
    this.ballOn += yards;
    if (this.drive) this.drive.yards += yards;
    if (this.drive && !this.drive.rz && this.ballOn >= 80) {
      this.drive.rz = true;
      tb.rzAtt++;
    }
    if (this.ballOn <= 0) {
      // safety
      const di = this.defIdx;
      this.addScore(di, 2, 'Safety');
      if (this.talk) this.say(`   SAFETY! ${this.def.abbrev} scores 2.`);
      this.endDrive('Safety');
      this.kicker = this.poss;
      this.clockRunning = false;
      this.doKickoff(true);
      return;
    }
    if (yards >= this.toGo) {
      this.down = 1;
      this.toGo = Math.min(10, 100 - this.ballOn);
      tb.firstDowns++;
      if (wasThird) tb.thirdConv++;
      if (wasFourth) tb.fourthConv++;
    } else {
      this.down++;
      this.toGo -= yards;
      if (this.down > 4) {
        if (this.talk) this.say(`   Turnover on downs.`);
        this.changePossession(100 - this.ballOn, 'Downs');
        return;
      }
    }
    if (wasThird) tb.thirdAtt++;
    void kind;
  }

  /** A snap is done (or resolved): clear the pre-snap staging. Layers above clear their own. */
  protected endSnap() {
    this.presnapDone = false;
    this.fourthGo = false;
  }

  fgProb(fgDist: number, t: SimTeam = this.off): number {
    const k = this.first(t, 'K');
    let logit = S.fgBase - S.fgSlope * (fgDist - 20) + S.fgKacK * (this.R(t, k, 'kac') - 75);
    if (fgDist > this.maxFg(t)) logit -= (fgDist - this.maxFg(t)) * 0.5;
    if (this.weather === 'wind') logit -= 0.6;
    if (this.weather === 'snow') logit -= 0.4;
    if (this.weather === 'rain') logit -= 0.15;
    return sigmoid(logit);
  }

  // ---------- win probability ----------
  secsLeft(): number {
    return this.q <= 4 ? (4 - this.q) * 900 + this.clock : this.clock;
  }

  /** Whether `side` gets the second-half kickoff (the team that kicked off the game). */
  protected recv2H(side: 0 | 1): boolean {
    return side !== this.openingReceiver;
  }

  protected edge(side: 0 | 1): number {
    return side === 0 ? this.linePrior : -this.linePrior;
  }

  /** Expected final margin for `side`: lead + expected points of the possession (or pending try) + spread edge for the time left. */
  expectedMargin(side: 0 | 1): number {
    const lead = this.score[side] - this.score[side === 0 ? 1 : 0];
    if (this.phase === 'over') return lead;
    let m = lead;
    let ballOn = this.ballOn;
    let hasBall = this.poss === side;
    if (this.phase === 'pat') {
      m += this.poss === side ? S.xpProb : -S.xpProb;
      ballOn = S.wp.kickoffBall;
      hasBall = this.poss !== side;
    } else if (this.phase === 'kickoff') {
      ballOn = S.wp.kickoffBall;
      hasBall = this.kicker !== side;
    }
    const ep = this.phase === 'scrimmage' ? expectedPoints(ballOn, this.down, this.toGo) : expectedPoints(ballOn);
    return m + (hasBall ? ep : -ep) + (this.edge(side) * this.secsLeft()) / 3600;
  }

  winProbFor(side: 0 | 1): number {
    if (this.phase === 'over') {
      const lead = this.score[side] - this.score[side === 0 ? 1 : 0];
      return lead > 0 ? 1 : lead < 0 ? 0 : 0.5;
    }
    const lead = this.score[side] - this.score[side === 0 ? 1 : 0];
    const secs = this.secsLeft();
    const e = this.edge(side);
    const r2 = this.recv2H(side);
    if (this.phase === 'pat') return winProbTry(lead, secs, this.poss === side, e, r2);
    if (this.phase === 'kickoff') return winProbKickoff(lead, secs, this.kicker !== side, e, r2);
    return winProb(lead, secs, this.poss === side, this.ballOn, e, this.down, this.toGo, r2);
  }

  // ---------- injuries ----------
  protected injuryCheck(players: SimPlayer[], sides: (0 | 1)[]) {
    if (this.oddsMode) return;
    players.forEach((p, i) => {
      if (p.id < 0) return;
      const side = sides[i]!;
      const base = i === 0 ? S.injuryCarrier : S.injuryOther;
      const prone = 0.45 + p.t.injuryProne / 90;
      if (this.rng.chance(base * prone)) this.injure(p, side);
    });
    // trench wear
    if (this.rng.chance(S.injuryLine * 2)) {
      const side: 0 | 1 = this.rng.chance(0.5) ? 0 : 1;
      const t = this.teams[side];
      const pool = side === this.poss ? [...t.g.OT.slice(0, 2), ...t.g.IOL.slice(0, 3)] : [...t.g.DT.slice(0, 2), ...t.g.EDGE.slice(0, 2)];
      const p = pool.length ? this.rng.pick(pool) : null;
      if (p && p.id >= 0) this.injure(p, side);
    }
  }

  protected injure(p: SimPlayer, side: 0 | 1) {
    const [desc, lo, hi] = this.rng.pick(INJURIES);
    let weeks = this.rng.int(lo, hi);
    if (this.rng.chance(0.28)) weeks = 0; // out for the game only
    this.injuries.push({ pid: p.id, side, weeks, desc });
    const t = this.teams[side];
    for (const pos in t.g) {
      const arr = t.g[pos as FootballPos];
      const i = arr.indexOf(p);
      if (i >= 0) arr.splice(i, 1);
    }
    const txt = `${p.name} (${t.abbrev} ${p.pos}) injured — ${desc}${weeks === 0 ? ', out for the game' : weeks >= 17 ? ', likely out for the season' : `, est. ${weeks} wk`}.`;
    this.box.injuries.push(txt);
    if (this.talk) this.say('   ' + txt);
  }
}

/** A snap in progress: what the post-play bookkeeping needs, kept across a pause for a player moment. */
export interface MidSnap {
  startBall: number;
  startDown: number;
  startToGo: number;
  oi: 0 | 1;
  pass: boolean;
  offCall: OffCall | null;
  defCall: DefCall | null;
}

/** A dropback before the throw (player moments pause here). Ids, not objects, so it survives a snapshot. */
export interface PassStage {
  kind: 'pass';
  concept: Concept;
  blitz: boolean;
  man: boolean;
  pressured: boolean;
  hurried: boolean;
  step: 'pocket' | 'read';
  cands: { pid: PlayerId; did: number; open: number; seen: number; air: number }[]; // open = truth, seen = the QB's read
}

export interface PlayResult {
  kind: 'run' | 'complete' | 'incomplete' | 'sack' | 'td' | 'turnover';
  yards: number;
  stops: boolean;
  undo: (() => void)[];
  air?: number;
}
