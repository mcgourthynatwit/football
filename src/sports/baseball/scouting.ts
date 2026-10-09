// Baseball's scout specialties: the position groups a scout can know best.
import type { BaseballPos } from './keys';

export const SCOUT_GROUPS = ['C', 'IF', 'OF', 'SP', 'RP'] as const;
export type BaseballScoutGroup = (typeof SCOUT_GROUPS)[number];

export const SCOUT_GROUP_OF: Record<BaseballPos, BaseballScoutGroup | null> = {
  C: 'C',
  '1B': 'IF',
  '2B': 'IF',
  '3B': 'IF',
  SS: 'IF',
  LF: 'OF',
  CF: 'OF',
  RF: 'OF',
  DH: 'IF',
  SP: 'SP',
  RP: 'RP',
};

export const SCOUT_GROUP_LABEL: Record<BaseballScoutGroup, string> = { C: 'Catchers', IF: 'Infielders', OF: 'Outfielders', SP: 'Starting pitchers', RP: 'Relievers' };
