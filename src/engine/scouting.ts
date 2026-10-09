// User scouting actions and the staff's auto-scouting policy. Points go greedily to the prospect
// with the highest priority per point, with diminishing returns on repeat looks at the same player.
// Every point is a look by one of our scouts (scouts.ts); workouts, medicals and the scouts' track
// record live here too.
import { CONFIG } from './config/balance';
import { consensusBoard, needBonus, projectedPicks } from './offseason/draft';
import { perceivedOverall, scoutRead, type Estimate } from './perception';
import { pickScout, scoutAsk, scoutById, scoutMarket, SCOUT_GONE, teamScouts } from './scouts';
import { staffBudget, staffPayroll } from './staff/staff';
import type { AutoScoutFocus, AutoScoutSettings, League, Player, Pos, Scout, ScoutRecord } from './types';
import { isSpecialist, sportOf } from './sport';
import { intelFor, intelOf } from './intel';
import type { ScoutId, TeamId } from './ids';

const S = CONFIG.scouting;

export function autoScoutSettings(league: League): AutoScoutSettings {
  return { ...S.defaults, ...league.settings.autoScout };
}

export function setAutoScout(league: League, patch: Partial<AutoScoutSettings>): void {
  league.settings.autoScout = { ...autoScoutSettings(league), ...patch };
}

/** Spend points on a player. The look goes to `scoutId` if given, else to the best-placed scout (a specialist, or a cross-check). */
export function applyScout(league: League, p: Player, pts = 1, scoutId?: ScoutId): boolean {
  if (league.scoutPoints < pts) return false;
  const s = scoutId !== undefined ? teamScouts(league).find((x) => x.id === scoutId) : pickScout(league, p);
  if (scoutId !== undefined && !s) return false;
  league.scoutPoints -= pts;
  const it = intelFor(league, p.id);
  it.points += pts;
  if (s) {
    it.looks ??= {};
    it.looks[s.id] = (it.looks[s.id] ?? 0) + pts;
  }
  return true;
}

// ---------- workouts and medicals (per draft class, limited slots) ----------

const classFlagged = (l: League, f: 'workout' | 'medical') => Object.values(l.players).filter((p) => p.status === 'prospect' && intelOf(l, p.id)[f]).length;

export function workoutsLeft(l: League): number {
  return CONFIG.scouts.workout.slots - classFlagged(l, 'workout');
}

export function medicalsLeft(l: League): number {
  return CONFIG.scouts.medical.slots - classFlagged(l, 'medical');
}

/** Bring a prospect in for a private workout: a much closer look, and part of the college-tape misread falls away for us. */
export function applyWorkout(l: League, p: Player): string | null {
  const W = CONFIG.scouts.workout;
  if (p.status !== 'prospect') return 'Only draft prospects come in for workouts.';
  if (intelOf(l, p.id).workout) return 'Already worked him out.';
  if (workoutsLeft(l) <= 0) return `All ${W.slots} workout slots for this class are used.`;
  if (l.scoutPoints < W.cost) return 'Not enough scouting points.';
  l.scoutPoints -= W.cost;
  intelFor(l, p.id).workout = true;
  return null;
}

/** Our doctors examine a prospect: durability and how he handles pain stop being a guess. */
export function applyMedical(l: League, p: Player): string | null {
  const M = CONFIG.scouts.medical;
  if (p.status !== 'prospect') return 'Only draft prospects get pre-draft medicals.';
  if (intelOf(l, p.id).medical) return 'Already examined.';
  if (medicalsLeft(l) <= 0) return `All ${M.slots} medical slots for this class are used.`;
  if (l.scoutPoints < M.cost) return 'Not enough scouting points.';
  l.scoutPoints -= M.cost;
  const it = intelFor(l, p.id);
  it.medical = true;
  it.revealed.injuryProne = true;
  it.revealed.toughness = true;
  return null;
}

// ---------- the scouting staff ----------

export function hireScoutProblem(l: League, s: Scout): string | null {
  if (s.teamId !== null) return 'He is not on the market.';
  if (teamScouts(l).length >= CONFIG.scouts.max) return `You can employ ${CONFIG.scouts.max} scouts. Let one go first.`;
  if (staffPayroll(l, l.userTeamId) + scoutAsk(l, s) > staffBudget(l)) return 'Not enough room in the staff budget.';
  return null;
}

