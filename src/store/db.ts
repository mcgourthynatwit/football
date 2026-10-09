import Dexie, { type Table } from 'dexie';
import type { League } from '../engine/types';

export interface SaveRow {
  id: string;
  name: string;
  updatedAt: number;
  summary: string;
  data: League;
}

// Browser-side cache of saves; the durable copy is SQLite (see saves.ts).
class SaveDb extends Dexie {
  saves!: Table<SaveRow, string>;
  constructor() {
    super('front-office-football');
    this.version(1).stores({ saves: 'id, updatedAt' });
  }
}

export const db = new SaveDb();
