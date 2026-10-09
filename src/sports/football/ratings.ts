// Football's position overall weights: the attributes that matter at each position.
import type { FootballAttr, FootballPos } from './keys';

export const POS_WEIGHTS: Record<FootballPos, Partial<Record<FootballAttr, number>>> = {
  QB: { thp: 0.14, sac: 0.2, mac: 0.18, dac: 0.12, awr: 0.24, spd: 0.04, agi: 0.04, elu: 0.04 },
  RB: { spd: 0.2, agi: 0.14, elu: 0.18, btk: 0.16, bsc: 0.1, cth: 0.08, str: 0.06, awr: 0.08 },
  WR: { spd: 0.22, rte: 0.26, cth: 0.24, agi: 0.1, elu: 0.06, awr: 0.08, str: 0.04 },
  TE: { cth: 0.22, rte: 0.16, rbk: 0.18, pbk: 0.08, spd: 0.1, str: 0.12, awr: 0.08, btk: 0.06 },
  OT: { pbk: 0.4, rbk: 0.26, str: 0.14, agi: 0.1, awr: 0.1 },
  IOL: { rbk: 0.36, pbk: 0.32, str: 0.18, awr: 0.1, agi: 0.04 },
  EDGE: { prs: 0.38, rds: 0.18, spd: 0.14, str: 0.12, tkl: 0.1, agi: 0.08 },
  DT: { rds: 0.32, prs: 0.26, str: 0.24, tkl: 0.1, awr: 0.08 },
  LB: { tkl: 0.24, rds: 0.2, zcv: 0.16, awr: 0.18, spd: 0.14, prs: 0.04, mcv: 0.04 },
  CB: { mcv: 0.3, zcv: 0.24, spd: 0.24, agi: 0.1, awr: 0.06, tkl: 0.06 },
  S: { zcv: 0.28, mcv: 0.12, tkl: 0.18, spd: 0.18, awr: 0.18, rds: 0.06 },
  K: { kpw: 0.45, kac: 0.55 },
  P: { kpw: 0.55, kac: 0.45 },
};

/** Speed, strength and agility: measured at the combine, and the first to go with age. */
export const PHYSICAL: FootballAttr[] = ['spd', 'str', 'agi'];
