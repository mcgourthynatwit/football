import { describe, expect, it } from 'vitest';
import { saveProblem, SAVE_VERSION } from './schema';
import { testLeague } from '../../test/fixtures';

describe('save format', () => {
  it('opens a current league and refuses v1 saves, unknown versions, unknown sports and junk', () => {
    const l = testLeague('schema');
    expect(l.version).toBe(SAVE_VERSION);
    expect(saveProblem(JSON.parse(JSON.stringify(l)))).toBeNull();
    expect(saveProblem({ ...l, version: 1 })).toMatch(/football-only version/);
    expect(saveProblem({ ...l, version: 3 })).toMatch(/Unknown save format/);
    expect(saveProblem({ ...l, sport: 'curling' })).toMatch(/sport/);
    expect(saveProblem(null)).toBe('Not a save file.');
    expect(saveProblem({ version: SAVE_VERSION, teams: 'x' })).toBe('Not a save file.');
  });
});
