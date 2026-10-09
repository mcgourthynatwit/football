// Player mood. Morale drifts toward a target built from explainable drivers (role, pay, contract
// status, winning, locker room, tenure, injury) plus a fading memory of recent events. The
// breakdown is what a GM would hear from the player and his agent, so it is safe to show: it names
// grievances and fixes but never exposes prefs or traits as numbers.
import { CONFIG } from './config/balance';
import { clamp } from './core/rng';
import { MEDIA, perceivedOverall } from './perception';
import { askingAav } from './offseason/market';
import { computeStandings, pct } from './season/standings';
import { hcMorale, playerFit, schemeFor, staffName, staffOf } from './staff/staff';
import type { League, Player } from './types';
import { competeMult, egoMult, leaderLift, loyaltyMult, teamLeaders, type TeamLeaders } from './makeup';
import { fmtM } from './format';
import { rulesOf, sportOf } from './sport';
import { facilitiesMorale } from './club/facilities';
import type { TeamId } from './ids';

const M = CONFIG.morale;

export type MoodDriverKey = 'role' | 'money' | 'contract' | 'winning' | 'chemistry' | 'coach' | 'scheme' | 'tenure' | 'injury' | 'events' | 'facilities' | 'leaders';

export interface MoodDriver {
  key: MoodDriverKey;
  label: string;
  delta: number; // morale points (positive = lifts mood)
  why: string;
  fix?: string;
}

export interface MoodTag {
  key: string;
  label: string;
  tone: 'good' | 'warn' | 'bad';
  why: string;
  fix?: string;
}

export interface MoodReport {
  morale: number;
  target: number;
  label: string;
  tone: 'good' | 'neutral' | 'warn' | 'bad';
  trend: 'up' | 'down' | 'steady';
  drivers: MoodDriver[]; // biggest effect first
  tags: MoodTag[];
}

export function moodLabel(m: number): { label: string; tone: MoodReport['tone'] } {
  if (m >= M.thresholds.happy) return { label: 'Happy', tone: 'good' };
  if (m >= M.thresholds.content) return { label: 'Content', tone: 'neutral' };
  if (m >= M.thresholds.uneasy) return { label: 'Uneasy', tone: 'warn' };
  return { label: 'Unhappy', tone: 'bad' };
}

/** Per-team inputs shared by every player on the team, computed once per pass over the league (advanceMorale). */
interface TeamMemo {
  win: Map<number, { pct: number; games: number }>;
  leaders: Map<number, TeamLeaders>;
}
const newMemo = (): TeamMemo => ({ win: new Map(), leaders: new Map() });

const memoWin = (l: League, teamId: TeamId, m?: TeamMemo) => (m ? (m.win.get(teamId) ?? m.win.set(teamId, teamWinRate(l, teamId)).get(teamId)!) : teamWinRate(l, teamId));
const memoLeaders = (l: League, teamId: TeamId, m?: TeamMemo) => (m ? (m.leaders.get(teamId) ?? m.leaders.set(teamId, teamLeaders(l, teamId)).get(teamId)!) : undefined);

/** Blend of this season's record with a few games' worth of last season's. */
function teamWinRate(l: League, teamId: TeamId): { pct: number; games: number } {
  const st = computeStandings(l)[teamId];
  const g = st ? st.w + st.l + st.t : 0;
  const prev = l.teams[teamId]!.history.filter((h) => h.season < l.season).at(-1);
  const prior = prev ? pct(prev.w, prev.l, prev.t) : 0.5;
  if (!st || g === 0) return { pct: prior, games: 0 };
  const w = g / (g + M.winning.priorGames);
  return { pct: w * pct(st.w, st.l, st.t) + (1 - w) * prior, games: g };
}

