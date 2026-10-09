// Career mode (PLAN §13, §16.3): the user is one player and every front office is AI. Core leaves his contract talks,
// free agency and retirement to him (`controlledPlayerId`), his coaches' trust moves him on the depth chart, and his
// health and mood are game-day form. Around each season step: his game's grade, the week's paycheck and recovery,
// and the offseason's fresh energy. The sport grades his games (sport.career).
import { autoDepth } from '../ai/depth';
import { nextOpponent, upkeep } from '../career/activities';
import { contractTalks, generateCareerEvent } from '../career/events';
import { adjustCareer, adjustCeiling, careerLog, careerPlayer, careerTeamId, newCareer } from '../career/state';
import { CONFIG } from '../config/balance';
import { invalidateCaches } from '../core/cache';
import { clamp, Rng } from '../core/rng';
import { autoResolveEvents } from '../events/events';
import { fmtMoney } from '../format';
import { signPlayer } from '../offseason/market';
import { MEDIA, perceivedOverall } from '../perception';
import { letterGrade } from '../ratings';
import { advance, aiWantsToResign } from '../season/flow';
import { boxLines, rulesOf, sportOf } from '../sport';
import { NO_USER, type Game, type League, type Phase, type Player } from '../types';
import { coachMode } from './coach';
import type { Mode } from './mode';
import type { PlayerId, TeamId } from '../ids';
import { retirePlayer } from '../roster';

const K = CONFIG.career;

const teamName = (l: League, id: number) => `${l.teams[id]!.city} ${l.teams[id]!.name}`;

/** Turn a generated league into a player career for `playerId`: every front office goes to the AI. */
export function startCareer(l: League, playerId: PlayerId, fame?: number): void {
  const p = l.players[playerId]!;
  l.mode = 'career';
  delete l.coach; // nobody coaches: the user plays
  l.userTeamId = NO_USER;
  l.career = newCareer(playerId, l.season, fame ?? takeoverFame(l, p));
  l.events = [];
  invalidateCaches();
  if (p.teamId !== null) autoDepth(l, l.teams[p.teamId]!);
  careerLog(l, p.teamId !== null ? `Your career begins with the ${teamName(l, p.teamId)}.` : 'Your career begins as a free agent.', 'football', 'good');
}

/** Starting fame for a takeover: the media's read, experience and trophies. */
function takeoverFame(l: League, p: Player): number {
  const ovr = perceivedOverall(l, MEDIA, p).mean;
  const F = K.takeoverFame;
  return Math.round(clamp((ovr - F.pivot) * F.perOvr + p.experience * F.perSeason + p.awards.length * F.perAward, F.range[0], F.range[1]));
}

/** The career player's game in a given week (played or not). */
export function careerWeekGame(l: League): Game | undefined {
  const tid = careerTeamId(l);
  if (tid === null) return undefined;
  return l.games.find((g) => g.week === l.week && (g.home === tid || g.away === tid));
}

/** Trust, fame and wear from his game, once per game. */
export function applyCareerResult(l: League, g: Game) {
  const c = l.career!;
  const p = careerPlayer(l)!;
  if (!g.played || c.grades.some((x) => x.gameId === g.id)) return;
  const sp = sportOf(l);
  const line = g.box ? boxLines(g.box)[p.id] : undefined;
  const perf = sp.career.grade(p, line);
  const moments = g.moments ?? [];
  const good = moments.filter((m) => m.good === true).length;
  const bad = moments.filter((m) => m.good === false).length;
  const read = good + bad ? Math.round((100 * good) / (good + bad)) : null;
  c.grades.push({ season: l.season, week: g.week, gameId: g.id, read, perf });
  if (c.grades.length > K.gradesKept) c.grades.shift();
  const played = !!line && sp.career.played(line);
  if (perf !== null)
    adjustCareer(l, { trust: K.trustPerGrade * (perf - K.trustGradePivot) + K.trustReadGood * (good - bad), fame: K.fameStat * Math.max(0, perf - K.fameGradePivot) });
  else if (good + bad) adjustCareer(l, { trust: K.trustReadGood * (good - bad) });
  if (played) adjustCareer(l, { health: -(perf !== null ? K.gameWear : K.gameWear * K.backupWear) });
  const us = g.home === p.teamId ? 0 : 1;
  const opp = l.teams[us === 0 ? g.away : g.home]!;
  const [mine, theirs] = [g.score![us], g.score![us === 0 ? 1 : 0]];
  const res = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
  const label = g.playoffRound ? sp.season.roundName(l, g.playoffRound) : `${sp.terms.week} ${g.week}`;
  careerLog(
    l,
    `${label}, ${res} ${mine}-${theirs} vs. ${opp.abbrev}: ${sp.career.summary(p, line)}${perf !== null ? ` · grade ${letterGrade(perf)}` : ''}${read !== null ? ` · reads ${read}%` : ''}.`,
    res === 'W' ? 'win' : res === 'L' ? 'loss' : 'tie',
    perf === null ? undefined : perf >= K.goodGrade ? 'good' : perf < K.badGrade ? 'bad' : undefined,
  );
  if (p.injury && p.injury.fresh) careerLog(l, `Injured: ${p.injury.desc}, out ~${p.injury.weeks} week${p.injury.weeks === 1 ? '' : 's'}.`, 'injury', 'bad');
}

