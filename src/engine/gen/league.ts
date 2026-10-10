import { autoDepth, emptyDepth, fixDepth } from '../ai/depth';
import { CONFIG } from '../config/balance';
import { invalidateCaches } from '../core/cache';
import { clamp, Rng } from '../core/rng';
import { marketValue, minSalary, posOverall, rookieSalary } from '../ratings';
import { NO_USER, type League, type Player, type Team } from '../types';
import { settleMorale } from '../morale';
import { advance, applyCutDown, preparePreseason } from '../season/flow';
import { leagueName, teamColors, teamIdentities } from './names';
import { generateStaff } from '../staff/carousel';
import { openScouting } from '../scouts';
import { SAVE_VERSION } from '../schema';
import { isSpecialist, sportOf } from '../sport';
import { rosterChanged } from '../roster';
import { makeContract, payroll } from '../cap';
import { progressPlayer } from '../offseason/progression';
import { setOwnerGoal } from '../modes/coach';
import { coachOf } from '../modes/mode';
import { asTeamId, type TeamId } from '../ids';

/** Knobs for the initial rosters. Each defaults to its `CONFIG.gen` value. */
export interface GenTuning {
  /** Sd of each team's talent offset (overall points). Lower means more parity. */
  teamTalentSd: number;
  /** Overall points added to every generated player's target. */
  talentShift: number;
  /** Chance a starter gets a star bump. */
  starChance: number;
  /** Years added to the mean roster age. */
  ageShift: number;
  /** Payroll is scaled down to a random share of the cap in [lo, hi]. */
  capFill: readonly [number, number];
  /** Overall points added to every draft prospect, including the prior-season draft. Persists as `settings.draftStrength`. */
  draftStrength: number;
}

export function defaultTuning(): GenTuning {
  const G = CONFIG.gen;
  return { teamTalentSd: G.teamTalentSd, talentShift: 0, starChance: G.starChance, ageShift: 0, capFill: G.capFill, draftStrength: 0 };
}

export interface GenerateOptions {
  /** The registered sport's id (engine/sport.ts); the first registered when absent. */
  sport?: string;
  /** Play one full AI-only season and offseason first so the league starts with real standings, a draft and free agency behind it. */
  priorSeason?: boolean;
  tuning?: Partial<GenTuning>;
}