function roleDriver(l: League, p: Player): MoodDriver | null {
  const team = l.teams[p.teamId!]!;
  const depth = team.depth[p.pos];
  const slots = sportOf(l).starters[p.pos];
  const idx = depth.indexOf(p.id);
  const scale = M.prefScale * p.prefs.role;
  if (idx >= 0 && idx < slots) {
    return { key: 'role', label: 'Starting role', delta: M.role.starter * scale, why: 'He is a starter and feels valued.' };
  }
  const starters = depth
    .slice(0, slots)
    .map((id) => l.players[id])
    .filter((x): x is Player => !!x);
  if (starters.length < slots) return null;
  const weakest = starters.reduce((a, b) => (perceivedOverall(l, MEDIA, a).mean <= perceivedOverall(l, MEDIA, b).mean ? a : b));
  const gap = perceivedOverall(l, MEDIA, p).mean - perceivedOverall(l, MEDIA, weakest).mean;
  if (gap >= -M.role.deservesGap) {
    const delta = Math.max(M.role.deservesMax, (M.role.deservesHit + M.role.deservesPerPt * Math.max(0, gap)) * scale);
    return {
      key: 'role',
      label: 'Playing time',
      delta,
      why: `He thinks he's as good as ${weakest.first} ${weakest.last}, who starts ahead of him, and the outside consensus mostly agrees.`,
      fix: 'Move him into the starting lineup on the depth chart, or trade him somewhere he will start.',
    };
  }
  if (p.age >= M.role.vetAge) {
    return {
      key: 'role',
      label: 'Bigger role',
      delta: M.role.vetBackup * scale,
      why: `A ${p.age}-year-old veteran in a backup role wants a bigger part in the offense or defense.`,
      fix: 'Give him a starting spot, or accept it. It is a mild grievance.',
    };
  }
  return null;
}

function moneyDriver(l: League, p: Player): MoodDriver | null {
  const c = p.contract;
  if (!c || c.yearsLeft <= 0 || c.tagged) return null;
  if (c.rookie && p.experience < M.money.rookieGrumbleExp) return null;
  // Annual pay, not cap hit: base moved into a bonus (restructure, or salary retained by a trading team) is still his money.
  const hit = c.salary + c.proration;
  if (hit <= 0) return null;
  const ask = askingAav(l, p);
  const ratio = ask / hit;
  const scale = M.prefScale * p.prefs.money;
  if (ratio >= M.money.underpaidRatio) {
    const extendable = c.yearsLeft <= 1;
    return {
      key: 'money',
      label: 'Pay',
      delta: Math.max(M.money.max, (ratio - 1) * M.money.perRatio * scale),
      why: `He makes ${fmtM(hit)} a year and believes he's worth about ${fmtM(ask)}.${c.rookie ? ' He has outplayed his rookie deal.' : ''}`,
      fix: extendable
        ? `Extend him at about ${fmtM(ask)} a year from his player card.`
        : `He has ${c.yearsLeft} years left. Extensions open in his final contract year. Until then, winning and a starting role soften it, or trade him.`,
    };
  }
  if (ratio <= M.money.wellPaidRatio) {
    return { key: 'money', label: 'Pay', delta: M.money.wellPaid * scale, why: 'He is paid at or above what he thinks he is worth.' };
  }
  return null;
}

function contractDriver(l: League, p: Player): MoodDriver | null {
  const c = p.contract;
  if (!c) return null;
  if (c.tagged) {
    return {
      key: 'contract',
      label: 'Franchise tag',
      delta: M.tagged,
      why: 'He is playing on a one-year franchise tag and wants long-term security.',
      fix: 'Sign him to a multi-year deal when the re-sign window opens.',
    };
  }
  if (c.yearsLeft === 1 && perceivedOverall(l, MEDIA, p).mean >= M.contractYearMinOvr) {
    return {
      key: 'contract',
      label: 'Contract year',
      delta: M.contractYear,
      why: 'He is in the final year of his deal with no extension on the table.',
      fix: 'Extend him from his player card, or tag him in the re-sign window.',
    };
  }
  return null;
}

