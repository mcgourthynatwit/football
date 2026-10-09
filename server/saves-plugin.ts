// Vite plugin: serves /api/saves from a local SQLite file for `npm run dev` and `vite preview`.
//   GET    /api/saves       list of save metadata
//   GET    /api/saves/:id   { id, name, updatedAt, summary, data }
//   PUT    /api/saves/:id   body = league JSON; metadata in x-save-name / x-save-summary / x-save-updated
//   DELETE /api/saves/:id
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { openSavesDb, type SavesDb } from './saves-db';

const MAX_BODY = 200 * 1024 * 1024; // bytes; a multi-decade league is well under this
const ID = /^[\w.-]{1,120}$/;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new Error('save too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

function send(res: ServerResponse, status: number, body?: string) {
  res.statusCode = status;
  if (body !== undefined) res.setHeader('content-type', 'application/json');
  res.end(body);
}

export function handleSaves(db: SavesDb) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const id = decodeURIComponent((req.url ?? '/').split('?')[0]!.replace(/^\//, ''));
      if (!id) return req.method === 'GET' ? send(res, 200, JSON.stringify(db.list())) : send(res, 405);
      if (!ID.test(id)) return send(res, 400, JSON.stringify({ error: 'bad save id' }));
      if (req.method === 'GET') {
        const row = db.get(id);
        if (!row) return send(res, 404, JSON.stringify({ error: 'not found' }));
        const { data, ...meta } = row;
        // Splice the stored JSON in as-is rather than parsing a multi-MB league.
        return send(res, 200, `${JSON.stringify(meta).slice(0, -1)},"data":${data}}`);
      }
      if (req.method === 'PUT') {
        const data = await readBody(req);
        const updatedAt = Number(req.headers['x-save-updated']);
        if (!data.startsWith('{') || !Number.isFinite(updatedAt)) return send(res, 400, JSON.stringify({ error: 'bad save' }));
        const header = (k: string) => decodeURIComponent(String(req.headers[k] ?? ''));
        const stored = db.put({ id, name: header('x-save-name'), summary: header('x-save-summary'), updatedAt }, data);
        return send(res, 200, JSON.stringify({ stored }));
      }
      if (req.method === 'DELETE') {
        db.delete(id);
        return send(res, 204);
      }
      send(res, 405);
    } catch (e) {
      send(res, 500, JSON.stringify({ error: String(e) }));
    }
  };
}

/** Saves live in `data/football.sqlite` under the project root (override with FOOTBALL_DB). */
export function sqliteSaves(file = process.env.FOOTBALL_DB ?? 'data/football.sqlite'): Plugin {
  let db: SavesDb | null = null;
  const mount = (root: string, use: (path: string, fn: ReturnType<typeof handleSaves>) => void) => {
    // Vitest spins up a Vite server too; tests must never touch the real save file.
    if (process.env.VITEST) return;
    db ??= openSavesDb(resolve(root, file));
    use('/api/saves', handleSaves(db));
  };
  return {
    name: 'sqlite-saves',
    configureServer(server) {
      mount(server.config.root, (p, fn) => server.middlewares.use(p, (req, res) => void fn(req, res)));
    },
    configurePreviewServer(server) {
      mount(server.config.root, (p, fn) => server.middlewares.use(p, (req, res) => void fn(req, res)));
    },
  };
}
