// Baseball's positions and its universal attribute vector (PLAN §2.2, §16.6 R7), registered as the sport's key types.
import type * as B from './types';

export const POSITIONS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH', 'SP', 'RP'] as const;
export type BaseballPos = (typeof POSITIONS)[number];

export const ATTRS = ['con', 'pow', 'eye', 'avk', 'spd', 'bsr', 'fld', 'rng', 'arm', 'frm', 'blk', 'vel', 'stf', 'mov', 'ctl', 'sta', 'hld'] as const;
export type BaseballAttr = (typeof ATTRS)[number];

export const ATTR_LABELS: Record<BaseballAttr, string> = {
  con: 'Contact',
  pow: 'Power',
  eye: 'Eye',
  avk: 'Avoid K',
  spd: 'Speed',
  bsr: 'Baserunning',
  fld: 'Fielding',
  rng: 'Range',
  arm: 'Arm',
  frm: 'Framing',
  blk: 'Blocking',
  vel: 'Velocity',
  stf: 'Stuff',
  mov: 'Movement',
  ctl: 'Control',
  sta: 'Stamina',
  hld: 'Hold Runners',
};

/** Coaching chairs: the manager, the hitting and pitching coaches, the bench coach and the bullpen coach. */
export const STAFF_ROLES = ['mgr', 'hit', 'pit', 'bench', 'pen'] as const;
export type BaseballRole = (typeof STAFF_ROLES)[number];
export type BaseballSide = 'bat' | 'pitch';

declare module '../../engine/sport' {
  interface SportKeys {
    baseball: {
      pos: BaseballPos;
      attr: BaseballAttr;
      role: BaseballRole;
      side: BaseballSide;
      stat: keyof B.StatLine;
      award: B.BaseballAward;
      plan: B.GamePlan;
      box: B.BoxScore;
      decision: B.DecisionRecord;
      moment: never;
      weather: B.Weather;
      player: B.BaseballPlayerFields;
      staffer: object;
    };
  }
}
