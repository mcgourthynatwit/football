// Play-by-play game engine. Pure: takes two SimTeams + an Rng, no league access.
// Stepped one play at a time so the UI can stream it and pause for coach moments.
import { FB } from '../balance';
import { clamp, Rng, sigmoid } from '../../../engine/core/rng';
import { ATTRS } from '../keys';
import type { Attr, LiveGame, Pos, Ratings, Traits } from '../../../engine/types';
import { callEdge, callNote, DEF_CALLS, DEF_HINT, DEF_LABEL, isPassCall, OFF_CALLS, OFF_HINT, OFF_LABEL, type DefCall, type OffCall } from './calls';
import { expectedPoints, winProb, winProbKickoff, winProbTry, wpText } from './wp';
import { argmax, edgeWord, gradeChoice, laneLabel, laneNoiseSd, logistic, lookAccuracy, lookConfidence, openLabel, openNoiseSd, riskLabel, timerSeconds, type Focus } from './moments';
import type { SimCoaching } from './coaching';
import type { BoxScore, DecisionKind, DecisionRecord, DriveSummary, GamePlan, MomentKind, MomentRecord, StatLine, TeamBox, Weather } from '../types';
import type { MatchResult, MatchSim } from '../../../engine/sport';
import { asPlayerId, type GameId, type PlayerId, type TeamId } from '../../../engine/ids';

const S = FB.sim;
const SNAPSHOT_VERSION = 1; // bump when GameSim's field meanings change
const C = S.calls;
const F = S.featured;
const M = FB.moments;
const MOMENT_KINDS: ReadonlySet<DecisionKind> = new Set<MomentKind>(['qbAudible', 'qbPocket', 'qbRead', 'rbHole', 'rbContact']);

export interface SimPlayer {
  id: PlayerId; // negative for a stand-in when a position is empty
  name: string;
  pos: Pos;
  r: Ratings;
  t: Traits;
}

export interface SimTeam {
  teamId: TeamId;
  abbrev: string;
  name: string;
  isUser: boolean;
  plan: GamePlan;
  g: Record<Pos, SimPlayer[]>;
  boost: number; // team-wide rating modifier (home, chemistry, halftime, events)
  coaching?: SimCoaching; // the coaching staff's edges and discipline (absent: a typical staff)
}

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

interface Odds {
  succ: number;
  yds: number;
  to: number;
  big: number;
  td: number;
  wp: number;
}

const zeroCalls = () => Object.fromEntries(OFF_CALLS.map((c) => [c, 0])) as Record<OffCall, number>;
const emptyMods = (): SideMods => ({ passRate: 0, passEdge: 0, deepEdge: 0, shortEdge: 0, runEdge: 0, pressure: 0, vsBlitz: 0, vsBlitzPressure: 0 });
const emptyTend = (): Tend => ({ n: zeroCalls(), yds: zeroCalls(), succ: zeroCalls(), plays: 0, dropbacks: 0, pressured: 0, blitzed: 0, man: 0 });
const pct = (x: number) => `${Math.round(x * 100)}%`;

export interface InjuryEvent {
  pid: PlayerId;
  side: 0 | 1;
  weeks: number;
  desc: string;
}

type Concept = 'quick' | 'medium' | 'deep' | 'screen' | 'playAction';

export function emptyLine(): StatLine {
  return {
    gp: 0, pa: 0, pc: 0, py: 0, ptd: 0, pint: 0, sk: 0, ra: 0, ry: 0, rtd: 0, fum: 0, tg: 0, rec: 0, recy: 0, rectd: 0,
    tkl: 0, sacks: 0, dint: 0, pd: 0, ff: 0, fgm: 0, fga: 0, xpm: 0, xpa: 0, pun: 0, puny: 0,
  };
}

function emptyTeamBox(): TeamBox {
  return {
    plays: 0, yards: 0, passYds: 0, rushYds: 0, firstDowns: 0, turnovers: 0, penalties: 0, penYds: 0, top: 0,
    thirdAtt: 0, thirdConv: 0, fourthAtt: 0, fourthConv: 0, sacked: 0, passAtt: 0, passCmp: 0, rushAtt: 0, ints: 0,
    fumLost: 0, rzAtt: 0, rzTd: 0, fga: 0, fgm: 0, punts: 0, xpa: 0, xpm: 0, twoAtt: 0, twoConv: 0,
  };
}

