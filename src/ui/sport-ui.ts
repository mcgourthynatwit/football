// The sport registry's UI half (PLAN §16.3, §16.6 R6): each sport registers its widgets here, from
// src/sports/<sport>/ui, and the generic shell and pages render whatever the league's sport registered. Core's
// Sport (engine/sport.ts) carries the sport's data; this carries its React components, so the engine stays
// free of React.
import type { ComponentType } from 'react';
import type { Game, League, Player } from '../engine/types';

export interface SportUi {
  /** Pages: the user's game live (/watch), the game plan (/plan), team and player stats (/team-stats, /team/:id/stats), the lineup (/depth). */
  Watch: ComponentType;
  GamePlan: ComponentType;
  TeamStats: ComponentType;
  Lineup: ComponentType;
  /** A finished game's report under the scoreboard: box score, scoring, drives, the user's decisions and moments. */
  GameReport: ComponentType<{ l: League; g: Game }>;
  /** Career mode: create a player, and play his game this week. */
  CareerStart: ComponentType<{ league: League; onBack: () => void; onStart: (l: League) => void }>;
  CareerGame: ComponentType;
  /** Position changes, for a sport that has them: the "fits elsewhere" hint and the list of moves. */
  positionChange?: {
    Hint: ComponentType<{ l: League; p: Player; className?: string }>;
    Options: ComponentType<{ l: League; p: Player; onMoved?: () => void }>;
  };
}

/** Every widget a sport must register; registering without one fails. */
const REQUIRED = ['Watch', 'GamePlan', 'TeamStats', 'Lineup', 'GameReport', 'CareerStart', 'CareerGame'] as const satisfies readonly (keyof SportUi)[];

const registry = new Map<string, SportUi>();

export function registerSportUi(sportId: string, ui: SportUi): void {
  const missing = REQUIRED.filter((k) => typeof ui[k] !== 'function');
  if (missing.length) throw new Error(`Sport "${sportId}" registered a UI without ${missing.join(', ')}.`);
  registry.set(sportId, ui);
}

/** The league's sport's widgets. */
export function sportUi(l: { sport: string }): SportUi {
  const ui = registry.get(l.sport);
  if (!ui) throw new Error(`No UI registered for sport "${l.sport}": import src/sports/ui first.`);
  return ui;
}
