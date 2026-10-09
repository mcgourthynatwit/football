import type { AwardResult } from '../../engine/sport';
import type { League, Player } from '../../engine/types';
import { computeStandings } from '../../engine/season/standings';
import type { FootballAward, StatLine } from './types';
import type { PlayerId } from '../../engine/ids';

export function offenseScore(s: StatLine): number {
  return s.py / 25 + s.ptd * 4 - s.pint * 2.5 + s.ry / 10 + s.rtd * 6 + s.recy / 10 + s.rectd * 6 - s.fum * 2;
}
export function defenseScore(s: StatLine): number {
  return s.sacks * 4 + s.dint * 5 + s.tkl * 0.35 + s.ff * 3 + s.pd * 1;
}

export type Awards = Partial<Record<FootballAward, PlayerId>>;

export function computeAwards(l: League): Awards {
  const st = computeStandings(l);
  const season = l.season;
  const players = Object.values(l.players).filter((p) => p.stats[season]);
  const best = (pool: Player[], f: (p: Player) => number): PlayerId | undefined => {
    let b: Player | undefined;
    let bv = -Infinity;
    for (const p of pool) {
      const v = f(p);
      if (v > bv) {
        bv = v;
        b = p;
      }
    }
    return b?.id;
  };
  const off = (p: Player) => offenseScore(p.stats[season]!);
  const def = (p: Player) => defenseScore(p.stats[season]!);
  const wins = (p: Player) => st[p.stats[season]!.teamId]?.w ?? 0;
  const isRookie = (p: Player) => p.draft?.season === season;
  const offPos = new Set(['QB', 'RB', 'WR', 'TE']);
  const defPos = new Set(['EDGE', 'DT', 'LB', 'CB', 'S']);
  return {
    mvp: best(
      players.filter((p) => offPos.has(p.pos)),
      (p) => off(p) * (p.pos === 'QB' ? 1 : 0.8) + wins(p) * 6,
    ),
    opoy: best(
      players.filter((p) => offPos.has(p.pos) && p.pos !== 'QB'),
      off,
    ),
    dpoy: best(
      players.filter((p) => defPos.has(p.pos)),
      def,
    ),
    oroy: best(
      players.filter((p) => offPos.has(p.pos) && isRookie(p)),
      (p) => off(p) * (p.pos === 'QB' ? 0.85 : 1),
    ),
    droy: best(
      players.filter((p) => defPos.has(p.pos) && isRookie(p)),
      def,
    ),
  };
}

/** The season's awards in announcement order, for sport.season.awards. */
export function seasonAwards(l: League): AwardResult[] {
  const aw = computeAwards(l);
  return [
    { id: 'mvp', label: 'MVP', playerId: aw.mvp },
    { id: 'opoy', label: 'Offensive Player of the Year', playerId: aw.opoy },
    { id: 'dpoy', label: 'Defensive Player of the Year', playerId: aw.dpoy },
    { id: 'oroy', label: 'Offensive Rookie of the Year', playerId: aw.oroy },
    { id: 'droy', label: 'Defensive Rookie of the Year', playerId: aw.droy },
  ];
}