export function applyHireScout(l: League, id: number): string | null {
  const s = scoutMarket(l).find((x) => x.id === id);
  if (!s) return 'He has taken another job.';
  const why = hireScoutProblem(l, s);
  if (why) return why;
  s.salary = scoutAsk(l, s);
  s.teamId = l.userTeamId;
  return null;
}

/** Let a scout go. His past looks still count in our reads; his salary stops. */
export function applyFireScout(l: League, id: number): string | null {
  const s = teamScouts(l).find((x) => x.id === id);
  if (!s) return 'He does not work for you.';
  s.teamId = SCOUT_GONE;
  return null;
}

/** Extend a scout for two more years at his current asking price. */
export function applyExtendScout(l: League, id: number): string | null {
  const s = teamScouts(l).find((x) => x.id === id);
  if (!s) return 'He does not work for you.';
  const ask = scoutAsk(l, s);
  if (staffPayroll(l, l.userTeamId) - s.salary + ask > staffBudget(l)) return 'Not enough room in the staff budget.';
  s.salary = ask;
  s.years += CONFIG.scouts.extendYears;
  return null;
}

// ---------- track record ----------

/** After the draft (before any development): each scout's read on every drafted player he looked at enough, for his track record. */
export function applyRecordScoutReads(l: League, season: number): void {
  l.scoutRecords ??= [];
  if (l.scoutRecords.some((r) => r.season === season)) return;
  for (const p of Object.values(l.players)) {
    const looks = intelOf(l, p.id).looks;
    if (p.draft?.season !== season || !looks) continue;
    for (const id in looks) {
      const n = looks[id]!;
      const s = scoutById(l, Number(id));
      if (!s || n < CONFIG.scouts.recordMin) continue;
      const r = scoutRead(l, s, p);
      l.scoutRecords.push({ scoutId: s.id, playerId: p.id, season, looks: n, ovr: Math.round(r.ovr.mean * 10) / 10, pot: Math.round(r.pot.mean * 10) / 10 });
    }
  }
}

export interface TrackRow {
  rec: ScoutRecord;
  p: Player;
  now: Estimate | null; // our read today, once he has NFL film
}

/** A scout's drafted players: what he said on draft day next to what we see now. */
export function scoutTrackRecord(l: League, scoutId: ScoutId): TrackRow[] {
  const out: TrackRow[] = [];
  for (const rec of l.scoutRecords ?? []) {
    if (rec.scoutId !== scoutId) continue;
    const p = l.players[rec.playerId];
    if (!p || !p.draft) continue;
    out.push({ rec, p, now: p.experience >= 1 ? perceivedOverall(l, l.userTeamId, p) : null });
  }
  return out.sort((a, b) => b.rec.season - a.rec.season || b.rec.ovr - a.rec.ovr);
}

/**
 * How a scout's draft-day reads compare with how his players turned out, relative to the rest of the staff
 * (everyone's players develop, so only the difference says anything). Null until he has enough seasoned picks.
 */
export function scoutLean(l: League, scoutId: ScoutId, minSeasons: number = CONFIG.scouts.leanSeasons, minPlayers: number = CONFIG.scouts.leanPlayers): { n: number; lean: number } | null {
  const gaps = new Map<number, number[]>();
  for (const rec of l.scoutRecords ?? []) {
    const p = l.players[rec.playerId];
    if (!p || !p.draft || p.experience < minSeasons) continue;
    const g = perceivedOverall(l, l.userTeamId, p).mean - rec.ovr;
    const arr = gaps.get(rec.scoutId) ?? [];
    arr.push(g);
    gaps.set(rec.scoutId, arr);
  }
  const mine = gaps.get(scoutId);
  if (!mine || mine.length < minPlayers) return null;
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const all = [...gaps.values()].flat();
  // Positive lean: his reads ran high (players came in under what he said) compared with the staff.
  return { n: mine.length, lean: Math.round((avg(all) - avg(mine)) * 10) / 10 };
}

/** What an interview reveals: character and the makeup traits a conversation shows. */
const INTERVIEW_REVEALS = ['character', 'workEthic', 'coachability', 'leadership', 'ego', 'competitiveness'] as const;