function winningDriver(l: League, p: Player, memo?: TeamMemo): MoodDriver | null {
  const { pct: wp, games } = memoWin(l, p.teamId!, memo);
  const vet = p.age >= M.winning.vetAge ? M.winning.vetMult : 1;
  const delta = (wp - 0.5) * M.winning.scale * M.prefScale * p.prefs.winning * vet;
  if (Math.abs(delta) < 1) return null;
  const basis = games > 0 ? 'this season' : 'last season';
  if (delta > 0) return { key: 'winning', label: 'Winning', delta, why: `The team is winning ${basis}${vet > 1 ? ', which matters to a veteran chasing a title' : ''}.` };
  return {
    key: 'winning',
    label: 'Losing',
    delta,
    why: `The team is losing ${basis}${vet > 1 ? ', and he knows his window to win a title is closing' : ''}.`,
    fix: vet > 1 ? 'Win games. A contender would also welcome him in a trade.' : 'Win games. It fades as the record improves.',
  };
}

function chemistryDriver(l: League, p: Player): MoodDriver | null {
  if (p.teamId !== l.userTeamId) return null;
  const delta = (l.coach.chemistry - 50) * M.chemistry;
  if (Math.abs(delta) < 1) return null;
  return delta > 0
    ? { key: 'chemistry', label: 'Locker room', delta, why: 'The locker room is close-knit.' }
    : {
        key: 'chemistry',
        label: 'Locker room',
        delta,
        why: 'The locker room is fractured, and it wears on everyone.',
        fix: 'Chemistry recovers with wins and with how you handle team events: backing players, settling disputes, praising effort.',
      };
}

function coachDriver(l: League, p: Player): MoodDriver | null {
  if (!l.staff) return null;
  const delta = hcMorale(l, p.teamId!);
  if (Math.abs(delta) < 1) return null;
  const hc = staffOf(l, p.teamId!, sportOf(l).staff.head);
  if (!hc) return { key: 'coach', label: 'No head coach', delta, why: 'Nobody is running the program.', fix: 'Hire a head coach on the Staff page.' };
  if (hc.user)
    return delta > 0
      ? { key: 'coach', label: 'Head coach', delta, why: "He believes in you and what you're building." }
      : { key: 'coach', label: 'Head coach', delta, why: "He isn't sold on your leadership.", fix: 'Winning and how you handle team events win a room back.' };
  return delta > 0
    ? { key: 'coach', label: 'Head coach', delta, why: `He believes in ${staffName(hc)} and what he's building.` }
    : {
        key: 'coach',
        label: 'Head coach',
        delta,
        why: `${staffName(hc)} has lost some of the room.`,
        fix: 'A head coach with stronger leadership (or a Culture Builder) changes the mood.',
      };
}

function schemeDriver(l: League, p: Player): MoodDriver | null {
  if (!l.staff) return null;
  const fit = playerFit(l, p);
  if (fit === 0) return null;
  const scheme = schemeFor(l, p.teamId, p.pos);
  const name = scheme?.name ?? 'the scheme';
  const S = CONFIG.staff.morale;
  return fit > 0
    ? { key: 'scheme', label: 'Scheme fit', delta: S.fit, why: `${name} plays to his strengths.` }
    : {
        key: 'scheme',
        label: 'Scheme',
        delta: S.misfit,
        why: `He feels miscast in ${name}. It asks him to do what he does least well.`,
        fix: `A coordinator who runs a scheme that suits him, or a trade to a team that does.`,
      };
}

function facilitiesDriver(l: League, p: Player): MoodDriver | null {
  const delta = facilitiesMorale(l, p);
  if (!delta) return null;
  return delta > 0
    ? { key: 'facilities', label: 'Facilities', delta, why: 'The club spends on its training facilities, and he notices.' }
    : {
        key: 'facilities',
        label: 'Facilities',
        delta,
        why: 'The weight room is dated and the cold tubs are broken.',
        fix: 'Raise the facilities budget, or build a training complex.',
      };
}

function tenureDriver(p: Player): MoodDriver | null {
  if (p.yearsWithTeam < M.tenureYears) return null;
  return { key: 'tenure', label: 'Loyalty', delta: M.tenure, why: `${p.yearsWithTeam} seasons with the club. This is home.` };
}

