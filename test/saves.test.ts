import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openSavesDb } from '../server/saves-db';
import { handleSaves } from '../server/saves-plugin';
import { mergeSaveLists } from '../src/store/saves';

const meta = (id: string, updatedAt: number) => ({ id, name: `Save ${id}`, summary: 's', updatedAt });

describe('SQLite save store', () => {
  it('stores, lists newest first, reads back and deletes', () => {
    const db = openSavesDb(':memory:');
    db.put(meta('a', 1), '{"x":1}');
    db.put(meta('b', 2), '{"x":2}');
    expect(db.list().map((m) => m.id)).toEqual(['b', 'a']);
    expect(db.get('a')?.data).toBe('{"x":1}');
    db.delete('a');
    expect(db.get('a')).toBeUndefined();
  });

  it('ignores a stale write, so a slow request never overwrites a newer save', () => {
    const db = openSavesDb(':memory:');
    expect(db.put(meta('a', 10), '{"v":"new"}')).toBe(true);
    expect(db.put(meta('a', 5), '{"v":"old"}')).toBe(false);
    expect(db.get('a')?.data).toBe('{"v":"new"}');
  });

  it('persists to disk across reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saves-'));
    const file = join(dir, 'nested', 'football.sqlite');
    const a = openSavesDb(file);
    a.put(meta('keep', 1), '{"ok":true}');
    a.close();
    const b = openSavesDb(file);
    expect(b.get('keep')?.data).toBe('{"ok":true}');
    b.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('save API', () => {
  let server: Server;
  let base = '';
  beforeAll(async () => {
    const handler = handleSaves(openSavesDb(':memory:'));
    // Mounted like Vite does: the /api/saves prefix is stripped before the handler sees the URL.
    server = createServer((req, res) => {
      req.url = req.url!.replace(/^\/api\/saves/, '') || '/';
      void handler(req, res);
    });
    await new Promise<void>((ok) => server.listen(0, ok));
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/saves`;
  });
  afterAll(() => server.close());

  it('round-trips a league through PUT and GET, with metadata', async () => {
    const league = { version: 1, teams: [{ name: 'Café Crows' }], big: 'x'.repeat(100_000) };
    const put = await fetch(`${base}/save-1`, {
      method: 'PUT',
      headers: { 'x-save-name': encodeURIComponent('Coach — Crows'), 'x-save-summary': encodeURIComponent('2027 · Wk 3'), 'x-save-updated': '42' },
      body: JSON.stringify(league),
    });
    expect(put.status).toBe(200);
    const list = (await (await fetch(base)).json()) as { id: string; name: string }[];
    expect(list).toEqual([{ id: 'save-1', name: 'Coach — Crows', updatedAt: 42, summary: '2027 · Wk 3' }]);
    const row = (await (await fetch(`${base}/save-1`)).json()) as { data: typeof league; updatedAt: number };
    expect(row.updatedAt).toBe(42);
    expect(row.data).toEqual(league);
  });

  it('rejects bad ids and bodies, and deletes', async () => {
    expect((await fetch(`${base}/..%2Fescape`)).status).toBe(400);
    expect((await fetch(`${base}/save-2`, { method: 'PUT', headers: { 'x-save-updated': '1' }, body: 'nope' })).status).toBe(400);
    expect((await fetch(`${base}/missing`)).status).toBe(404);
    expect((await fetch(`${base}/save-1`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(`${base}/save-1`)).status).toBe(404);
  });
});

describe('merging browser and SQLite save lists', () => {
  it('keeps the newer copy of each save and uploads browser-only or browser-newer ones', () => {
    const local = [meta('both-local-newer', 9), meta('both-remote-newer', 1), meta('local-only', 5)];
    const remote = [meta('both-local-newer', 2), meta('both-remote-newer', 8), meta('remote-only', 7)];
    const { list, upload } = mergeSaveLists(local, remote);
    expect(list.map((m) => m.id)).toEqual(['both-local-newer', 'both-remote-newer', 'remote-only', 'local-only']);
    expect(upload.sort()).toEqual(['both-local-newer', 'local-only']);
  });
});
