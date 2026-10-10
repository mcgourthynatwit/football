// The season calendar (PLAN §16.3, phase runner). Each advance() call moves the league one step: a week in season;
// in the offseason a phase, a free-agency day or the draft. The work hangs off ordered ticks (season/ticks.ts): core's
// handlers are the tables below, and the user's mode adds its own and wraps the step (modes/).
import { autoDepth, fixDepth, perceivedStrength } from '../ai/depth';
import { applyAiTrades, applyInjurySignings } from '../ai/moves';
import { refreshTradeBlocks } from '../ai/tradeBlock';
import { capModel, capSpace } from '../cap';
import { applyFacilityMedical, facilityGrowth, facilityScoutPoints } from '../club/facilities';
import { CONFIG } from '../config/balance';
import { invalidateCaches } from '../core/cache';
import { Rng } from '../core/rng';
import { autoResolveEvents, generateEvents } from '../events/events';
import { injuryWeeksFor, mentorGrowth } from '../makeup';
import { coachOf, isControlled, modeOf } from '../modes/mode';
import { advanceMorale } from '../morale';
import { addNews } from '../news';
import { fmtMoney } from '../format';
import { draftDone, finishDraft, runDraftUntilUser, setupDraft } from '../offseason/draft';
import { aiCapCleanup, aiFillRoster, aiMakeOffers, aiPromoteFarm, aiTrimFarm, aiTrimRoster, askingAav, askingYears, resolveOffers, signPlayer } from '../offseason/market';
import { progressPlayer, retirementChance } from '../offseason/progression';
import { clearPerceptionCache, perceivedOverall } from '../perception';
import { minSalary, posOverall } from '../ratings';
import { activeRosterCount, farmPlayers, releasePlayer, retirePlayer, rosterChanged, teamPlayers } from '../roster';
import { aiFillFarm, applyFarmSeason, farmLevel, levelName, rushedBy } from '../club/farm';
import { applyAutoScout, applyRecordScoutReads } from '../scouting';
import { applyScoutYear } from '../scouts';
import { boxLines, indexed, type MatchResult, rulesOf, type Sport, sportOf } from '../sport';
import { advanceStaffYear, fillUserVacancies, recordStaffSeason } from '../staff/carousel';
import { devCoaching } from '../staff/staff';
import { NO_USER, type Game, type League, type Phase, type Player, type SeasonHistory, type StatLine } from '../types';
import { computeStandings, pct, rankTeams, recordStr } from './standings';
import { seriesDecided } from './series';
import { runTick, type Tick, type TickHandler } from './ticks';
import { asPickId, NO_TEAM, type TeamId } from '../ids';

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

// ---------- the match tick ----------

const statKeys = new WeakMap<Sport, (keyof StatLine)[]>();
const keysOf = (sp: Sport) => statKeys.get(sp) ?? statKeys.set(sp, Object.keys(sp.stats.empty()) as (keyof StatLine)[]).get(sp)!;

/** Book a finished game: score, box, season stats, injuries; the user's mode takes it from there for his own games. */
export function applyGame(l: League, g: Game, res: MatchResult) {
  const sp = sportOf(l);
  const keys = keysOf(sp);
  g.played = true;
  g.score = [res.score[0], res.score[1]];
  g.ot = res.ot;
  g.box = res.box;
  const user = isUserGame(l, g);
  // Play-by-play is only kept for games the user coached or quick-simmed; others keep the box score.
  if (user) g.log = res.log;
  if (res.decisions.length) g.decisions = res.decisions;
  const lines = boxLines(res.box);
  for (const pidStr in lines) {
    const p = l.players[Number(pidStr)];
    if (!p) continue;
    const line = lines[Number(pidStr)]!;
    if (!g.playoffRound) {
      const st = (p.stats[l.season] ??= { ...sp.stats.empty(), teamId: p.teamId ?? NO_TEAM });
      st.teamId = p.teamId ?? st.teamId;
      for (const k of keys) st[k] += line[k];
    }
  }
  for (const inj of res.injuries) {
    const p = l.players[inj.pid];
    if (!p || inj.weeks <= 0) continue;
    const weeks = injuryWeeksFor(p, inj.weeks);
    p.injury = { weeks: Math.max(weeks, p.injury?.weeks ?? 0), desc: inj.desc, fresh: true };
    if (p.teamId === l.userTeamId)
      news(l, `${p.pos} ${p.first} ${p.last} suffered a ${inj.desc} — out ${weeks >= rulesOf(l).seasonEndingWeeks ? 'for the season' : `~${weeks} wk`}.`, 'injury', 'injury');
  }
  delete l.weekBoosts[g.home];
  delete l.weekBoosts[g.away];
  if (user) modeOf(l).onUserGame(l, g);
}

