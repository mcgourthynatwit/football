// Single source of truth for the running game.
//
// The League is one mutable object (engine functions mutate it for speed). React can't see those
// mutations, so every write goes through `act` / `runAsync`, which then `commit()`:
//   1. invalidate every engine cache (perception, standings, trade ranks…),
//   2. bump `rev` so every subscribed component re-renders,
//   3. schedule an autosave to IndexedDB.
// UI code must read the league via `useLeague()` and memoize derived data with `useDerived()`,
// which keys on `rev`. Never `useMemo(..., [league])` — the object identity never changes.
//
// A coached game in progress lives here too (`getLive`), outside React, so it survives navigating
// away. `league.live` holds its snapshot: refreshed on every save, so it survives reloads. While a
// game is live, `act` refuses changes unless the caller passes `{ inGame: true }`.
import { useMemo, type DependencyList } from 'react';
import { create } from 'zustand';
import { invalidateCaches } from '../engine/core/cache';
import { createSim } from '../sports/football/match';
import type { GameSim } from '../sports/football/match/game';
import type { Game, League } from '../engine/types';
import { saves } from './saves';
import { ensureStaff } from '../engine/staff/carousel';
import { ensureMakeup } from '../engine/makeup';
import { ensureScouts } from '../engine/scouts';
import { upgradeOwnerSave } from '../engine/owner/owner';
import { computeStandings, recordStr } from '../engine/season/standings';
import { upgradeIntel } from '../engine/intel';
import type { GameId } from '../engine/ids';

export const MAX_COMPARE = 4;
const SAVE_DELAY_MS = 400;
const LIVE_SAVE_MS = 2500; // how often a running game's snapshot is written while it plays
const IN_GAME_MSG = 'Your game is in progress. Finish it before making moves.';

