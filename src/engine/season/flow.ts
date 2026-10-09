// The season/offseason state machine. Each advance() call moves the league one step.
import { autoDepth, fixDepth, perceivedStrength } from '../ai/depth';
import { isCareerPlayer } from '../career/hooks';
import { applyAiTrades, applyInjurySignings } from '../ai/moves';
import { refreshTradeBlocks } from '../ai/tradeBlock';
import { CONFIG } from '../config/balance';
import { invalidateCaches } from '../core/cache';
import { Rng } from '../core/rng';
import { activeRosterCount, capSpace, rosterChanged, teamPlayers } from '../contracts';
import { adjust, autoResolveEvents, generateEvents } from '../events/events';
import { finishDraft, runDraftUntilUser, setupDraft, draftDone } from '../offseason/draft';
import { aiCapCleanup, aiFillRoster, aiMakeOffers, aiTrimRoster, askingAav, askingYears, resolveOffers, signPlayer } from '../offseason/market';
import { injuryWeeksFor, mentorGrowth } from '../makeup';
import { progressPlayer, retire, retirementChance } from '../offseason/progression';
import { advanceStaffYear, fillUserVacancies, recordStaffSeason } from '../staff/carousel';
import { moveUserCoach } from '../staff/user-coach';
import { devCoaching } from '../staff/staff';
import { advanceMorale } from '../morale';
import { generateOwnerEvents } from '../owner/events';
import { applyFacilityMedical, facilityGrowth, facilityScoutPoints } from '../owner/hooks';
import { applyScoutYear, applyStaffClubScouts } from '../scouts';
import { applyOwnerWeek, bailOut, buyFranchise, closeOwnerSeason, isOwnerMode, openOwnerProjects, openOwnerYear } from '../owner/owner';
import { clearPerceptionCache, MEDIA, perceivedOverall } from '../perception';
import { posOverall } from '../ratings';
import { sportOf } from '../sport';
import { applyAutoScout, applyRecordScoutReads, autoScoutSettings } from '../scouting';
import { buildSimTeam, gameWeather } from '../../sports/football/match/build';
import { emptyLine, GameSim } from '../../sports/football/match/game';
import { NO_USER, type Game, type League, type Player, type StatLine } from '../types';
import { computeAwards } from '../../sports/football/awards';
import { makeSchedule } from '../../sports/football/schedule';
import { computeStandings, pct, playoffSeeds, rankTeams, recordStr } from './standings';
import { addNews } from '../news';

const L = CONFIG.league;
const OFF = CONFIG.offseason;
const rngFor = (l: League, ...labels: (string | number)[]) => new Rng(l.seed).fork(...labels);

/** False while the generated prior season plays out with every team under AI control. */
export const hasUser = (l: League) => l.userTeamId !== NO_USER;

const news = (l: League, text: string, kind: League['news'][number]['kind'] = 'league', icon?: string) => addNews(l, text, kind, icon);

export function isUserGame(l: League, g: Game) {
  return g.home === l.userTeamId || g.away === l.userTeamId;
}

export function currentWeekGames(l: League): Game[] {
  return l.games.filter((g) => g.week === l.week);
}

export function userGameThisWeek(l: League): Game | undefined {
  return currentWeekGames(l).find((g) => isUserGame(l, g) && !g.played);
}

/** The user's game this week, played or not (undefined on a bye). */
export function userWeekGame(l: League): Game | undefined {
  return currentWeekGames(l).find((g) => isUserGame(l, g));
}

/** The user's next unplayed game (this week or later). */
export function nextUserGame(l: League): Game | undefined {
  return l.games.filter((g) => isUserGame(l, g) && !g.played).sort((a, b) => a.week - b.week)[0];
}

export function createSim(l: League, g: Game, opts: { interactive: boolean; recordLog: boolean; playCalls?: boolean }): GameSim {
  const r = rngFor(l, 'game', g.id);
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const playoff = !!g.playoffRound;
  g.weather = g.weather ?? (g.neutral ? 'dome' : gameWeather(r.fork('wx'), home, g.week));
  return new GameSim({
    home: buildSimTeam(l, home, r.fork('home'), { isUser: g.home === l.userTeamId, playoff }),
    away: buildSimTeam(l, away, r.fork('away'), { isUser: g.away === l.userTeamId, playoff }),
    rng: r.fork('sim'),
    weather: g.weather,
    neutral: g.neutral,
    playoff,
    recordLog: opts.recordLog,
    interactive: opts.interactive,
    playCalls: opts.playCalls,
  });
}

