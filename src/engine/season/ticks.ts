// The season's ticks (PLAN §16.3, phase runner): points in the calendar where systems run, each handler with an
// explicit order. Core's handlers are listed in season/flow.ts; the user's mode adds its own (modes/). Handlers run in
// ascending order, core first on a tie, so where a mode's work lands is a number, not an import order.
//
// The management tick is decoupled from the match tick: `matchday` runs after each day's games, `week` and
// `regularWeek` once per calendar week however many matchdays it had (football plays one), so a daily sport pays for
// morale, depth charts and the trade market once a week rather than every day.
import { modeOf } from '../modes/mode';
import type { League } from '../types';

export type Tick =
  | 'matchday' // after a day's games are booked
  | 'week' // after a week's games, regular season and postseason
  | 'regularWeek' // ...then, in the regular season only, before the week advances
  | 'newYear' // the league year turns over (seasonEnd → resign)
  | 'preseason' // camp opens: next season's schedule, picks and draft class are in place
  | 'seasonEnd'; // the final is played and the season is in the books

export interface TickHandler {
  id: string;
  order: number;
  run(l: League): void;
}

const merged = new WeakMap<readonly TickHandler[], WeakMap<readonly TickHandler[], readonly TickHandler[]>>();

function withMode(core: readonly TickHandler[], extra: readonly TickHandler[] | undefined): readonly TickHandler[] {
  if (!extra?.length) return core;
  let byExtra = merged.get(core);
  if (!byExtra) merged.set(core, (byExtra = new WeakMap()));
  let list = byExtra.get(extra);
  if (!list) byExtra.set(extra, (list = [...core, ...extra].sort((a, b) => a.order - b.order)));
  return list;
}

/** A tick's handlers for this league, core's and its mode's, in the order they run. */
export function tickHandlers(l: League, tick: Tick, core: readonly TickHandler[]): readonly TickHandler[] {
  return withMode(core, modeOf(l).ticks[tick]);
}

/** Run a tick: core's handlers for it and the mode's, in order. */
export function runTick(l: League, tick: Tick, core: readonly TickHandler[]): void {
  for (const h of tickHandlers(l, tick, core)) h.run(l);
}
