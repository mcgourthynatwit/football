// A team's written read of a player: projection tier, archetype, and scouting notes. Everything
// here is built from perception (the viewer's estimates, or the media's for the consensus), never
// from truth, so a misread prospect reads as confidently as a correct one.
import { classifyArchetype, type Archetype } from './archetypes';
import { athleticScore } from './combine';
import { CONFIG } from './config/balance';
import { BODY } from './gen/players';
import { infoLevel, MEDIA, perceivedAttr, perceivedOverall, perceivedPotential } from './perception';
import { POS_WEIGHTS } from './ratings';
import type { Attr, League, Player } from './types';

const C = CONFIG.prospects;

export type TierId = (typeof C.tiers)[number]['id'];
export interface Tier {
  id: TierId;
  label: string;
  rank: number; // 0 = best
}

/** Blend of perceived ceiling and current ability; the draft board and tiers both rank on it. */
export function projectionScore(l: League, teamId: number, p: Player): number {
  return C.potWeight * perceivedPotential(l, teamId, p).mean + C.ovrWeight * perceivedOverall(l, teamId, p).mean;
}

export function tierFor(score: number, specialist = false): Tier {
  let i = C.tiers.findIndex((t) => score >= t.min);
  if (i < 0) i = C.tiers.length - 1;
  if (specialist) i = Math.max(i, C.specialistBestTier);
  const t = C.tiers[i]!;
  return { id: t.id, label: t.label, rank: i };
}

/** How a team (or the media, for the consensus) projects a player. */
export function projectionTier(l: League, teamId: number, p: Player): Tier {
  const score = projectionScore(l, teamId, p);
  const t = tierFor(score, p.pos === 'K' || p.pos === 'P');
  if (t.rank > 1) return t;
  // Tape can be misread; measured athleticism can't. A Generational read becomes Once-in-a-lifetime
  // only when the combine backs it up, and a freak athlete needs a little less tape to get there.
  const ath = athleticScore(l, p);
  return ath !== undefined && score + C.lifetimeAthK * (ath - C.lifetimeAthletic) >= C.tiers[0].min ? tierAt(0) : tierAt(1);
}

function tierAt(i: number): Tier {
  const t = C.tiers[i]!;
  return { id: t.id, label: t.label, rank: i };
}

/** Where a consensus board rank usually goes on draft day. */
export function projectedRound(rank: number, teams: number): string {
  if (rank <= 10) return 'Top 10';
  const round = Math.ceil(rank / teams);
  return round <= 7 ? `Round ${round}` : 'Undrafted';
}

export function perceivedArchetype(l: League, teamId: number, p: Player): Archetype {
  return classifyArchetype(p.pos, (a) => perceivedAttr(l, teamId, p, a).mean);
}

const STRONG: Record<Attr, string> = {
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

const WEAK: Record<Attr, string> = {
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

export interface Note {
  text: string;
  tone: 'good' | 'bad' | 'neutral';
}

/** Scouting notes from `teamId`'s point of view: strengths, weaknesses, frame, and draft context (makeup is `traitSignals`). */
export function scoutingNotes(l: League, teamId: number, p: Player): Note[] {
  const notes: Note[] = [];
  const prospect = p.status === 'prospect';
  const ovr = perceivedOverall(l, teamId, p).mean;
  const w = POS_WEIGHTS[p.pos];
  const reads = (Object.keys(w) as Attr[]).filter((a) => (w[a] ?? 0) >= C.noteMinWeight).map((a) => ({ a, v: perceivedAttr(l, teamId, p, a).mean }));
  reads.sort((x, y) => y.v - x.v);
  for (const r of reads.slice(0, 2)) if (r.v >= Math.max(C.strongMin, ovr + C.strongAttr)) notes.push({ text: STRONG[r.a], tone: 'good' });
  for (const r of reads.slice(-2).reverse()) if (r.v <= ovr - C.weakAttr) notes.push({ text: WEAK[r.a], tone: 'bad' });

  const [hm, hs, wm, ws] = BODY[p.pos];
  const tall = (p.height - hm) / hs;
  const heavy = (p.weight - wm) / ws;
  if (tall >= C.sizeSd || heavy >= C.sizeSd) notes.push({ text: 'Rare size for the position', tone: 'good' });
  else if (tall <= -C.sizeSd || heavy <= -C.sizeSd) notes.push({ text: 'Undersized for the position', tone: 'bad' });

  if (prospect) {
    const gap = perceivedPotential(l, teamId, p).mean - ovr;
    if (gap >= C.rawGap) notes.push({ text: 'Raw; a developmental project', tone: 'neutral' });
    else if (gap <= C.readyGap) notes.push({ text: 'Pro-ready; can contribute early', tone: 'neutral' });
    if (p.age <= C.youngAge) notes.push({ text: 'Early entrant, young for the class', tone: 'neutral' });
    else if (p.age >= C.oldAge) notes.push({ text: 'Older prospect; closer to his finished product', tone: 'neutral' });
    if (p.smallSchool) notes.push({ text: 'Small-school production; the tape is harder to trust', tone: 'neutral' });
    if (teamId !== MEDIA) {
      const diff = projectionScore(l, teamId, p) - projectionScore(l, MEDIA, p);
      if (diff >= C.staffGap) notes.push({ text: 'Our staff is higher on him than the consensus', tone: 'good' });
      else if (diff <= -C.staffGap) notes.push({ text: 'Our staff is lower on him than the consensus', tone: 'bad' });
    }
  }
  if (teamId !== MEDIA && infoLevel(l, teamId, p) < C.thinInfo) notes.push({ text: 'Thin file; more scouting would firm this up', tone: 'neutral' });
  return notes;
}