function injuryDriver(l: League, p: Player): MoodDriver | null {
  if (!p.injury || p.injury.weeks < M.injuryWeeks) return null;
  return {
    key: 'injury',
    label: 'Injury',
    delta: M.injury,
    why: `Sidelined by a ${p.injury.desc.toLowerCase()} for ${p.injury.weeks >= rulesOf(l).seasonEndingWeeks ? 'the season' : `${p.injury.weeks} more weeks`}.`,
    fix: 'Nothing to do but wait. It lifts once he is healthy.',
  };
}

function leadersDriver(l: League, p: Player, memo?: TeamMemo): MoodDriver | null {
  const { leader, delta } = leaderLift(l, p, memoLeaders(l, p.teamId!, memo));
  if (!leader || delta < 1) return null;
  return { key: 'leaders', label: 'Team leaders', delta, why: `${leader.first} ${leader.last} sets the tone in the locker room.` };
}

/** Makeup scales how loudly a player feels a driver: ego (role and pay grievances), competitiveness (winning), loyalty (tenure). */
function withMakeup(p: Player, d: MoodDriver | null): MoodDriver | null {
  if (!d) return null;
  let m = 1;
  if ((d.key === 'role' || d.key === 'money') && d.delta < 0) m = egoMult(p);
  else if (d.key === 'winning') m = competeMult(p);
  else if (d.key === 'tenure') m = loyaltyMult(p);
  return m === 1 ? d : { ...d, delta: d.delta * m };
}

function structuralDrivers(l: League, p: Player, memo?: TeamMemo): MoodDriver[] {
  if (p.teamId === null || p.status !== 'active') return [];
  return [
    roleDriver(l, p),
    moneyDriver(l, p),
    contractDriver(l, p),
    winningDriver(l, p, memo),
    chemistryDriver(l, p),
    coachDriver(l, p),
    schemeDriver(l, p),
    facilitiesDriver(l, p),
    tenureDriver(p),
    injuryDriver(l, p),
    leadersDriver(l, p, memo),
  ]
    .map((d) => withMakeup(p, d))
    .filter((d): d is MoodDriver => d !== null);
}

/** Where morale is heading. Temperament (character) shifts the baseline silently. */
export function moraleTarget(l: League, p: Player, drivers = structuralDrivers(l, p)): number {
  let t = M.base + (p.traits.character - 50) * M.characterWeight;
  for (const d of drivers) t += d.delta;
  return clamp(t, 0, 100);
}

/** Weeks for half of an off-target gap to fade at the weekly drift rate. */
export function moodHalfLifeWeeks(): number {
  return Math.round(Math.log(0.5) / Math.log(1 - M.driftPerWeek));
}

export function moodReport(l: League, p: Player): MoodReport {
  const drivers = structuralDrivers(l, p);
  const target = moraleTarget(l, p, drivers);
  const memory = p.moodMemory ?? 0;
  if (Math.abs(memory) >= M.noteMin) {
    const recent = (p.moodLog ?? []).filter((n) => Math.sign(n.delta) === Math.sign(memory)).slice(0, 2);
    const because = recent.length ? ` Mostly: ${recent.map((n) => n.why).join('; ')}.` : '';
    drivers.push(
      memory < 0
        ? {
            key: 'events',
            label: 'Recent events',
            delta: memory,
            why: `Something recent still bothers him.${because}`,
            fix: `Fades on its own; about half is gone in ${moodHalfLifeWeeks()} weeks of the season.`,
          }
        : { key: 'events', label: 'Recent events', delta: memory, why: `He is still riding a recent high.${because}` },
    );
  }
  drivers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const { label, tone } = moodLabel(p.morale);
  const heading = clamp(target + memory, 0, 100) - p.morale;
  const trend = heading >= M.noteMin ? 'up' : heading <= -M.noteMin ? 'down' : 'steady';
  return { morale: p.morale, target, label, tone, trend, drivers, tags: moodTags(p, drivers) };
}

