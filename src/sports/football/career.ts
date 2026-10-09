// Player career mode (§13): starting a career (a created rookie or a takeover), the weekly and
// offseason bookkeeping wrapped around the season flow, and the user's own games with moments.
import { autoDepth } from '../../engine/ai/depth';
import { CONFIG } from '../../engine/config/balance';
import { FB } from './balance';
import { invalidateCaches } from '../../engine/core/cache';
import { clamp, Rng } from '../../engine/core/rng';
import { autoResolveEvents } from '../../engine/events/events';
import { createPlayer, makeDrills, makeMeasurables, makeRatings } from './gen';
import { signPlayer } from '../../engine/offseason/market';
import { retire } from '../../engine/offseason/progression';
import { MEDIA, perceivedOverall } from '../../engine/perception';
import { letterGrade, minSalary, posOverall, rookieSalary } from '../../engine/ratings';
import { advance, aiWantsToResign, applyGame, type AdvanceResult } from '../../engine/season/flow';
import { createSim } from './match';
import type { GameSim } from './match/game';
import { readQuality } from './match/moments';
import { NO_USER, type Game, type League, type Phase, type Player } from '../../engine/types';
import { nextOpponent, upkeep } from '../../engine/career/activities';
import { contractTalks, generateCareerEvent } from '../../engine/career/events';
import { adjustCareer, adjustCeiling, careerLog, careerPlayer, careerTeamId, newCareer } from '../../engine/career/state';
import { fmtMoney } from '../../engine/format';
import { sportOf } from '../../engine/sport';
import { rosterChanged, teamPlayers } from '../../engine/roster';
import { makeContract } from '../../engine/cap';
import type { StatLine } from './types';

const K = CONFIG.career;
const M = CONFIG.market;

export type Stock = keyof typeof FB.career.stock;
export const CAREER_POSITIONS = ['QB', 'RB'] as const;
export type CareerPos = (typeof CAREER_POSITIONS)[number];

export interface RookieSpec {
  first: string;
  last: string;
  pos: CareerPos;
  archetype: string;
  stock: Stock;
}

const teamName = (l: League, id: number) => `${l.teams[id]!.city} ${l.teams[id]!.name}`;

