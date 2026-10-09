// Scouting-report phrases for a football attribute that stands out, high or low (engine/prospect-report.ts).
import type { FootballAttr } from './keys';

export const STRONG_NOTES: Record<FootballAttr, string> = {
  spd: 'Explosive long speed',
  str: 'Plays with real power',
  agi: 'Sudden, fluid mover',
  awr: 'Advanced processor; rarely fooled',
  thp: 'Big arm; makes every throw',
  sac: 'Pinpoint on short throws',
  mac: 'Accurate in the intermediate game',
  dac: 'Drops the deep ball in the bucket',
  elu: 'Slippery in the open field',
  btk: 'Runs through arm tackles',
  bsc: 'Takes care of the football',
  cth: 'Strong, reliable hands',
  rte: 'Polished route runner',
  pbk: 'Stout in pass protection',
  rbk: 'Moves people in the run game',
  prs: 'Heavy, varied pass-rush plan',
  rds: 'Stout against the run',
  tkl: 'Sure, physical tackler',
  mcv: 'Sticky in man coverage',
  zcv: 'Instinctive in zone',
  kpw: 'Big leg',
  kac: 'Accurate and consistent',
};

export const WEAK_NOTES: Record<FootballAttr, string> = {
  spd: 'Lacks top-end speed',
  str: 'Gets pushed around at the point of attack',
  agi: 'Stiff; labors to change direction',
  awr: 'Slow to process; fooled by disguises',
  thp: 'Arm strength is a question',
  sac: 'Inconsistent short accuracy',
  mac: 'Erratic over the middle',
  dac: 'Deep ball floats',
  elu: 'Goes down on first contact',
  btk: 'Not a tackle breaker',
  bsc: 'Ball-security issues',
  cth: 'Drops too many',
  rte: 'Raw route tree',
  pbk: 'Leaky in pass protection',
  rbk: "Doesn't sustain run blocks",
  prs: 'Limited pass-rush plan',
  rds: 'Gets washed out against the run',
  tkl: 'Misses too many tackles',
  mcv: 'Struggles in man coverage',
  zcv: 'Loses his zone landmarks',
  kpw: 'Limited range',
  kac: 'Inconsistent accuracy',
};

// Real pro-football nicknames must never be generated (hard rule 9).
export const REAL_NICKNAMES: readonly string[] = `Cardinals Falcons Ravens Bills Panthers Bears Bengals Browns Cowboys Broncos Lions Packers Texans Colts Jaguars Chiefs
Raiders Chargers Rams Dolphins Vikings Patriots Saints Giants Jets Eagles Steelers 49ers Niners Seahawks Buccaneers Titans
Commanders Redskins Oilers`
  .split(/\s+/)
  .filter(Boolean);
