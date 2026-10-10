// Coach mode (PLAN §16.3): the user runs a club's football operations and answers to an owner. Owner trust, the fans
// and team chemistry move with results; the owner sets a goal each preseason and fires a coach whose trust runs out.
// Owner mode (owner.ts) builds on this.
import { perceivedStrength } from '../ai/depth';
import { CONFIG } from '../config/balance';
import { adjust } from '../events/events';
import { addNews } from '../news';
import { MEDIA } from '../perception';
import { applyStaffClubScouts } from '../scouts';
import { computeStandings, rankTeams } from '../season/standings';
import { rulesOf, sportOf, type PostseasonResult } from '../sport';
import { applyCoachPoints, moveUserCoach } from '../staff/user-coach';
import { posOverall } from '../ratings';
import { farmPlayers, teamPlayers } from '../roster';
import { NO_USER, type Coach, type Game, type League } from '../types';
import type { Mode } from './mode';
import type { TeamId } from '../ids';
import { coachOf } from './mode';

const O = CONFIG.owner;

/** The user's game: owner trust, fans and chemistry move with the result, and it makes the news. */
function onUserGame(l: League, g: Game): void {
  const us = g.home === l.userTeamId ? 0 : 1;
  const my = g.score![us];
  const their = g.score![us === 0 ? 1 : 0];
  const opp = l.teams[us === 0 ? g.away : g.home]!;
  const c = coachOf(l);
  if (my > their) {
    c.careerW++;
    adjust(l, { trust: O.winDelta * (g.playoffRound ? O.playoffWinMult : 1), fans: O.winFans, chem: O.winChem });
  } else if (my < their) {
    c.careerL++;
    adjust(l, { trust: O.lossDelta, fans: -O.winFans, chem: -O.winChem });
  } else {
    c.careerT++;
  }
  const verb = my > their ? 'Beat' : my < their ? 'Lost to' : 'Tied';
  addNews(
    l,
    `${g.playoffRound ? sportOf(l).season.roundName(l, g.playoffRound) + ': ' : `Week ${g.week}: `}${verb} the ${opp.city} ${opp.name} ${my}-${their}${g.ot ? ' (OT)' : ''}.`,
    'game',
    my > their ? 'win' : my < their ? 'loss' : 'tie',
  );
}

/** The owner's verdict on the season: trust and fans for the goal, the playoff run and a title. Returns whether the goal was met. */
export function reviewForOwner(l: League, res: PostseasonResult, wins: number): boolean {
  const c = coachOf(l);
  const met = goalMet(l, res, wins);
  const rounds = res.depth + (res.champion ? 1 : 0); // rounds reached, the title counting as one more
  adjust(l, { trust: (met ? O.goalMetBonus : -O.goalMissPenalty) + rounds * O.playoffRoundBonus + (res.champion ? O.titleBonus : 0), fans: met ? O.goalFans : -O.goalFans });
  if (res.champion) {
    c.titles++;
    adjust(l, { fans: O.titleFans, chem: O.titleChem });
  }
  c.seasons++;
  return met;
}

function reviewSeason(l: League, res: PostseasonResult, wins: number, record: string): void {
  const met = reviewForOwner(l, res, wins);
  // Skill points for the season's work (the development points come after the offseason's growth).
  const E = CONFIG.staff.userCoach.earn;
  applyCoachPoints(l, [
    { text: 'A season on the job', points: E.season },
    { text: "Met the owner's goal", points: met ? E.goalMet : 0 },
    { text: 'Made the playoffs', points: res.depth >= 1 ? E.playoffs : 0 },
    { text: 'Playoff rounds won', points: Math.max(0, res.depth - 1 + (res.champion ? 1 : 0)) * E.perRound },
    { text: 'Won the title', points: res.champion ? E.title : 0 },
  ]);
  addNews(l, `Season review: ${record}, ${res.label}. Owner goal (${coachOf(l).goal.text}) ${met ? 'met' : 'missed'}.`, 'career', met ? 'briefcase' : 'alert');
  l.phase = coachOf(l).trust < O.fireThreshold ? 'fired' : 'seasonEnd';
  if (l.phase === 'fired') addNews(l, `You have been fired by the ${l.teams[l.userTeamId]!.name}.`, 'career', 'fired');
}

function goalMet(l: League, res: PostseasonResult, wins: number): boolean {
  const g = coachOf(l).goal;
  switch (g.kind) {
    case 'wins':
      return wins >= g.wins;
    case 'playoffs':
      return res.depth > 0;
    case 'division': {
      const t = l.teams[l.userTeamId]!;
      const st = computeStandings(l);
      const div = l.teams.filter((x) => x.conf === t.conf && x.div === t.div).map((x) => x.id);
      return rankTeams(l, div, st)[0] === t.id;
    }
    case 'conf': // the semifinal round: a conference final
      return res.depth >= sportOf(l).season.postseasonRounds - 1;
    case 'title':
      return res.champion;
  }
}