/** Turn a generated league into a player career for `playerId`: every front office goes to the AI. */
export function startCareer(l: League, playerId: number, fame?: number): void {
  const p = l.players[playerId]!;
  l.mode = 'player';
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

/** A created rookie joins the league right after the draft: a team with a need at his position picks him. */
export function createRookie(l: League, spec: RookieSpec): Player {
  const st = FB.career.stock[spec.stock];
  const rng = new Rng(l.seed).fork('career-rookie', spec.pos, spec.stock, spec.first, spec.last);
  const id = l.nextPlayerId++;
  const target = rng.float(st.ovr[0], st.ovr[1]);
  const pot = rng.float(st.pot[0], st.pot[1]);
  const sp = sportOf(l);
  const p = createPlayer(sp, rng, id, spec.pos, target, K.rookieAge, { potential: pot, experience: 0, status: 'active' });
  const arch = sp.archetypes[spec.pos].find((a) => a.id === spec.archetype);
  if (arch) p.ratings = makeRatings(sp, rng.fork('ratings'), spec.pos, target, arch);
  if (st.athletic) for (const k of sp.physical) p.ratings[k] = clamp(p.ratings[k] + st.athletic, CONFIG.dev.ratingMin, CONFIG.dev.ratingMax);
  if (arch || st.athletic) {
    const m = makeMeasurables(rng.fork('measurables'), spec.pos, p.ratings);
    Object.assign(p, m);
    p.drills = makeDrills(rng.fork('drills'), p.ratings, m.height, m.weight, m.forty);
  }
  p.first = spec.first.trim() || p.first;
  p.last = spec.last.trim() || p.last;
  p.potential = Math.max(pot, posOverall(sp, p.ratings, p.pos));
  p.measured = true;
  const weakest = (tid: number) => {
    const mine = teamPlayers(l, tid)
      .filter((x) => x.pos === spec.pos)
      .map((x) => perceivedOverall(l, tid, x).mean)
      .sort((a, b) => b - a);
    return mine[sp.starters[spec.pos] - 1] ?? K.needEmptySlot;
  };
  const team = rng.weighted(
    l.teams,
    l.teams.map((t) => Math.exp((K.needBar - weakest(t.id)) / K.needSoftness)),
  );
  const pick = spec.stock === 'udfa' ? 0 : rng.int(st.pick[0], st.pick[1]);
  const round = pick ? Math.min(CONFIG.league.draftRounds, Math.ceil(pick / l.teams.length)) : 0;
  p.draft = pick ? { season: l.season, round, pick, teamId: team.id } : null;
  p.teamId = team.id;
  p.contract = pick
    ? makeContract(rookieSalary(pick), M.rookieYears, l.season, { rookie: true, bonusShare: round <= M.rookieBonusShare.earlyRounds ? M.rookieBonusShare.early : M.rookieBonusShare.late })
    : makeContract(minSalary(0), K.udfaYears, l.season, { rookie: true });
  l.players[id] = p;
  rosterChanged(l);
  team.depth[p.pos].push(id);
  invalidateCaches();
  startCareer(l, id, FB.career.rookieStartFame[spec.stock]);
  careerLog(
    l,
    pick
      ? `Drafted in round ${round} (pick ${pick}) by the ${teamName(l, team.id)}.`
      : `Signed as an undrafted free agent by the ${teamName(l, team.id)}. Nobody is handing you anything.`,
    'graduation-cap',
    'good',
  );
  return p;
}

/** The career player's game in a given week (played or not). */
export function careerWeekGame(l: League): Game | undefined {
  const tid = careerTeamId(l);
  if (tid === null) return undefined;
  return l.games.find((g) => g.week === l.week && (g.home === tid || g.away === tid));
}

/** How well he reads the field in this game: awareness, film study on this opponent, experience. */
export function readFor(l: League, g: Game): number {
  const p = careerPlayer(l)!;
  const c = l.career!;
  const opp = g.home === p.teamId ? g.away : g.home;
  return readQuality(p.ratings.awr, c.film?.teamId === opp ? c.film.level : 0, p.experience);
}

/** A sim of his game with player moments on. */
export function createCareerSim(l: League, g: Game): GameSim {
  const p = careerPlayer(l)!;
  const c = l.career!;
  const sim = createSim(l, g, { interactive: false, recordLog: true });
  sim.focus = { playerId: p.id, read: readFor(l, g), level: c.level ?? 'key', side: g.home === p.teamId ? 0 : 1 };
  return sim;
}

/** Book a game the user played: the league result, the play-by-play and moments, and the career effects. */
export function applyCareerGame(l: League, g: Game, sim: GameSim) {
  applyGame(l, g, sim.result());
  g.log = sim.log;
  g.moments = sim.moments;
  careerAfterGame(l, g);
}

/** Game grade 0–100 from his box-score line, or null without enough volume. */
export function gameGrade(p: Player, line: StatLine | undefined): number | null {
  if (!line) return null;
  if (p.pos === 'QB') {
    const G = FB.career.grade.qb;
    if (line.pa < G.minAtt) return null;
    const g =
      G.base + G.cmp * (line.pc / line.pa - G.cmpRef) + G.ypa * (line.py / line.pa - G.ypaRef) + G.td * line.ptd + G.int * line.pint + G.sack * line.sk + G.rushYd * line.ry;
    return clamp(Math.round(g), 0, 100);
  }
  const G = FB.career.grade.rb;
  if (line.ra < G.minCarries) return null;
  const g = G.base + G.ypc * (line.ry / line.ra - G.ypcRef) + G.td * (line.rtd + line.rectd) + G.fum * line.fum + G.recYd * line.recy;
  return clamp(Math.round(g), 0, 100);
}

export function statSummary(p: Player, line: StatLine | undefined): string {
  if (!line) return 'Did not play';
  if (p.pos === 'QB') {
    if (!line.pa && !line.ra) return 'Did not play';
    return `${line.pc}/${line.pa}, ${line.py} yds, ${line.ptd} TD, ${line.pint} INT${line.ra ? ` · ${line.ra} rush, ${line.ry} yds` : ''}`;
  }
  if (!line.ra && !line.tg) return 'Did not play';
  return `${line.ra} carries, ${line.ry} yds, ${line.rtd} TD${line.rec ? ` · ${line.rec} rec, ${line.recy} yds` : ''}${line.fum ? ` · ${line.fum} fumble${line.fum > 1 ? 's' : ''}` : ''}`;
}

/** Trust, fame and wear from his game, once per game. */
function careerAfterGame(l: League, g: Game) {
  const c = l.career!;
  const p = careerPlayer(l)!;
  if (!g.played || c.grades.some((x) => x.gameId === g.id)) return;
  const line = g.box?.players[p.id];
  const perf = gameGrade(p, line);
  const moments = g.moments ?? [];
  const good = moments.filter((m) => m.good === true).length;
  const bad = moments.filter((m) => m.good === false).length;
  const read = good + bad ? Math.round((100 * good) / (good + bad)) : null;
  c.grades.push({ season: l.season, week: g.week, gameId: g.id, read, perf });
  if (c.grades.length > K.gradesKept) c.grades.shift();
  const played = !!line && (line.pa > 0 || line.ra > 0 || line.tg > 0);
  if (perf !== null) adjustCareer(l, { trust: K.trustPerGrade * (perf - K.trustGradePivot) + K.trustReadGood * (good - bad), fame: K.fameStat * Math.max(0, perf - K.fameGradePivot) });
  else if (good + bad) adjustCareer(l, { trust: K.trustReadGood * (good - bad) });
  if (played) adjustCareer(l, { health: -(perf !== null ? K.gameWear : K.gameWear * K.backupWear) });
  const us = g.home === p.teamId ? 0 : 1;
  const opp = l.teams[us === 0 ? g.away : g.home]!;
  const [mine, theirs] = [g.score![us], g.score![us === 0 ? 1 : 0]];
  const res = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
  const label = g.playoffRound ? ['', 'Wild Card', 'Divisional', 'Conference', l.champName][g.playoffRound] : `Week ${g.week}`;
  careerLog(
    l,
    `${label}, ${res} ${mine}-${theirs} vs. ${opp.abbrev}: ${statSummary(p, line)}${perf !== null ? ` · grade ${letterGrade(perf)}` : ''}${read !== null ? ` · reads ${read}%` : ''}.`,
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
    const pay = Math.round(((p.contract.salary + p.contract.proration) / CONFIG.league.regularWeeks) * K.takeHome);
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
  if (l.phase === 'seasonEnd') {
    const s = p.stats[l.season];
    const aw = p.awards.filter((a) => a.startsWith(`${l.season} `)).map((a) => a.slice(5));
    careerLog(l, `Season over. ${s ? statSummary(p, s) : 'No stats this season'}${aw.length ? `. Honors: ${aw.join(', ')}` : ''}.`, 'trophy', aw.length ? 'good' : undefined);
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
function onTeamChange(l: League, from: number | null, fromStatus: Player['status']) {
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

/** One step of the season flow (every team AI-run), plus the career's week or offseason step. */
export function advanceCareer(l: League): AdvanceResult {
  const c = l.career;
  const p = careerPlayer(l);
  if (!c || !p) return advance(l);
  if (c.retired) return { ok: false, message: 'Your career is over.' };
  const from = l.phase;
  const fromTeam = careerTeamId(l);
  const fromStatus = p.status;
  const inSeason = from === 'regular' || from === 'playoffs';
  const week = inSeason ? careerWeekGame(l) : undefined;
  const r = advance(l);
  if (!r.ok) return r;
  if (week) careerAfterGame(l, week);
  if (l.phase !== from) onPhase(l, from);
  else if (inSeason) careerWeek(l, from === 'regular');
  else if (l.phase === 'freeAgency') c.counts = {};
  onTeamChange(l, fromTeam, fromStatus);
  if (p.age >= CONFIG.retire.forcedAge && !c.retired && l.phase === 'resign') retireCareer(l);
  return r;
}

/** Sim ahead: to the end of the regular season or of this phase, resolving events passively. */
export function simCareer(l: League, target: 'endRegular' | 'nextPhase', maxSteps = 40) {
  const start = l.phase;
  for (let i = 0; i < maxSteps; i++) {
    if (target === 'endRegular' && l.phase !== 'regular') return;
    if (target === 'nextPhase' && l.phase !== start) return;
    autoResolveEvents(l);
    if (!advanceCareer(l).ok) return;
  }
}

/** Accept a free-agent offer. */
export function acceptOffer(l: League, teamId: number): boolean {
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
  retire(l, p);
  c.retired = true;
  careerLog(l, `You retired after ${p.experience} season${p.experience === 1 ? '' : 's'}.`, 'retire');
}