const STAT_KEYS = Object.keys(emptyLine()) as (keyof StatLine)[];

function addStats(target: StatLine, src: StatLine) {
  for (const k of STAT_KEYS) target[k] += src[k];
}

export function applyGame(l: League, g: Game, sim: GameSim) {
  g.played = true;
  g.score = [sim.score[0], sim.score[1]];
  g.ot = sim.ot;
  g.box = sim.box;
  const user = isUserGame(l, g);
  // Play-by-play is only kept for games the user coached or quick-simmed; others keep the box score.
  if (user) g.log = sim.log;
  if (sim.decisions.length) g.decisions = sim.decisions;
  for (const pidStr in sim.box.players) {
    const p = l.players[Number(pidStr)];
    if (!p) continue;
    const line = sim.box.players[Number(pidStr)]!;
    if (!g.playoffRound) {
      const st = (p.stats[l.season] ??= { ...emptyLine(), teamId: p.teamId ?? -1 });
      st.teamId = p.teamId ?? st.teamId;
      addStats(st, line);
    }
  }
  for (const inj of sim.injuries) {
    const p = l.players[inj.pid];
    if (!p || inj.weeks <= 0) continue;
    const weeks = injuryWeeksFor(p, inj.weeks);
    p.injury = { weeks: Math.max(weeks, p.injury?.weeks ?? 0), desc: inj.desc, fresh: true };
    if (p.teamId === l.userTeamId)
      news(l, `${p.pos} ${p.first} ${p.last} suffered a ${inj.desc} — out ${weeks >= L.seasonEndingWeeks ? 'for the season' : `~${weeks} wk`}.`, 'injury', 'injury');
  }
  delete l.weekBoosts[g.home];
  delete l.weekBoosts[g.away];
  if (user) {
    const us = g.home === l.userTeamId ? 0 : 1;
    const my = g.score[us];
    const their = g.score[us === 0 ? 1 : 0];
    const opp = l.teams[us === 0 ? g.away : g.home]!;
    const c = l.coach;
    const O = CONFIG.owner;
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
    news(
      l,
      `${g.playoffRound ? ['', 'Wild Card', 'Divisional', 'Conference', l.champName][g.playoffRound] + ': ' : `Week ${g.week}: `}${verb} the ${opp.city} ${opp.name} ${my}-${their}${g.ot ? ' (OT)' : ''}.`,
      'game',
      my > their ? 'win' : my < their ? 'loss' : 'tie',
    );
  }
}

/** Sim all unplayed games this week (the user's too unless already played). */
export function simWeek(l: League): void {
  if (l.phase !== 'regular' && l.phase !== 'playoffs') return;
  autoResolveEvents(l);
  for (const g of currentWeekGames(l)) {
    if (g.played) continue;
    const sim = createSim(l, g, { interactive: false, recordLog: isUserGame(l, g) });
    sim.simToEnd();
    applyGame(l, g, sim);
  }
  endWeek(l);
}

function aiTrades(l: League, step: string | number) {
  for (const h of applyAiTrades(l, rngFor(l, 'ai-trades', l.season, step))) news(l, h, 'transaction', 'trade');
}

function tickInjuries(l: League) {
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.injury) {
      if (p.injury.fresh) p.injury.fresh = false;
      else {
        p.injury.weeks--;
        if (p.injury.weeks <= 0) p.injury = null;
      }
    }
    if (p.suspension > 0 && p.teamId !== null) p.suspension--;
  }
}


