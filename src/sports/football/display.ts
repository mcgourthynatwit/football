// Football as the generic pages show it (PLAN §16.6 R6): position names and groups, stat columns by position,
// league-leader boards and a one-line season summary. Plain data; the widgets live in ./ui.
import type { StatColumn, StatLeader } from '../../engine/sport';
import type { FootballPos } from './keys';
import type { StatLine as FootballStatLine } from './types';

export const POS_NAMES: Record<FootballPos, string> = {
  QB: 'Quarterback',
  RB: 'Running back',
  WR: 'Wide receiver',
  TE: 'Tight end',
  OT: 'Offensive tackle',
  IOL: 'Interior line',
  EDGE: 'Edge rusher',
  DT: 'Defensive tackle',
  LB: 'Linebacker',
  CB: 'Cornerback',
  S: 'Safety',
  K: 'Kicker',
  P: 'Punter',
};

export const POSITION_GROUPS: { id: string; label: string; positions: readonly FootballPos[] }[] = [
  { id: 'offense', label: 'Offense', positions: ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL'] },
  { id: 'defense', label: 'Defense', positions: ['EDGE', 'DT', 'LB', 'CB', 'S'] },
  { id: 'special', label: 'Special teams', positions: ['K', 'P'] },
];

type Col = StatColumn<keyof FootballStatLine>;
const G: Col = { key: 'gp', label: 'G' };
const DEFENSE: Col[] = [G, { key: 'tkl', label: 'Tkl' }, { key: 'sacks', label: 'Sck' }, { key: 'dint', label: 'Int' }, { key: 'pd', label: 'PD' }, { key: 'ff', label: 'FF' }];
const RECEIVING: Col[] = [G, { key: 'tg', label: 'Tgt' }, { key: 'rec', label: 'Rec' }, { key: 'recy', label: 'Yds' }, { key: 'rectd', label: 'TD' }, { key: 'fum', label: 'Fum' }];

/** Season-line columns on the player card, by position. */
export const STAT_COLUMNS: Record<FootballPos, readonly Col[]> = {
  QB: [
    G,
    { key: 'pc', label: 'Cmp' },
    { key: 'pa', label: 'Att' },
    { key: 'py', label: 'Yds' },
    { key: 'ptd', label: 'TD' },
    { key: 'pint', label: 'Int' },
    { key: 'sk', label: 'Sk' },
    { key: 'ry', label: 'Rush' },
    { key: 'rtd', label: 'RuTD' },
  ],
  RB: [
    G,
    { key: 'ra', label: 'Car' },
    { key: 'ry', label: 'Yds' },
    { key: 'rtd', label: 'TD' },
    { key: 'rec', label: 'Rec' },
    { key: 'recy', label: 'RecYd' },
    { key: 'rectd', label: 'RecTD' },
    { key: 'fum', label: 'Fum' },
  ],
  WR: RECEIVING,
  TE: RECEIVING,
  OT: [G],
  IOL: [G],
  EDGE: DEFENSE,
  DT: DEFENSE,
  LB: DEFENSE,
  CB: DEFENSE,
  S: DEFENSE,
  K: [G, { key: 'fgm', label: 'FGM' }, { key: 'fga', label: 'FGA' }, { key: 'xpm', label: 'XPM' }, { key: 'xpa', label: 'XPA' }],
  P: [G, { key: 'pun', label: 'Punts' }, { key: 'puny', label: 'Yds' }],
};

/** League-leader boards; `featured` ones also lead the dashboard. */
export const LEADERS: StatLeader<keyof FootballStatLine>[] = [
  { key: 'py', label: 'Passing yards', short: 'Passing', featured: true },
  { key: 'ptd', label: 'Passing TDs', short: 'Pass TD' },
  { key: 'ry', label: 'Rushing yards', short: 'Rushing', featured: true },
  { key: 'rtd', label: 'Rushing TDs', short: 'Rush TD' },
  { key: 'recy', label: 'Receiving yards', short: 'Receiving', featured: true },
  { key: 'rec', label: 'Receptions', short: 'Rec' },
  { key: 'rectd', label: 'Receiving TDs', short: 'Rec TD' },
  { key: 'sacks', label: 'Sacks', short: 'Sacks', featured: true },
  { key: 'dint', label: 'Interceptions', short: 'INT', featured: true },
  { key: 'tkl', label: 'Tackles', short: 'Tkl' },
];

/** One line for a season at his position ("4,210 yds · 31 TD · 9 INT"). */
export function seasonLine(pos: FootballPos, s: FootballStatLine): string {
  const n = (v: number) => v.toLocaleString();
  switch (pos) {
    case 'QB':
      return `${n(s.py)} yds · ${s.ptd} TD · ${s.pint} INT`;
    case 'RB':
      return `${n(s.ry)} rush yds · ${s.rtd + s.rectd} TD`;
    case 'WR':
    case 'TE':
      return `${s.rec} rec · ${n(s.recy)} yds · ${s.rectd} TD`;
    case 'K':
      return `${s.fgm}/${s.fga} FG`;
    case 'P':
      return `${s.pun} punts · ${s.pun ? (s.puny / s.pun).toFixed(1) : 0} avg`;
    case 'OT':
    case 'IOL':
      return `${s.gp} games`;
    default:
      return `${s.tkl} tkl · ${s.sacks} sk · ${s.dint} INT`;
  }
}