/** A week's games by matchday, in schedule order. A daily sport sets `Game.day`; football plays one matchday a week. */
function matchdays(games: Game[]): Game[][] {
  const days = new Map<number, Game[]>();
  for (const g of games) (days.get(g.day ?? 0) ?? days.set(g.day ?? 0, []).get(g.day ?? 0)!).push(g);
  return [...days.entries()].sort((a, b) => a[0] - b[0]).map(([, gs]) => gs);
}

const MATCHDAY: readonly TickHandler[] = [];

/** Sim all unplayed games this week (the user's too unless already played), then the week's management tick. */
export function simWeek(l: League): void {
  if (l.phase !== 'regular' && l.phase !== 'playoffs') return;
  autoResolveEvents(l);
  for (const day of matchdays(currentWeekGames(l))) {
    for (const g of day) {
      if (g.played) continue;
      if (seriesDecided(l, g)) {
        l.games = l.games.filter((x) => x !== g); // the series is over: this game won't be played
        continue;
      }
      const sim = sportOf(l).match.create(l, g, { recordLog: isUserGame(l, g) });
      sim.simToEnd();
      applyGame(l, g, sim.result());
    }
    runTick(l, 'matchday', MATCHDAY);
  }
  endWeek(l);
}

// ---------- the management tick ----------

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

/** Every AI front office, weekly: fill the roster, set the depth chart, and now and then a new game plan. */
function aiRosters(l: League) {
  for (const t of l.teams) {
    if (t.id === l.userTeamId) continue;
    const active = activeRosterCount(l, t.id);
    if (active < rulesOf(l).rosterMax) aiFillRoster(l, t, teamPlayers(l, t.id).length + (rulesOf(l).rosterMax - active));
    else if (active > rulesOf(l).rosterMax && rulesOf(l).farm) aiTrimRoster(l, t, teamPlayers(l, t.id).length - (active - rulesOf(l).rosterMax)); // back from the injured list: someone goes down
    autoDepth(l, t);
    if (l.week % OFF.aiPlanEveryWeeks === 0) t.plan = sportOf(l).plans.ai(l, t);
  }
}

/** Every in-season week, regular season and postseason (owner mode adds the books at 30). */
const WEEK: readonly TickHandler[] = [
  { id: 'injuries', order: 10, run: (l) => tickInjuries(l) },
  { id: 'medical', order: 20, run: (l) => applyFacilityMedical(l) },
];

/** Regular-season weeks only, before the week advances. */
const REGULAR_WEEK: readonly TickHandler[] = [
  {
    id: 'scouting',
    order: 10,
    run(l) {
      if (!hasUser(l)) return;
      l.scoutPoints = Math.max(0, l.scoutPoints + L.scoutPointsPerWeek + facilityScoutPoints(l));
      if (l.settings.autoScout.enabled) applyAutoScout(l);
    },
  },
  { id: 'injury-signings', order: 20, run: (l) => applyInjurySignings(l).forEach((h) => news(l, h, 'transaction', 'sign')) },
  { id: 'ai-rosters', order: 30, run: (l) => aiRosters(l) },
  { id: 'user-depth', order: 40, run: (l) => hasUser(l) && fixDepth(l, l.teams[l.userTeamId]!) },
  { id: 'morale', order: 50, run: (l) => advanceMorale(l) },
  {
    id: 'trade-market',
    order: 60,
    run(l) {
      if (l.week <= rulesOf(l).tradeDeadlineWeek) {
        refreshTradeBlocks(l);
        aiTrades(l, l.week);
      }
      if (l.week === rulesOf(l).tradeDeadlineWeek) news(l, 'The trade deadline has passed.', 'league', 'clock');
    },
  },
];