function endWeek(l: League) {
  tickInjuries(l);
  applyFacilityMedical(l);
  // Owner mode (§14): the week's books and business events, before the week advances.
  applyOwnerWeek(l);
  generateOwnerEvents(l);
  const regular = l.phase === 'regular';
  if (regular) {
    if (hasUser(l)) {
      l.scoutPoints = Math.max(0, l.scoutPoints + L.scoutPointsPerWeek + facilityScoutPoints(l));
      if (autoScoutSettings(l).enabled) applyAutoScout(l);
    }
    for (const h of applyInjurySignings(l)) news(l, h, 'transaction', 'sign');
    for (const t of l.teams) {
      if (t.id === l.userTeamId) continue;
      if (activeRosterCount(l, t.id) < L.rosterMax) aiFillRoster(l, t, teamPlayers(l, t.id).length + (L.rosterMax - activeRosterCount(l, t.id)));
      autoDepth(l, t);
      if (l.week % OFF.aiPlanEveryWeeks === 0) t.plan = sportOf(l).plans.ai(l, t);
    }
    if (hasUser(l)) fixDepth(l, l.teams[l.userTeamId]!);
    advanceMorale(l);
    if (l.week <= L.tradeDeadlineWeek) {
      refreshTradeBlocks(l);
      aiTrades(l, l.week);
    }
    if (l.week === L.tradeDeadlineWeek) news(l, 'The trade deadline has passed.', 'league', 'clock');
    l.week++;
    if (l.week > L.regularWeeks) {
      setupPlayoffs(l);
      return;
    }
    const n = rngFor(l, 'evcount', l.season, l.week).chance(CONFIG.events.perWeekChance) ? 1 : 0;
    if (n && hasUser(l)) generateEvents(l, 'season', n, `${l.season}-${l.week}`);
    return;
  }
  // playoffs
  advancePlayoffs(l);
}

function setupPlayoffs(l: League) {
  const st = computeStandings(l);
  l.playoffSeeds = [playoffSeeds(l, 0, st), playoffSeeds(l, 1, st)];
  l.phase = 'playoffs';
  l.week = 19;
  const inIt = l.playoffSeeds.some((s) => s.includes(l.userTeamId));
  if (hasUser(l))
    news(
      l,
      inIt
        ? `You're in the playoffs as the #${l.playoffSeeds.find((s) => s.includes(l.userTeamId))!.indexOf(l.userTeamId) + 1} seed!`
        : 'Your season is over. No playoffs this year.',
      'league',
      inIt ? 'ticket' : 'sun',
    );
  if (inIt) l.coach.playoffApps++;
  for (const seeds of l.playoffSeeds) {
    for (const [a, b] of [
      [1, 6],
      [2, 5],
      [3, 4],
    ] as const)
      l.games.push({ id: l.nextGameId++, season: l.season, week: 19, home: seeds[a]!, away: seeds[b]!, played: false, playoffRound: 1 });
  }
}

function winner(g: Game): number {
  return g.score![0] > g.score![1] ? g.home : g.away;
}

function advancePlayoffs(l: League) {
  const round = l.week - 18;
  const games = l.games.filter((g) => g.playoffRound === round);
  if (games.some((g) => !g.played)) return;
  const seeds = l.playoffSeeds!;
  const seedOf = (id: number) => {
    for (const s of seeds) {
      const i = s.indexOf(id);
      if (i >= 0) return i;
    }
    return 9;
  };
  const alive = (conf: number) => {
    const s = seeds[conf]!;
    const winners = games.map(winner).filter((id) => s.includes(id));
    if (round === 1) winners.push(s[0]!);
    return winners.sort((a, b) => seedOf(a) - seedOf(b));
  };
  const add = (h: number, a: number, r: number, neutral = false) =>
    l.games.push({ id: l.nextGameId++, season: l.season, week: 18 + r, home: h, away: a, played: false, playoffRound: r, neutral });
  if (round === 1) {
    for (const c of [0, 1]) {
      const w = alive(c);
      add(w[0]!, w[3]!, 2);
      add(w[1]!, w[2]!, 2);
    }
  } else if (round === 2) {
    for (const c of [0, 1]) {
      const w = alive(c);
      add(w[0]!, w[1]!, 3);
    }
  } else if (round === 3) {
    const c0 = games.map(winner).find((id) => seeds[0]!.includes(id))!;
    const c1 = games.map(winner).find((id) => seeds[1]!.includes(id))!;
    add(c0, c1, 4, true);
  } else {
    endSeason(l);
    return;
  }
  l.week++;
  const userLost = games.some((g) => isUserGame(l, g) && winner(g) !== l.userTeamId);
  if (userLost) news(l, `Eliminated in the ${['', 'Wild Card round', 'Divisional round', 'Conference Championship'][round]}.`, 'game', 'x');
}

function playoffResult(l: League, teamId: number): string {
  let deepest = 0;
  let wonFinal = false;
  for (const g of l.games) {
    if (!g.playoffRound || (g.home !== teamId && g.away !== teamId)) continue;
    deepest = Math.max(deepest, g.playoffRound);
    if (g.playoffRound === 4 && winner(g) === teamId) wonFinal = true;
  }
  if (wonFinal) return 'Champion';
  return ['Missed playoffs', 'Lost Wild Card', 'Lost Divisional', 'Lost Conference', 'Lost Final'][deepest]!;
}

