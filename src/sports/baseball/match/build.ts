// A club on game day: the nine in the batting order (a platoon swap against the other starter's hand), the starting
// pitcher (the rotation's turn), the bullpen and who's rested, and the defense behind them. Rest comes from the last
// two days of box scores, so the league keeps no fatigue state of its own.
import { BB } from '../balance';
import { registerCache } from '../../../engine/core/cache';
import { fitInScheme, schemeFor, staffOf } from '../../../engine/staff/staff';
import { sportOf } from '../../../engine/sport';
import { teamPlayers } from '../../../engine/roster';
import type { Game, League, Player, StaffRole, Team } from '../../../engine/types';
import type { PlayerId, TeamId } from '../../../engine/ids';
import { bbPlan, type BaseballPlayerFields, type BoxScore, type GamePlan, type Hand, type StatLine } from '../types';
import type { BaseballAttr, BaseballPos } from '../keys';
import { HITTERS, isPitcher } from '../ratings';

const S = BB.sim;
const R = (p: Player) => p.ratings as Record<BaseballAttr, number>;
export const bb = (p: Player) => p as Player & BaseballPlayerFields;

export interface SimBatter {
  id: PlayerId;
  name: string;
  pos: BaseballPos; // where he plays today (DH bats only)
  bats: Hand | 'S';
  con: number;
  pow: number;
  eye: number;
  avk: number;
  spd: number;
  bsr: number;
}

export interface SimPitcher {
  id: PlayerId;
  name: string;
  throws: Hand;
  starter: boolean;
  vel: number;
  stf: number;
  mov: number;
  ctl: number;
  sta: number;
  hld: number;
  rested: boolean; // available without fatigue
}

export interface SimSide {
  teamId: TeamId;
  abbrev: string;
  name: string;
  isUser: boolean;
  lineup: SimBatter[];
  bench: SimBatter[];
  starter: SimPitcher;
  pen: SimPitcher[]; // bullpen order: closer, setup, then the rest
  defense: number; // the fielders' composite (70 = average)
  frame: number; // the catcher's framing
  catcherArm: number;
  bat: number; // staff edges, logit units (hitting coach and manager; pitching coach and manager)
  pitch: number;
  plan: GamePlan;
}

/** Weight of each fielder's glove in the team's defense: up the middle counts most. */
const FIELD_WEIGHT = BB.sim.fieldWeight;

const available = (p: Player) => p.status === 'active' && !(p.injury && p.injury.weeks > 0) && p.suspension <= 0;

/** Rating points on the day for fitting his club's hitting or pitching philosophy (or not). */
function fit(l: League, p: Player): number {
  return fitInScheme(sportOf(l), p, schemeFor(l, p.teamId, p.pos)) * BB.staff.fitPoints;
}

function batter(l: League, p: Player, pos: BaseballPos): SimBatter {
  const r = R(p);
  const f = fit(l, p);
  return { id: p.id, name: `${p.first[0]}. ${p.last}`, pos, bats: bb(p).bats, con: r.con + f, pow: r.pow + f, eye: r.eye + f, avk: r.avk + f, spd: r.spd, bsr: r.bsr };
}

function pitcher(l: League, p: Player, starter: boolean, rested: boolean): SimPitcher {
  const r = R(p);
  const f = fit(l, p);
  return {
    id: p.id,
    name: `${p.first[0]}. ${p.last}`,
    throws: bb(p).throws,
    starter,
    vel: r.vel + f,
    stf: r.stf + f,
    mov: r.mov + f,
    ctl: r.ctl + f,
    sta: r.sta,
    hld: r.hld,
    rested,
  };
}

/** A hitter's value at the plate, for lineup order and platoon calls. */
const V = BB.sim.batValue;
export const batScore = (r: { con: number; pow: number; eye: number; avk: number }) => r.con * V.con + r.pow * V.pow + r.eye * V.eye + r.avk * V.avk;

