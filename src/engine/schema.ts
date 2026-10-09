// Save format (PLAN §16.3, data model v2): a save is the League as JSON, and every field is required. There are no
// loaders that upgrade older shapes; a save from another version is refused with a reason.
import { registeredSports } from './sport';

export const SAVE_VERSION = 2;

/** Why `data` can't be opened as a save, or null if it can. */
export function saveProblem(data: unknown): string | null {
  if (!data || typeof data !== 'object') return 'Not a save file.';
  const d = data as { version?: unknown; teams?: unknown; players?: unknown; sport?: unknown };
  if (d.version === 1) return 'This save comes from the football-only version of the game (save format 1), which this version cannot open. It still opens in that version.';
  if (d.version !== SAVE_VERSION) return `Unknown save format (${String(d.version)}).`;
  if (!Array.isArray(d.teams) || !d.players || typeof d.players !== 'object') return 'Not a save file.';
  if (!registeredSports().some((s) => s.id === d.sport)) return `This save is for a sport this version doesn't have ("${String(d.sport)}").`;
  return null;
}