export function endSeason(l: League) {
  const final = l.games.find((g) => g.playoffRound === 4)!;
  const champ = winner(final);
  const runner = final.home === champ ? final.away : final.home;
  const st = computeStandings(l);
  // Final ranking for the draft: playoff depth, then record.
  const depth = (id: number) => {
    const r = playoffResult(l, id);
    return ['Champion', 'Lost Final', 'Lost Conference', 'Lost Divisional', 'Lost Wild Card', 'Missed playoffs'].indexOf(r);
  };
  const byRecord = rankTeams(
    l,
    l.teams.map((t) => t.id),
    st,
  );
  l.lastStandings = [...byRecord].sort((a, b) => depth(a) - depth(b) || byRecord.indexOf(a) - byRecord.indexOf(b));
  for (const t of l.teams) {
    const s = st[t.id]!;
    const seed = (l.playoffSeeds ?? []).map((sd) => sd.indexOf(t.id)).find((i) => i >= 0);
    t.history.push({ season: l.season, w: s.w, l: s.l, t: s.t, result: playoffResult(l, t.id), pf: s.pf, pa: s.pa, ...(seed !== undefined ? { seed: seed + 1 } : {}) });
  }
  recordStaffSeason(l);
  const aw = computeAwards(l);
  const tag = (id: number | undefined, label: string) => {
    if (id === undefined) return;
    const p = l.players[id]!;
    p.awards.push(`${l.season} ${label}`);
    news(l, `${label}: ${p.pos} ${p.first} ${p.last} (${l.teams[p.stats[l.season]?.teamId ?? 0]?.abbrev ?? ''})`, 'award', 'trophy');
  };
  tag(aw.mvp, 'MVP');
  tag(aw.opoy, 'Offensive Player of the Year');
  tag(aw.dpoy, 'Defensive Player of the Year');
  tag(aw.oroy, 'Offensive Rookie of the Year');
  tag(aw.droy, 'Defensive Rookie of the Year');
  const playoffs = l.games
    .filter((g) => g.playoffRound && g.score)
    .map((g) => ({ round: g.playoffRound!, home: g.home, away: g.away, score: g.score!, ...(g.ot ? { ot: true } : {}) }));
  const us = st[l.userTeamId];
  const result = us ? playoffResult(l, l.userTeamId) : '';
  l.history.push({ season: l.season, champion: champ, runnerUp: runner, ...aw, userTeam: l.userTeamId, userRecord: us ? recordStr(us) : '', userResult: result, playoffs });
  const ct = l.teams[champ]!;
  news(l, `The ${ct.city} ${ct.name} win the ${l.champName}!`, 'league', 'trophy');
  if (!us) {
    l.phase = 'seasonEnd';
    l.events = [];
    return;
  }

  // Owner evaluation
  const c = l.coach;
  const O = CONFIG.owner;
  const met = goalMet(l, result, us.w);
  const rounds = ['Lost Wild Card', 'Lost Divisional', 'Lost Conference', 'Lost Final', 'Champion'].indexOf(result) + 1;
  adjust(l, { trust: (met ? O.goalMetBonus : -O.goalMissPenalty) + rounds * O.playoffRoundBonus + (result === 'Champion' ? O.titleBonus : 0), fans: met ? O.goalFans : -O.goalFans });
  if (result === 'Champion') {
    c.titles++;
    adjust(l, { fans: O.titleFans, chem: O.titleChem });
  }
  c.seasons++;
  const owner = isOwnerMode(l);
  news(
    l,
    `Season review: ${recordStr(us)}, ${result}. ${owner ? 'Fan expectation' : 'Owner goal'} (${c.goal.text}) ${met ? 'met' : 'missed'}.`,
    'career',
    met ? 'briefcase' : 'alert',
  );
  // In owner mode nobody can fire you; the bank or the league can force a sale (§14).
  if (owner) l.phase = closeOwnerSeason(l, result) ? 'fired' : 'seasonEnd';
  else l.phase = c.trust < O.fireThreshold ? 'fired' : 'seasonEnd';
  if (l.phase === 'fired' && !owner) news(l, `You have been fired by the ${l.teams[l.userTeamId]!.name}.`, 'career', 'fired');
  l.events = [];
}