/** Owner goal from public expectations. */
export function setOwnerGoal(l: League) {
  coachOf(l).goal = ownerGoalFor(l, l.userTeamId);
}

/** The goal an owner would set for a new coach of `teamId`, from the media's preseason ranking. */
export function ownerGoalFor(l: League, teamId: TeamId): Coach['goal'] {
  const ranks = [...l.teams].sort((a, b) => perceivedStrength(l, b, MEDIA) - perceivedStrength(l, a, MEDIA)).map((t) => t.id);
  const r = ranks.indexOf(teamId);
  const R = O.goalRanks;
  const W = rulesOf(l).goalWins;
  return r < R.conf
    ? { text: `Reach the ${sportOf(l).terms.semifinal}`, wins: 0, kind: 'conf' }
    : r < R.playoffs
      ? { text: 'Make the playoffs', wins: 0, kind: 'playoffs' }
      : r < R.wins
        ? { text: `Win at least ${W.high} games`, wins: W.high, kind: 'wins' }
        : { text: `Win at least ${W.low} games`, wins: W.low, kind: 'wins' };
}

/** Clubs that would hire the user: the worst finishers first. */
export function jobOffers(l: League): TeamId[] {
  const order = l.lastStandings ?? l.teams.map((t) => t.id);
  return [...order]
    .reverse()
    .filter((id) => id !== l.userTeamId)
    .slice(0, O.jobOffers);
}

/** A new club: the user's coach and scouts move, the meters start over. `takeOver` runs before the meters reset (owner: the purchase). */
export function startJob(l: League, teamId: TeamId, takeOver: () => void, text: string) {
  moveUserCoach(l, l.userTeamId, teamId);
  l.userTeamId = teamId;
  applyStaffClubScouts(l, teamId);
  takeOver();
  const J = O.newJob;
  coachOf(l).trust = J.trust;
  coachOf(l).fans = J.fans;
  coachOf(l).chemistry = J.chem;
  if (!coachOf(l).teamsCoached.includes(teamId)) coachOf(l).teamsCoached.push(teamId);
  l.phase = 'seasonEnd';
  addNews(l, text, 'career', 'handshake');
}

const youngBefore = new WeakMap<League, Map<number, number>>();
const youngPlayers = (l: League) => [...teamPlayers(l, l.userTeamId), ...farmPlayers(l, l.userTeamId)].filter((p) => p.age <= CONFIG.staff.userCoach.develop.maxAge);

function noteYoungOveralls(l: League) {
  youngBefore.set(l, new Map(youngPlayers(l).map((p) => [p.id, posOverall(sportOf(l), p.ratings, p.pos)])));
}

function awardDevelopment(l: League) {
  const D = CONFIG.staff.userCoach.develop;
  const before = youngBefore.get(l);
  youngBefore.delete(l);
  if (!before) return;
  let grew = 0;
  for (const [id, was] of before) {
    const p = l.players[id];
    if (p && p.teamId === l.userTeamId && posOverall(sportOf(l), p.ratings, p.pos) - was >= D.minGain) grew++;
  }
  applyCoachPoints(l, [{ text: `${grew} young player${grew === 1 ? '' : 's'} took a step`, points: Math.min(D.max, grew * D.per) }]);
}

export const coachMode: Mode = {
  id: 'coach',
  controlledPlayerId: () => null,
  depthBonus: () => 0,
  gameForm: () => 0,
  allowsEvent: () => true,
  ownedFacility: () => null,
  ticks: {
    // The owner's goal for the season, from the media's preseason ranking (once there is a user club).
    preseason: [{ id: 'owner-goal', order: 50, run: (l) => l.userTeamId !== NO_USER && setOwnerGoal(l) }],
    // Skill points for the young players who grew under you, read either side of the development pass (order 20).
    newYear: [
      { id: 'coach-dev-before', order: 19, run: (l) => l.userTeamId !== NO_USER && noteYoungOveralls(l) },
      { id: 'coach-dev-points', order: 21, run: (l) => l.userTeamId !== NO_USER && awardDevelopment(l) },
    ],
  },
  onUserGame: (l, g) => onUserGame(l, g),
  reviewSeason: (l, res, wins, record) => reviewSeason(l, res, wins, record),
  seasonOpener: (l) => `Week 1 is here. Owner's goal: ${coachOf(l).goal.text}.`,
  takeJob: (l, teamId) => startJob(l, teamId, () => {}, `You've been hired as head coach and GM of the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}. Fresh start.`),
  stayOnJob(l) {
    coachOf(l).trust = O.forceStayTrust;
    l.phase = 'seasonEnd';
    addNews(
      l,
      `You talked your way back into the job with the ${l.teams[l.userTeamId]!.city} ${l.teams[l.userTeamId]!.name}. The owner is watching closely.`,
      'career',
      'handshake',
    );
  },
};