const INJURIES: [string, number, number][] = [
  // desc, min weeks, max weeks
  ['ankle sprain', 1, 3], ['hamstring strain', 1, 4], ['knee sprain', 2, 6], ['concussion', 1, 2], ['shoulder injury', 1, 5],
  ['high ankle sprain', 3, 7], ['broken hand', 3, 6], ['torn ACL', 17, 17], ['torn Achilles', 17, 17], ['groin strain', 1, 3],
  ['rib injury', 1, 3], ['back spasms', 0, 1], ['turf toe', 2, 6], ['MCL sprain', 3, 8], ['pectoral tear', 12, 17],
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

export class GameSim implements MatchSim {
  teams: [SimTeam, SimTeam];
  rng: Rng;
  q = 1;
  clock = 900;
  poss: 0 | 1 = 0;
  ballOn = 25;
  down = 1;
  toGo = 10;
  score: [number, number] = [0, 0];
  qScores: [number[], number[]] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  timeouts: [number, number] = [3, 3];
  phase: 'kickoff' | 'scrimmage' | 'pat' | 'over' = 'kickoff';
  kicker: 0 | 1 = 0;
  openingReceiver: 0 | 1;
  clockRunning = false;
  twoMinWarned = false;
  log: string[] = [];
  recordLog: boolean;
  interactive: boolean;
  box: BoxScore;
  pending: Decision | null = null;
  forced: string | null = null;
  weather: Weather;
  playoff: boolean;
  ot = false;
  /** Home team's expected full-game margin from team strength (the spread); 0 = even. Shifts win probabilities only. */
  linePrior = 0;
  otPoss: [boolean, boolean] = [false, false];
  halftimePending = false;
  injuries: InjuryEvent[] = [];
  lastPlay = '';
  callPlays: boolean;
  mods: [SideMods, SideMods] = [emptyMods(), emptyMods()];
  tend: [Tend, Tend] = [emptyTend(), emptyTend()];
  lastCall: CallResult | null = null;
  decisions: DecisionRecord[] = []; // the user's decisions, with odds and outcomes, for the recap
  // Pending outcomes, as indexes into `decisions` so a snapshot round-trip can't split them from it.
  private awaiting: { idx: number; choice: string; us: 0 | 1; before: number }[] = [];
  private halfRecs: number[] = [];
  private halfScore: [number, number] = [0, 0];
  private callRec = -1;
  private drive: { team: 0 | 1; q: number; start: string; plays: number; yards: number; rz: boolean } | null = null;
  private periodEndAfterPat = false;
  private dummyId = -1;
  // Snap staging, so a pause for a decision resumes the same snap instead of re-running the pre-snap.
  private presnapDone = false;
  private fourthGo = false;
  private callAsked = false;
  private userCall: string | null = null;
  private patTwo: boolean | null = null;
  // Calls in effect for this snap (called plays only) and what was actually run.
  private snapOff: OffCall | null = null;
  private snapDef: DefCall | null = null;
  private usedOff: OffCall = 'insideRun';
  private usedBlitz = false;
  private usedMan = false;
  private usedPressure = false;
  private userOffCalls = zeroCalls();
  private userDefCalls = Object.fromEntries(DEF_CALLS.map((c) => [c, 0])) as Record<DefCall, number>;
  private oddsSeq = 0;
  private oddsMode = false;
  /** Player-career focus (§13.3): whose moments pause the game. Null in coach and AI games. */
  focus: Focus | null = null;
  moments: MomentRecord[] = []; // the focus player's moments, graded, for the film review
  // A snap paused mid-play for a moment: plain data so a snapshot taken during the pause resumes it.
  private mid: MidSnap | null = null;
  private stage: PassStage | RunStage | null = null;
  private momentGate: boolean | null = null; // this snap pauses for the focus player (decided once per snap)
  private momentSnap = false; // ...carried into the play itself
  private audCalls: [OffCall, DefCall] | null = null; // the OC's call (or the audible) and the defense's real call
  private audDone = false;
  private momentChoice: string | null = null;
  private momentRecord = true;
  private momentMeta: MomentMeta | null = null;
  private snapMoments: number[] = [];

  constructor(input: GameInput) {
    this.teams = [input.home, input.away];
    this.rng = input.rng;
    this.weather = input.weather;
    this.playoff = !!input.playoff;
    this.recordLog = !!input.recordLog;
    this.interactive = !!input.interactive;
    this.callPlays = this.interactive && !!input.playCalls;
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
      quarters: [[0, 0, 0, 0], [0, 0, 0, 0]],
      players: {},
      drives: [],
      scoring: [],
      injuries: [],
    };
    for (const side of [0, 1] as const) {
      for (const pos in this.teams[side].g) {
        for (const p of this.teams[side].g[pos as Pos]) if (p.id >= 0) this.line(p, side);
      }
    }
    this.openingReceiver = this.rng.chance(0.5) ? 0 : 1;
    this.kicker = this.openingReceiver === 0 ? 1 : 0;
    if (this.talk) this.say(`Coin toss: ${this.teams[this.openingReceiver].abbrev} will receive.`);
  }

  // ---------- helpers ----------
  get off(): SimTeam {
    return this.teams[this.poss];
  }
  get def(): SimTeam {
    return this.teams[this.poss === 0 ? 1 : 0];
  }
  private get defIdx(): 0 | 1 {
    return this.poss === 0 ? 1 : 0;
  }
  /** Penalty-rate multiplier from the head coach's discipline. */
  private disc(t: SimTeam): number {
    return t.coaching?.discipline ?? 1;
  }
  private R(t: SimTeam, p: SimPlayer, a: Attr): number {
    return p.r[a] + t.boost;
  }
  private first(t: SimTeam, pos: Pos, i = 0): SimPlayer {
    const arr = t.g[pos];
    return arr[Math.min(i, arr.length - 1)] ?? this.dummy(t, pos);
  }
  private isFeatured(t: SimTeam, p: SimPlayer): boolean {
    return p.id >= 0 && !!t.plan.featured?.includes(p.id);
  }
  /** Defenses roll coverage toward a focal player the more the offense feeds them this game. */
  private keyPenalty(p: SimPlayer): number {
    const l = this.box.players[p.id];
    const touches = l ? l.tg + l.ra : 0;
    return Math.min(F.keyMax, F.keyPerTouch * Math.max(0, touches - F.keyFreeTouches));
  }
  private dummy(t: SimTeam, pos: Pos): SimPlayer {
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
  private line(p: SimPlayer, side: 0 | 1): StatLine {
    if (p.id < 0) return emptyLine();
    let l = this.box.players[p.id];
    if (!l) {
      l = { ...emptyLine(), side, name: p.name, pos: p.pos };
      l.gp = 1;
      this.box.players[p.id] = l;
    }
    return l;
  }
  /** Play-by-play text is built only when something reads it: a recorded log, decisions or player moments (via lastPlay). */
  private get talk(): boolean {
    return this.recordLog || this.interactive || this.focus !== null;
  }
  private say(text: string) {
    if (!text.startsWith('   ')) this.lastPlay = text; // indented lines are asides (injuries, call notes)
    if (this.recordLog) this.log.push(text);
  }
  private clockStr(): string {
    const m = Math.floor(this.clock / 60);
    const s = Math.floor(this.clock % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
  private qLabel(): string {
    return this.q <= 4 ? `Q${this.q}` : this.q === 5 ? 'OT' : `${this.q - 4}OT`;
  }
  spot(ballOn = this.ballOn, side = this.poss): string {
    if (ballOn === 50) return '50';
    const own = this.teams[side].abbrev;
    const opp = this.teams[side === 0 ? 1 : 0].abbrev;
    return ballOn < 50 ? `${own} ${Math.round(ballOn)}` : `${opp} ${Math.round(100 - ballOn)}`;
  }
  private downStr(): string {
    const d = ['1st', '2nd', '3rd', '4th'][this.down - 1];
    const tg = this.ballOn + this.toGo >= 100 ? 'Goal' : String(this.toGo);
    return `${d} & ${tg}`;
  }
  private prefix(): string {
    return `${this.qLabel()} ${this.clockStr()} · ${this.off.abbrev} ${this.downStr()} at ${this.spot()} — `;
  }
  get diff(): number {
    return this.score[this.poss] - this.score[this.defIdx];
  }
  private tb(side: 0 | 1 = this.poss): TeamBox {
    return this.box.teams[side];
  }

  /** The finished game as core books it. */
  result(): MatchResult {
    return { score: this.score, ot: this.ot, box: this.box, log: this.log, decisions: this.decisions, injuries: this.injuries };
  }

  // ---------- main loop ----------
  simToEnd(): void {
    let guard = 0;
    while (this.phase !== 'over' && guard++ < 5000) {
      if (this.pending) this.decide(this.pending.recommended, false);
      this.step();
    }
  }

  /** Answer the pending decision. `record` = false for decisions made on the user's behalf (sim to end). */
  decide(choice: string, record = true): void {
    if (!this.pending) return;
    const kind = this.pending.kind;
    if (MOMENT_KINDS.has(kind)) {
      // Resolved inside the paused snap on the next step (takeMoment).
      this.momentChoice = choice;
      this.momentRecord = record;
      this.pending = null;
      return;
    }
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

  userSide(): 0 | 1 {
    return this.teams[0].isUser ? 0 : 1;
  }

  /** Advance one play. Returns false once the game is over. */
  step(): boolean {
    if (this.phase === 'over') return false;
    if (this.pending) return true;
    if (this.halftimePending) {
      this.halftimePending = false;
      if (this.interactive && (this.teams[0].isUser || this.teams[1].isUser)) {
        this.pending = this.halftimeDecision('off');
        return true;
      }
    }
    if (this.phase === 'kickoff') this.doKickoff(false);
    else if (this.phase === 'pat') this.doPat();
    else this.doScrimmage();
    if (!this.pending && this.awaiting.length) this.resolveAwaiting();
    return !this.isOver();
  }

  private recordDecision(d: Decision, choice: string) {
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
  private resolveAwaiting() {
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

  private resolveHalftime() {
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

  // ---------- clock ----------
  private lateWindow(): boolean {
    return (this.q === 2 && this.clock <= 120) || (this.q >= 4 && this.clock <= 300);
  }

  /** Consume game time. Returns true if the period ended. */
  private consume(t: number): boolean {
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

  private addTop(t: number) {
    if (this.phase === 'scrimmage') this.tb().top += t;
  }

  private endPeriod(): void {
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

  private finish() {
    this.phase = 'over';
    if (this.halfRecs.length) this.resolveHalftime();
    this.endDrive('End of game');
    this.box.quarters = this.qScores;
    if (this.talk) this.say(`FINAL: ${this.scoreStr()}${this.ot ? ' (OT)' : ''}`);
  }

  scoreStr(): string {
    return `${this.teams[1].abbrev} ${this.score[1]}, ${this.teams[0].abbrev} ${this.score[0]}`;
  }

  // ---------- drives & possession ----------
  private startDrive(side: 0 | 1, ballOn: number) {
    this.poss = side;
    this.ballOn = ballOn;
    this.down = 1;
    this.toGo = Math.min(10, 100 - ballOn);
    this.phase = 'scrimmage';
    this.drive = { team: side, q: this.q, start: this.spot(ballOn, side), plays: 0, yards: 0, rz: false };
    if (this.q >= 5) this.otPoss[side] = true;
  }

  private endDrive(result: string) {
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

  private changePossession(newBallOnForNewOffense: number, result: string) {
    this.endDrive(result);
    this.clockRunning = false;
    const side = this.defIdx;
    if (this.checkOtOver()) return;
    this.startDrive(side, clamp(newBallOnForNewOffense, 1, 99));
  }

  private checkOtOver(): boolean {
    if (this.q >= 5 && this.otPoss[0] && this.otPoss[1] && this.score[0] !== this.score[1]) {
      this.finish();
      return true;
    }
    return false;
  }

  private addScore(side: 0 | 1, pts: number, desc: string) {
    this.score[side] += pts;
    const qi = Math.min(this.q, 4) - 1;
    (this.qScores[side] as number[])[qi]! += pts;
    this.box.scoring.push(`${this.qLabel()} ${this.clockStr()} ${this.teams[side].abbrev} — ${desc} (${this.scoreStr()})`);
  }

  // ---------- kickoff ----------
  private doKickoff(afterSafety: boolean) {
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
  private scoreTd(side: 0 | 1, desc: string) {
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

  private doPat() {
    const side = this.poss;
    const t = this.teams[side];
    const diff = this.score[side] - this.score[side === 0 ? 1 : 0];
    if (this.patTwo === null) {
      const ai = this.twoPointAi(diff, t.plan);
      if (this.forced) {
        this.patTwo = this.forced === 'two';
        this.forced = null;
      } else if (this.interactive && t.isUser && this.q >= 4) {
        this.pending = this.twoPointDecision(side, diff, ai);
        return;
      } else this.patTwo = ai;
    }
    const goForTwo = this.patTwo;

    let calls: [OffCall, DefCall] | null = null;
    if (goForTwo && this.callPlays && (this.teams[0].isUser || this.teams[1].isUser)) {
      if (!this.callAsked) {
        this.callAsked = true;
        this.pending = this.callDecision(t.isUser, true);
        return;
      }
      calls = this.resolveCalls(t.isUser, true);
    }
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
      if (calls && this.interactive) this.noteCall(side, calls[0], calls[1], ok);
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

  private twoPtLogit(side: 0 | 1): number {
    const t = this.teams[side];
    const off = this.passComposite(t) + this.R(t, this.first(t, 'QB'), 'awr') * 0.2;
    const dteam = this.teams[side === 0 ? 1 : 0];
    const def = this.coverComposite(dteam) + this.runDefComposite(dteam) * 0.2;
    return S.twoPtBase + (off - def) / 25;
  }

  private xpProb(t: SimTeam): number {
    return clamp(S.xpProb + (this.R(t, this.first(t, 'K'), 'kac') - 75) * 0.0018 - this.kickWeather(), 0.8, 0.995);
  }

  private twoPointAi(diff: number, plan: GamePlan): boolean {
    if (this.q < 4) return this.rng.chance(0.02 * plan.aggressiveness);
    return [-2, -5, 1, 5, -10, -13].includes(diff) || (plan.aggressiveness > 0.7 && diff === -8);
  }

  // ---------- composites ----------
  private passBlockComposite(t: SimTeam): number {
    const ot0 = this.first(t, 'OT', 0), ot1 = this.first(t, 'OT', 1);
    const i0 = this.first(t, 'IOL', 0), i1 = this.first(t, 'IOL', 1), i2 = this.first(t, 'IOL', 2);
    return (this.R(t, ot0, 'pbk') * 1.25 + this.R(t, ot1, 'pbk') * 1.15 + this.R(t, i0, 'pbk') + this.R(t, i1, 'pbk') + this.R(t, i2, 'pbk')) / 5.4;
  }
  private passRushComposite(t: SimTeam): number {
    const e0 = this.first(t, 'EDGE', 0), e1 = this.first(t, 'EDGE', 1);
    const d0 = this.first(t, 'DT', 0), d1 = this.first(t, 'DT', 1);
    return (this.R(t, e0, 'prs') * 1.3 + this.R(t, e1, 'prs') * 1.1 + this.R(t, d0, 'prs') * 0.9 + this.R(t, d1, 'prs') * 0.7) / 4;
  }
  private runBlockComposite(t: SimTeam): number {
    let s = 0;
    for (let i = 0; i < 2; i++) s += this.R(t, this.first(t, 'OT', i), 'rbk');
    for (let i = 0; i < 3; i++) s += this.R(t, this.first(t, 'IOL', i), 'rbk');
    s += this.R(t, this.first(t, 'TE'), 'rbk') * 0.8;
    return s / 5.8;
  }
  private runDefComposite(t: SimTeam): number {
    const d0 = this.first(t, 'DT', 0), d1 = this.first(t, 'DT', 1);
    const e0 = this.first(t, 'EDGE', 0), e1 = this.first(t, 'EDGE', 1);
    const l0 = this.first(t, 'LB', 0), l1 = this.first(t, 'LB', 1);
    const s0 = this.first(t, 'S', 0);
    const lbv = (p: SimPlayer) => (this.R(t, p, 'rds') + this.R(t, p, 'tkl')) / 2;
    return (
      (this.R(t, d0, 'rds') * 1.2 + this.R(t, d1, 'rds') * 1.0 + this.R(t, e0, 'rds') * 0.9 + this.R(t, e1, 'rds') * 0.8 + lbv(l0) * 1.0 + lbv(l1) * 0.8 + this.R(t, s0, 'tkl') * 0.4) /
      6.1
    );
  }
  private tackleComposite(t: SimTeam): number {
    const l0 = this.first(t, 'LB', 0), s0 = this.first(t, 'S', 0), s1 = this.first(t, 'S', 1), c0 = this.first(t, 'CB', 0);
    return (this.R(t, l0, 'tkl') + this.R(t, s0, 'tkl') + this.R(t, s1, 'tkl') + this.R(t, c0, 'tkl') * 0.7) / 3.7;
  }
  private passComposite(t: SimTeam): number {
    const qb = this.first(t, 'QB');
    return (this.R(t, qb, 'sac') + this.R(t, qb, 'mac') + this.R(t, qb, 'awr')) / 3;
  }
  private coverComposite(t: SimTeam): number {
    let s = 0;
    for (let i = 0; i < 3; i++) s += (this.R(t, this.first(t, 'CB', i), 'mcv') + this.R(t, this.first(t, 'CB', i), 'zcv')) / 2;
    for (let i = 0; i < 2; i++) s += this.R(t, this.first(t, 'S', i), 'zcv');
    return s / 5;
  }

  // ---------- scrimmage ----------
  private doScrimmage() {
    if (this.mid) return this.resumeSnap();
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
      if (!this.pending && this.rng.chance(pre)) {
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

    let offCall: OffCall | null = null;
    let defCall: DefCall | null = null;
    if (this.focus) {
      if (!this.focusPresnap()) return; // waiting on the QB's read
      if (this.audDone && this.audCalls) [offCall, defCall] = this.audCalls;
    } else if (this.callPlays && this.isKeyDown()) {
      if (!this.callAsked) {
        this.callAsked = true;
        this.pending = this.callDecision(this.off.isUser, false);
        return;
      }
      [offCall, defCall] = this.resolveCalls(this.off.isUser, false);
    }
    this.momentSnap = this.momentGate === true;
    this.endSnap();

    const pass = offCall ? isPassCall(offCall) : this.rng.chance(this.passProbability());
    const snap: MidSnap = { startBall: this.ballOn, startDown: this.down, startToGo: this.toGo, oi: this.poss, pass, offCall, defCall };
    if (this.drive) this.drive.plays++;
    this.tb().plays++;
    this.snapOff = offCall;
    this.snapDef = defCall;
    const result = pass ? this.passPlay() : this.runPlay();
    if (!result) {
      this.mid = snap; // paused for a player moment
      return;
    }
    this.finishSnap(snap, result);
  }

  /** Continue a snap paused for a player moment once the user has answered. */
  private resumeSnap() {
    const snap = this.mid!;
    const result = this.stage?.kind === 'run' ? this.focusRun() : this.focusPass();
    if (!result) return;
    this.mid = null;
    this.finishSnap(snap, result);
  }

  private finishSnap(snap: MidSnap, result: PlayResult) {
    const { startBall, startDown, startToGo, oi, pass, offCall, defCall } = snap;
    const wasThird = startDown === 3;
    const wasFourth = startDown === 4;
    this.snapOff = null;
    this.snapDef = null;
    this.stage = null;
    this.momentSnap = false;
    for (const i of this.snapMoments) this.moments[i]!.outcome = this.lastPlay;
    this.snapMoments = [];
    if (this.interactive) {
      this.track(oi, startDown, startToGo, pass, result);
      if (offCall && defCall) {
        const need = startDown === 1 ? startToGo * 0.4 : startDown === 2 ? startToGo * 0.6 : startToGo;
        this.noteCall(oi, offCall, defCall, result.kind === 'td' || (result.kind !== 'turnover' && result.yards >= need));
      }
    }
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

  private runoff(): number {
    const t = this.tempo(this.poss);
    return Math.max(4, this.rng.normal(S.runoff[t], S.runoffSd));
  }

  private tempo(side: 0 | 1): 'slow' | 'normal' | 'hurry' {
    const d = this.score[side] - this.score[side === 0 ? 1 : 0];
    if ((this.q === 2 && this.clock <= 120) || (this.q >= 4 && d < 0 && this.clock <= 300) || (this.q >= 4 && d < -8 && this.clock <= 600)) return 'hurry';
    if (this.q >= 4 && d > 0) return 'slow';
    if (this.q === 3 && d > 14) return 'slow';
    return this.teams[side].plan.tempo;
  }

  private afterPlayClock(stops: boolean) {
    const ended = this.consume(this.rng.normal(S.playTime, 1.2));
    this.clockRunning = !stops;
    if (ended) {
      if (this.phase === 'pat') this.periodEndAfterPat = true;
      else this.endPeriod();
    }
  }

  private shouldKneel(): boolean {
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
    return this.clock <= burn && (d > 0);
  }

  private kneel() {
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

  private defenseWantsTimeout(): boolean {
    const di = this.defIdx;
    if (this.timeouts[di] <= 0) return false;
    const d = this.score[di] - this.score[this.poss];
    if (this.q >= 4 && this.q < 5 && d <= 0 && this.clock <= 150) return true;
    if (this.q === 2 && this.clock <= 110 && this.ballOn <= 35 && this.down >= 3) return true;
    return false;
  }

  private offenseWantsTimeout(): boolean {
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

  private kickWeather(): number {
    return this.weather === 'wind' ? 0.04 : this.weather === 'snow' ? 0.03 : this.weather === 'rain' ? 0.01 : 0;
  }

  private fourthDownAi(): 'go' | 'fg' | 'punt' {
    const off = this.off;
    const dist = 100 - this.ballOn;
    const fgDist = dist + 17;
    const maxFg = this.maxFg(off);
    const d = this.diff;
    const aggr = S.fourthDown[off.plan.fourthDown === 'aggressive' ? 'aggressive' : off.plan.fourthDown === 'conservative' ? 'conservative' : 'normal'] + (off.plan.aggressiveness - 0.5);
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

  private fourthDownChoice(): 'go' | 'fg' | 'punt' | null {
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
          { id: 'go', label: `Go for it (${this.toGo} to go)`, p: go.succ, stats: [{ label: 'Convert', value: pct(go.succ) }, { label: 'Win', value: wpText(go.wp) }] },
        ];
        const wps = [go.wp];
        if (fgDist <= this.maxFg(off) + 4) {
          const p = this.fgProb(fgDist);
          const missBall = Math.max(20, 100 - (this.ballOn - 7));
          const w = p * winProbKickoff(lead + 3, secs, false, this.edge(us), this.recv2H(us)) + (1 - p) * winProb(lead, secs, false, missBall, this.edge(us), 1, 10, this.recv2H(us));
          opts.push({ id: 'fg', label: `Kick a ${fgDist}-yard field goal`, p, stats: [{ label: 'Make', value: pct(p) }, { label: 'Win', value: wpText(w) }] });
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

  private passProbability(): number {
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

  private preSnapPenalty() {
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

  private postPlayPenalty(result: PlayResult, startBall: number, pass: boolean): 'offHold' | 'defAuto' | null {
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

  private undoStats(r: PlayResult) {
    for (const u of r.undo) u();
  }

  private advanceBall(yards: number, wasThird: boolean, wasFourth: boolean, kind: PlayResult['kind']) {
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

  // ---------- pass ----------
  private passPlay(): PlayResult | null {
    if (this.momentSnap && this.focusIs(this.first(this.off, 'QB'))) return this.focusPass();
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
  private passSetup(): PassStage {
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
    let pressureLogit =
      S.pressureBase + (S.pressureK * (this.passRushComposite(def) - this.passBlockComposite(off))) / S.edgeScale + (blitz ? S.blitzPressure : 0);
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

  private sackChance(s: PassStage): number {
    const qb = this.first(this.off, 'QB');
    return clamp(S.sackGivenPressure - (this.R(this.off, qb, 'awr') - 70) / 250 - (this.R(this.off, qb, 'agi') - 70) / 350 + (s.blitz ? 0.03 : 0), 0.06, 0.45);
  }

  private drawAir(concept: Concept): number {
    const dist = 100 - this.ballOn;
    let air = Math.round(this.rng.normal(S.airMean[concept], S.airSd[concept]));
    if (concept === 'deep' && dist <= 30) air = Math.min(air, dist);
    air = Math.min(air, dist);
    if (concept === 'screen') air = Math.min(air, 1);
    return air;
  }

  private sackPlay(s: PassStage, lossMin: number, lossMax: number, stripP: number): PlayResult {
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
  private scramblePlay(meanAdj: number): PlayResult {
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
      this.tackleNone();
      this.scoreTd(oi, `${qb.name} ${y}-yd run`);
      return { kind: 'td', yards: y, stops: true, undo };
    }
    const tk = this.pickTackler(def, y);
    this.line(tk, di).tkl++;
    if (this.talk) this.say(this.prefix() + `${qb.name} scrambles for ${y} yard${y === 1 ? '' : 's'}.`);
    this.injuryCheck([qb, tk], [oi, di]);
    return { kind: 'run', yards: y, stops: this.lateWindow() && this.rng.chance(0.4), undo };
  }

  private throwAwayPlay(): PlayResult {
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

  /** Throwing it away from inside the pocket: loss of down and yards (player moments only). */
  private groundingPlay(): PlayResult {
    const tb = this.tb();
    const qb = this.first(this.off, 'QB');
    const loss = Math.min(M.groundingYds, Math.floor(this.ballOn / 2));
    tb.penalties++;
    tb.penYds += loss;
    if (this.talk) this.say(this.prefix() + `${qb.name} throws it away from the pocket — FLAG: intentional grounding, ${loss} yards and loss of down.`);
    return { kind: 'sack', yards: -loss, stops: true, undo: [] };
  }

  private throwLogit(s: PassStage, rcv: SimPlayer, open: number, air: number): number {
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
  private intChance(s: PassStage, cov: SimPlayer | null, open: number): number {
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

  private throwPlay(s: PassStage, rcv: SimPlayer, cov: SimPlayer | null, open: number, air: number): PlayResult {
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
        if (this.talk) this.say(this.prefix() + `${qb.name} pass ${depth} ${dir} intended for ${rcv.name} — INTERCEPTED by ${picker.name}!${pick6 ? ' Returned for a TOUCHDOWN!' : ''}`);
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

  private pickConcept(off: SimTeam, dist: number): Concept {
    const w = this.conceptWeights(off, dist, this.down, this.toGo);
    const keys = Object.keys(w) as Concept[];
    return this.rng.weighted(keys, keys.map((k) => w[k]));
  }

  private conceptWeights(off: SimTeam, dist: number, down: number, toGo: number): Record<Concept, number> {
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

  private chooseTarget(off: SimTeam, def: SimTeam, concept: Concept, man: boolean, blitz: boolean): { p: SimPlayer; open: number; def: SimPlayer | null } {
    const f = this.targetField(off, def, concept, man, blitz);
    const idx = this.rng.weighted([0, 1, 2, 3, 4], f.map((c) => c.w));
    const c = f[idx]!;
    return { p: c.p, open: c.open, def: c.d };
  }

  /** Every eligible target this snap: true openness, the QB's natural pull toward him (`w`), and the route's share (`base`). */
  private targetField(off: SimTeam, def: SimTeam, concept: Concept, man: boolean, blitz: boolean): { p: SimPlayer; d: SimPlayer; open: number; w: number; base: number }[] {
    const qb = this.first(off, 'QB');
    const wr0 = this.first(off, 'WR', 0), wr1 = this.first(off, 'WR', 1), wr2 = this.first(off, 'WR', 2);
    const te = this.first(off, 'TE'), rb = this.first(off, 'RB');
    const cb0 = this.first(def, 'CB', 0), cb1 = this.first(def, 'CB', 1), cb2 = this.first(def, 'CB', 2);
    const lb0 = this.first(def, 'LB', 0), lb1 = this.first(def, 'LB', 1), s1 = this.first(def, 'S', 1);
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

  private pickSacker(def: SimTeam, blitz: boolean): SimPlayer {
    const cand = [this.first(def, 'EDGE', 0), this.first(def, 'EDGE', 1), this.first(def, 'DT', 0), this.first(def, 'DT', 1), this.first(def, 'LB', 0)];
    const w = cand.map((p, i) => Math.pow(this.R(def, p, 'prs') / 60, 3) * [1.4, 1.1, 0.8, 0.6, blitz ? 0.9 : 0.12][i]!);
    return this.rng.weighted(cand, w);
  }

  private pickTackler(def: SimTeam, gain: number): SimPlayer {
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
    return this.rng.weighted(all, w.map((x, i) => x * (0.6 + this.R(def, all[i]!, 'tkl') / 100)));
  }

  private tackleNone() {}

  private fumbleMult(t: SimTeam, p: SimPlayer): number {
    let m = 1 + (70 - this.R(t, p, 'bsc')) / 40;
    if (this.weather === 'rain') m *= 1.4;
    if (this.weather === 'snow') m *= 1.7;
    return clamp(m, 0.3, 3);
  }

  // ---------- run ----------
  private runPlay(): PlayResult | null {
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

    const skill =
      this.R(off, carrier, 'elu') * 0.3 + this.R(off, carrier, 'btk') * 0.3 + this.R(off, carrier, 'spd') * 0.25 + this.R(off, carrier, 'agi') * 0.15;
    let edge = (this.runBlockComposite(off) - this.runDefComposite(def)) / S.edgeScale + ((skill - 72) / S.edgeScale) * 0.6;
    if (outside) edge += ((this.R(off, carrier, 'spd') - 75) / S.edgeScale) * 0.3 - 0.05;
    if (focus === 'stopRun') edge -= 0.55;
    if (focus === 'doubleWR1') edge += 0.2;
    if (this.isFeatured(off, carrier)) edge -= this.keyPenalty(carrier) * F.keyRunScale;
    if (def.plan.blitzRate > 0.35) edge += 0.08;
    if (this.toGo <= 2 && this.down >= 3) edge += 0.25; // short-yardage push
    if (dist <= 10) edge -= 0.62; // compressed field
    else if (dist <= 20) edge -= 0.2;
    edge += this.mods[this.poss].runEdge;
    if (this.snapOff && this.snapDef) edge += callEdge(this.usedOff, this.snapDef) * C.runScale;
    if (this.momentSnap && this.focusIs(carrier)) return this.focusRun({ carrier, outside, edge });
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
  private runFinish(carrier: SimPlayer, yards: number, outside: boolean, fumMult: number, tackler: SimPlayer | null, stops: boolean | null): PlayResult {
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

  // ---------- player moments (§13.3) ----------
  private focusIs(p: SimPlayer): boolean {
    return this.focus !== null && p.id === this.focus.playerId;
  }

  private byId(side: 0 | 1, id: number): SimPlayer {
    const t = this.teams[side];
    for (const pos in t.g) for (const p of t.g[pos as Pos]) if (p.id === id) return p;
    return this.first(t, 'RB');
  }

  /** Decide once per snap whether it pauses for the focus player; on key snaps a QB reads the defense first. False while waiting. */
  private focusPresnap(): boolean {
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

  private momentBase(kind: MomentKind): Pick<MomentMeta, 'kind' | 'when' | 'situation'> {
    return { kind, when: `${this.qLabel()} ${this.clockStr()}`, situation: `${this.downStr()} at ${this.spot()}` };
  }

  /** The user's answer to the pending moment, recorded with its read grade against the truth. */
  private takeMoment(): string {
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

  private audibleDecision(call: OffCall, truth: DefCall): Decision {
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

  private pocketOdds(s: PassStage) {
    const qb = this.first(this.off, 'QB');
    const sackP = this.sackChance(s);
    const spd = this.R(this.off, qb, 'spd');
    const scrMult = M.scrambleSackMax - (M.scrambleSackMax - M.scrambleSackMin) * clamp((spd - 60) / 35, 0, 1);
    const lane = clamp(M.laneBase + (spd - 70) * M.laneSpd + (this.R(this.off, qb, 'agi') - 70) * M.laneAgi, 0.15, 0.9);
    const scrMean = S.scrambleMean + (spd - 70) / 8 - (100 - this.ballOn <= 10 ? M.tuckRedZone : 0);
    return { climb: sackP * M.climbSack, scramble: sackP * scrMult, lane, scrMean, scrEv: lane * scrMean + (1 - lane) * M.noLaneMean };
  }

  private pocketDecision(s: PassStage): Decision {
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
    const seen = [`Sack risk ${pct(o.climb)}`, `Sack risk ${pct(o.scramble)}, lane ${pct(o.lane)}`, `Grounding risk ${pct(M.groundingChance)}`, `Lose ${M.eatLoss[0]}–${M.eatLoss[1]} yds`];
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
        { id: 'scramble', label: labels[1]!, detail: 'Escape and run, if there\'s a lane', stats: [{ label: 'Sack risk', value: pct(o.scramble) }, { label: 'Lane', value: pct(o.lane) }] },
        { id: 'away', label: labels[2]!, detail: 'Live for the next down', stats: [{ label: 'Grounding risk', value: pct(M.groundingChance) }] },
        { id: 'eat', label: labels[3]!, detail: 'Go down and protect the ball', stats: [{ label: 'Loss', value: `${M.eatLoss[0]}–${M.eatLoss[1]} yds` }] },
      ].map((opt, i) => ({ ...opt, best: i === best })),
      recommended: ids[best]!,
      timer: timerSeconds(this.focus!.read, 'qbPocket'),
    };
  }

  /** A dropback where the focus QB makes the pocket and read decisions. Null while paused. */
  private focusPass(): PlayResult | null {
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
        return this.scramblePlay(this.rng.chance(o.lane) ? o.scrMean - S.scrambleMean - (this.R(this.off, this.first(this.off, 'QB'), 'spd') - 70) / 8 : M.noLaneMean - S.scrambleMean - (this.R(this.off, this.first(this.off, 'QB'), 'spd') - 70) / 8);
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
  private tuckPenalty(): number {
    return M.tuckPenalty + (100 - this.ballOn <= 10 ? M.tuckRedZone : 0);
  }

  /** Progression: the concept's top three routes, then the back as the checkdown. Pauses for the read. */
  private readStep(s: PassStage): null {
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
      const air = i === 4 && s.concept !== 'screen' ? Math.max(0, Math.min(100 - this.ballOn, Math.round(this.rng.normal(M.checkdownAir[0], M.checkdownAir[1])))) : this.drawAir(s.concept);
      return { pid: c.p.id, did: c.d.id, open, seen, air };
    });
    this.pending = this.readDecision(s);
    return null;
  }

  private readDecision(s: PassStage): Decision {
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
        { id: 'run', label: 'Tuck and run', detail: 'Nobody open? Take what the defense gives', stats: [{ label: 'Avg gain', value: `~${Math.round(runMean)} yds` }], best: best === rows.length + 1 },
      ],
      recommended: ids[best]!,
      timer: Math.round(timerSeconds(this.focus!.read, 'qbRead') * (s.hurried ? 0.7 : 1) * 10) / 10,
    };
  }

  /** A carry where the focus back reads the blocks, then maybe meets a tackler. Null while paused. */
  private focusRun(init?: { carrier: SimPlayer; outside: boolean; edge: number }): PlayResult | null {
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

  private holeDecision(s: RunStage): Decision {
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

  private contactOdds(carrier: SimPlayer, tk: SimPlayer) {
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

  private contactDecision(s: RunStage, carrier: SimPlayer, tk: SimPlayer): Decision {
    const o = this.contactOdds(carrier, tk);
    const late = this.lateWindow();
    const fumCost = o.fumble * S.fumbleLostShare * M.intYds;
    const ids = ['truck', 'juke', ...(late ? ['out', 'in'] : ['secure'])];
    const labels = ['Lower the shoulder', 'Make him miss', ...(late ? ['Get out of bounds', 'Stay in bounds'] : ['Protect the ball'])];
    const safe = -M.secureCost - fumCost * M.secureFumble;
    const ev = [o.truck * ((M.truckYds[0] + M.truckYds[1]) / 2) - (1 - o.truck) * M.truckFail - fumCost * M.truckFumble, o.juke * M.jukeGain - (1 - o.juke) * ((M.jukeMiss[0] + M.jukeMiss[1]) / 2) - fumCost, ...(late ? [safe, safe] : [safe])];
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
    const details = ['Run through him: strength and break-tackle', 'Elusiveness: a shot at a big gain', ...(late ? ['Stop the clock', 'Keep the clock running'] : ['Secure it and go down'])];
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

  // ---------- kicking ----------
  fgProb(fgDist: number, t: SimTeam = this.off): number {
    const k = this.first(t, 'K');
    let logit = S.fgBase - S.fgSlope * (fgDist - 20) + S.fgKacK * (this.R(t, k, 'kac') - 75);
    if (fgDist > this.maxFg(t)) logit -= (fgDist - this.maxFg(t)) * 0.5;
    if (this.weather === 'wind') logit -= 0.6;
    if (this.weather === 'snow') logit -= 0.4;
    if (this.weather === 'rain') logit -= 0.15;
    return sigmoid(logit);
  }

  private fieldGoal() {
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

  private punt() {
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

  // ---------- play calls ----------
  private endSnap() {
    this.presnapDone = false;
    this.fourthGo = false;
    this.callAsked = false;
    this.userCall = null;
    this.momentGate = null;
    this.audCalls = null;
    this.audDone = false;
  }

  private focusOf(def: SimTeam): GamePlan['focus'] {
    if (this.snapDef === 'stackBox') return 'stopRun';
    if (this.snapDef === 'spy') return 'spyQB';
    return def.plan.focus;
  }

  /** Key downs: the user calls 3rd/4th downs, red zone and two-minute snaps on offense, 3rd/4th downs on defense. */
  private isKeyDown(): boolean {
    if (this.off.isUser) return this.offenseKey();
    return this.def.isUser && this.down >= 3;
  }

  /** 3rd/4th down, the red zone, and the two-minute drill (4th quarter only in a one-score game). */
  private offenseKey(): boolean {
    const late = this.clock <= C.twoMinute && (this.q === 2 || (this.q >= 4 && Math.abs(this.diff) <= C.twoMinuteMaxMargin));
    return this.down >= 3 || this.ballOn >= C.redZone || late;
  }

  private resolveCalls(userOff: boolean, twoPt: boolean): [OffCall, DefCall] {
    const uc = this.userCall ?? 'auto';
    if (userOff) {
      const o = uc === 'auto' ? this.pickOffCall(false, twoPt) : (uc as OffCall);
      return [o, this.pickDefCall(true, twoPt)];
    }
    const d = uc === 'auto' ? this.pickDefCall(false, twoPt) : (uc as DefCall);
    return [this.pickOffCall(true, twoPt), d];
  }

  // Share of each call in the user's history, relative to uniform (0 = no lean).
  private userLean<K extends string>(counts: Record<K, number>, keys: readonly K[]): Record<K, number> {
    const total = keys.reduce((a, k) => a + counts[k], 0) + C.adaptPrior * keys.length;
    return Object.fromEntries(keys.map((k) => [k, (counts[k] + C.adaptPrior) / total - 1 / keys.length])) as Record<K, number>;
  }

  /** The offense's call distribution: the game plan's run/pass and concept mix, optionally countering the user's defense. */
  private offWeights(adapt: boolean, twoPt: boolean): number[] {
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
  private defWeights(adapt: boolean, twoPt: boolean): number[] {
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

  private pickOffCall(adapt: boolean, twoPt = false): OffCall {
    return this.rng.weighted(OFF_CALLS, this.offWeights(adapt, twoPt));
  }

  private pickDefCall(adapt: boolean, twoPt = false): DefCall {
    return this.rng.weighted(DEF_CALLS, this.defWeights(adapt, twoPt));
  }

  /** A throwaway copy for odds estimates: own RNG stream, no log, no injuries, never touches this game. */
  private scratch(): GameSim {
    const s = Object.create(GameSim.prototype) as GameSim;
    Object.assign(s, this);
    s.rng = this.rng.fork('odds', this.oddsSeq++);
    s.oddsMode = true;
    s.recordLog = false;
    s.interactive = false;
    s.callPlays = false;
    s.pending = null;
    s.forced = null;
    s.focus = null;
    s.mid = null;
    s.stage = null;
    s.momentSnap = false;
    s.log = [];
    s.injuries = [];
    s.box = { teams: [emptyTeamBox(), emptyTeamBox()], quarters: [[0, 0, 0, 0], [0, 0, 0, 0]], players: {}, drives: [], scoring: [], injuries: [] };
    const copyTeam = (t: SimTeam): SimTeam => ({ ...t, g: Object.fromEntries(Object.entries(t.g).map(([k, v]) => [k, v.slice()])) as SimTeam['g'] });
    s.teams = [copyTeam(this.teams[0]), copyTeam(this.teams[1])];
    return s;
  }

  private resetScratch(s: GameSim) {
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
  private monteCarlo(userOff: boolean, opt: string, s: GameSim): Odds {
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
      const r = (isPassCall(oc) ? s.passPlay() : s.runPlay())!; // scratch sims have no focus, so plays never pause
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
  private twoPtOdds(userOff: boolean, opt: string): number {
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

  private callDecision(userOff: boolean, twoPt: boolean): Decision {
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

  private twoPointDecision(side: 0 | 1, diff: number, ai: boolean): Decision {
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
        { id: 'kick', label: 'Kick the extra point', p: xp, stats: [{ label: 'Make', value: pct(xp) }, { label: 'Win', value: wpText(wpKick) }], best: wpKick >= wpTwo },
        { id: 'two', label: 'Go for two', p: two, stats: [{ label: 'Convert', value: pct(two) }, { label: 'Win', value: wpText(wpTwo) }], best: wpTwo > wpKick },
      ],
      recommended: ai ? 'two' : 'kick',
      wp: this.winProbFor(side),
    };
  }

  /** One line on what the opponent has shown this game, to help read the call. */
  private scoutingLine(userOff: boolean): string | undefined {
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
  private noteCall(oi: 0 | 1, o: OffCall, d: DefCall, offenseWon: boolean) {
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

  private track(oi: 0 | 1, down: number, toGo: number, pass: boolean, r: PlayResult) {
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

  // ---------- win probability ----------
  secsLeft(): number {
    return this.q <= 4 ? (4 - this.q) * 900 + this.clock : this.clock;
  }

  /** Whether `side` gets the second-half kickoff (the team that kicked off the game). */
  private recv2H(side: 0 | 1): boolean {
    return side !== this.openingReceiver;
  }

  private edge(side: 0 | 1): number {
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

  // ---------- halftime ----------
  private halftimeDecision(stage: 'off' | 'def'): Decision {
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
    picks.push(stage === 'off' ? { id: 'calm', label: 'Stay the course', detail: 'Calm, steady adjustments', cost: 'Small lift only' } : { id: 'none', label: 'No change', detail: 'Keep the current plan', cost: '' });
    const leadTxt = lead > 0 ? `You lead by ${lead}.` : lead < 0 ? `You trail by ${-lead}.` : 'All square.';
    return {
      kind: stage === 'off' ? 'halftimeOff' : 'halftimeDef',
      prompt: stage === 'off' ? `Halftime. ${leadTxt} First, the offense: what's the adjustment?` : 'And on defense?',
      options: picks,
      recommended: picks[0]!.id,
      wp: this.winProbFor(us),
    };
  }

  private applyHalftime(choice: string) {
    const H = S.halftime;
    const us = this.userSide();
    const them = us === 0 ? 1 : 0;
    const t = this.teams[us];
    const mU = this.mods[us];
    const mT = this.mods[them];
    const lead = this.score[us] - this.score[them];
    const labels: Record<string, string> = {
      protect: 'extra blockers in protection', hot: 'blitz beaters installed', run: 'lean on the run', pass: 'open it up', fiery: 'fiery speech', calm: 'calm adjustments',
      stopRun: 'commit to stopping the run', takeDeep: 'take away the deep ball', double: 'double the top receiver', spy: 'spy the quarterback', heat: 'turn up the heat',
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

  // ---------- injuries ----------
  private injuryCheck(players: SimPlayer[], sides: (0 | 1)[]) {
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

  private injure(p: SimPlayer, side: 0 | 1) {
    const [desc, lo, hi] = this.rng.pick(INJURIES);
    let weeks = this.rng.int(lo, hi);
    if (this.rng.chance(0.28)) weeks = 0; // out for the game only
    this.injuries.push({ pid: p.id, side, weeks, desc });
    const t = this.teams[side];
    for (const pos in t.g) {
      const arr = t.g[pos as Pos];
      const i = arr.indexOf(p);
      if (i >= 0) arr.splice(i, 1);
    }
    const txt = `${p.name} (${t.abbrev} ${p.pos}) injured — ${desc}${weeks === 0 ? ', out for the game' : weeks >= 17 ? ', likely out for the season' : `, est. ${weeks} wk`}.`;
    this.box.injuries.push(txt);
    if (this.talk) this.say('   ' + txt);
  }
}

/** A snap in progress: what the post-play bookkeeping needs, kept across a pause for a player moment. */
interface MidSnap {
  startBall: number;
  startDown: number;
  startToGo: number;
  oi: 0 | 1;
  pass: boolean;
  offCall: OffCall | null;
  defCall: DefCall | null;
}

/** A dropback before the throw (player moments pause here). Ids, not objects, so it survives a snapshot. */
interface PassStage {
  kind: 'pass';
  concept: Concept;
  blitz: boolean;
  man: boolean;
  pressured: boolean;
  hurried: boolean;
  step: 'pocket' | 'read';
  cands: { pid: PlayerId; did: number; open: number; seen: number; air: number }[]; // open = truth, seen = the QB's read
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

interface PlayResult {
  kind: 'run' | 'complete' | 'incomplete' | 'sack' | 'td' | 'turnover';
  yards: number;
  stops: boolean;
  undo: (() => void)[];
  air?: number;
}