interface AppState {
  league: League | null;
  saveId: string | null;
  rev: number;
  busy: string | null;
  playerModal: number | null;
  toast: string | null;
  compare: number[];
  compareOpen: boolean;
  toggleCompare: (id: number) => void;
  clearCompare: () => void;
  setCompareOpen: (open: boolean) => void;
  setLeague: (l: League | null, saveId: string | null) => void;
  /** Apply a change. Refused (returns undefined) while a game is live, unless `inGame` is set. */
  act: <T>(fn: (l: League) => T, opts?: { inGame?: boolean }) => T | undefined;
  runAsync: (label: string, steps: (l: League) => boolean, maxSteps?: number) => Promise<void>;
  openPlayer: (id: number | null) => void;
  notify: (msg: string | null) => void;
  saveNow: () => Promise<void>;
  liveTick: number; // bumped as the live game advances, for the in-game banner
  /** The coached game in progress, restored from the save if needed. */
  getLive: () => { sim: GameSim; game: Game } | null;
  /** Register a freshly created sim as the live game; locks most actions until `endLive`. */
  startLive: (sim: GameSim, gameId: GameId) => void;
  /** The live game advanced: re-render the banner and schedule a snapshot save. */
  touchLive: (saveSoon?: boolean) => void;
  /** Drop the live game (call inside the act that applies its result). */
  endLive: (l: League) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let liveSim: GameSim | null = null;
// After a refused action, hush the rest of that click: callers often `act(...)` then announce success.
let hushToasts = false;
let liveSaveTimer: ReturnType<typeof setTimeout> | null = null;

function summary(l: League): string {
  const when = `${l.season} ${l.phase === 'regular' ? `Wk ${l.week}` : l.phase}`;
  if (l.career) {
    const p = l.players[l.career.playerId];
    const t = p?.teamId != null ? l.teams[p.teamId] : undefined;
    return `${p?.pos ?? ''} · ${t ? `${t.city} ${t.name}` : l.career.retired ? 'Retired' : 'Free agent'} · ${when}`;
  }
  const t = l.teams[l.userTeamId]!;
  const st = computeStandings(l)[t.id]!;
  return `${t.city} ${t.name} · ${when} · ${recordStr(st)}`;
}

/** The save's display name: coach and team, or the career player. */
export function saveName(l: League): string {
  if (l.career) {
    const p = l.players[l.career.playerId];
    return p ? `${p.first} ${p.last} (${p.pos} career)` : 'Player career';
  }
  return l.coach.name + ' — ' + l.teams[l.userTeamId]!.name + (l.mode === 'owner' ? ' (owner)' : '');
}

export const useStore = create<AppState>((set, get) => {
  /** Publish a mutation: drop stale caches, re-render subscribers, persist soon. */
  const commit = () => {
    invalidateCaches();
    dirty = true;
    set({ rev: get().rev + 1 });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void get().saveNow(), SAVE_DELAY_MS);
  };

  return {
    league: null,
    saveId: null,
    rev: 0,
    busy: null,
    playerModal: null,
    toast: null,
    compare: [],
    compareOpen: false,
    toggleCompare: (id) => {
      const cur = get().compare;
      if (cur.includes(id)) return set({ compare: cur.filter((x) => x !== id) });
      if (cur.length >= MAX_COMPARE) return get().notify(`Compare holds up to ${MAX_COMPARE} players. Remove one first.`);
      set({ compare: [...cur, id] });
    },
    clearCompare: () => set({ compare: [], compareOpen: false }),
    setCompareOpen: (compareOpen) => set({ compareOpen, playerModal: compareOpen ? null : get().playerModal }),
    setLeague: (league, saveId) => {
      if (league) upgradeIntel(league); // intel moved off players onto League.user (R3); first, since the rest read it
      // Saves from before coaching staffs get theirs generated from the league seed.
      if (league) ensureStaff(league);
      if (league) ensureMakeup(league); // and makeup traits / development curves
      if (league) ensureScouts(league); // and the user club's scouts (PLAN §4.5)
      if (league) upgradeOwnerSave(league);
      invalidateCaches();
      dirty = false;
      liveSim = null;
      set({ league, saveId, rev: get().rev + 1, playerModal: null, compare: [], compareOpen: false });
    },
    act: (fn, opts) => {
      const l = get().league;
      if (!l) throw new Error('no league');
      if (l.live && !opts?.inGame) {
        get().notify(IN_GAME_MSG);
        hushToasts = true;
        queueMicrotask(() => (hushToasts = false));
        return undefined;
      }
      try {
        return fn(l);
      } finally {
        // Commit even if fn threw part-way: the object may already be partially mutated.
        commit();
      }
    },
    runAsync: async (label, step, maxSteps = 100) => {
      const l = get().league;
      if (!l) return;
      if (l.live) return get().notify(IN_GAME_MSG);
      set({ busy: label });
      try {
        for (let i = 0; i < maxSteps; i++) {
          const more = step(l);
          commit();
          if (!more) break;
          await new Promise((r) => setTimeout(r, 0));
        }
      } finally {
        set({ busy: null });
        await get().saveNow();
      }
    },
    openPlayer: (id) => set({ playerModal: id }),
    notify: (toast) => {
      if (hushToasts) return;
      set({ toast });
      if (toast) setTimeout(() => get().toast === toast && set({ toast: null }), 4000);
    },
    saveNow: async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const { league, saveId } = get();
      if (!league || !saveId) return;
      if (liveSim && league.live) league.live = liveSim.snapshot(league.live.gameId);
      dirty = false;
      await saves.put({ id: saveId, name: saveName(league), updatedAt: Date.now(), summary: summary(league), data: league });
    },
    liveTick: 0,
    getLive: () => {
      const l = get().league;
      if (!l?.live) return null;
      const game = l.games.find((g) => g.id === l.live!.gameId && !g.played);
      if (liveSim && game) return { sim: liveSim, game };
      if (game) {
        const sim = createSim(l, game, { interactive: l.settings.coachMoments, recordLog: true, playCalls: l.settings.playCalls !== false });
        if (sim.restore(l.live)) {
          liveSim = sim;
          return { sim, game };
        }
      }
      // The snapshot no longer fits (old format, or the game is gone): unlock rather than strand the user.
      // Deferred: this can run during a render, which mustn't set store state.
      l.live = null;
      queueMicrotask(commit);
      return null;
    },
    startLive: (sim, gameId) => {
      const l = get().league;
      if (!l) return;
      liveSim = sim;
      l.live = sim.snapshot(gameId);
      commit();
    },
    touchLive: (saveSoon = false) => {
      dirty = true;
      set({ liveTick: get().liveTick + 1 });
      if (saveSoon) {
        if (liveSaveTimer) clearTimeout(liveSaveTimer);
        liveSaveTimer = null;
        void get().saveNow();
      } else if (!liveSaveTimer) {
        // Throttle, not debounce: a fast game would otherwise never save.
        liveSaveTimer = setTimeout(() => {
          liveSaveTimer = null;
          void get().saveNow();
        }, LIVE_SAVE_MS);
      }
    },
    endLive: (l) => {
      liveSim = null;
      l.live = null;
      if (liveSaveTimer) clearTimeout(liveSaveTimer);
      liveSaveTimer = null;
    },
  };
});

// Don't lose the last few hundred ms of changes when the tab is hidden or closed.
if (typeof window !== 'undefined') {
  const flush = () => {
    if (dirty) void useStore.getState().saveNow();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
}

/** The live league. Re-renders the caller after every committed change. */
export function useLeague(): League {
  useStore((s) => s.rev);
  const l = useStore((s) => s.league);
  if (!l) throw new Error('No league loaded');
  return l;
}

/** Memoize data derived from the league. Recomputes on every committed change and when `deps` change. */
export function useDerived<T>(fn: () => T, deps: DependencyList): T {
  const rev = useStore((s) => s.rev);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(fn, [rev, ...deps]);
}