/** The batting order an AI manager writes: a table setter, his best bats in two through four, then by value. */
export function battingOrder<T extends { con: number; pow: number; eye: number; avk: number; spd: number }>(nine: T[]): T[] {
  const left = [...nine];
  const take = (score: (b: T) => number) => {
    left.sort((a, b) => score(b) - score(a));
    return left.shift();
  };
  const lead = take((b) => b.eye * BB.sim.leadoff.eye + b.con * BB.sim.leadoff.con + b.spd * BB.sim.leadoff.spd);
  const two = take(batScore);
  const three = take(batScore);
  const four = take((b) => b.pow * BB.sim.cleanup.pow + b.con * BB.sim.cleanup.con);
  left.sort((a, b) => batScore(b) - batScore(a));
  return [lead, two, three, four, ...left].filter((b): b is T => b !== undefined); // fewer than four: just the order taken
}

// Each club's games this season in schedule order, and an ordinal for the day each is played on.
let teamGames = new WeakMap<League, Map<TeamId, Game[]>>();
registerCache('baseball-team-games', () => (teamGames = new WeakMap()));
export const dayOf = (g: Game) => (g.week - 1) * 7 + (g.day ?? 1);

function gamesOf(l: League, teamId: TeamId): Game[] {
  let m = teamGames.get(l);
  if (!m) {
    m = new Map();
    for (const g of l.games) for (const t of [g.home, g.away]) (m.get(t) ?? m.set(t, []).get(t)!).push(g);
    teamGames.set(l, m);
  }
  return m.get(teamId) ?? [];
}

/** Pitches each of the club's pitchers threw on each of the last `days` days before `g`. */
function recentPitches(l: League, teamId: TeamId, g: Game, days: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const today = dayOf(g);
  for (const x of gamesOf(l, teamId)) {
    if (!x.played || !x.box) continue;
    const ago = today - dayOf(x);
    if (ago < 1 || ago > days) continue;
    const box = x.box as BoxScore;
    const side = x.home === teamId ? 0 : 1;
    for (const pid of box.pitchers[side]) {
      const line = box.players[pid] as StatLine | undefined;
      if (!line) continue;
      const arr = out.get(pid) ?? out.set(pid, new Array<number>(days).fill(0)).get(pid)!;
      arr[ago - 1]! += line.pit;
    }
  }
  return out;
}

/** The rotation's turn: the club's games played so far, cycling through its five starters (skipping the unavailable). */
function nextStarter(l: League, team: Team, g: Game, recent: Map<number, number[]>): Player | null {
  const rotation = team.depth.SP.map((id) => l.players[id]).filter((p): p is Player => !!p && p.teamId === team.id && available(p));
  if (!rotation.length) return null;
  const played = gamesOf(l, team.id).filter((x) => x.played && dayOf(x) < dayOf(g)).length;
  for (let k = 0; k < rotation.length; k++) {
    const p = rotation[(played + k) % rotation.length]!;
    if ((recent.get(p.id) ?? [0, 0, 0]).every((n) => n < S.restPitches)) return p;
  }
  return rotation[played % rotation.length]!;
}

/** Staff edges for a side: the coordinator's tactics plus his archetype's, and the manager's share. */
function staffEdges(l: League, teamId: TeamId): { bat: number; pitch: number } {
  const st = sportOf(l).staff;
  const edge = (role: StaffRole) => {
    const s = staffOf(l, teamId, role);
    if (!s) return { tac: 0, arch: {} as Record<string, number | undefined> };
    return { tac: ((s.tactics - BB.sim.tacticsCenter) / 10) * BB.staff.tactics, arch: (st.effects[s.arch] ?? {}) as Record<string, number | undefined> };
  };
  const mgr = edge(st.head);
  const hit = edge(st.coordinator.bat);
  const pit = edge(st.coordinator.pitch);
  return {
    bat: hit.tac * BB.sim.coordShare + mgr.tac * (1 - BB.sim.coordShare) + (hit.arch.bat ?? 0) + (mgr.arch.bat ?? 0),
    pitch: pit.tac * BB.sim.coordShare + mgr.tac * (1 - BB.sim.coordShare) + (pit.arch.pitch ?? 0) + (mgr.arch.pitch ?? 0),
  };
}