function goalMet(l: League, result: string, wins: number): boolean {
  const g = l.coach.goal;
  switch (g.kind) {
    case 'wins':
      return wins >= g.wins;
    case 'playoffs':
      return result !== 'Missed playoffs';
    case 'division': {
      const t = l.teams[l.userTeamId]!;
      const st = computeStandings(l);
      const div = l.teams.filter((x) => x.conf === t.conf && x.div === t.div).map((x) => x.id);
      return rankTeams(l, div, st)[0] === t.id;
    }
    case 'conf':
      return result === 'Lost Final' || result === 'Champion' || result === 'Lost Conference';
    case 'title':
      return result === 'Champion';
  }
}

export function jobOffers(l: League): number[] {
  const order = l.lastStandings ?? l.teams.map((t) => t.id);
  return [...order]
    .reverse()
    .filter((id) => id !== l.userTeamId)
    .slice(0, CONFIG.owner.jobOffers);
}

export function takeJob(l: League, teamId: number) {
  moveUserCoach(l, l.userTeamId, teamId);
  l.userTeamId = teamId;
  if (l.scouts) applyStaffClubScouts(l, teamId);
  if (l.mode === 'owner') buyFranchise(l, teamId);
  const J = CONFIG.owner.newJob;
  l.coach.trust = J.trust;
  l.coach.fans = J.fans;
  l.coach.chemistry = J.chem;
  if (!l.coach.teamsCoached.includes(teamId)) l.coach.teamsCoached.push(teamId);
  l.phase = 'seasonEnd';
  news(
    l,
    l.mode === 'owner'
      ? `You've bought the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}. Fresh start.`
      : `You've been hired as head coach and GM of the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}. Fresh start.`,
    'career',
    'handshake',
  );
}

/** Override a firing: keep the current team, with owner trust reset just above the fire line. */
export function stayOnJob(l: League) {
  if (l.mode === 'owner') {
    if (bailOut(l)) return; // refused: not an insolvency sale
    l.phase = 'seasonEnd';
    news(l, `You kept the ${l.teams[l.userTeamId]!.city} ${l.teams[l.userTeamId]!.name} with your own money.`, 'career', 'handshake');
    return;
  }
  l.coach.trust = CONFIG.owner.forceStayTrust;
  l.phase = 'seasonEnd';
  news(l, `You talked your way back into the job with the ${l.teams[l.userTeamId]!.city} ${l.teams[l.userTeamId]!.name}. The owner is watching closely.`, 'career', 'handshake');
}

/** seasonEnd → resign: retirements, development, contracts roll over. */
function newLeagueYear(l: League) {
  const rng = rngFor(l, 'offseason', l.season);
  const sp = sportOf(l);
  const prevSeason = l.season;
  // Retirements
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' && p.status !== 'fa') continue;
    // The career player retires when the user says so (§13.2), or at the forced age.
    if (isCareerPlayer(l, p) && p.age < CONFIG.retire.forcedAge) continue;
    if (rng.fork('ret', p.id).chance(retirementChance(sp, p))) {
      const notable = p.teamId === l.userTeamId || posOverall(sp, p.ratings, p.pos) >= OFF.notableRetireOvr || p.awards.length > 0;
      if (notable) news(l, `${p.pos} ${p.first} ${p.last} retires after ${p.experience} seasons.`, 'transaction', 'retire');
      retire(l, p);
    }
  }
  // Development & aging. Mentors are read before anyone ages, so the order players are visited doesn't matter.
  const mentor = new Map<number, number>();
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'active') mentor.set(p.id, mentorGrowth(l, p));
  }
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' && p.status !== 'fa') continue;
    const gp = p.stats[prevSeason]?.gp ?? 0;
    // Extra growth rate: a veteran mentor, plus the club's training center (§14.3a).
    const growth = (mentor.get(p.id) ?? 0) + (p.status === 'active' ? facilityGrowth(l, p.teamId) : 0);
    progressPlayer(sp, p, rng.fork('dev', p.id), gp, devCoaching(l, p), growth);
    p.age++;
    if (p.status === 'active') {
      p.experience++;
      p.yearsWithTeam++;
    }
    if (p.injury) {
      p.injury.weeks -= OFF.injuryHealWeeks;
      if (p.injury.weeks <= 0) p.injury = null;
    }
    p.suspension = Math.max(0, p.suspension - OFF.suspensionServed);
    if (p.contract) {
      p.contract.yearsLeft--;
      p.contract.baseCut = 0;
    }
  }
  clearPerceptionCache();
  // The coaches who developed this group move on (or don't) only after the development pass.
  advanceStaffYear(l);
  for (const t of l.teams) {
    t.deadCap = 0;
    t.capBonus = 0;
  }
  l.cap = Math.round(l.cap * (1 + L.capGrowth));
  l.season++;
  l.week = 0;
  l.phase = 'resign';
  l.games = [];
  openOwnerYear(l);
  for (const name of applyScoutYear(l)) if (hasUser(l)) news(l, `Scout ${name}'s contract ran out and he has left the club.`, 'transaction', 'search');
  updateTeamModes(l);
  // AI re-signings
  for (const t of l.teams) {
    if (t.id === l.userTeamId) continue;
    aiCapCleanup(l, t);
    const expiring = teamPlayers(l, t.id)
      .filter((p) => p.contract && p.contract.yearsLeft <= 0)
      .sort((a, b) => perceivedOverall(l, t.id, b).mean - perceivedOverall(l, t.id, a).mean);
    for (const p of expiring) {
      if (isCareerPlayer(l, p)) continue; // contract talks are the user's call (§13.2)
      const ask = askingAav(l, p);
      if (aiWantsToResign(l, t, p) && capSpace(l, t) - ask > OFF.resignCapCushion) signPlayer(l, p, t.id, ask, askingYears(p));
    }
  }
  refreshTradeBlocks(l);
  aiTrades(l, 'resign');
  if (hasUser(l)) generateEvents(l, 'offseason', CONFIG.events.offseasonCount, `${l.season}-off1`);
}

