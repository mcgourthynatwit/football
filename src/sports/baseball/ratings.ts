// Baseball's position overall weights: what matters at each position, out of the one universal vector (PLAN §2.2).
import type { BaseballAttr, BaseballPos } from './keys';

export const POS_WEIGHTS: Record<BaseballPos, Partial<Record<BaseballAttr, number>>> = {
  C: { frm: 0.2, blk: 0.14, arm: 0.14, fld: 0.1, con: 0.14, pow: 0.12, eye: 0.08, avk: 0.08 },
  '1B': { con: 0.26, pow: 0.3, eye: 0.16, avk: 0.12, fld: 0.1, rng: 0.03, arm: 0.03 },
  '2B': { con: 0.2, pow: 0.08, eye: 0.1, avk: 0.1, spd: 0.08, fld: 0.16, rng: 0.18, arm: 0.1 },
  '3B': { con: 0.18, pow: 0.2, eye: 0.1, avk: 0.08, fld: 0.14, rng: 0.1, arm: 0.2 },
  SS: { con: 0.16, pow: 0.08, eye: 0.08, avk: 0.08, spd: 0.08, fld: 0.16, rng: 0.22, arm: 0.14 },
  LF: { con: 0.24, pow: 0.24, eye: 0.14, avk: 0.1, spd: 0.08, rng: 0.12, arm: 0.04, fld: 0.04 },
  CF: { con: 0.18, pow: 0.12, eye: 0.1, avk: 0.08, spd: 0.18, bsr: 0.04, rng: 0.22, arm: 0.04, fld: 0.04 },
  RF: { con: 0.22, pow: 0.24, eye: 0.12, avk: 0.1, spd: 0.06, rng: 0.1, arm: 0.12, fld: 0.04 },
  DH: { con: 0.32, pow: 0.36, eye: 0.2, avk: 0.12 },
  SP: { vel: 0.2, stf: 0.25, mov: 0.2, ctl: 0.2, sta: 0.15 },
  RP: { vel: 0.26, stf: 0.32, mov: 0.2, ctl: 0.2, sta: 0.02 },
};

/** Speed, arm strength and velocity: what a showcase measures, and the first to go with age. */
export const PHYSICAL: BaseballAttr[] = ['spd', 'arm', 'vel'];

/** Position players (they bat); the rest pitch. */
export const HITTERS: readonly BaseballPos[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'];
export const isPitcher = (pos: string): boolean => pos === 'SP' || pos === 'RP';