/** A new week: paycheck, upkeep, recovery, energy, and maybe a life event. */
function careerWeek(l: League, paid: boolean) {
  const c = l.career!;
  const p = careerPlayer(l)!;
  if (paid && p.status === 'active' && p.contract) {
    const pay = Math.round(((p.contract.salary + p.contract.proration) / rulesOf(l).regularWeeks) * K.takeHome);
    adjustCareer(l, { cash: pay });
  }
  adjustCareer(l, { cash: -upkeep(l) });
  let health = c.health + K.weeklyHealth + K.unusedHealth * c.energy + (c.owned.includes('chef') ? K.chefHealth : 0);
  if (p.injury && p.injury.weeks > 0) health = Math.min(health, K.injuredHealthCap);
  c.health = clamp(health, 0, 100);
  c.fame = clamp(c.fame - K.fameDecay, 0, 100);
  if (!c.grades.some((x) => x.season === l.season && x.week === l.week - 1)) c.trust += (50 - c.trust) * K.trustDrift;
  c.energy = K.energyPerWeek + (c.owned.includes('trainer') ? 1 : 0);
  c.counts = {};
  if (c.film && c.film.teamId !== nextOpponent(l)) c.film = null; // film on this week's opponent carries over
  if (new Rng(l.seed).fork('pc-evcount', l.season, l.phase, l.week).chance(K.eventChance)) generateCareerEvent(l, 'season', `${l.season}-${l.phase}-${l.week}`);
}

/** Offseason step: a fresh block of energy. */
function offseasonStep(l: League) {
  const c = l.career!;
  c.energy = K.energyOffseason + (c.owned.includes('trainer') ? 1 : 0);
  c.counts = {};
  if (c.film && c.film.teamId !== nextOpponent(l)) c.film = null;
}

function onPhase(l: League, from: Phase) {
  const c = l.career!;
  const p = careerPlayer(l)!;
  const sp = sportOf(l);
  if (l.phase === 'seasonEnd') {
    const s = p.stats[l.season];
    const aw = p.awards.filter((a) => a.startsWith(`${l.season} `)).map((a) => a.slice(5));
    careerLog(l, `Season over. ${s ? sp.career.summary(p, s) : 'No stats this season'}${aw.length ? `. Honors: ${aw.join(', ')}` : ''}.`, 'trophy', aw.length ? 'good' : undefined);
    breakout(l);
    offseasonStep(l);
  } else if (l.phase === 'resign') {
    c.trained = {};
    c.trend = {};
    c.heldOut = false;
    adjustCareer(l, { health: K.offseasonHealth });
    offseasonStep(l);
    careerLog(l, `New league year: you're ${p.age}, entering season ${p.experience + 1}.`, 'calendar');
    const tid = careerTeamId(l);
    if (tid !== null && p.contract && p.contract.yearsLeft <= 0) contractTalks(l, aiWantsToResign(l, l.teams[tid]!, p));
    generateCareerEvent(l, 'offseason', `${l.season}-resign`);
  } else if (l.phase === 'freeAgency') {
    offseasonStep(l);
    if (p.status === 'fa') careerLog(l, "You're a free agent. Offers will come in over the next few days.", 'door');
  } else if (l.phase === 'draft' && from === 'freeAgency') {
    if (p.status === 'fa') careerLog(l, "Free agency is over and you're still unsigned. Call your agent.", 'door', 'bad');
  } else if (l.phase === 'preseason') {
    offseasonStep(l);
    if (careerTeamId(l) !== null) generateCareerEvent(l, 'offseason', `${l.season}-camp`);
  } else if (l.phase === 'regular' && from === 'preseason') {
    careerWeek(l, false);
  }
}

