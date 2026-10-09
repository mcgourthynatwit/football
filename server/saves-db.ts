// Durable save storage: one SQLite file on disk (Node's built-in node:sqlite, no dependency).
// A save's league is stored as the JSON text the browser sent, so it's never parsed here.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface SaveMeta {
  id: string;
  name: string;
  updatedAt: number;
  summary: string;
}

export type SavesDb = ReturnType<typeof openSavesDb>;

export function openSavesDb(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS saves (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      summary TEXT NOT NULL,
      data TEXT NOT NULL
    );
  `);
  const q = {
    list: db.prepare('SELECT id, name, updated_at AS updatedAt, summary FROM saves ORDER BY updated_at DESC'),
    get: db.prepare('SELECT id, name, updated_at AS updatedAt, summary, data FROM saves WHERE id = ?'),
    // Last write wins by the save's own clock, so a slow request can't overwrite a newer save.
    put: db.prepare(`
      INSERT INTO saves (id, name, updated_at, summary, data) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at, summary = excluded.summary, data = excluded.data
      WHERE excluded.updated_at >= saves.updated_at
    `),
    del: db.prepare('DELETE FROM saves WHERE id = ?'),
  };
  return {
    list: () => q.list.all() as unknown as SaveMeta[],
    get: (id: string) => q.get.get(id) as unknown as (SaveMeta & { data: string }) | undefined,
    /** Returns false when a newer copy is already stored (the write is ignored). */
    put: (m: SaveMeta, data: string) => Number(q.put.run(m.id, m.name, m.updatedAt, m.summary, data).changes) > 0,
    delete: (id: string) => void q.del.run(id),
    close: () => db.close(),
  };
}