function endWeek(l: League) {
  runTick(l, 'week', WEEK);
  if (l.phase === 'regular') {
    runTick(l, 'regularWeek', REGULAR_WEEK);
    l.week++;
    if (l.week > rulesOf(l).regularWeeks) {
      sportOf(l).season.startPostseason(l);
      return;
    }
    const n = rngFor(l, 'evcount', l.season, l.week).chance(CONFIG.events.perWeekChance) ? 1 : 0;
    if (n && hasUser(l)) generateEvents(l, 'season', n, `${l.season}-${l.week}`);
    return;
  }
  if (sportOf(l).season.advancePostseason(l)) endSeason(l);
}

// ---------- season end ----------

function winner(g: Game): TeamId {
  return g.score![0] > g.score![1] ? g.home : g.away;
}

/** The season into the books: the final standings, every club's line, staff records, awards and the league's history. */
function recordSeason(l: League) {
  const S = sportOf(l).season;
  const final = l.games.filter((g) => g.playoffRound === S.postseasonRounds && g.played).at(-1)!; // the last game of the final
  const champ = winner(final);
  const runner = final.home === champ ? final.away : final.home;
  const st = computeStandings(l);
  // Final ranking for the draft: the champion, then how deep each team went, then record.
  const depth = (id: TeamId) => {
    const r = S.postseasonResult(l, id);
    return r.champion ? 0 : S.postseasonRounds - r.depth + 1;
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
    t.history.push({ season: l.season, w: s.w, l: s.l, t: s.t, result: S.postseasonResult(l, t.id).label, pf: s.pf, pa: s.pa, ...(seed !== undefined ? { seed: seed + 1 } : {}) });
  }
  recordStaffSeason(l);
  const aw = S.awards(l);
  for (const { label, playerId } of aw) {
    if (playerId === undefined) continue;
    const p = l.players[playerId]!;
    p.awards.push(`${l.season} ${label}`);
    news(l, `${label}: ${p.pos} ${p.first} ${p.last} (${l.teams[p.stats[l.season]?.teamId ?? 0]?.abbrev ?? ''})`, 'award', 'trophy');
  }
  const awards = Object.fromEntries(aw.map((a) => [a.id, a.playerId])) as Partial<SeasonHistory>;
  const playoffs = l.games
    .filter((g) => g.playoffRound && g.score)
    .map((g) => ({ round: g.playoffRound!, home: g.home, away: g.away, score: g.score!, ...(g.ot ? { ot: true } : {}) }));
  const us = st[l.userTeamId];
  const result = us ? S.postseasonResult(l, l.userTeamId).label : '';
  l.history.push({ season: l.season, champion: champ, runnerUp: runner, ...awards, userTeam: l.userTeamId, userRecord: us ? recordStr(us) : '', userResult: result, playoffs });
  const ct = l.teams[champ]!;
  news(l, `The ${ct.city} ${ct.name} win the ${l.champName}!`, 'league', 'trophy');
}

const SEASON_END: readonly TickHandler[] = [{ id: 'records', order: 10, run: (l) => recordSeason(l) }];

/** After the final: the books, then the user's season review (which can end in a firing). */
export function endSeason(l: League) {
  runTick(l, 'seasonEnd', SEASON_END);
  const us = computeStandings(l)[l.userTeamId];
  if (us) modeOf(l).reviewSeason(l, sportOf(l).season.postseasonResult(l, l.userTeamId), us.w, recordStr(us));
  else l.phase = 'seasonEnd';
  l.events = [];
}

// ---------- the new league year (seasonEnd → resign) ----------

function applyRetirements(l: League) {
  const rng = rngFor(l, 'offseason', l.season);
  const sp = sportOf(l);
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' && p.status !== 'farm' && p.status !== 'fa') continue;
    // A player the user controls retires when the user says so (§13.2), or at the forced age.
    if (isControlled(l, p) && p.age < CONFIG.retire.forcedAge) continue;
    if (rng.fork('ret', p.id).chance(retirementChance(sp, p))) {
      const notable = p.teamId === l.userTeamId || posOverall(sp, p.ratings, p.pos) >= OFF.notableRetireOvr || p.awards.length > 0;
      if (notable) news(l, `${p.pos} ${p.first} ${p.last} retires after ${p.experience} seasons.`, 'transaction', 'retire');
      retirePlayer(l, p);
    }
  }
}