/** Would an AI front office bring back its expiring player? */
export function aiWantsToResign(l: League, t: League['teams'][number], p: Player): boolean {
  const e = perceivedOverall(l, t.id, p).mean;
  return e >= CONFIG.career.wantResignMinOvr && p.age <= OFF.resignMaxAge && (t.mode !== 'rebuild' || p.age <= OFF.rebuildResignMaxAge);
}

function enterFreeAgency(l: League) {
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'active' && p.contract && p.contract.yearsLeft <= 0) {
      const team = p.teamId === null ? null : l.teams[p.teamId];
      if (team?.id === l.userTeamId) news(l, `${p.pos} ${p.first} ${p.last} hits free agency.`, 'transaction', 'door');
      p.status = 'fa';
      p.teamId = null;
      rosterChanged(l);
      p.contract = null;
      p.yearsWithTeam = 0;
      if (team) fixDepth(l, team);
    }
  }
  l.phase = 'freeAgency';
  l.faDay = 1;
  l.faOffers = l.faOffers.filter((o) => o.teamId === l.userTeamId);
  aiMakeOffers(l, rngFor(l, 'fa', l.season, 0));
  refreshTradeBlocks(l);
  aiTrades(l, 'fa');
}

function faNextDay(l: League) {
  const signed = resolveOffers(l, l.faDay);
  const big = signed.slice(0, OFF.faNewsPerDay);
  for (const s of big) news(l, s, 'transaction', 'sign');
  l.faDay++;
  if (l.faDay > CONFIG.fa.days) {
    l.faOffers = [];
    l.phase = 'draft';
    setupDraft(l);
    if (hasUser(l))
      news(l, `The combine is complete — measurables for every prospect are now public. You have ${l.scoutPoints} scouting points to spend before the draft.`, 'league', 'clock');
    return;
  }
  aiMakeOffers(l, rngFor(l, 'fa', l.season, l.faDay), OFF.faOffersPerDay);
}

/** Each AI front office decides whether it's contending or rebuilding from its own read of its roster. */
export function updateTeamModes(l: League) {
  const order = [...l.teams].sort((a, b) => perceivedStrength(l, b, b.id) - perceivedStrength(l, a, a.id));
  order.forEach((t, i) => (t.mode = i < OFF.teamModes.contend ? 'contend' : i >= OFF.teamModes.rebuildFrom ? 'rebuild' : 'balanced'));
}

