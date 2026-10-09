// Player career activities and lifestyle purchases (§13.2). Each activity is a data row: energy and
// cash cost, a reason it's unavailable (if any), and what it does. Effects live in CONFIG.career.
import { CONFIG } from '../config/balance';
import { clamp, Rng } from '../core/rng';
import { signPlayer } from '../offseason/market';
import { MEDIA, perceivedOverall } from '../perception';
import { minSalary, posOverall } from '../ratings';
import type { Attr, League, Player } from '../types';
import { trainingMult } from '../staff/staff';
import { adjustCareer, adjustCeiling, careerLog, careerPlayer, careerTeamId } from './state';
import { rulesOf, sportOf } from '../sport';
import { activeRosterCount, teamPlayers } from '../roster';
import { capSpace } from '../cap';
import type { TeamId } from '../ids';

const K = CONFIG.career;
const T = K.train;
const A = K.act;

export type ActivityGroup = 'train' | 'team' | 'life';

export interface Outcome {
  text: string;
  tone?: 'good' | 'bad';
}

export interface Activity {
  id: string;
  group: ActivityGroup;
  label: string;
  detail: string | ((l: League) => string);
  icon: string;
  energy: number;
  cash?: number; // $K
  perWeek?: number; // uses per week (default 1)
  blocked?: (l: League, p: Player) => string | null;
  run: (l: League, p: Player, rng: Rng) => Outcome;
}

const drills = (l: League, p: Player) => sportOf(l).career.drills.attrs[p.pos] ?? [];
const weights = (l: League, p: Player) => sportOf(l).career.weights.attrs[p.pos] ?? [];
const speed = (l: League) => sportOf(l).career.speed;
export const mind = (l: League) => sportOf(l).career.mind;

/**
 * One training session on `attrs` (truth). Gains shrink as the overall nears a soft ceiling above
 * potential and stop at a per-attribute seasonal cap. Returns the average gain per attribute.
 */
export function applyTraining(l: League, p: Player, attrs: readonly Attr[], scale = 1): number {
  const c = l.career!;
  const sp = sportOf(l);
  const room = Math.max(0, p.potential + T.ceilingOverPot - posOverall(sp, p.ratings, p.pos));
  const coaching = l.staff ? trainingMult(l, p) : 1;
  const base = T.rate * Math.pow(room / 10, T.roomExp) * scale * coaching * (c.owned.includes('gym') ? T.gymMult : 1);
  let total = 0;
  for (const a of attrs) {
    const left = Math.max(0, T.seasonCap - (c.trained[a] ?? 0));
    const g = Math.min(base, left, 99 - p.ratings[a]);
    if (g <= 0) continue;
    p.ratings[a] += g;
    c.trained[a] = (c.trained[a] ?? 0) + g;
    c.trend[a] = (c.trend[a] ?? 0) + g;
    total += g;
  }
  p.potential = Math.max(p.potential, posOverall(sp, p.ratings, p.pos));
  return attrs.length ? total / attrs.length : 0;
}

/** Training attributes that still have room this season (for "maxed out" hints). */
export function trainingLeft(l: League, attrs: readonly Attr[]): number {
  const c = l.career!;
  return attrs.reduce((s, a) => s + Math.max(0, T.seasonCap - (c.trained[a] ?? 0)), 0);
}

function sessionText(what: string, gain: number): Outcome {
  if (gain >= 0.8) return { text: `${what}: a sharp session. You can feel it coming together.`, tone: 'good' };
  if (gain >= 0.3) return { text: `${what}: solid work.`, tone: 'good' };
  if (gain > 0) return { text: `${what}: diminishing returns. You're near your ceiling for now.` };
  return { text: `${what}: nothing left to gain this season. Your body needs the offseason.` };
}

const maxedBlock = (attrs: (l: League, p: Player) => readonly Attr[]) => (l: League, p: Player) => (trainingLeft(l, attrs(l, p)) <= 0.05 ? 'Maxed out this season' : null);
const needTeam = (l: League) => (careerTeamId(l) === null ? 'You need a team' : null);

/** The season an offseason step leads into (the season-end review still belongs to the next one). */
export const offseasonYear = (l: League) => (l.phase === 'seasonEnd' ? l.season + 1 : l.season);

/** The opponent this week (or next game) of the career player's team. */
export function nextOpponent(l: League): TeamId | null {
  const tid = careerTeamId(l);
  if (tid === null) return null;
  const g = l.games.filter((x) => !x.played && (x.home === tid || x.away === tid)).sort((a, b) => a.week - b.week)[0];
  if (!g) return null;
  return g.home === tid ? g.away : g.home;
}