export function buildSide(l: League, team: Team, g: Game, opposingStarterThrows: Hand | null, isUser: boolean): SimSide {
  const roster = teamPlayers(l, team.id).filter(available);
  const recent = recentPitches(l, team.id, g, 2);
  const used = new Set<number>();
  // Fielders: the depth chart's first available at each spot; the DH the best bat left.
  const starters: SimBatter[] = [];
  for (const pos of HITTERS) {
    if (pos === 'DH') continue;
    const pick = team.depth[pos].map((id) => l.players[id]).find((p): p is Player => !!p && p.teamId === team.id && available(p) && !used.has(p.id));
    const fallback = roster.filter((p) => !isPitcher(p.pos) && !used.has(p.id)).sort((a, b) => sportOf(l).value[a.pos] - sportOf(l).value[b.pos])[0];
    const p = pick ?? fallback;
    if (!p) continue;
    used.add(p.id);
    starters.push(batter(l, p, pos));
  }
  const dh =
    team.depth.DH.map((id) => l.players[id]).find((p): p is Player => !!p && p.teamId === team.id && available(p) && !used.has(p.id)) ??
    roster.filter((p) => !isPitcher(p.pos) && !used.has(p.id)).sort((a, b) => batScore(R(b)) - batScore(R(a)))[0];
  if (dh) {
    used.add(dh.id);
    starters.push(batter(l, dh, 'DH'));
  }
  let bench = roster.filter((p) => !isPitcher(p.pos) && !used.has(p.id)).map((p) => batter(l, p, p.pos as BaseballPos));
  // Platoon: a bench bat with the advantage the starter lacks takes his spot if he's close at the plate.
  const swapped = new Map<number, number>(); // starter id → the platoon bat batting in his place
  if (opposingStarterThrows) {
    const adv = (b: SimBatter) => b.bats === 'S' || b.bats !== opposingStarterThrows;
    for (let i = 0; i < starters.length; i++) {
      const s = starters[i]!;
      if (adv(s) || s.pos === 'C') continue;
      const alt = bench.find((b) => adv(b) && (b.pos === s.pos || s.pos === 'DH') && batScore(b) >= batScore(s) - S.platoonSwap);
      if (!alt) continue;
      starters[i] = { ...alt, pos: s.pos };
      swapped.set(s.id, alt.id);
      bench = [...bench.filter((b) => b !== alt), { ...s, pos: s.pos }];
    }
  }
  // The planned order, with a platoon bat in the slot of the man he replaced; anyone left over bats where the AI
  // order would put him.
  const plan = bbPlan(team);
  const lineup: SimBatter[] = [];
  for (const id of plan.order) {
    const b = starters.find((x) => x.id === (swapped.get(id) ?? id));
    if (b && !lineup.includes(b)) lineup.push(b);
  }
  for (const b of battingOrder(starters.filter((x) => !lineup.includes(x)))) lineup.push(b);
  // Pitching.
  const sp = nextStarter(l, team, g, recent) ?? roster.find((p) => isPitcher(p.pos));
  const starter = sp ? pitcher(l, sp, true, true) : pitcher(l, roster[0]!, true, false);
  const restedOk = (id: number) => {
    const r = recent.get(id) ?? [0, 0];
    return r[0]! < S.restPitches && !(r[0]! > 0 && r[1]! > 0);
  };
  const pen = team.depth.RP.map((id) => l.players[id])
    .filter((p): p is Player => !!p && p.teamId === team.id && available(p) && p.id !== sp?.id)
    .map((p) => pitcher(l, p, false, restedOk(p.id)));
  // Defense behind him.
  let dw = 0;
  let ds = 0;
  for (const b of starters) {
    const p = l.players[b.id]!;
    const w = FIELD_WEIGHT[b.pos] ?? 0;
    if (!w) continue;
    const r = R(p);
    dw += w;
    ds += w * (r.fld * BB.sim.fielding.fld + r.rng * BB.sim.fielding.rng + r.arm * BB.sim.fielding.arm + fit(l, p));
  }
  const catcher = starters.find((b) => b.pos === 'C');
  const cr = catcher ? R(l.players[catcher.id]!) : null;
  const edges = staffEdges(l, team.id);
  return {
    teamId: team.id,
    abbrev: team.abbrev,
    name: `${team.city} ${team.name}`,
    isUser,
    lineup,
    bench,
    starter,
    pen,
    defense: dw ? ds / dw : BB.sim.defaults.defense,
    frame: cr?.frm ?? BB.sim.defaults.frame,
    catcherArm: cr?.arm ?? BB.sim.defaults.arm,
    bat: edges.bat,
    pitch: edges.pitch,
    plan: { ...plan, order: lineup.map((b) => b.id) },
  };
}