export function preparePreseason(l: League) {
  if (hasUser(l)) applyRecordScoutReads(l, l.season);
  const rng = rngFor(l, 'preseason', l.season);
  l.games = makeSchedule(l, rng.fork('schedule'));
  l.week = 0;
  l.phase = 'preseason';
  // Picks three drafts out
  for (let s = l.season + 1; s <= l.season + OFF.pickYearsAhead; s++) {
    for (const t of l.teams) {
      for (let r = 1; r <= L.draftRounds; r++) {
        if (!l.picks.some((p) => p.season === s && p.round === r && p.originalTeam === t.id))
          l.picks.push({ id: l.nextPickId++, season: s, round: r, originalTeam: t.id, owner: t.id });
      }
    }
  }
  l.picks = l.picks.filter((p) => p.season > l.season - 1 || p.overall !== undefined).filter((p) => p.season >= l.season);
  // Next year's class so we can scout all season
  const sp = sportOf(l);
  const cls = sp.gen.draftClass(sp, rng.fork('class'), l.nextPlayerId, l.settings.draftStrength ?? 0);
  for (const p of cls) l.players[p.id] = p;
  rosterChanged(l);
  l.nextPlayerId += cls.length;
  l.draftClassSeason = l.season + 1;
  if (hasUser(l)) setOwnerGoal(l);
  openOwnerProjects(l);
  for (const t of l.teams) {
    if (t.id === l.userTeamId) fixDepth(l, t);
    else {
      autoDepth(l, t);
      t.plan = sportOf(l).plans.ai(l, t);
    }
  }
  updateTeamModes(l);
  advanceMorale(l);
  refreshTradeBlocks(l);
  compactOldPlayers(l);
}

/** Owner goal from public expectations. */
export function setOwnerGoal(l: League) {
  l.coach.goal = ownerGoalFor(l, l.userTeamId);
}

/** The goal an owner would set for a new coach of `teamId`, from the media's preseason ranking. */
export function ownerGoalFor(l: League, teamId: number): League['coach']['goal'] {
  const ranks = [...l.teams].sort((a, b) => perceivedStrength(l, b, MEDIA) - perceivedStrength(l, a, MEDIA)).map((t) => t.id);
  const r = ranks.indexOf(teamId);
  const R = CONFIG.owner.goalRanks;
  const W = CONFIG.owner.goalWins;
  return r < R.conf
    ? { text: 'Reach the conference championship', wins: 0, kind: 'conf' }
    : r < R.playoffs
      ? { text: 'Make the playoffs', wins: 0, kind: 'playoffs' }
      : r < R.wins
        ? { text: `Win at least ${W.high} games`, wins: W.high, kind: 'wins' }
        : { text: `Win at least ${W.low} games`, wins: W.low, kind: 'wins' };
}

/** Retired players keep bio, stats and awards only. */
function compactOldPlayers(l: League) {
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'retired' && (p.retiredSeason ?? 0) < l.season - 1) {
      const hasStats = Object.keys(p.stats).length > 0;
      if (!hasStats && !p.awards.length) delete l.players[id];
    }
  }
  rosterChanged(l);
}

export interface AdvanceResult {
  ok: boolean;
  message?: string;
}

export function rosterLimitProblem(l: League): string | null {
  const n = activeRosterCount(l, l.userTeamId);
  if (n > L.rosterMax) return `Your roster has ${n} active players. Cut down to ${L.rosterMax} before the season starts (injured players with ${L.irWeeks}+ weeks go on IR and don't count).`;
  return null;
}

/** An AI front office's final cuts: down to the roster max, under the cap, holes filled. */
export function applyCutDown(l: League, t: League['teams'][number]) {
  aiTrimRoster(l, t, L.rosterMax);
  const cuts = aiCapCleanup(l, t);
  if (cuts.some((p) => posOverall(sportOf(l), p.ratings, p.pos) >= OFF.notableCutOvr))
    news(
      l,
      `The ${t.name} release ${cuts
        .map((p) => `${p.pos} ${p.last}`)
        .slice(0, 3)
        .join(', ')} in cap moves.`,
      'transaction',
      'scissors',
    );
  aiFillRoster(l, t, L.rosterMax);
  autoDepth(l, t);
  t.plan = sportOf(l).plans.ai(l, t);
}

