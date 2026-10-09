// Owner mode (§14) hooks called from core systems (morale, perception, staff, events, season flow).
// Dependency-free on purpose, like career/hooks.ts: morale and events import it without a cycle.
import { clamp } from '../core/rng';
import type { BudgetKey, League, OwnerState } from '../types';

export const isOwnerMode = (l: League): boolean => l.mode === 'owner' && !!l.owner && l.owner.teamId === l.userTeamId;

export function ownerOf(l: League): OwnerState | null {
  return isOwnerMode(l) ? l.owner! : null;
}

export function budgetLevel(o: OwnerState, key: BudgetKey): number {
  return clamp(o.budgets[key], 0, 3);
}

/** Coach-mode events that have the owner on the other end of the phone. They make no sense when you are the owner. */
export const OWNER_VOICE_EVENTS: ReadonlySet<string> = new Set(['owner_meddle', 'ultimatum']);
