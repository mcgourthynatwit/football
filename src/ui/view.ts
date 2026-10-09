// UI-side helpers. Anything shown about ratings goes through the user's PERCEPTION, never truth.
import { confidenceDots, MEDIA, perceivedOverall, perceivedPotential, range80, type Estimate } from '../engine/perception';
import { moodLabel, moodReport, type MoodReport } from '../engine/morale';
import { eta } from '../engine/club/farm';
import { perceivedArchetype, projectionTier, scoutingNotes, type Note, type Tier } from '../engine/prospect-report';
import type { Archetype } from '../engine/archetypes';
import { perceivedDev, personas, type DevRead, type Persona } from '../engine/makeup';
import { letterGrade, playerGradeOf } from '../engine/ratings';
import { NO_USER, type League, type Player, type Pos, type Team } from '../engine/types';
import { schemeFor } from '../engine/staff/staff';
import { sportOf, type Sport, type StatKey, type StatLine } from '../engine/sport';
import { type Fit, type Scheme, schemeFit } from '../engine/staff/model';
import { capHit } from '../engine/cap';
import type { TeamId } from '../engine/ids';

/**
 * Whose read we show: the user's front office; in a player career, his own team's coaches (the media
 * while he's a free agent); the media before a franchise is picked.
 */
export function viewer(l: League): TeamId {
  if (l.career) {
    const p = l.players[l.career.playerId];
    return p && p.status === 'active' && p.teamId !== null ? p.teamId : MEDIA;
  }
  return l.userTeamId === NO_USER ? MEDIA : l.userTeamId;
}

export function ovrEst(l: League, p: Player): Estimate {
  return perceivedOverall(l, viewer(l), p);
}
export function potEst(l: League, p: Player): Estimate {
  return perceivedPotential(l, viewer(l), p);
}

/** Playing style as our staff reads it (can be wrong for prospects and strangers). */
export function archetypeEst(l: League, p: Player): Archetype {
  return perceivedArchetype(l, viewer(l), p);
}

/** The media's projection: the public consensus label. */
export function consensusTier(l: League, p: Player): Tier {
  return projectionTier(l, MEDIA, p);
}
export function ourTier(l: League, p: Player): Tier {
  return projectionTier(l, viewer(l), p);
}

/** Development outlook and personas as our staff reads them (null / empty until we know enough). */
export function devRead(l: League, p: Player): DevRead | null {
  return perceivedDev(l, viewer(l), p);
}
export function personasOf(l: League, p: Player): Persona[] {
  return personas(l, viewer(l), p);
}

export function notesOn(l: League, p: Player): Note[] {
  return scoutingNotes(l, viewer(l), p);
}

/** A specific front office's read (the franchise picker shows each team's own view of its roster). */
export function ovrEstAs(l: League, teamId: TeamId, p: Player): Estimate {
  return perceivedOverall(l, teamId, p);
}
export function potEstAs(l: League, teamId: TeamId, p: Player): Estimate {
  return perceivedPotential(l, teamId, p);
}

/**
 * A read as a grade with its 80% range and confidence. Overall and potential use the player scale (A++ superstar
 * down to F); single attributes (`attr`) keep the plain letter scale, so A++ stays reserved for whole players.
 */
export function gradeInfo(e: Estimate, attr = false) {
  const [lo, hi] = range80(e);
  if (attr) return { letter: letterGrade(e.mean), label: '', lo, hi, dots: confidenceDots(e.sd), loL: letterGrade(lo), hiL: letterGrade(hi) };
  const g = playerGradeOf(e.mean);
  return { letter: g.letter, label: g.label, lo, hi, dots: confidenceDots(e.sd), loL: playerGradeOf(lo).letter, hiL: playerGradeOf(hi).letter };
}

export function money(k: number): string {
  if (Math.abs(k) >= 1000) return `$${(k / 1000).toFixed(1)}M`;
  return `$${Math.round(k)}K`;
}

export function teamName(t: Team) {
  return `${t.city} ${t.name}`;
}

export function pname(p: Player) {
  return `${p.first} ${p.last}`;
}

export function hit(p: Player) {
  return capHit(p.contract);
}