/** A league in the preseason of `CONFIG.league.startSeason`, waiting for `setUserTeam`. */
export function generateLeague(seed: string, coachName = 'You', opts: GenerateOptions = {}): League {
  // Engine caches key on player ids, which every generated league reuses.
  invalidateCaches();
  const prior = opts.priorSeason ?? true;
  const firstSeason = CONFIG.league.startSeason - (prior ? 1 : 0);
  const rng = new Rng(seed);
  const G = CONFIG.gen;
  const tune: GenTuning = { ...defaultTuning(), ...opts.tuning };
  const sp = sportOf({ sport: opts.sport });
  const ln = leagueName(sp, rng.fork('name'));
  const ids = teamIdentities(sp, rng.fork('teams'), sp.structure.teams);
  const teams: Team[] = ids.map((idn, i) => {
    const [c1, c2] = teamColors(rng.fork('color', i));
    const climate = rng.weighted(['warm', 'mild', 'cold'] as const, [1, 1.2, 1]);
    return {
      id: asTeamId(i),
      city: idn.city,
      name: idn.name,
      abbrev: idn.abbrev,
      color1: c1,
      color2: c2,
      ...sp.structure.group(i),
      roof: rng.chance(climate === 'cold' ? 0.3 : 0.18) ? 'dome' : 'open',
      climate,
      depth: emptyDepth(sp),
      plan: sp.plans.initial(),
      deadCap: 0,
      capBonus: 0,
      taxYears: 0,
      taxBill: 0,
      mode: 'balanced',
      block: {},
      farmPriority: [],
      staff: {},
      staffDead: 0,
      history: [],
    };
  });

  const league: League = {
    version: SAVE_VERSION,
    id: `lg-${seed}`,
    sport: sp.id,
    name: ln.name,
    champName: ln.champ,
    seed,
    season: firstSeason,
    phase: 'preseason',
    week: 0,
    cap: sp.rules.cap,
    teams,
    players: {},
    nextPlayerId: 1,
    nextGameId: 1,
    nextPickId: 1,
    nextEventId: 1,
    userTeamId: NO_USER,
    mode: 'coach',
    user: { intel: {} },
    coach: {
      name: coachName,
      age: 42,
      trust: CONFIG.owner.startTrust,
      fans: 55,
      chemistry: 55,
      careerW: 0,
      careerL: 0,
      careerT: 0,
      titles: 0,
      playoffApps: 0,
      seasons: 0,
      teamsCoached: [],
      points: 0,
      pointLog: [],
      goal: { text: '', wins: 0, kind: 'wins' },
    },
    games: [],
    picks: [],
    draftClassSeason: firstSeason + 1,
    draft: null,
    faDay: 0,
    faOffers: [],
    news: [],
    trades: [],
    events: [],
    scoutPoints: 0,
    history: [],
    settings: {
      coachMoments: true,
      watchSpeed: 3,
      playCalls: true,
      autoScout: { ...CONFIG.scouting.defaults },
      draftStrength: tune.draftStrength,
    },
    weekBoosts: {},
    staff: {},
    nextStaffId: 1,
    scouts: [],
    nextScoutId: 1,
    scoutRecords: [],
  };
  generateStaff(league);

  for (const team of teams) {
    const trng = rng.fork('roster', team.id);
    const talent = trng.normal(0, tune.teamTalentSd);
    for (const pos of sp.positions) {
      const n = sp.rosterTemplate[pos];
      for (let k = 0; k < n; k++) {
        const starter = k < sp.starters[pos];
        let target = starter
          ? trng.normal(G.starterMean + tune.talentShift + talent, G.starterSd)
          : trng.normal(G.backupMean + tune.talentShift + talent * G.backupTalentShare, G.backupSd) - k;
        if (starter && trng.chance(tune.starChance)) target += trng.float(G.starBumpMin, G.starBumpMax);
        target = clamp(target, G.ovrMin, G.ovrMax);
        const a = starter ? G.starterAge : G.backupAge;
        const age = clamp(Math.round(trng.normal(a.mean + tune.ageShift, a.sd)), a.min, a.max);
        const p = sp.gen.createPlayer(sp, trng, league.nextPlayerId++, pos, target, age, { teamId: team.id });
        p.experience = clamp(age - 22 + trng.int(-1, 1), 0, 16);
        p.yearsWithTeam = clamp(trng.int(0, p.experience), 0, 8);
        p.contract = initialContract(league, trng, p);
        league.players[p.id] = p;
      }
    }
    rosterChanged(league);
    // Keep everyone under the cap.
    const target = league.cap * trng.float(tune.capFill[0], tune.capFill[1]);
    const pay = payroll(league, team.id);
    if (pay > target) {
      const f = target / pay;
      for (const id in league.players) {
        const p = league.players[id]!;
        if (p.teamId !== team.id || !p.contract) continue;
        p.contract.salary = Math.max(minSalary(league, 0) - p.contract.proration, Math.round(p.contract.salary * f));
        p.contract.proration = Math.round(p.contract.proration * f);
        p.contract.salary = Math.max(p.contract.salary, minSalary(league, 0) - p.contract.proration);
      }
    }
    autoDepth(league, team);
    team.plan = sp.plans.ai(league, team);
  }
  generateFarms(league, rng.fork('farms'));
  // Free-agent pool
  const frng = rng.fork('fa');
  for (let i = 0; i < sp.rules.faPoolSize; i++) {
    const pos = frng.pick(sp.positions.filter((p) => !isSpecialist(sp, p)));
    const age = frng.int(G.faPoolAgeMin, G.faPoolAgeMax);
    const p = sp.gen.createPlayer(sp, frng, league.nextPlayerId++, pos, frng.normal(G.faPoolMean + tune.talentShift, G.faPoolSd), age, { status: 'fa' });
    league.players[p.id] = p;
  }
  rosterChanged(league);
  preparePreseason(league);
  if (prior) playPriorSeason(league);
  invalidateCaches();
  return league;
}