export function applyInterview(league: League, p: Player): boolean {
  if (intelOf(league, p.id).interviewed || league.scoutPoints < CONFIG.league.interviewCost) return false;
  league.scoutPoints -= CONFIG.league.interviewCost;
  const it = intelFor(league, p.id);
  it.interviewed = true;
  for (const t of INTERVIEW_REVEALS) it.revealed[t] = true;
  return true;
}

export interface PickWindow {
  overall: number;
  round: number;
  from: TeamId; // original owner of the pick
  best: number; // earliest plausible overall slot
  worst: number; // latest plausible overall slot
  center: number; // expected slot on the remaining consensus board
  sd: number; // board slots; prospects slide and get reached
}

/** Where each of our remaining picks should land on the remaining consensus board. */
export function userPickWindows(league: League): PickWindow[] {
  const made = league.draft?.log.length ?? 0;
  return projectedPicks(league, league.userTeamId).map(({ pick, overall, best, worst }) => {
    const center = Math.max(1, overall - made);
    return { overall, round: pick.round, from: pick.originalTeam, best, worst, center, sd: S.rangeWidthMin + S.rangeWidthFrac * center };
  });
}

/** The pick a prospect at this consensus rank is most likely to be in play for, if any. */
export function pickInRange(windows: PickWindow[], rank: number): PickWindow | null {
  let best: PickWindow | null = null;
  let bestZ: number = S.rangeBadgeSds;
  for (const w of windows) {
    const z = Math.abs(rank - w.center) / w.sd;
    if (z <= bestZ) {
      bestZ = z;
      best = w;
    }
  }
  return best;
}

function priorities(league: League, focus: AutoScoutFocus): { p: Player; w: number }[] {
  const board = consensusBoard(league);
  const windows = focus === 'range' ? userPickWindows(league) : [];
  // With no picks left there's no range to work; fall back to the top of the board.
  const mode: AutoScoutFocus = focus === 'range' && windows.length === 0 ? 'top' : focus;
  const needs = new Map<Pos, number>();
  const needOf = (pos: Pos) => {
    let n = needs.get(pos);
    if (n === undefined) needs.set(pos, (n = needBonus(league, league.userTeamId, pos)));
    return n;
  };
  return board.map((p, i) => {
    const rank = i + 1;
    let w: number;
    if (mode === 'range') {
      w = 0;
      for (const win of windows) {
        const z = (rank - win.center) / win.sd;
        w += Math.exp(-0.5 * z * z) / win.round;
      }
      w *= 1 + S.rangeNeedTilt * needOf(p.pos);
    } else if (mode === 'needs') w = Math.exp(-rank / S.needDecay) * (1 + needOf(p.pos));
    else w = Math.exp(-rank / S.topDecay);
    if (isSpecialist(sportOf(league), p.pos)) w *= S.specialistMult;
    if (intelOf(league, p.id).tag) w = (w + S.targetBase) * S.targetMult;
    return { p, w };
  });
}

export interface AutoScoutResult {
  points: number;
  prospects: number;
  interviews: number;
}

/** Spend the user's points above the reserve on the current draft class. Deterministic; no RNG. */
export function applyAutoScout(league: League): AutoScoutResult {
  const cfg = autoScoutSettings(league);
  const res: AutoScoutResult = { points: 0, prospects: 0, interviews: 0 };
  let budget = league.scoutPoints - cfg.reserve;
  if (budget <= 0) return res;
  const pri = priorities(league, cfg.focus);
  const cost = CONFIG.league.interviewCost;
  const touched = new Set<number>();
  while (budget > 0) {
    let best: Player | null = null;
    let bestGain = 0;
    let interview = false;
    for (const { p, w } of pri) {
      if (w <= 0) continue;
      const it = intelOf(league, p.id);
      if (it.points < S.maxPerProspect) {
        const g = w / (1 + it.points);
        if (g > bestGain) [best, bestGain, interview] = [p, g, false];
      }
      if (cfg.interviews && !it.interviewed && it.points >= S.interviewMinScout && budget >= cost) {
        const g = (w * S.interviewValue) / (1 + S.interviewMinScout);
        if (g > bestGain) [best, bestGain, interview] = [p, g, true];
      }
    }
    if (!best) break;
    if (interview) {
      applyInterview(league, best);
      budget -= cost;
      res.points += cost;
      res.interviews++;
    } else {
      applyScout(league, best);
      budget--;
      res.points++;
    }
    touched.add(best.id);
  }
  res.prospects = touched.size;
  return res;
}