/** Development and aging. Mentors are read before anyone ages, so the order players are visited doesn't matter. */
function applyDevelopment(l: League) {
  const rng = rngFor(l, 'offseason', l.season);
  const sp = sportOf(l);
  const prevSeason = l.season;
  const mentor = new Map<number, number>();
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'active') mentor.set(p.id, mentorGrowth(l, p));
  }
  // The user's farm, level by level before this offseason's development (for the farm report).
  const userFarm = hasUser(l) && rulesOf(l).farm ? new Map(farmPlayers(l, l.userTeamId).map((p) => [p.id, farmLevel(l, l.userTeamId, p)])) : null;
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' && p.status !== 'farm' && p.status !== 'fa') continue;
    // Playing time: his big-league line plus his farm line, each as a share of a full season.
    const big = p.stats[prevSeason];
    const minors = p.minors[prevSeason];
    const playing = Math.min(1, (big ? sp.stats.playingShare(p.pos, big) : 0) + (minors ? sp.stats.playingShare(p.pos, minors.line) : 0));
    // Extra growth rate: a veteran mentor, plus the club's training center (§14.3a).
    // Rushed: a young big-leaguer well short of ready grows slower and may lose ceiling (rules.farm).
    const rushed = rushedBy(l, p, posOverall(sp, p.ratings, p.pos));
    const farm = rulesOf(l).farm;
    const growth = (mentor.get(p.id) ?? 0) + (p.status === 'active' || p.status === 'farm' ? facilityGrowth(l, p.teamId) : 0) - (rushed && farm ? farm.rushGrowth : 0);
    progressPlayer(sp, p, rng.fork('dev', p.id), playing, devCoaching(l, p), growth);
    if (rushed && farm) {
      const r = rng.fork('rush', p.id);
      if (r.chance(CONFIG.farm.rushPotentialChance)) p.potential = Math.max(posOverall(sp, p.ratings, p.pos), p.potential - r.float(0, farm.rushPotential));
    }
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
    // A farm player's deal doesn't run: control is measured in seasons on the active roster.
    if (p.contract && p.status !== 'farm') {
      p.contract.yearsLeft--;
      p.contract.baseCut = 0;
    }
  }
  clearPerceptionCache();
  if (userFarm) farmReport(l, userFarm);
}

/** The offseason farm report: the user's prospects who moved up a level (or slipped). */
function farmReport(l: League, before: Map<number, number>) {
  const up: string[] = [];
  const down: string[] = [];
  for (const p of farmPlayers(l, l.userTeamId)) {
    const was = before.get(p.id);
    if (was === undefined) continue;
    const now = farmLevel(l, l.userTeamId, p);
    if (now > was) up.push(`${p.pos} ${p.first} ${p.last} (${levelName(l, now)})`);
    else if (now < was) down.push(`${p.pos} ${p.first} ${p.last} (${levelName(l, now)})`);
  }
  if (up.length) news(l, `Farm report: moving up, ${up.join(', ')}.`, 'transaction', 'trending-up');
  if (down.length) news(l, `Farm report: sent back a level, ${down.join(', ')}.`, 'transaction', 'trending-down');
}

/** Club control (rules.control): an expiring player short of free-agent service is renewed for one year at a
 * near-minimum or arbitration salary, or non-tendered into free agency when he isn't worth it to an AI club. */
function applyClubControl(l: League) {
  const c = rulesOf(l).control;
  if (!c) return;
  for (const t of l.teams)
    for (const p of teamPlayers(l, t.id)) {
      if (!p.contract || p.contract.yearsLeft > 0 || p.experience >= c.years) continue;
      const k = p.experience - c.arbFrom;
      const salary = k < 0 ? minSalary(l, p.experience) : Math.max(minSalary(l, p.experience), Math.round(askingAav(l, p) * c.arbShare[Math.min(k, c.arbShare.length - 1)]!));
      const user = t.id === l.userTeamId;
      if (!user && k >= 0 && perceivedOverall(l, t.id, p).mean < CONFIG.replacement.value) {
        releasePlayer(l, p);
        continue;
      }
      signPlayer(l, p, t.id, salary, 1);
      if (user) news(l, `${p.pos} ${p.first} ${p.last} is renewed ${k < 0 ? 'before arbitration' : 'through arbitration'} at ${fmtMoney(salary)}.`, 'transaction', 'sign');
    }
}