function beginRegularSeason(l: League): AdvanceResult {
  const problem = rosterLimitProblem(l);
  if (problem) return { ok: false, message: problem };
  for (const t of l.teams) if (t.id !== l.userTeamId) applyCutDown(l, t);
  const userTeam = l.teams[l.userTeamId];
  if (userTeam) {
    if (teamPlayers(l, l.userTeamId).length < L.rosterMin) {
      aiFillRoster(l, userTeam, L.rosterMin);
      news(l, `Your roster was below ${L.rosterMin}; the front office signed minimum-salary depth.`, 'transaction', 'clipboard');
    }
    fixDepth(l, userTeam);
    fillUserVacancies(l);
  }
  // Unsigned veterans who can't find work may retire.
  const rng = rngFor(l, 'fa-retire', l.season);
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'fa' || isCareerPlayer(l, p)) continue;
    const ovr = posOverall(sportOf(l), p.ratings, p.pos);
    const R = OFF.faRetire;
    const chance = (p.age >= R.vetAge ? R.vetChance : R.baseChance) + (ovr < R.poorOvr ? R.poorChance : ovr < R.weakOvr ? R.weakChance : 0);
    if (rng.fork(p.id).chance(chance)) retire(l, p);
  }
  l.phase = 'regular';
  l.week = 1;
  if (!userTeam) return { ok: true };
  if (!l.coach.teamsCoached.includes(l.userTeamId)) l.coach.teamsCoached.push(l.userTeamId);
  news(
    l,
    `Week 1 is here. ${isOwnerMode(l) ? 'The fans expect you to' : "Owner's goal:"} ${isOwnerMode(l) ? l.coach.goal.text.charAt(0).toLowerCase() + l.coach.goal.text.slice(1) : l.coach.goal.text}.`,
    'league',
    'football',
  );
  generateEvents(l, 'season', 1, `${l.season}-w1`);
  return { ok: true };
}

/** One step forward. Regular season/playoffs: a week. Offseason: a phase (or FA day / draft chunk). */
export function advance(l: League): AdvanceResult {
  invalidateCaches();
  try {
    return advanceInner(l);
  } finally {
    invalidateCaches();
  }
}

function advanceInner(l: League): AdvanceResult {
  switch (l.phase) {
    case 'regular':
    case 'playoffs':
      simWeek(l);
      return { ok: true };
    case 'seasonEnd':
      newLeagueYear(l);
      return { ok: true };
    case 'fired':
      return { ok: false, message: 'Pick a new job (or retire) first.' };
    case 'resign':
      autoResolveEvents(l);
      enterFreeAgency(l);
      return { ok: true };
    case 'freeAgency':
      faNextDay(l);
      return { ok: true };
    case 'draft':
      if (!l.draft) setupDraft(l);
      if (!draftDone(l)) {
        autoScoutBeforeDraft(l);
        runDraftUntilUser(l, true);
      }
      finishDraft(l);
      postDraft(l);
      return { ok: true };
    case 'preseason':
      return beginRegularSeason(l);
  }
}

/** The user skipped draft prep: let the staff spend what's left before it picks for them. */
export function autoScoutBeforeDraft(l: League) {
  if (!hasUser(l) || !autoScoutSettings(l).enabled) return;
  const r = applyAutoScout(l);
  if (r.points > 0)
    news(l, `Your scouts spent ${r.points} points on ${r.prospects} prospects before the draft${r.interviews ? ` (${r.interviews} interviews)` : ''}.`, 'league', 'search');
}

export function postDraft(l: League) {
  // AI teams sign a few undrafted rookies to camp.
  for (const t of l.teams) {
    if (t.id === l.userTeamId) continue;
    aiFillRoster(l, t, Math.min(L.offseasonRosterMax, teamPlayers(l, t.id).length + OFF.campSignings));
  }
  preparePreseason(l);
  aiTrades(l, 'preseason'); // not in preparePreseason: league generation runs that too, before any front office exists
  if (hasUser(l)) generateEvents(l, 'offseason', 1, `${l.season}-camp`);
}

/** Sim forward to a target point, auto-resolving events. */
export function simUntil(l: League, target: 'endRegular' | 'endSeason' | 'nextPhase', maxSteps = 60) {
  const start = l.phase;
  for (let i = 0; i < maxSteps; i++) {
    if (target === 'endRegular' && l.phase !== 'regular') return;
    if (target === 'endSeason' && l.phase !== 'regular' && l.phase !== 'playoffs') return;
    if (target === 'nextPhase' && l.phase !== start) return;
    autoResolveEvents(l);
    const r = advance(l);
    if (!r.ok) return;
  }
}

export function winPct(l: League, teamId: number): number {
  const s = computeStandings(l)[teamId]!;
  return pct(s.w, s.l, s.t);
}

