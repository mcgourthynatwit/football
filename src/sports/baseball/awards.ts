// Baseball's awards: MVP (the best everyday player, weighed for his club's season), the pitching award, and the
// rookie of the year. Scored from the season line: runs created above average and runs prevented.
import type { AwardResult } from '../../engine/sport';
import type { League, Player } from '../../engine/types';
import { computeStandings } from '../../engine/season/standings';
import type { StatLine } from './types';
import type { PlayerId } from '../../engine/ids';
import { isPitcher } from './ratings';

const LEAGUE_OBP = 0.315;
const LEAGUE_ERA = 4.2;

/** Batting runs above an average hitter, roughly: on-base and power over his plate appearances, plus steals. */
export function battingValue(s: StatLine): number {
  if (!s.pa) return 0;
  const tb = s.h + s.d2 + 2 * s.d3 + 3 * s.hr;
  const onBase = s.h + s.bb + s.hbp;
  return 0.7 * (onBase - LEAGUE_OBP * s.pa) + 0.5 * (tb - 0.4 * s.ab) + 0.2 * s.sb - 0.4 * s.cs;
}

/** Runs saved against an average pitcher over his innings, with a nod to strikeouts. */
export function pitchingValue(s: StatLine): number {
  if (!s.outs) return 0;
  return (LEAGUE_ERA * s.outs) / 27 - s.er + 0.04 * s.ka;
}

export function seasonAwards(l: League): AwardResult[] {
  const st = computeStandings(l);
  const season = l.season;
  const players = Object.values(l.players).filter((p) => p.stats[season]);
  const line = (p: Player) => p.stats[season]! as unknown as StatLine;
  const best = (pool: Player[], f: (p: Player) => number): PlayerId | undefined => {
    let b: Player | undefined;
    let bv = -Infinity;
    for (const p of pool) {
      const v = f(p);
      if (v > bv) [b, bv] = [p, v];
    }
    return b?.id;
  };
  const wins = (p: Player) => st[p.stats[season]!.teamId]?.w ?? 0;
  const rookie = (p: Player) => p.experience <= 1;
  const hitters = players.filter((p) => !isPitcher(p.pos) && line(p).pa >= 300);
  const pitchers = players.filter((p) => isPitcher(p.pos) && line(p).outs >= 150);
  return [
    { id: 'mvp', label: 'MVP', playerId: best(hitters, (p) => battingValue(line(p)) + wins(p) * 0.15) },
    { id: 'cy', label: 'Pitcher of the Year', playerId: best(pitchers, (p) => pitchingValue(line(p))) },
    {
      id: 'roy',
      label: 'Rookie of the Year',
      playerId: best(
        players.filter((p) => rookie(p) && (line(p).pa >= 200 || line(p).outs >= 120)),
        (p) => battingValue(line(p)) + pitchingValue(line(p)),
      ),
    },
  ];
}