export const ACTIVITIES: Activity[] = [
  {
    id: 'drills',
    group: 'train',
    label: 'Position drills',
    detail: (l) => sportOf(l).career.drills.detail,
    icon: 'target',
    energy: 1,
    blocked: maxedBlock(drills),
    run: (l, p) => {
      const g = applyTraining(l, p, drills(l, p));
      adjustCareer(l, { health: A.drillsHealth });
      return sessionText('Position drills', g);
    },
  },
  {
    id: 'weights',
    group: 'train',
    label: 'Weight room',
    detail: (l) => sportOf(l).career.weights.detail,
    icon: 'dumbbell',
    energy: 1,
    blocked: maxedBlock(weights),
    run: (l, p) => {
      const g = applyTraining(l, p, weights(l, p));
      adjustCareer(l, { health: A.physicalHealth });
      return sessionText('Weight room', g);
    },
  },
  {
    id: 'speed',
    group: 'train',
    label: 'Speed and agility',
    detail: 'Sprint work, ladders and cone drills.',
    icon: 'zap',
    energy: 1,
    blocked: maxedBlock(speed),
    run: (l, p) => {
      const g = applyTraining(l, p, speed(l));
      adjustCareer(l, { health: A.physicalHealth });
      return sessionText('Speed and agility', g);
    },
  },
  {
    id: 'film',
    group: 'train',
    label: 'Film study',
    detail: 'Sharper reads against this week’s opponent, and a little awareness.',
    icon: 'monitor-play',
    energy: 1,
    perWeek: 2,
    run: (l, p) => {
      const c = l.career!;
      const opp = nextOpponent(l);
      applyTraining(l, p, mind(l), A.filmAwr);
      if (opp === null) return { text: 'Film study: general work on your own tape.' };
      const level = Math.min(2, (c.film?.teamId === opp ? c.film.level : 0) + 1);
      c.film = { teamId: opp, level };
      const t = l.teams[opp]!;
      return { text: level >= 2 ? `Film study: you know the ${t.name}' tendencies cold.` : `Film study: you've started to pick up the ${t.name}' tells.`, tone: 'good' };
    },
  },
  {
    id: 'coaches',
    group: 'train',
    label: 'Stay late with the coaches',
    detail: 'The staff notices who puts in the hours.',
    icon: 'clipboard',
    energy: 1,
    blocked: needTeam,
    run: (l, p) => {
      applyTraining(l, p, mind(l), A.coachesAwr);
      adjustCareer(l, { trust: A.coachesTrust });
      return { text: 'You stayed after practice to go over the install. The coaches noticed.', tone: 'good' };
    },
  },
  {
    id: 'recover',
    group: 'train',
    label: 'Treatment and recovery',
    detail: 'Cold tub, massage, sleep. Can speed up an injury.',
    icon: 'heart-pulse',
    energy: 1,
    run: (l, p, rng) => {
      adjustCareer(l, { health: A.recoverHealth });
      if (p.injury && p.injury.weeks > 1 && rng.chance(A.recoverInjuryChance)) {
        p.injury.weeks--;
        return { text: 'Recovery went well. The trainers moved up your timeline a week.', tone: 'good' };
      }
      return { text: 'You spent the day on your body. You feel fresher.' };
    },
  },
  {
    id: 'program',
    group: 'train',
    label: 'Elite offseason program',
    detail: 'A week with a private performance staff. Can raise your ceiling while you are still growing.',
    icon: 'sparkles',
    energy: K.ceiling.programEnergy,
    cash: K.ceiling.programCost,
    blocked: (l, p) =>
      l.phase === 'regular' || l.phase === 'playoffs'
        ? 'Offseason only'
        : p.age + 1 >= sportOf(l).peakAge[p.pos]
          ? 'Past the age it helps'
          : l.career!.programYear === offseasonYear(l)
            ? 'Done this offseason'
            : null,
    run: (l) => {
      l.career!.programYear = offseasonYear(l);
      const g = adjustCeiling(l, K.ceiling.program);
      adjustCareer(l, { health: A.physicalHealth });
      return g > 0
        ? { text: 'A week with a private performance staff. They think you have more in you than anyone projected.', tone: 'good' }
        : { text: "A week with a private performance staff. Good work, but they don't see much more room to grow." };
    },
  },
  {
    id: 'dinner',
    group: 'team',
    label: 'Host a team dinner',
    detail: 'Steaks for the position room.',
    icon: 'utensils',
    energy: 1,
    cash: A.dinnerCost,
    blocked: needTeam,
    run: (l) => {
      adjustCareer(l, { chem: A.dinnerChem });
      return { text: 'You picked up the tab for the position room. Good night.', tone: 'good' };
    },
  },
  {
    id: 'mentor',
    group: 'team',
    label: 'Mentor a rookie',
    detail: 'Veterans only. The locker room and the coaches like it.',
    icon: 'graduation-cap',
    energy: 1,
    blocked: (l, p) => needTeam(l) ?? (p.experience < A.mentorMinExp ? `After ${A.mentorMinExp} seasons` : null),
    run: (l) => {
      adjustCareer(l, { chem: A.mentorChem, trust: A.mentorTrust });
      return { text: 'You took the rookies through your weekly routine.', tone: 'good' };
    },
  },
  {
    id: 'media',
    group: 'life',
    label: 'Do a media interview',
    detail: 'Fame, if you don’t say anything dumb.',
    icon: 'mic',
    energy: 1,
    run: (l, p, rng) => {
      const gaffe = A.gaffeBase + Math.max(0, 50 - p.traits.character) * A.gaffePerChar;
      if (rng.chance(gaffe)) {
        adjustCareer(l, { fame: A.gaffeFame, trust: A.gaffeTrust });
        return { text: 'One quote got clipped out of context and ran everywhere. The coaches were not amused.', tone: 'bad' };
      }
      adjustCareer(l, { fame: A.mediaFame });
      return { text: 'A good interview. The clip is making the rounds.', tone: 'good' };
    },
  },
  {
    id: 'endorse',
    group: 'life',
    label: 'Endorsement shoot',
    detail: `Brands pay for fame (needs ${K.endorseMinFame}+).`,
    icon: 'badge-dollar',
    energy: 1,
    blocked: (l) => (l.career!.fame < K.endorseMinFame ? `Needs fame ${K.endorseMinFame}` : null),
    run: (l) => {
      const pay = Math.round(l.career!.fame * l.career!.fame * K.endorsePay);
      adjustCareer(l, { cash: pay, fame: 1 });
      return { text: `A day on set for a regional brand. $${pay >= 1000 ? `${(pay / 1000).toFixed(1)}M` : `${pay}K`} in the account.`, tone: 'good' };
    },
  },
  {
    id: 'charity',
    group: 'life',
    label: 'Community event',
    detail: 'Youth camp or hospital visit.',
    icon: 'hand-heart',
    energy: 1,
    run: (l) => {
      adjustCareer(l, { fame: A.charityFame, happy: A.charityHappy, why: 'Community work' });
      return { text: 'You spent the afternoon with kids at a youth camp. It was the best part of your week.', tone: 'good' };
    },
  },
  {
    id: 'night',
    group: 'life',
    label: 'Night out',
    detail: 'Blow off steam. Things can go sideways.',
    icon: 'moon',
    energy: 1,
    cash: A.nightCost,
    run: (l, p, rng) => {
      const risk = A.incidentBase + Math.max(0, 50 - p.traits.character) * A.incidentPerChar;
      if (rng.chance(risk)) {
        adjustCeiling(l, K.ceiling.incident);
        adjustCareer(l, { fame: A.incidentFame, trust: A.incidentTrust, health: A.nightHealth, happy: A.nightHappy / 2, why: 'Night out' });
        return { text: 'A night out ended with your name in the gossip pages. The head coach called you in.', tone: 'bad' };
      }
      adjustCareer(l, { happy: A.nightHappy, health: A.nightHealth, why: 'Night out' });
      return { text: 'A good night out with friends. You needed that.' };
    },
  },
  {
    id: 'family',
    group: 'life',
    label: 'Family time',
    detail: 'Dinner at home, phone off.',
    icon: 'home',
    energy: 1,
    run: (l) => {
      adjustCareer(l, { happy: A.familyHappy, why: 'Family time' });
      return { text: 'A quiet day with family. You feel like yourself again.', tone: 'good' };
    },
  },
  {
    id: 'agent',
    group: 'life',
    label: 'Call your agent',
    detail: 'Free agents only: find a team willing to sign you.',
    icon: 'phone',
    energy: 1,
    blocked: (l, p) => (p.status !== 'fa' ? 'Only as a free agent' : l.faOffers.some((o) => o.playerId === p.id) ? 'Weigh your offers first' : null),
    run: (l, p, rng) => {
      const ovr = perceivedOverall(l, MEDIA, p).mean;
      const chance = K.agentSignChance * clamp((ovr - 50) / 20, 0.2, 1.5);
      const need = (tid: TeamId) => teamPlayers(l, tid).filter((x) => x.pos === p.pos).length;
      const teams = l.teams
        .filter((t) => activeRosterCount(l, t.id) < rulesOf(l).rosterMax && capSpace(l, t) >= minSalary(sportOf(l), p.experience))
        .sort((a, b) => need(a.id) - need(b.id));
      const t = teams[0];
      if (!t || !rng.chance(chance)) return { text: 'Your agent made calls all day. Nobody bit this time.', tone: 'bad' };
      signPlayer(l, p, t.id, minSalary(sportOf(l), p.experience), 1);
      return { text: `Your agent found a home: the ${t.city} ${t.name} signed you to a one-year minimum deal.`, tone: 'good' };
    },
  },
];