function aiResignings(l: League) {
  for (const t of l.teams) {
    if (t.id === l.userTeamId) continue;
    aiCapCleanup(l, t);
    const expiring = teamPlayers(l, t.id)
      .filter((p) => p.contract && p.contract.yearsLeft <= 0)
      .sort((a, b) => perceivedOverall(l, t.id, b).mean - perceivedOverall(l, t.id, a).mean);
    for (const p of expiring) {
      if (isControlled(l, p)) continue; // contract talks are the user's call (§13.2)
      const ask = askingAav(l, p);
      if (aiWantsToResign(l, t, p) && capSpace(l, t) - ask > indexed(l, OFF.resignCapCushion)) signPlayer(l, p, t.id, ask, askingYears(p));
    }
  }
}

/** seasonEnd → resign, in order (owner mode opens the books at 55). */
const NEW_YEAR: readonly TickHandler[] = [
  { id: 'retirements', order: 10, run: (l) => applyRetirements(l) },
  { id: 'farm', order: 15, run: (l) => applyFarmSeason(l) }, // the minor-league season, before anyone develops
  { id: 'development', order: 20, run: (l) => applyDevelopment(l) },
  // The coaches who developed this group move on (or don't) only after the development pass.
  { id: 'staff', order: 30, run: (l) => advanceStaffYear(l) },
  { id: 'cap', order: 40, run: (l) => capModel(l).rollover(l) },
  {
    id: 'clock',
    order: 50,
    run(l) {
      l.season++;
      l.week = 0;
      l.phase = 'resign';
      l.games = [];
    },
  },
  {
    id: 'scouts',
    order: 60,
    run: (l) => applyScoutYear(l).forEach((name) => hasUser(l) && news(l, `Scout ${name}'s contract ran out and he has left the club.`, 'transaction', 'search')),
  },
  { id: 'team-modes', order: 70, run: (l) => updateTeamModes(l) },
  { id: 'club-control', order: 75, run: (l) => applyClubControl(l) },
  { id: 'ai-resign', order: 80, run: (l) => aiResignings(l) },
  {
    id: 'trade-market',
    order: 90,
    run(l) {
      refreshTradeBlocks(l);
      aiTrades(l, 'resign');
    },
  },
  { id: 'events', order: 100, run: (l) => hasUser(l) && generateEvents(l, 'offseason', CONFIG.events.offseasonCount, `${l.season}-off1`) },
];

/** Would an AI front office bring back its expiring player? */
export function aiWantsToResign(l: League, t: League['teams'][number], p: Player): boolean {
  const e = perceivedOverall(l, t.id, p).mean;
  return e >= CONFIG.career.wantResignMinOvr && p.age <= OFF.resignMaxAge && (t.mode !== 'rebuild' || p.age <= OFF.rebuildResignMaxAge);
}

// ---------- free agency and the draft ----------

