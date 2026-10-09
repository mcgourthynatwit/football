// Football's scout specialties: the position groups a scout can know best.
import type { FootballPos } from './keys';

export const SCOUT_GROUPS = ['QB', 'skill', 'OL', 'DL', 'LB', 'DB'] as const;
export type FootballScoutGroup = (typeof SCOUT_GROUPS)[number];

export const SCOUT_GROUP_OF: Record<FootballPos, FootballScoutGroup | null> = {
  QB: 'QB',
  RB: 'skill',
  WR: 'skill',
  TE: 'skill',
  OT: 'OL',
  IOL: 'OL',
  EDGE: 'DL',
  DT: 'DL',
  LB: 'LB',
  CB: 'DB',
  S: 'DB',
  K: null,
  P: null,
};

export const SCOUT_GROUP_LABEL: Record<FootballScoutGroup, string> = {
  QB: 'Quarterbacks',
  skill: 'Skill positions',
  OL: 'Offensive line',
  DL: 'Defensive line',
  LB: 'Linebackers',
  DB: 'Secondary',
};
