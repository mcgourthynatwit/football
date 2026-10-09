// American football as a Sport (PLAN §16.3).
import { defineSport, type SportKeys } from '../../engine/sport';
import { hardCap } from '../../engine/cap';
import { ARCHETYPES } from './archetypes';
import { athleticScore, DRILLS, drillPercentile, drillText, drillValue, type DrillKey } from './combine';
import { ATTR_LABELS, ATTRS, POSITIONS, type FootballAttr } from './keys';
import { BODY, createPlayer, generateDraftClass } from './gen';
import { STRONG_NOTES, WEAK_NOTES } from './notes';
import { SCOUT_GROUP_LABEL, SCOUT_GROUP_OF, SCOUT_GROUPS } from './scouting';
import { STAFF } from './staff-defs';
import { makeSchedule } from './schedule';
import { seasonAwards } from './awards';
import { createHeadlessSim, createLiveSim } from './match';
import { emptyLine } from './match/resolve';
import { aiPlan, defaultPlan, keepOnly } from './plan';
import { advancePostseason, postseasonResult, ROUNDS, roundName, startPostseason } from './postseason';
import { PHYSICAL, POS_WEIGHTS } from './ratings';
import { MIN_ON_ROSTER, PEAK_AGE, PROTECTED_STARTERS, RETIRE_AGE, ROSTER_TEMPLATE, SPECIALISTS, STARTERS, STRUCTURE, VALUE } from './rules';
import { gameGrade, playedIn, statSummary } from './career';
import { FB } from './balance';
import { REAL_NICKNAMES } from './notes';
import { readQuality } from './match/moments';
import { LEADERS, POS_NAMES, POSITION_GROUPS, seasonLine, STAT_COLUMNS } from './display';
import { FOOTBALL_EVENTS } from './events';

export const football = defineSport<SportKeys['football']>({
  id: 'football',
  name: 'Football',
  positions: POSITIONS,
  attrs: ATTRS,
  attrLabels: ATTR_LABELS,
  physical: PHYSICAL,
  overallWeights: POS_WEIGHTS,
  structure: STRUCTURE,
  rosterTemplate: ROSTER_TEMPLATE,
  starters: STARTERS,
  peakAge: PEAK_AGE,
  retireAge: RETIRE_AGE,
  value: VALUE,
  events: FOOTBALL_EVENTS,
  impact: FB.sim.line.impact,
  specialists: SPECIALISTS,
  protectedStarters: PROTECTED_STARTERS,
  minOnRoster: MIN_ON_ROSTER,
  attrNotes: Object.fromEntries(ATTRS.map((a) => [a, { strong: STRONG_NOTES[a], weak: WEAK_NOTES[a] }])) as Record<FootballAttr, { strong: string; weak: string }>,
  bodyNorms: BODY,
  athleticScore,
  archetypes: ARCHETYPES,
  scoutGroups: { groups: SCOUT_GROUPS, of: SCOUT_GROUP_OF, label: SCOUT_GROUP_LABEL },
  rules: FB.rules,
  cap: hardCap,
  staff: STAFF,
  vocab: {
    leagueAdjectives: ['Continental', 'United', 'National Premier', 'American Gridiron', 'Federal', 'Pro', 'Grand'],
    leagueNoun: 'Football League',
    champNames: ['Ironcrown Classic', 'Championship Bowl', 'Grand Final', 'Title Game', 'Crown Bowl', 'Summit Bowl'],
    opener: 'kickoff',
    realNicknames: REAL_NICKNAMES,
  },
  career: {
    available: true,
    blurb: 'Be one quarterback or running back: train, live your life, and make the reads on the field. The AI runs every front office.',
    drills: { attrs: { QB: ['sac', 'mac', 'dac'], RB: ['elu', 'bsc', 'cth'] }, detail: 'QB: accuracy at every level. RB: cuts, ball security, hands.' },
    weights: { attrs: { QB: ['str', 'thp'], RB: ['str', 'btk'] }, detail: 'Strength, plus arm strength (QB) or tackle-breaking (RB).' },
    speed: ['spd', 'agi'],
    mind: ['awr'],
    grade: gameGrade,
    summary: statSummary,
    played: playedIn,
    readQuality,
  },
  gen: { createPlayer, draftClass: generateDraftClass },
  season: { schedule: makeSchedule, postseasonRounds: ROUNDS, startPostseason, advancePostseason, postseasonResult, roundName, awards: seasonAwards },
  match: { create: createHeadlessSim, live: createLiveSim },
  stats: { empty: emptyLine, columns: (pos) => STAT_COLUMNS[pos], leaders: LEADERS, line: seasonLine, playingShare: (_pos, s) => Math.min(1, s.gp / FB.fullTimeGames) },
  terms: { week: 'Week', game: 'game', coach: 'Head coach', semifinal: 'conference championship' },
  posNames: POS_NAMES,
  positionGroups: POSITION_GROUPS,
  measurables: {
    tests: DRILLS,
    value: (p, key) => drillValue(p, key as DrillKey),
    percentile: (l, p, key) => drillPercentile(l, p, key as DrillKey),
    format: (key, v) => drillText(key as DrillKey, v),
  },
  plans: { initial: defaultPlan, ai: aiPlan, keepOnly },
});