function enterFreeAgency(l: League) {
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'active' && p.contract && p.contract.yearsLeft <= 0) {
      const team = p.teamId === null ? null : l.teams[p.teamId];
      if (team?.id === l.userTeamId) news(l, `${p.pos} ${p.first} ${p.last} hits free agency.`, 'transaction', 'door');
      releasePlayer(l, p);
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

/** The user skipped draft prep: let the staff spend what's left before it picks for them. */
export function autoScoutBeforeDraft(l: League) {
  if (!hasUser(l) || !l.settings.autoScout.enabled) return;
  const r = applyAutoScout(l);
  if (r.points > 0)
    news(l, `Your scouts spent ${r.points} points on ${r.prospects} prospects before the draft${r.interviews ? ` (${r.interviews} interviews)` : ''}.`, 'league', 'search');
}

export function postDraft(l: League) {
  // AI teams sign a few undrafted rookies to camp (a sport with a farm keeps its draftees there instead).
  for (const t of l.teams) {
    if (t.id === l.userTeamId || rulesOf(l).farm) continue;
    aiFillRoster(l, t, Math.min(rulesOf(l).offseasonRosterMax, teamPlayers(l, t.id).length + OFF.campSignings));
  }
  preparePreseason(l);
  aiTrades(l, 'preseason'); // not in preparePreseason: league generation runs that too, before any front office exists
  if (hasUser(l)) generateEvents(l, 'offseason', 1, `${l.season}-camp`);
}

// ---------- preseason ----------

function schedulePreseason(l: League) {
  const rng = rngFor(l, 'preseason', l.season);
  l.games = sportOf(l).season.schedule(l, rng.fork('schedule'));
  l.week = 0;
  l.phase = 'preseason';
}

/** Picks three drafts out, and used or expired ones dropped. */
function rollPicks(l: League) {
  for (let s = l.season + 1; s <= l.season + OFF.pickYearsAhead; s++) {
    for (const t of l.teams) {
      for (let r = 1; r <= rulesOf(l).draftRounds; r++) {
        if (!l.picks.some((p) => p.season === s && p.round === r && p.originalTeam === t.id))
          l.picks.push({ id: asPickId(l.nextPickId++), season: s, round: r, originalTeam: t.id, owner: t.id });
      }
    }
  }
  l.picks = l.picks.filter((p) => p.season > l.season - 1 || p.overall !== undefined).filter((p) => p.season >= l.season);
}

/** Next year's class, so it can be scouted all season. */
function generateNextClass(l: League) {
  const rng = rngFor(l, 'preseason', l.season);
  const sp = sportOf(l);
  const cls = sp.gen.draftClass(sp, rng.fork('class'), l.nextPlayerId, l.settings.draftStrength);
  for (const p of cls) l.players[p.id] = p;
  rosterChanged(l);
  l.nextPlayerId += cls.length;
  l.draftClassSeason = l.season + 1;
}

function preseasonDepth(l: League) {
  for (const t of l.teams) {
    if (t.id === l.userTeamId) fixDepth(l, t);
    else {
      autoDepth(l, t);
      t.plan = sportOf(l).plans.ai(l, t);
    }
  }
}

/** Retired players keep bio, stats and awards only. */
function compactOldPlayers(l: League) {
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status === 'retired' && (p.retiredSeason ?? 0) < l.season - 1) {
      const hasStats = Object.keys(p.stats).length > 0;
      if (!hasStats && !p.awards.length) {
        delete l.players[id];
        delete l.user.intel[p.id];
      }
    }
  }
  rosterChanged(l);
}

/** Camp opens, in order (coach mode sets the owner's goal at 50, owner mode opens finished projects at 55). */
const PRESEASON: readonly TickHandler[] = [
  { id: 'scout-records', order: 10, run: (l) => hasUser(l) && applyRecordScoutReads(l, l.season) },
  { id: 'schedule', order: 20, run: (l) => schedulePreseason(l) },
  { id: 'picks', order: 30, run: (l) => rollPicks(l) },
  { id: 'draft-class', order: 40, run: (l) => generateNextClass(l) },
  { id: 'depth', order: 60, run: (l) => preseasonDepth(l) },
  { id: 'team-modes', order: 70, run: (l) => updateTeamModes(l) },
  { id: 'morale', order: 80, run: (l) => advanceMorale(l) },
  { id: 'trade-blocks', order: 90, run: (l) => refreshTradeBlocks(l) },
  { id: 'compact', order: 100, run: (l) => compactOldPlayers(l) },
];

/** Core's handlers for every tick (the mode's join them by order). */
export const CORE_TICKS: Record<Tick, readonly TickHandler[]> = {
  matchday: MATCHDAY,
  week: WEEK,
  regularWeek: REGULAR_WEEK,
  newYear: NEW_YEAR,
  preseason: PRESEASON,
  seasonEnd: SEASON_END,
};

export function preparePreseason(l: League) {
  runTick(l, 'preseason', PRESEASON);
}

export interface AdvanceResult {
  ok: boolean;
  message?: string;
}

export function rosterLimitProblem(l: League): string | null {
  const n = activeRosterCount(l, l.userTeamId);
  if (n > rulesOf(l).rosterMax)
    return `Your roster has ${n} active players. Cut down to ${rulesOf(l).rosterMax} before the season starts (injured players with ${rulesOf(l).irWeeks}+ weeks go on IR and don't count).`;
  return null;
}

