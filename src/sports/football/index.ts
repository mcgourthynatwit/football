// American football as a Sport (PLAN §16.3).
import { defineSport } from '../../engine/sport';
import { hardCap } from '../../engine/cap';
import { ARCHETYPES } from './archetypes';
import { athleticScore } from './combine';
import { ATTR_LABELS, ATTRS, POSITIONS, type FootballAttr } from './keys';
import { BODY, createPlayer, generateDraftClass } from './gen';
import { STRONG_NOTES, WEAK_NOTES } from './notes';
import { SCOUT_GROUP_LABEL, SCOUT_GROUP_OF, SCOUT_GROUPS } from './scouting';
import { STAFF } from './staff-defs';
import { makeSchedule } from './schedule';
import { seasonAwards } from './awards';
import { createSim } from './match';
import { emptyLine } from './match/game';
import { aiPlan, defaultPlan } from './plan';
import { advancePostseason, postseasonResult, ROUNDS, roundName, startPostseason } from './postseason';
import { PHYSICAL, POS_WEIGHTS } from './ratings';
import {
  DRAFT_VALUE,
  MAX_SALARY,
  MIN_ON_ROSTER,
  NEED_WEIGHT,
  PEAK_AGE,
  PROTECTED_STARTERS,
  RETIRE_AGE,
  ROSTER_TEMPLATE,
  SPECIALISTS,
  STARTERS,
  STRUCTURE,
  STRENGTH_WEIGHT,
  TRADE_VALUE,
} from './rules';
import { gameGrade, playedIn, statSummary } from './career';
import { FB } from './balance';

export const football = defineSport({
  id: 'football',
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
  maxSalary: MAX_SALARY,
  tradeValue: TRADE_VALUE,
  draftValue: DRAFT_VALUE,
  strengthWeight: STRENGTH_WEIGHT,
  needWeight: NEED_WEIGHT,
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
  },
  career: {
    drills: { attrs: { QB: ['sac', 'mac', 'dac'], RB: ['elu', 'bsc', 'cth'] }, detail: 'QB: accuracy at every level. RB: cuts, ball security, hands.' },
    weights: { attrs: { QB: ['str', 'thp'], RB: ['str', 'btk'] }, detail: 'Strength, plus arm strength (QB) or tackle-breaking (RB).' },
    speed: ['spd', 'agi'],
    mind: ['awr'],
    grade: gameGrade,
    summary: statSummary,
    played: playedIn,
  },
  gen: { createPlayer, draftClass: generateDraftClass },
  season: { schedule: makeSchedule, postseasonRounds: ROUNDS, startPostseason, advancePostseason, postseasonResult, roundName, awards: seasonAwards },
  match: { create: createSim },
  stats: { empty: emptyLine },
  plans: { initial: defaultPlan, ai: aiPlan },
});
