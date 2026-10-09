// Football's positions and its universal attribute vector (PLAN §2.2), registered as the sport's key types.
import type * as F from './types';
export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P'] as const;
export type FootballPos = (typeof POSITIONS)[number];

export const ATTRS = [
  'spd',
  'str',
  'agi',
  'awr',
  'thp',
  'sac',
  'mac',
  'dac',
  'elu',
  'btk',
  'bsc',
  'cth',
  'rte',
  'pbk',
  'rbk',
  'prs',
  'rds',
  'tkl',
  'mcv',
  'zcv',
  'kpw',
  'kac',
] as const;
export type FootballAttr = (typeof ATTRS)[number];

export const ATTR_LABELS: Record<FootballAttr, string> = {
  spd: 'Speed',
  str: 'Strength',
  agi: 'Agility',
  awr: 'Awareness',
  thp: 'Throw Power',
  sac: 'Short Accuracy',
  mac: 'Mid Accuracy',
  dac: 'Deep Accuracy',
  elu: 'Elusiveness',
  btk: 'Break Tackle',
  bsc: 'Ball Security',
  cth: 'Catching',
  rte: 'Route Running',
  pbk: 'Pass Block',
  rbk: 'Run Block',
  prs: 'Pass Rush',
  rds: 'Run Defense',
  tkl: 'Tackling',
  mcv: 'Man Coverage',
  zcv: 'Zone Coverage',
  kpw: 'Kick Power',
  kac: 'Kick Accuracy',
};

/** Coaching chairs: head coach, coordinators, position coaches (staff-defs.ts). */
export const STAFF_ROLES = ['hc', 'oc', 'dc', 'qb', 'skill', 'ol', 'dl', 'db'] as const;
export type FootballRole = (typeof STAFF_ROLES)[number];
export type FootballSide = 'off' | 'def';

declare module '../../engine/sport' {
  interface SportKeys {
    football: {
      pos: FootballPos;
      attr: FootballAttr;
      role: FootballRole;
      side: FootballSide;
      stat: keyof F.StatLine;
      award: F.FootballAward;
      plan: F.GamePlan;
      box: F.BoxScore;
      decision: F.DecisionRecord;
      moment: F.MomentRecord;
      weather: F.Weather;
      player: F.FootballPlayerFields;
      staffer: F.FootballStafferFields;
    };
  }
}
