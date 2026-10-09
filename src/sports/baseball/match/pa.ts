// The plate appearance's chances, one copy for the game engine (match/game.ts) and the farm's season model
// (farm.ts): each a league rate moved in logit space by ratings in tens of points from the typical batter, pitcher
// and fielder. `edge` is the batting side's net edge (staffs, home, fatigue); `platoon` its handedness edge.
import { sigmoid } from '../../../engine/core/rng';
import { BB } from '../balance';

const S = BB.sim;
export const logit = (p: number) => Math.log(p / (1 - p));
export const zb = (x: number) => (x - S.center.bat) / 10;
export const zp = (x: number) => (x - S.center.pitch) / 10;
export const zf = (x: number) => (x - S.center.field) / 10;

export interface PaBatter {
  con: number;
  pow: number;
  eye: number;
  avk: number;
  spd: number;
}
export interface PaPitcher {
  vel: number;
  stf: number;
  mov: number;
  ctl: number;
}
export interface PaField {
  defense: number;
  frame: number;
}

export const walkChance = (b: PaBatter, p: PaPitcher, f: PaField, edge: number) =>
  sigmoid(logit(S.walk) + S.k.eye * zb(b.eye) - S.k.ctl * zp(p.ctl) - S.k.frame * zf(f.frame) + edge);

export const strikeoutChance = (b: PaBatter, p: PaPitcher, f: PaField, edge: number, platoon: number) =>
  sigmoid(logit(S.strikeout) - S.so.avk * zb(b.avk) - S.so.con * zb(b.con) + S.so.stf * zp(p.stf) + S.so.vel * zp(p.vel) + S.so.frame * zf(f.frame) - edge - platoon * S.platoonK);

export const homerChance = (b: PaBatter, p: PaPitcher, wind: number, edge: number, platoon: number) =>
  sigmoid(logit(S.homer) + S.hr.pow * zb(b.pow) - S.hr.mov * zp(p.mov) - S.hr.stf * zp(p.stf) + wind + edge + platoon);

export const hitChance = (b: PaBatter, p: PaPitcher, f: PaField, edge: number, platoon: number) =>
  sigmoid(logit(S.babip) + S.bip.con * zb(b.con) - S.bip.mov * zp(p.mov) - S.bip.stf * zp(p.stf) - S.bip.def * zf(f.defense) + S.bip.spd * zb(b.spd) + edge + platoon);

/** Of the hits that aren't homers: the share that are doubles, and triples. */
export const extraBaseShares = (b: PaBatter) => ({ double: S.double * Math.exp(S.xbh.pow * zb(b.pow)), triple: S.triple * Math.exp(S.xbh.spd * zb(b.spd)) });