/** An AI front office's final cuts: down to the roster max, under the cap, holes filled. */
export function applyCutDown(l: League, t: League['teams'][number]) {
  if (rulesOf(l).farm) aiPromoteFarm(l, t);
  aiTrimRoster(l, t, rulesOf(l).rosterMax);
  aiTrimFarm(l, t);
  aiFillFarm(l, t);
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
  aiFillRoster(l, t, rulesOf(l).rosterMax);
  autoDepth(l, t);
  t.plan = sportOf(l).plans.ai(l, t);
}

function beginRegularSeason(l: League): AdvanceResult {
  const problem = rosterLimitProblem(l);
  if (problem) return { ok: false, message: problem };
  for (const t of l.teams) if (t.id !== l.userTeamId) applyCutDown(l, t);
  const userTeam = l.teams[l.userTeamId];
  if (userTeam) {
    if (teamPlayers(l, l.userTeamId).length < rulesOf(l).rosterMin) {
      aiFillRoster(l, userTeam, rulesOf(l).rosterMin);
      news(l, `Your roster was below ${rulesOf(l).rosterMin}; the front office signed minimum-salary depth.`, 'transaction', 'clipboard');
    }
    const dropped = aiTrimFarm(l, userTeam);
    if (dropped.length)
      news(l, `Your farm was over its limit of ${rulesOf(l).farm?.max}; ${dropped.map((p) => `${p.pos} ${p.last}`).join(', ')} released.`, 'transaction', 'scissors');
    fixDepth(l, userTeam);
    fillUserVacancies(l);
  }
  // Unsigned veterans who can't find work may retire.
  const rng = rngFor(l, 'fa-retire', l.season);
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'fa' || isControlled(l, p)) continue;
    const ovr = posOverall(sportOf(l), p.ratings, p.pos);
    const R = OFF.faRetire;
    const chance = (p.age >= R.vetAge ? R.vetChance : R.baseChance) + (ovr < R.poorOvr ? R.poorChance : ovr < R.weakOvr ? R.weakChance : 0);
    if (rng.fork(p.id).chance(chance)) retirePlayer(l, p);
  }
  l.phase = 'regular';
  l.week = 1;
  if (!userTeam) return { ok: true };
  if (!coachOf(l).teamsCoached.includes(l.userTeamId)) coachOf(l).teamsCoached.push(l.userTeamId);
  news(l, modeOf(l).seasonOpener(l), 'league', 'ball');
  generateEvents(l, 'season', 1, `${l.season}-w1`);
  return { ok: true };
}

// ---------- the phase runner ----------

const OK: AdvanceResult = { ok: true };

/** One step of each phase. */
const STEPS: Record<Phase, (l: League) => AdvanceResult> = {
  regular: (l) => (simWeek(l), OK),
  playoffs: (l) => (simWeek(l), OK),
  seasonEnd: (l) => (runTick(l, 'newYear', NEW_YEAR), OK),
  fired: () => ({ ok: false, message: 'Pick a new job (or retire) first.' }),
  resign(l) {
    autoResolveEvents(l);
    enterFreeAgency(l);
    return OK;
  },
  freeAgency: (l) => (faNextDay(l), OK),
  draft(l) {
    if (!l.draft) setupDraft(l);
    if (!draftDone(l)) {
      autoScoutBeforeDraft(l);
      runDraftUntilUser(l, true);
    }
    finishDraft(l);
    postDraft(l);
    return OK;
  },
  preseason: (l) => beginRegularSeason(l),
};

function step(l: League): AdvanceResult {
  invalidateCaches();
  try {
    return { ...STEPS[l.phase](l) };
  } finally {
    invalidateCaches();
  }
}

/** One step forward. Regular season/playoffs: a week. Offseason: a phase (or FA day / draft chunk). */
export function advance(l: League): AdvanceResult {
  const m = modeOf(l);
  return m.advance ? m.advance(l, () => step(l)) : step(l);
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

export function winPct(l: League, teamId: TeamId): number {
  const s = computeStandings(l)[teamId]!;
  return pct(s.w, s.l, s.t);
}