export interface Purchase {
  id: keyof typeof K.shop;
  label: string;
  detail: string;
  icon: string;
}

export const PURCHASES: Purchase[] = [
  { id: 'chef', label: 'Personal chef', detail: 'Better recovery every week.', icon: 'chef-hat' },
  { id: 'gym', label: 'Home gym', detail: 'Training sessions go further.', icon: 'dumbbell' },
  { id: 'trainer', label: 'Personal trainer', detail: 'One extra action every week.', icon: 'timer' },
  { id: 'car', label: 'Sports car', detail: 'You only live once.', icon: 'car' },
  { id: 'house', label: 'Dream house', detail: 'A place that feels like you made it.', icon: 'building' },
];

export function activityUses(l: League, id: string): number {
  return l.career?.counts[id] ?? 0;
}

/** Why an activity can't be done right now, or null. */
export function activityBlock(l: League, a: Activity): string | null {
  const c = l.career;
  const p = careerPlayer(l);
  if (!c || !p || c.retired) return 'Retired';
  if (c.energy < a.energy) return 'No energy left';
  if (activityUses(l, a.id) >= (a.perWeek ?? 1)) return 'Done for now';
  if (a.cash && c.cash < a.cash) return 'Can’t afford it';
  return a.blocked?.(l, p) ?? null;
}

