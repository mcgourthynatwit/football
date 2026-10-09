import { expect, it } from 'vitest';
import { testLeague } from '../../test/fixtures';
import { intelOf, upgradeIntel } from './intel';
import type { League } from './types';

it('lifts intel off the players of a save from before League.user', () => {
  const l = testLeague('intel-upgrade');
  const [a, b] = Object.values(l.players).filter((p) => p.status === 'prospect');
  const legacy = l as Omit<League, 'user'> & { user?: League['user'] };
  delete legacy.user;
  Object.assign(a!, { userScout: 3, looks: { 1: 3 }, workout: true, userRevealed: { character: true }, tag: 'Target' });
  Object.assign(b!, { userScout: 0, userRevealed: {} });
  upgradeIntel(l);
  expect(intelOf(l, a!.id)).toEqual({ points: 3, looks: { 1: 3 }, workout: true, revealed: { character: true }, tag: 'Target' });
  expect(l.user.intel[b!.id]).toBeUndefined();
  expect('userScout' in a! || 'userRevealed' in b!).toBe(false);
});
