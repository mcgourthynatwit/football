// Scouting-report phrases for a baseball attribute that stands out, high or low (engine/prospect-report.ts).
import type { BaseballAttr } from './keys';

export const STRONG_NOTES: Record<BaseballAttr, string> = {
  con: 'Barrels everything; uses the whole field',
  pow: 'Plus-plus raw power to all fields',
  eye: 'Elite plate discipline; works counts',
  avk: 'Hard to strike out; puts it in play',
  spd: 'Top-of-the-scale runner',
  bsr: 'Smart, aggressive baserunner',
  fld: 'Soft hands; makes the routine play every time',
  rng: 'Covers a ton of ground',
  arm: 'Cannon arm',
  frm: 'Steals strikes at the edges',
  blk: 'Keeps everything in front of him',
  vel: 'Upper-90s heat',
  stf: 'Wipeout breaking ball',
  mov: 'Heavy sink; misses barrels',
  ctl: 'Paints both corners',
  sta: 'Built to go deep into games',
  hld: 'Shuts down the running game',
};

export const WEAK_NOTES: Record<BaseballAttr, string> = {
  con: 'Swing-and-miss in the zone',
  pow: 'Little impact on contact',
  eye: 'Expands the zone; chases',
  avk: 'Strikeout-prone',
  spd: 'Below-average runner',
  bsr: 'Runs into outs on the bases',
  fld: 'Error-prone glove',
  rng: 'Limited range',
  arm: 'Weak arm for the position',
  frm: 'Gives away strikes',
  blk: 'Lets balls get by him',
  vel: 'Fringe velocity',
  stf: 'Lacks a true put-away pitch',
  mov: 'Straight fastball; hittable',
  ctl: 'Command comes and goes',
  sta: 'Tires early',
  hld: 'Slow to the plate',
};

// Real major-league baseball nicknames must never be generated (hard rule 9, PLAN §16.8).
export const REAL_NICKNAMES: readonly string[] = `Orioles Yankees Rays Jays Guardians Indians Tigers Royals Twins Astros Angels Athletics Mariners Rangers
Braves Marlins Mets Phillies Nationals Expos Cubs Reds Brewers Pirates Cardinals Diamondbacks Rockies Dodgers Padres Giants
Senators Pilots Colt45s Browns Sox`
  .split(/\s+/)
  .filter(Boolean);