export const activityDetail = (l: League, a: Activity): string => (typeof a.detail === 'string' ? a.detail : a.detail(l));

/** Do an activity: spend energy and cash, apply it, log it. Returns the outcome, or null if blocked. */
export function applyActivity(l: League, id: string): Outcome | null {
  const a = ACTIVITIES.find((x) => x.id === id);
  const c = l.career;
  const p = careerPlayer(l);
  if (!a || !c || !p || activityBlock(l, a)) return null;
  const n = activityUses(l, id);
  const rng = new Rng(l.seed).fork('career', l.season, l.phase, l.week, l.faDay, id, n);
  c.energy -= a.energy;
  if (a.cash) c.cash = Math.max(0, c.cash - a.cash);
  c.counts[id] = n + 1;
  const out = a.run(l, p, rng);
  careerLog(l, out.text, a.icon, out.tone);
  return out;
}

export function purchaseBlock(l: League, id: Purchase['id']): string | null {
  const c = l.career;
  if (!c || c.retired) return 'Retired';
  if (c.owned.includes(id)) return 'Owned';
  if (c.cash < K.shop[id].cost) return 'Can’t afford it';
  return null;
}

export function applyPurchase(l: League, id: Purchase['id']): boolean {
  const c = l.career;
  const item = PURCHASES.find((x) => x.id === id);
  if (!c || !item || purchaseBlock(l, id)) return false;
  const s = K.shop[id];
  c.cash -= s.cost;
  c.owned.push(id);
  if (id === 'trainer') c.energy += 1;
  adjustCareer(l, { happy: 'happy' in s ? s.happy : 0, fame: 'fame' in s ? s.fame : 0, why: item.label });
  careerLog(l, `Bought: ${item.label.toLowerCase()}.`, item.icon, 'good');
  return true;
}

/** Weekly cost of everything owned ($K). */
export function upkeep(l: League): number {
  return (l.career?.owned ?? []).reduce((s, id) => s + (K.shop[id as Purchase['id']]?.upkeep ?? 0), 0);
}
