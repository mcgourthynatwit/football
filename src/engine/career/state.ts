// Player career (§13): the career player, his meters and his log. No flow imports, so events and
// activities can use it without a cycle. Hooks for core systems live in hooks.ts.
import { CONFIG } from '../config/balance';
import { clamp } from '../core/rng';
import { applyMoraleChange } from '../morale';
import { posOverall } from '../ratings';
import type { Career, CareerLogEntry, League, Player } from '../types';
import { sportOf } from '../sport';
import type { PlayerId, TeamId } from '../ids';

const K = CONFIG.career;

export function careerPlayer(l: League): Player | null {
  return l.career ? (l.players[l.career.playerId] ?? null) : null;
}

/** The career player's team, or null while he's a free agent (or retired). */
export function careerTeamId(l: League): TeamId | null {
  const p = careerPlayer(l);
  return p && p.status === 'active' ? p.teamId : null;
}

export type Meter = 'trust' | 'chem' | 'fame' | 'health';

/** Move meters (0–100), cash ($K, never below 0) and happiness (the player's morale, as a fading mood event). */
export function adjustCareer(l: League, d: Partial<Record<Meter | 'cash', number>> & { happy?: number; why?: string }) {
  const c = l.career;
  if (!c) return;
  for (const k of ['trust', 'chem', 'fame', 'health'] as const) if (d[k]) c[k] = clamp(c[k] + d[k]!, 0, 100);
  if (d.cash) c.cash = Math.max(0, Math.round(c.cash + d.cash));
  const p = careerPlayer(l);
  if (d.happy && p) applyMoraleChange(l, p, d.happy, d.why ?? 'Life');
}

export function careerLog(l: League, text: string, icon: string, tone?: CareerLogEntry['tone']) {
  const c = l.career;
  if (!c) return;
  c.log.unshift({ season: l.season, week: l.week, phase: l.phase, text, icon, ...(tone ? { tone } : {}) });
  if (c.log.length > 200) c.log.length = 200;
}

/**
 * Move the career player's true ceiling (hidden). Only counts before his peak: from a year out,
 * progression resets potential to his overall every offseason. Gains share a lifetime cap.
 * Returns the change actually applied.
 */
export function adjustCeiling(l: League, delta: number): number {
  const c = l.career;
  const p = careerPlayer(l);
  if (!c || !p || p.age + 1 >= sportOf(l).peakAge[p.pos]) return 0;
  const C = K.ceiling;
  const d = delta > 0 ? Math.min(delta, Math.max(0, C.lifetimeCap - c.ceilingGain)) : delta;
  const before = p.potential;
  p.potential = clamp(p.potential + d, posOverall(sportOf(l), p.ratings, p.pos), CONFIG.dev.ratingMax);
  const applied = p.potential - before;
  if (applied > 0) c.ceilingGain += applied;
  return applied;
}

export function newCareer(playerId: PlayerId, season: number, fame: number): Career {
  const m = K.startMeters;
  return {
    playerId,
    startSeason: season,
    energy: K.energyOffseason,
    trust: m.trust,
    chem: m.chem,
    fame,
    health: m.health,
    cash: K.startCash,
    film: null,
    trained: {},
    trend: {},
    owned: [],
    counts: {},
    log: [],
    grades: [],
    recent: [],
    ceilingGain: 0,
    level: 'key',
    timer: true,
  };
}
