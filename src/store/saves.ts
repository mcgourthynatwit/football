// Where saves live. The durable copy is the local SQLite file behind /api/saves (see
// server/saves-plugin.ts). IndexedDB is a fast local cache and the fallback when that server isn't
// running (a static build, or the dev server was stopped mid-session). Every write goes to both;
// reads and lists take whichever copy is newer and push browser-only changes up to SQLite.
import type { League } from '../engine/types';
import { db, type SaveRow } from './db';

export type SaveMeta = Omit<SaveRow, 'data'>;

const API = '/api/saves';
let server: Promise<boolean> | null = null;

/** Is the SQLite save server reachable? Re-checked after any failure. */
function hasServer(): Promise<boolean> {
  return (server ??= fetch(API)
    .then((r) => r.ok && (r.headers.get('content-type') ?? '').includes('json'))
    .catch(() => false));
}

function lost() {
  server = null; // probe again next time: the server may come back
}

async function putRemote(row: SaveRow): Promise<void> {
  const r = await fetch(`${API}/${encodeURIComponent(row.id)}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-save-name': encodeURIComponent(row.name),
      'x-save-summary': encodeURIComponent(row.summary),
      'x-save-updated': String(row.updatedAt),
    },
    body: JSON.stringify(row.data),
  });
  if (!r.ok) throw new Error(`save failed: ${r.status}`);
}

/** Merge the two save lists: the newer copy of each save wins; browser-newer ones need uploading. */
export function mergeSaveLists(local: SaveMeta[], remote: SaveMeta[]): { list: SaveMeta[]; upload: string[] } {
  const byId = new Map(remote.map((m) => [m.id, m]));
  const upload: string[] = [];
  for (const m of local) {
    const r = byId.get(m.id);
    if (!r || m.updatedAt > r.updatedAt) {
      byId.set(m.id, m);
      upload.push(m.id);
    }
  }
  return { list: [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt), upload };
}

async function localList(): Promise<SaveMeta[]> {
  const rows = await db.saves.orderBy('updatedAt').reverse().toArray();
  return rows.map(({ data: _d, ...rest }) => rest);
}

export const saves = {
  async list(): Promise<SaveMeta[]> {
    const local = await localList();
    if (!(await hasServer())) return local;
    try {
      const remote = (await (await fetch(API)).json()) as SaveMeta[];
      const { list, upload } = mergeSaveLists(local, remote);
      for (const id of upload) {
        const row = await db.saves.get(id);
        if (row) await putRemote(row);
      }
      return list;
    } catch {
      lost();
      return local;
    }
  },

  async get(id: string): Promise<SaveRow | undefined> {
    const local = await db.saves.get(id);
    if (!(await hasServer())) return local;
    try {
      const r = await fetch(`${API}/${encodeURIComponent(id)}`);
      if (r.status === 404) {
        if (local) await putRemote(local);
        return local;
      }
      if (!r.ok) throw new Error(String(r.status));
      const remote = (await r.json()) as SaveRow;
      if (local && local.updatedAt > remote.updatedAt) {
        await putRemote(local);
        return local;
      }
      await db.saves.put(remote);
      return remote;
    } catch {
      lost();
      return local;
    }
  },

  /** Write-through: browser first (fast, survives the server being down), then SQLite. */
  async put(row: { id: string; name: string; updatedAt: number; summary: string; data: League }): Promise<void> {
    await db.saves.put(row);
    if (!(await hasServer())) return;
    try {
      await putRemote(row);
    } catch {
      lost();
    }
  },

  async delete(id: string): Promise<void> {
    await db.saves.delete(id);
    if (!(await hasServer())) return;
    try {
      await fetch(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      lost();
    }
  },

  /** Where saves are going right now, for the UI. */
  async location(): Promise<'sqlite' | 'browser'> {
    return (await hasServer()) ? 'sqlite' : 'browser';
  },
};
