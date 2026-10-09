// Player career (§13) hooks called from core systems (depth chart, game form, retirement, free agency).
// Dependency-free on purpose: depth/build/market/flow import it without creating a cycle.
import { CONFIG } from '../config/balance';
import { clamp } from '../core/rng';
import type { League, Player } from '../types';

const K = CONFIG.career;

export function isCareerPlayer(l: League, p: Player): boolean {
  return !!l.career && l.career.playerId === p.id;
}

/** Coach trust on the depth chart: overall points added to the career player's depth score. */
export function careerDepthBonus(l: League, p: Player): number {
  return l.career && l.career.playerId === p.id ? (l.career.trust - 50) * K.depthTrustK : 0;
}

/** Health and happiness on game day, in rating points (constant per game, so it uses no RNG). */
export function careerForm(l: League, p: Player): number {
  const c = l.career;
  if (!c || c.playerId !== p.id) return 0;
  const f = K.form;
  return clamp((c.health - 70) * f.health + (p.morale - 55) * f.happy, -f.max, f.max);
}
