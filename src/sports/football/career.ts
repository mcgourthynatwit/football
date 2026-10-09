// Football's side of career mode (§13; the mode itself is engine/modes/career.ts): created rookies, his games with
// player moments, and how a game is graded and summed up from his box-score line.
import { CONFIG } from '../../engine/config/balance';
import { invalidateCaches } from '../../engine/core/cache';
import { clamp, Rng } from '../../engine/core/rng';
import { careerLog, careerPlayer } from '../../engine/career/state';
import { makeContract } from '../../engine/cap';
import { applyCareerResult, startCareer } from '../../engine/modes/career';
import { perceivedOverall } from '../../engine/perception';
import { minSalary, posOverall, rookieSalary } from '../../engine/ratings';
import { rosterChanged, teamPlayers } from '../../engine/roster';
import { applyGame } from '../../engine/season/flow';
import { rulesOf, sportOf } from '../../engine/sport';
import type { Game, League, Player } from '../../engine/types';
import { FB } from './balance';
import { createPlayer, makeDrills, makeMeasurables, makeRatings } from './gen';
import { createSim } from './match';
import type { GameSim } from './match/game';
import { readQuality } from './match/moments';
import type { StatLine } from './types';
import { asPlayerId, type TeamId } from '../../engine/ids';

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

/** A created rookie joins the league right after the draft: a team with a need at his position picks him. */
export function createRookie(l: League, spec: RookieSpec): Player {
  const st = FB.career.stock[spec.stock];
  const rng = new Rng(l.seed).fork('career-rookie', spec.pos, spec.stock, spec.first, spec.last);
  const id = asPlayerId(l.nextPlayerId++);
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
  const weakest = (tid: TeamId) => {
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
  const round = pick ? Math.min(rulesOf(l).draftRounds, Math.ceil(pick / l.teams.length)) : 0;
  p.draft = pick ? { season: l.season, round, pick, teamId: team.id } : null;
  p.teamId = team.id;
  p.contract = pick
    ? makeContract(sportOf(l), rookieSalary(sportOf(l), pick), M.rookieYears, l.season, { rookie: true, bonusShare: round <= M.rookieBonusShare.earlyRounds ? M.rookieBonusShare.early : M.rookieBonusShare.late })
    : makeContract(sportOf(l), minSalary(sportOf(l), 0), K.udfaYears, l.season, { rookie: true });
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
  applyCareerResult(l, g);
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

/** Did he get on the field? */
export function playedIn(line: StatLine): boolean {
  return line.pa > 0 || line.ra > 0 || line.tg > 0;
}
