// Key-down play calls: the offense/defense call vocabulary, the matchup lookup, and the
// one-line explanations shown after a called play. Tunables live in CONFIG.sim.calls.
import { CONFIG } from '../../../engine/config/balance';

export const OFF_CALLS = ['insideRun', 'outsideRun', 'quick', 'medium', 'deep', 'screen', 'playAction'] as const;
export const DEF_CALLS = ['blitz', 'man', 'twoDeep', 'stackBox', 'spy'] as const;
export type OffCall = (typeof OFF_CALLS)[number];
export type DefCall = (typeof DEF_CALLS)[number];

export const OFF_LABEL: Record<OffCall, string> = {
  insideRun: 'Inside run',
  outsideRun: 'Outside run',
  quick: 'Quick pass',
  medium: 'Intermediate',
  deep: 'Deep shot',
  screen: 'Screen',
  playAction: 'Play action',
};

export const OFF_HINT: Record<OffCall, string> = {
  insideRun: 'Between the tackles',
  outsideRun: 'Stretch to the edge',
  quick: 'Three-step, ball out fast',
  medium: 'Dig and out routes, 10-15 yds',
  deep: 'Go routes and posts',
  screen: 'Let the rush through, dump it off',
  playAction: 'Fake the run, throw over it',
};

export const DEF_LABEL: Record<DefCall, string> = {
  blitz: 'Blitz',
  man: 'Man coverage',
  twoDeep: 'Two-deep zone',
  stackBox: 'Stack the box',
  spy: 'Spy the QB',
};

export const DEF_HINT: Record<DefCall, string> = {
  blitz: 'Send extra rushers, man behind',
  man: 'Tight coverage, one safety high',
  twoDeep: 'Keep everything in front',
  stackBox: 'Eighth man down for the run',
  spy: 'Shadow the quarterback',
};

export const isPassCall = (c: OffCall) => c !== 'insideRun' && c !== 'outsideRun';

export function callEdge(o: OffCall, d: DefCall): number {
  return CONFIG.sim.calls.matrix[o][d];
}

// Why a matchup favors one side, phrased as the principle (the play itself can still go either way).
const WHY: Partial<Record<`${OffCall}:${DefCall}`, string>> = {
  'insideRun:blitz': 'Blitzers can run themselves out of the run lanes.',
  'insideRun:man': 'Man defenders turn their backs on the run.',
  'insideRun:twoDeep': 'Two deep safeties leave a light box to run into.',
  'insideRun:stackBox': 'An extra defender in the box is waiting for the run.',
  'outsideRun:blitz': 'Runs can bounce outside a blitz.',
  'quick:blitz': 'Quick throws get out before the blitz arrives.',
  'quick:man': 'Press man jams quick routes at the line.',
  'quick:twoDeep': 'Soft zone concedes the short throw.',
  'medium:blitz': 'Intermediate routes take too long against a blitz.',
  'deep:man': 'Man coverage leaves receivers one-on-one with little help deep.',
  'deep:twoDeep': 'Two deep safeties bracket the deep shot.',
  'deep:stackBox': 'With eight in the box, nobody is left deep.',
  'deep:spy': 'The spy takes a defender out of deep coverage.',
  'screen:blitz': 'Screens punish a defense that sends pressure.',
  'screen:man': 'Man defenders stay with the screen.',
  'playAction:blitz': 'A blitz gets home before the fake can sell.',
  'playAction:twoDeep': 'Deep safeties ignore the fake.',
  'playAction:stackBox': 'The fake pulls the box defenders up.',
};

/** Note shown after a called play. `good` is from the offense's view (null when it was an even matchup). */
export function callNote(o: OffCall, d: DefCall): { text: string; edge: number; good: boolean | null } {
  const edge = callEdge(o, d);
  const strong = Math.abs(edge) >= CONFIG.sim.calls.noteEdge;
  const why = WHY[`${o}:${d}`];
  const text = strong
    ? (why ?? (edge > 0 ? `${DEF_LABEL[d]} gives the ${OFF_LABEL[o].toLowerCase()} room to work.` : `${DEF_LABEL[d]} is built to stop the ${OFF_LABEL[o].toLowerCase()}.`))
    : 'Even matchup; execution decides it.';
  return { text: `${OFF_LABEL[o]} vs. ${DEF_LABEL[d].toLowerCase()}. ${text}`, edge, good: strong ? edge > 0 : null };
}