export function gradeTone(letter: string): string {
  if (letter === 'A++') return 'text-accent';
  if (letter.startsWith('A')) return 'text-good';
  if (letter.startsWith('B')) return 'text-info';
  if (letter.startsWith('C')) return 'text-fg';
  if (letter.startsWith('D')) return 'text-warn';
  return 'text-bad';
}

export function phaseLabel(l: League): string {
  switch (l.phase) {
    case 'regular':
      return `Week ${l.week}`;
    case 'playoffs':
      return ['', 'Wild Card', 'Divisional', 'Conf. Championship', l.champName][l.week - 18] ?? 'Playoffs';
    case 'seasonEnd':
      return 'Season Review';
    case 'resign':
      return 'Re-sign Period';
    case 'freeAgency':
      return `Free Agency · Day ${l.faDay}`;
    case 'draft':
      return 'Draft';
    case 'preseason':
      return 'Training Camp';
    case 'fired':
      return l.mode === 'owner' ? 'Forced Sale' : 'Unemployed';
  }
}

export function moraleLabel(m: number): { label: string; tone: 'good' | 'neutral' | 'warn' | 'bad' } {
  return moodLabel(m);
}

/** Mood breakdown: grievances and fixes as the player voices them; never raw prefs or traits. */
export function mood(l: League, p: Player): MoodReport {
  return moodReport(l, p);
}

const orderBySport = new WeakMap<Sport, Record<Pos, number>>();
/** Position rank in the sport's listing order, for sorting. */
export function posOrder(l: League): Record<Pos, number> {
  const sp = sportOf(l);
  let o = orderBySport.get(sp);
  if (!o) orderBySport.set(sp, (o = Object.fromEntries(sp.positions.map((p, i) => [p, i])) as Record<Pos, number>));
  return o;
}

/** A position filter: every position, or one. */
export function posOptions(l: League): { value: Pos | 'ALL'; label: string }[] {
  return [{ value: 'ALL', label: 'All positions' }, ...sportOf(l).positions.map((p) => ({ value: p, label: p }))];
}

/** Every stat summed over several lines (a career, a team). */
export function sumLines(sp: Sport, lines: readonly StatLine[]): StatLine {
  const out = sp.stats.empty();
  for (const line of lines) for (const k in out) out[k as StatKey] += line[k as StatKey];
  return out;
}

/** "Quarterback". */
export const posName = (l: League, pos: Pos): string => sportOf(l).posNames[pos];

/** Scheme fit as our staff reads the player's style (a misread style means a misread fit). */
export function fitEst(l: League, p: Player, teamId: TeamId | null = p.teamId): { fit: Fit; scheme: Scheme | null } {
  const scheme = schemeFor(l, teamId, p.pos);
  if (!scheme) return { fit: 0, scheme: null };
  return { fit: schemeFit(scheme, p.pos, archetypeEst(l, p).id), scheme };
}

/** How many of a team's starters would fit (or clash with) a scheme, by `by`'s read of their styles (default: ours). */
export function rosterFitEst(l: League, tid: TeamId, scheme: Scheme | null, by: TeamId = viewer(l)): { fit: number; poor: number; n: number } {
  const out = { fit: 0, poor: 0, n: 0 };
  const t = l.teams[tid];
  if (!scheme || !t) return out;
  const sp = sportOf(l);
  for (const pos of sp.positions) {
    if (sp.staff.sideOf[pos] !== scheme.side) continue;
    for (const id of t.depth[pos].slice(0, sp.starters[pos])) {
      const p = l.players[id];
      if (!p) continue;
      const f = schemeFit(scheme, pos, perceivedArchetype(l, by, p).id);
      out.n++;
      if (f > 0) out.fit++;
      if (f < 0) out.poor++;
    }
  }
  return out;
}

/** When a viewer expects a prospect ready for the majors (club/farm.ts): "2029", "2029–30", "Ready", or "—" when it
 * doesn't project him there. */
export function etaText(l: League, p: Player, by: TeamId = viewer(l)): string {
  const e = eta(l, by, p);
  if (e === 'ready') return 'Ready';
  if (!e) return '—';
  return e[0] === e[1] ? String(e[0]) : `${e[0]}–${String(e[1]).slice(-2)}`;
}