function moodTags(p: Player, drivers: MoodDriver[]): MoodTag[] {
  const tags: MoodTag[] = [];
  const get = (k: MoodDriverKey) => drivers.find((d) => d.key === k);
  const sore = (d: MoodDriver | undefined): d is MoodDriver => !!d && d.delta <= -M.tagMin;
  const tone = (d: MoodDriver) => (d.delta <= -2 * M.tagMin ? 'bad' : 'warn');
  if (p.morale < M.thresholds.wantsOut)
    tags.push({
      key: 'wantsOut',
      label: 'Wants out',
      tone: 'bad',
      why: 'He is unhappy enough to want a fresh start. Players this unhappy resist re-signing and ask for more money.',
      fix: 'Address his biggest grievance below, or move him before it festers.',
    });
  const role = get('role');
  if (sore(role)) tags.push({ key: 'role', label: role.label === 'Bigger role' ? 'Wants a bigger role' : 'Wants to start', tone: tone(role), why: role.why, fix: role.fix });
  const money = get('money');
  if (sore(money)) tags.push({ key: 'money', label: 'Wants a raise', tone: tone(money), why: money.why, fix: money.fix });
  const contract = get('contract');
  if (contract)
    tags.push({ key: 'contract', label: contract.label === 'Franchise tag' ? 'Playing on the tag' : 'Contract year', tone: 'warn', why: contract.why, fix: contract.fix });
  const winning = get('winning');
  if (sore(winning)) tags.push({ key: 'winning', label: 'Tired of losing', tone: tone(winning), why: winning.why, fix: winning.fix });
  const scheme = get('scheme');
  if (sore(scheme)) tags.push({ key: 'scheme', label: 'Miscast', tone: 'warn', why: scheme.why, fix: scheme.fix });
  const injury = get('injury');
  if (injury) tags.push({ key: 'injury', label: 'Frustrated', tone: 'warn', why: injury.why, fix: injury.fix });
  const events = get('events');
  if (events && events.delta <= -2 * M.tagMin) tags.push({ key: 'grudge', label: 'Holding a grudge', tone: 'warn', why: events.why, fix: events.fix });
  if (events && events.delta >= 2 * M.tagMin) tags.push({ key: 'high', label: 'Riding high', tone: 'good', why: events.why });
  if (get('tenure')) tags.push({ key: 'loyal', label: 'Loyal', tone: 'good', why: get('tenure')!.why });
  return tags;
}

/** Change morale and remember why, so the mood breakdown can name it. */
export function applyMoraleChange(l: League, p: Player, delta: number, why: string) {
  const before = p.morale;
  p.morale = clamp(p.morale + delta, 0, 100);
  rememberMorale(l, p, p.morale - before, why);
}

/** Record a morale change that already happened as a lingering, fading memory. */
export function rememberMorale(l: League, p: Player, delta: number, why: string) {
  if (delta === 0) return;
  p.moodMemory = (p.moodMemory ?? 0) + delta;
  if (Math.abs(delta) < M.noteMin) return;
  p.moodLog = [{ season: l.season, week: l.week, delta: Math.round(delta), why }, ...(p.moodLog ?? [])].slice(0, M.logSize);
}

/** Weekly: morale drifts toward its drivers' target plus fading memories of recent events. */
export function advanceMorale(l: League) {
  const memo = newMemo();
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' || p.teamId === null) continue;
    const memory = p.moodMemory ?? 0;
    const goal = clamp(moraleTarget(l, p, structuralDrivers(l, p, memo)) + memory, 0, 100);
    p.morale = clamp(p.morale + (goal - p.morale) * M.driftPerWeek, 0, 100);
    if (memory !== 0) p.moodMemory = Math.abs(memory) < 0.5 ? undefined : memory * (1 - M.driftPerWeek);
  }
}

/** New league: start everyone at the mood their situation implies. */
export function settleMorale(l: League) {
  const memo = newMemo();
  for (const id in l.players) {
    const p = l.players[id]!;
    if (p.status !== 'active' || p.teamId === null) continue;
    p.morale = moraleTarget(l, p, structuralDrivers(l, p, memo));
    p.moodMemory = undefined;
  }
}
