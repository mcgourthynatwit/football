import { emptyLine } from './match/resolve';
import type { Game, Pos } from '../../engine/types';
import { fbBox, type StatLine, type TeamBox } from './types';
import type { TeamId } from '../../engine/ids';

/** One played game from a team's point of view. */
export interface TeamGame {
  game: Game;
  side: 0 | 1; // 0 home, 1 away
  opp: TeamId;
  pf: number;
  pa: number;
  us: TeamBox;
  them: TeamBox;
}

export type GameScope = 'regular' | 'playoffs' | 'all';

export const inScope = (g: Game, scope: GameScope) => scope === 'all' || (scope === 'playoffs') === !!g.playoffRound;

/** Played games with box scores for `teamId`, in week order. */
export function teamGames(games: Game[], teamId: TeamId, scope: GameScope = 'all'): TeamGame[] {
  const out: TeamGame[] = [];
  for (const g of games) {
    if (!g.played || !g.box || !g.score || !inScope(g, scope)) continue;
    if (g.home !== teamId && g.away !== teamId) continue;
    const side = g.home === teamId ? 0 : 1;
    const o = side === 0 ? 1 : 0;
    out.push({ game: g, side, opp: side === 0 ? g.away : g.home, pf: g.score[side], pa: g.score[o], us: fbBox(g.box).teams[side], them: fbBox(g.box).teams[o] });
  }
  return out.sort((a, b) => a.game.week - b.game.week);
}

// Exhaustive key list (typed so a new TeamBox field fails to compile until added here).
const BOX_KEYS = Object.keys({
  plays: 0,
  yards: 0,
  passYds: 0,
  rushYds: 0,
  firstDowns: 0,
  turnovers: 0,
  penalties: 0,
  penYds: 0,
  top: 0,
  thirdAtt: 0,
  thirdConv: 0,
  fourthAtt: 0,
  fourthConv: 0,
  sacked: 0,
  passAtt: 0,
  passCmp: 0,
  rushAtt: 0,
  ints: 0,
  fumLost: 0,
  rzAtt: 0,
  rzTd: 0,
  fga: 0,
  fgm: 0,
  punts: 0,
  xpa: 0,
  xpm: 0,
  twoAtt: 0,
  twoConv: 0,
} satisfies Record<keyof TeamBox, 0>) as (keyof TeamBox)[];

export function sumTeamBoxes(boxes: TeamBox[]): TeamBox {
  const t = Object.fromEntries(BOX_KEYS.map((k) => [k, 0])) as unknown as TeamBox;
  for (const b of boxes) for (const k of BOX_KEYS) t[k] += b[k];
  return t;
}

export interface TeamTotals {
  games: number;
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  us: TeamBox;
  them: TeamBox;
}

export function teamTotals(tg: TeamGame[]): TeamTotals {
  return {
    games: tg.length,
    w: tg.filter((g) => g.pf > g.pa).length,
    l: tg.filter((g) => g.pf < g.pa).length,
    t: tg.filter((g) => g.pf === g.pa).length,
    pf: tg.reduce((s, g) => s + g.pf, 0),
    pa: tg.reduce((s, g) => s + g.pa, 0),
    us: sumTeamBoxes(tg.map((g) => g.us)),
    them: sumTeamBoxes(tg.map((g) => g.them)),
  };
}

export type TeamPlayerLine = StatLine & { name: string; pos: Pos };

/**
 * Player lines summed over the box scores of games `teamId` played. Box lines carry the side the
 * player suited up for, so a traded player's stats split correctly between his teams.
 */
export function teamPlayerLines(tg: TeamGame[]): Record<number, TeamPlayerLine> {
  const out: Record<number, TeamPlayerLine> = {};
  for (const { game, side } of tg) {
    const players = fbBox(game.box!).players;
    for (const pid in players) {
      const src = players[pid]!;
      if (src.side !== side) continue;
      const dst = (out[Number(pid)] ??= { ...emptyLine(), name: src.name, pos: src.pos });
      for (const k of Object.keys(emptyLine()) as (keyof StatLine)[]) dst[k] += src[k];
    }
  }
  return out;
}