/** A breakout season before his peak raises his ceiling (before offseason development uses it). */
function breakout(l: League) {
  const C = K.ceiling;
  const graded = l.career!.grades.filter((g) => g.season === l.season && g.perf !== null);
  if (graded.length < C.minGames) return;
  const avg = graded.reduce((s, g) => s + g.perf!, 0) / graded.length;
  const d = avg >= C.eliteGrade ? C.elite : avg >= C.breakoutGrade ? C.breakout : 0;
  if (d && adjustCeiling(l, d) > 0)
    careerLog(
      l,
      avg >= C.eliteGrade ? 'A season like that changes what everyone thinks you can become.' : 'Breakout season. Scouts are rethinking how high your ceiling goes.',
      'sparkles',
      'good',
    );
}

/** A move made to him (trade, release, signing) rather than by him: log it and reset the new staff's read. */
function onTeamChange(l: League, from: TeamId | null, fromStatus: Player['status']) {
  const to = careerTeamId(l);
  if (to === from) return;
  if (to === null) careerLog(l, `The ${teamName(l, from!)} released you.`, 'scissors', 'bad');
  else if (fromStatus === 'fa') careerLog(l, `Signed with the ${teamName(l, to)}.`, 'sign', 'good');
  else careerLog(l, `Traded to the ${teamName(l, to)}.`, 'trade');
  if (to !== null) newStaff(l);
}

/** A new team: new coaches and a new locker room start from neutral. */
function newStaff(l: League) {
  const m = K.startMeters;
  l.career!.trust = m.trust;
  l.career!.chem = m.chem;
  const tid = careerTeamId(l);
  if (tid !== null) autoDepth(l, l.teams[tid]!);
}

/** Sim ahead: to the end of the regular season or of this phase, resolving events passively. */
export function simCareer(l: League, target: 'endRegular' | 'nextPhase', maxSteps = 40) {
  const start = l.phase;
  for (let i = 0; i < maxSteps; i++) {
    if (target === 'endRegular' && l.phase !== 'regular') return;
    if (target === 'nextPhase' && l.phase !== start) return;
    autoResolveEvents(l);
    if (!advance(l).ok) return;
  }
}

/** Accept a free-agent offer. */
export function acceptOffer(l: League, teamId: TeamId): boolean {
  const p = careerPlayer(l);
  const o = p && l.faOffers.find((x) => x.playerId === p.id && x.teamId === teamId);
  if (!p || !o || p.status !== 'fa') return false;
  signPlayer(l, p, teamId, o.aav, o.years);
  l.faOffers = l.faOffers.filter((x) => x.playerId !== p.id);
  careerLog(l, `Signed with the ${teamName(l, teamId)}: ${o.years} year${o.years === 1 ? '' : 's'}, ${fmtMoney(o.aav)} per year.`, 'sign', 'good');
  newStaff(l);
  return true;
}

export function retireCareer(l: League) {
  const c = l.career;
  const p = careerPlayer(l);
  if (!c || !p || c.retired) return;
  retirePlayer(l, p);
  c.retired = true;
  careerLog(l, `You retired after ${p.experience} season${p.experience === 1 ? '' : 's'}.`, 'retire');
}

const isHim = (l: League, p: Player) => !!l.career && l.career.playerId === p.id;

export const careerMode: Mode = {
  ...coachMode,
  id: 'career',
  controlledPlayerId: (l) => l.career?.playerId ?? null,
  depthBonus: (l, p) => (isHim(l, p) ? (l.career!.trust - 50) * K.depthTrustK : 0),
  /** Health and happiness on game day, in rating points (constant per game, so it uses no RNG). */
  gameForm(l, p) {
    const c = l.career;
    if (!c || c.playerId !== p.id) return 0;
    const f = K.form;
    return clamp((c.health - 70) * f.health + (p.morale - 55) * f.happy, -f.max, f.max);
  },
  ticks: {},
  /** One step of the season flow (every team AI-run), plus the career's week or offseason step. */
  advance(l, step) {
    const c = l.career;
    const p = careerPlayer(l);
    if (!c || !p) return step();
    if (c.retired) return { ok: false, message: 'Your career is over.' };
    const from = l.phase;
    const fromTeam = careerTeamId(l);
    const fromStatus = p.status;
    const inSeason = from === 'regular' || from === 'playoffs';
    const week = inSeason ? careerWeekGame(l) : undefined;
    const r = step();
    if (!r.ok) return r;
    if (week) applyCareerResult(l, week);
    if (l.phase !== from) onPhase(l, from);
    else if (inSeason) careerWeek(l, from === 'regular');
    else if (l.phase === 'freeAgency') c.counts = {};
    onTeamChange(l, fromTeam, fromStatus);
    if (p.age >= CONFIG.retire.forcedAge && !c.retired && l.phase === 'resign') retireCareer(l);
    return r;
  },
};
