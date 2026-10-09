// Baseball as a Sport (PLAN §16.6 R7).
import { defineSport, type SportKeys } from '../../engine/sport';
import { luxuryTax } from '../../engine/cap';
import { ARCHETYPES } from './archetypes';
import { ATTR_LABELS, ATTRS, POSITIONS, type BaseballAttr } from './keys';
import { createPlayer, generateDraftClass } from './gen';
import { REAL_NICKNAMES, STRONG_NOTES, WEAK_NOTES } from './notes';
import { SCOUT_GROUP_LABEL, SCOUT_GROUP_OF, SCOUT_GROUPS } from './scouting';
import { STAFF } from './staff-defs';
import { makeSchedule } from './schedule';
import { seasonAwards } from './awards';
import { createHeadlessSim, createLiveSim } from './match';
import { emptyLine } from './match/game';
import { farmSeason } from './farm';
import { aiPlan, defaultPlan, keepOnly } from './plan';
import { advancePostseason, postseasonResult, ROUNDS, roundName, startPostseason } from './postseason';
import { PHYSICAL, POS_WEIGHTS } from './ratings';
import { MIN_ON_ROSTER, PEAK_AGE, PROTECTED_STARTERS, RETIRE_AGE, ROSTER_TEMPLATE, SPECIALISTS, STARTERS, STRUCTURE, VALUE } from './rules';
import { athleticScore, LEADERS, POS_NAMES, POSITION_GROUPS, playingShare, seasonLine, statColumns, testPercentile, TESTS, testText, testValue } from './display';
import { BB } from './balance';
import type { StatLine } from './types';

export const baseball = defineSport<SportKeys['baseball']>({
  id: 'baseball',
  name: 'Baseball',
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
  // Per starter, in runs of margin per rating point; a first guess until a fit on simulated games (tools/fit-line).
  impact: { C: 0.025, '1B': 0.028, '2B': 0.027, '3B': 0.027, SS: 0.028, LF: 0.027, CF: 0.028, RF: 0.027, DH: 0.026, SP: 0.022, RP: 0.008 },
  events: [],
  specialists: SPECIALISTS,
  protectedStarters: PROTECTED_STARTERS,
  minOnRoster: MIN_ON_ROSTER,
  attrNotes: Object.fromEntries(ATTRS.map((a) => [a, { strong: STRONG_NOTES[a], weak: WEAK_NOTES[a] }])) as Record<BaseballAttr, { strong: string; weak: string }>,
  bodyNorms: BB.gen.body,
  athleticScore,
  archetypes: ARCHETYPES,
  scoutGroups: { groups: SCOUT_GROUPS, of: SCOUT_GROUP_OF, label: SCOUT_GROUP_LABEL },
  rules: BB.rules,
  cap: luxuryTax,
  staff: STAFF,
  vocab: {
    leagueAdjectives: ['Continental', 'United', 'National', 'Federal', 'Pro', 'Grand', 'Pan-American'],
    leagueNoun: 'Baseball League',
    champNames: ['Championship Series', 'Crown Series', 'Grand Series', 'Pennant Final', 'Title Series'],
    opener: 'first pitch',
    realNicknames: REAL_NICKNAMES,
  },
  // A player career isn't built for baseball yet (PLAN §16.6 R7: deferred); the start screen says so.
  career: {
    available: false,
    blurb: 'A player career is coming to baseball later. Coach or own a club for now.',
    drills: { attrs: {}, detail: '' },
    weights: { attrs: {}, detail: '' },
    speed: ['spd'],
    mind: ['eye'],
    grade: () => null,
    summary: (p, line) => (line ? seasonLine(p.pos as never, line as unknown as StatLine) : 'Did not play'),
    played: (line) => line.gp > 0,
    readQuality: () => 0.5,
  },
  gen: { createPlayer, draftClass: generateDraftClass },
  season: { schedule: makeSchedule, postseasonRounds: ROUNDS, startPostseason, advancePostseason, postseasonResult, roundName, awards: seasonAwards },
  match: { create: createHeadlessSim, live: createLiveSim },
  stats: { empty: emptyLine, columns: statColumns, leaders: LEADERS, line: seasonLine, playingShare },
  terms: { week: 'Week', game: 'game', coach: 'Manager', semifinal: 'League Championship Series' },
  posNames: POS_NAMES,
  positionGroups: POSITION_GROUPS,
  measurables: { tests: TESTS, value: testValue, percentile: testPercentile, format: testText },
  plans: { initial: defaultPlan, ai: aiPlan, keepOnly },
  farmSeason,
});