function playPriorSeason(l: League) {
  for (let guard = 0; guard < 200; guard++) {
    if (l.season === CONFIG.league.startSeason && l.phase === 'preseason') break;
    const r = advance(l);
    if (!r.ok) throw new Error(`Prior season stalled in ${l.phase}: ${r.message ?? ''}`);
  }
  // The user arrives after camp cuts, so the team they take over is a legal 53.
  for (const t of l.teams) applyCutDown(l, t);
  l.scoutPoints = 0;
}

/** Farm systems for a sport that has them: each club gets its limit less one draft's worth of prospects, from past
 * classes a year to a few into their development, dealt out in snake order by ceiling so no club starts stacked. */
function generateFarms(l: League, rng: Rng) {
  const sp = sportOf(l);
  const farm = sp.rules.farm;
  if (!farm) return;
  const per = Math.max(0, farm.max - sp.rules.draftRounds);
  const pool: Player[] = [];
  for (let c = 0; pool.length < per * l.teams.length * CONFIG.gen.farmPoolFactor; c++) {
    const cls = sp.gen.draftClass(sp, rng.fork('class', c), l.nextPlayerId, l.settings.draftStrength);
    l.nextPlayerId += cls.length;
    pool.push(...cls);
  }
  for (const p of pool) {
    const years = rng.fork('years', p.id).int(1, CONFIG.gen.farmYearsMax);
    for (let y = 0; y < years; y++) {
      progressPlayer(sp, p, rng.fork('dev', p.id, y), 1);
      p.age++;
    }
  }
  pool.sort((a, b) => b.potential - a.potential || a.id - b.id);
  for (let i = 0; i < per * l.teams.length; i++) {
    const round = Math.floor(i / l.teams.length);
    const k = i % l.teams.length;
    const team = l.teams[round % 2 === 0 ? k : l.teams.length - 1 - k]!;
    const p = pool[i]!;
    p.status = 'farm';
    p.teamId = team.id;
    p.contract = initialContract(l, rng.fork('contract', p.id), p);
    l.players[p.id] = p;
  }
  rosterChanged(l);
}

function initialContract(l: League, rng: Rng, p: Player) {
  const sp = sportOf(l);
  const season = l.season;
  const C = CONFIG.gen.initialContract;
  const M = CONFIG.market;
  const ovr = posOverall(sp, p.ratings, p.pos);
  if (p.experience <= C.rookieMaxExp && p.age <= C.rookieMaxAge) {
    const pick = clamp(Math.round(C.slotBase - (ovr - C.slotOvr) * C.slotPerOvr + rng.normal(0, C.slotNoise)), 1, sp.rules.initialSlotMax);
    const aav = rookieSalary(l, pick);
    const early = pick <= M.rookieBonusShare.earlyRounds * sp.structure.teams;
    const c = makeContract(sp, aav, sp.rules.rookieYears - p.experience, season - p.experience, {
      rookie: true,
      bonusShare: early ? M.rookieBonusShare.early : M.rookieBonusShare.late,
    });
    c.yearsLeft = Math.max(1, sp.rules.rookieYears - p.experience);
    return c;
  }
  const aav = Math.round(marketValue(l, ovr, p.pos, p.age, p.experience) * rng.float(C.vetAavNoise[0], C.vetAavNoise[1]));
  const years = rng.int(1, p.age >= C.vetOldAge ? C.vetOldYears : C.vetYears);
  return makeContract(sp, aav, years, season - rng.int(0, C.vetSignedAgo));
}

export function setUserTeam(league: League, teamId: TeamId) {
  league.userTeamId = teamId;
  coachOf(league).teamsCoached = [teamId];
  league.teams[teamId]!.block = {}; // the previous front office's trade block doesn't carry over
  openScouting(league);
  invalidateCaches();
  setOwnerGoal(league);
  fixDepth(league, league.teams[teamId]!);
  settleMorale(league);
  invalidateCaches();
}
