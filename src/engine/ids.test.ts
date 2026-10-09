import { expect, it } from 'vitest';
import { testLeague } from '../../test/fixtures';
import { asPlayerId, asTeamId, type PlayerId, type TeamId } from './ids';
import { teamPlayers } from './roster';

// Compile-time checks (`npm run typecheck` fails if a branded id stops rejecting the wrong kind).
it('keeps team, player and plain-number ids apart at compile time', () => {
  const l = testLeague('ids');
  const team: TeamId = asTeamId(3);
  const player: PlayerId = asPlayerId(teamPlayers(l, team)[0]!.id);
  // @ts-expect-error a player id is not a team id
  teamPlayers(l, player);
  // @ts-expect-error a bare number is not a team id
  teamPlayers(l, 3);
  const n: number = team; // ids are still numbers wherever a number is wanted
  expect(n).toBe(3);
});
