// Player career events (§13.2): BitLife-style moments from the player's side. They reuse League.events
// and the event modal; resolveEvent routes `pc_*` ids here. The last choice is always the passive one,
// which is what auto-resolve picks when weeks are simmed.
import { CONFIG } from '../config/balance';
import { clamp, Rng } from '../core/rng';
import { askingAav, askingYears, signPlayer } from '../offseason/market';
import { perceivedOverall } from '../perception';
import type { GameEvent, League, Player } from '../types';
import { applyTraining, mind } from './activities';
import { adjustCareer, adjustCeiling, careerLog, careerPlayer, careerTeamId } from './state';
import { teamPlayers } from '../roster';
import { capSpace } from '../cap';
import { rulesOf } from '../sport';

const K = CONFIG.career;
const A = K.act;

type Draft = Omit<GameEvent, 'uid' | 'defId'>;

interface CareerEventDef {
  id: string;
  when: 'season' | 'offseason' | 'any';
  weight: (l: League, p: Player) => number;
  build: (l: League, p: Player, rng: Rng) => Draft | null;
  resolve: (l: League, p: Player, ev: GameEvent, choice: string, rng: Rng) => string;
}

const fmtK = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(1)}M` : `$${k}K`);
const teamOf = (l: League) => {
  const t = careerTeamId(l);
  return t === null ? null : l.teams[t]!;
};
const lastGrade = (l: League) => l.career?.grades.at(-1)?.perf ?? null;
const incident = (p: Player) => A.incidentBase + Math.max(0, 50 - p.traits.character) * A.incidentPerChar;

function injure(p: Player, weeks: number, desc: string) {
  p.injury = { weeks: Math.max(weeks, p.injury?.weeks ?? 0), desc };
}

const DEFS: CareerEventDef[] = [
  {
    id: 'pc_party',
    when: 'any',
    weight: (l) => (teamOf(l) ? 1 : 0),
    build: () => ({
      title: 'Team Party',
      icon: 'party-popper',
      body: 'A teammate is throwing a party at his place Saturday night. Half the roster will be there.',
      choices: [
        { id: 'go', label: 'Go and let loose' },
        { id: 'stop', label: 'Stop by for an hour' },
        { id: 'skip', label: 'Stay in and rest' },
      ],
      ctx: {},
    }),
    resolve: (l, p, _ev, c, rng) => {
      if (c === 'go') {
        if (rng.chance(incident(p) * 2)) {
          adjustCeiling(l, K.ceiling.incident);
          adjustCareer(l, { chem: 3, fame: -6, trust: -6, health: -4, happy: 3, why: 'Team party' });
          return 'Things got out of hand, and there are photos. The coaches saw them.';
        }
        adjustCareer(l, { chem: 6, happy: 6, health: -4, why: 'Team party' });
        return 'A great night. The guys will be talking about it all week.';
      }
      if (c === 'stop') {
        adjustCareer(l, { chem: 3 });
        return 'You showed your face, dapped everyone up and were home by eleven.';
      }
      adjustCareer(l, { health: 5 });
      return 'You slept nine hours. Your body thanked you.';
    },
  },
  {
    id: 'pc_trash',
    when: 'season',
    weight: (l) => (teamOf(l) && l.phase === 'regular' ? 1 : 0),
    build: (l) => {
      const tid = careerTeamId(l);
      const g = l.games.find((x) => x.week === l.week && !x.played && (x.home === tid || x.away === tid));
      if (!g) return null;
      const opp = l.teams[g.home === tid ? g.away : g.home]!;
      return {
        title: 'Bulletin Board Material',
        icon: 'megaphone',
        body: `A defender for the ${opp.city} ${opp.name} called you "overrated" on a podcast. Reporters want a response.`,
        choices: [
          { id: 'fire', label: 'Fire back on social media' },
          { id: 'high', label: 'Take the high road' },
          { id: 'none', label: 'Ignore it' },
        ],
        ctx: {},
      };
    },
    resolve: (l, _p, _ev, c) => {
      if (c === 'fire') {
        adjustCareer(l, { fame: 5, trust: -2, happy: 3, why: 'Trash talk' });
        return 'Your reply got a million views. Your coach asked you to keep it off the internet.';
      }
      if (c === 'high') {
        adjustCareer(l, { trust: 2, fame: 1 });
        return '"I respect them. We\'ll see on Sunday." The coaches liked that.';
      }
      return 'You never looked at it.';
    },
  },
  {
    id: 'pc_pain',
    when: 'season',
    weight: (l, p) => (teamOf(l) && !p.injury ? (l.career!.health < 65 ? 2.5 : 0.3) : 0),
    build: () => ({
      title: 'Playing Hurt',
      icon: 'bandage',
      body: "Your ankle is barking after practice. The trainers say it's your call this week.",
      choices: [
        { id: 'play', label: 'Play through it' },
        { id: 'shot', label: 'Take a painkilling shot' },
        { id: 'sit', label: 'Sit this one out' },
      ],
      ctx: {},
    }),
    resolve: (l, p, _ev, c, rng) => {
      if (c === 'play') {
        adjustCareer(l, { trust: 4, health: -8 });
        if (rng.chance(0.15)) {
          injure(p, rng.int(2, 3), 'sprained ankle');
          adjustCeiling(l, K.ceiling.injury);
          return 'You played through it and made it worse. The trainers worry it will linger for years.';
        }
        return 'You gutted it out. The coaches noticed.';
      }
      if (c === 'shot') {
        adjustCareer(l, { trust: 2, health: -4 });
        if (rng.chance(0.08)) {
          injure(p, rng.int(4, 6), 'high ankle sprain');
          adjustCeiling(l, K.ceiling.injury);
          return "You couldn't feel it, which is how it got so much worse.";
        }
        return 'You felt nothing all game. You felt everything the next morning.';
      }
      adjustCareer(l, { health: 12, trust: -4 });
      injure(p, 1, 'ankle soreness (rest)');
      return 'You sat out to heal. Your backup gets his shot.';
    },
  },
  {
    id: 'pc_vet',
    when: 'any',
    weight: (l, p) => (teamOf(l) && p.experience <= 2 ? 1.2 : 0),
    build: (l, p) => {
      const vet = teamPlayers(l, p.teamId!)
        .filter((x) => x.id !== p.id && x.experience >= 8)
        .sort((a, b) => b.experience - a.experience)[0];
      if (!vet) return null;
      return {
        title: "A Veteran's Offer",
        icon: 'handshake',
        body: `${vet.pos} ${vet.first} ${vet.last}, in his ${vet.experience + 1}th season, offers to take you under his wing: film at his place every Tuesday.`,
        choices: [
          { id: 'yes', label: 'Accept' },
          { id: 'no', label: 'Politely decline' },
        ],
        ctx: { vid: vet.id },
      };
    },
    resolve: (l, p, _ev, c) => {
      if (c === 'yes') {
        applyTraining(l, p, mind(l));
        adjustCeiling(l, K.ceiling.mentor);
        adjustCareer(l, { trust: 2, chem: 3 });
        return 'Tuesdays at his place changed how you see the game, and what you might become.';
      }
      return 'You thanked him and kept to your own routine.';
    },
  },
  {
    id: 'pc_fan',
    when: 'any',
    weight: (l) => (l.career!.fame >= 15 ? 0.8 : 0),
    build: () => ({
      title: 'A Young Fan',
      icon: 'heart',
      body: "A kid in the children's hospital told the nurses you're his favorite player. His family asked if you could visit.",
      choices: [
        { id: 'visit', label: 'Go visit him' },
        { id: 'sign', label: 'Send a signed jersey' },
      ],
      ctx: {},
    }),
    resolve: (l, _p, _ev, c) => {
      if (c === 'visit') {
        adjustCareer(l, { fame: 4, happy: 8, why: 'Hospital visit' });
        if (l.career!.energy > 0) l.career!.energy--;
        return 'You spent two hours playing video games with him. The video of it went everywhere.';
      }
      adjustCareer(l, { fame: 1 });
      return 'His mom sent a photo of him in the jersey.';
    },
  },
  {
    id: 'pc_gamble',
    when: 'any',
    weight: (_l, p) => clamp((60 - p.traits.character) / 30, 0.1, 1.5),
    build: () => ({
      title: 'A Tip From a Friend',
      icon: 'dice',
      body: 'An old friend from home says he has "a sure thing" and wants you in for $50K.',
      choices: [
        { id: 'bet', label: 'You only live once' },
        { id: 'no', label: 'Walk away' },
      ],
      ctx: {},
    }),
    resolve: (l, p, _ev, c, rng) => {
      if (c === 'no') return 'You told him no. He stopped calling.';
      if (rng.chance(0.1)) {
        p.suspension += 2;
        adjustCareer(l, { fame: -10, trust: -10, cash: -50 });
        return 'The "sure thing" was a league-flagged game. You\'re suspended two games.';
      }
      if (rng.chance(0.5)) {
        adjustCareer(l, { cash: 50, happy: 3, why: 'Won a bet' });
        return 'It hit. You doubled your money and swore never again.';
      }
      adjustCareer(l, { cash: -50, happy: -3, why: 'Lost a bet' });
      return 'It did not hit. $50K gone.';
    },
  },
  {
    id: 'pc_coach',
    when: 'season',
    weight: (l) => (teamOf(l) && l.career!.trust < 40 ? 2 : 0),
    build: () => ({
      title: 'Called Into the Office',
      icon: 'clipboard',
      body: 'The head coach wants to see you. He is not happy with where things are.',
      choices: [
        { id: 'own', label: 'Own it: "I\'ll be better."' },
        { id: 'push', label: 'Push back' },
        { id: 'ask', label: 'Ask what he needs from you' },
      ],
      ctx: {},
    }),
    resolve: (l, p, _ev, c) => {
      if (c === 'push') {
        if ((lastGrade(l) ?? 0) >= 70) {
          adjustCareer(l, { trust: 3 });
          return "You pointed at the tape. He couldn't argue with it.";
        }
        adjustCareer(l, { trust: -5, happy: 2, why: 'Stood up to the coach' });
        return 'It did not go well.';
      }
      if (c === 'own') {
        adjustCareer(l, { trust: 5 });
        return 'He respected that. Now prove it.';
      }
      applyTraining(l, p, mind(l), A.coachesAwr);
      adjustCareer(l, { trust: 3 });
      return 'He walked you through exactly what he wants to see. It was a useful hour.';
    },
  },
  {
    id: 'pc_brand',
    when: 'any',
    weight: (l) => (l.career!.fame >= 45 ? 0.9 : 0),
    build: (l) => {
      const pay = Math.round(l.career!.fame * l.career!.fame * K.endorsePay * 3);
      return {
        title: 'National Campaign',
        icon: 'badge-dollar',
        body: `A sports drink wants you as the face of its fall campaign: ${fmtK(pay)} for two shoot days.`,
        choices: [
          { id: 'yes', label: 'Sign the deal' },
          { id: 'no', label: 'Pass. Focus on football.' },
        ],
        ctx: { pay },
      };
    },
    resolve: (l, _p, ev, c) => {
      if (c === 'yes') {
        adjustCareer(l, { cash: Number(ev.ctx.pay), fame: 4 });
        if (l.career!.energy > 0) l.career!.energy--;
        return 'Your face is on billboards across the country.';
      }
      adjustCareer(l, { trust: 1 });
      return 'Your coach appreciated the focus.';
    },
  },
  {
    id: 'pc_rookie_tab',
    when: 'any',
    weight: (l, p) => (teamOf(l) && p.experience === 0 ? 1.5 : 0),
    build: () => ({
      title: 'The Rookie Tab',
      icon: 'utensils',
      body: 'The veterans ran up a $30K dinner bill and left it for the rookies. Tradition, they say.',
      choices: [
        { id: 'refuse', label: 'Refuse to pay' },
        { id: 'pay', label: 'Pay it and laugh' },
      ],
      ctx: {},
    }),
    resolve: (l, _p, _ev, c) => {
      if (c === 'refuse') {
        adjustCareer(l, { chem: -5, fame: 1 });
        return "The story leaked. Some fans loved it; the locker room didn't.";
      }
      adjustCareer(l, { cash: -30, chem: 6 });
      return "You paid. You're one of the guys now.";
    },
  },
  {
    id: 'pc_trade_rumor',
    when: 'season',
    weight: (l) => (teamOf(l) && l.phase === 'regular' && l.week <= rulesOf(l).tradeDeadlineWeek ? 0.6 : 0),
    build: () => ({
      title: 'Trade Rumors',
      icon: 'arrow-left-right',
      body: 'Your name is showing up in trade rumors. Reporters are waiting at your locker.',
      choices: [
        { id: 'demand', label: 'Ask to be traded' },
        { id: 'stay', label: '"I want to be here."' },
        { id: 'none', label: 'No comment' },
      ],
      ctx: {},
    }),
    resolve: (l, p, _ev, c) => {
      if (c === 'demand') {
        p.onBlock = true;
        p.blockReason = 'Requested a trade';
        adjustCareer(l, { trust: -10, chem: -4, fame: 3 });
        return 'The front office is now taking calls on you.';
      }
      if (c === 'stay') {
        adjustCareer(l, { trust: 3, chem: 2 });
        return 'The fans loved it. So did the coaches.';
      }
      return 'You said nothing. The rumors faded.';
    },
  },
  {
    id: 'pc_slump',
    when: 'season',
    weight: (l) => {
      const g = lastGrade(l);
      return teamOf(l) && g !== null && g < 45 ? 2 : 0;
    },
    build: () => ({
      title: 'Tough Questions',
      icon: 'newspaper',
      body: "After last week, a columnist wrote that you might not be the answer. It's the first question at your press conference.",
      choices: [
        { id: 'own', label: '"That\'s on me."' },
        { id: 'blame', label: 'Point at the guys around you' },
        { id: 'none', label: 'Give a boring answer' },
      ],
      ctx: {},
    }),
    resolve: (l, _p, _ev, c) => {
      if (c === 'own') {
        adjustCareer(l, { trust: 2, chem: 2 });
        return 'Accountability plays well in the locker room.';
      }
      if (c === 'blame') {
        adjustCareer(l, { chem: -6, fame: 2 });
        return 'The clip got a lot of play. Your teammates saw it too.';
      }
      return 'Nobody remembered it a day later.';
    },
  },
  {
    id: 'pc_camp',
    when: 'offseason',
    weight: (l) => (teamOf(l) && l.phase === 'preseason' ? 3 : 0),
    build: (l, p) => {
      const rival = teamPlayers(l, p.teamId!)
        .filter((x) => x.pos === p.pos && x.id !== p.id)
        .sort((a, b) => perceivedOverall(l, p.teamId!, b).mean - perceivedOverall(l, p.teamId!, a).mean)[0];
      if (!rival) return null;
      return {
        title: 'Camp Battle',
        icon: 'swords',
        body: `Training camp opens and the whole building is watching you and ${rival.first} ${rival.last} split reps.`,
        choices: [
          { id: 'outwork', label: 'Outwork him every day' },
          { id: 'friend', label: 'Make him a friend, not a rival' },
          { id: 'cool', label: 'Play it cool' },
        ],
        ctx: { rid: rival.id },
      };
    },
    resolve: (l, _p, _ev, c) => {
      if (c === 'outwork') {
        adjustCareer(l, { trust: 5, health: -8 });
        return 'First in, last out, all camp long. The coaches noticed.';
      }
      if (c === 'friend') {
        adjustCareer(l, { chem: 5 });
        return 'You two push each other now. The room is better for it.';
      }
      return 'You did your job and let the tape talk.';
    },
  },
  {
    id: 'pc_foundation',
    when: 'any',
    weight: (l) => (l.career!.fame >= 55 && l.career!.cash >= 600 && !l.career!.owned.includes('foundation') ? 0.7 : 0),
    build: () => ({
      title: 'Start a Foundation?',
      icon: 'hand-heart',
      body: 'Your agent says now is the time to start a foundation back home. Seed money: $500K.',
      choices: [
        { id: 'start', label: 'Do it' },
        { id: 'later', label: 'Maybe later' },
      ],
      ctx: {},
    }),
    resolve: (l, _p, _ev, c) => {
      if (c === 'start') {
        adjustCareer(l, { cash: -500, fame: 8, happy: 10, why: 'Started a foundation' });
        l.career!.owned.push('foundation');
        return "The foundation's first youth camp is already full.";
      }
      return 'Your agent says the offer stands.';
    },
  },
  {
    id: 'pc_contract',
    when: 'offseason',
    weight: () => 0, // created directly by contractTalks
    build: () => null,
    resolve: (l, p, ev, c, rng) => {
      const t = l.teams[Number(ev.ctx.team)];
      if (!t || c === 'test' || c === 'ok') return c === 'ok' ? 'Your agent is already making calls.' : "You'll test the market in free agency.";
      const ask = Number(ev.ctx.ask);
      const years = Number(ev.ctx.years);
      if (c === 'accept') {
        signPlayer(l, p, t.id, ask, years);
        adjustCareer(l, { trust: 3, happy: 4, why: 'New contract' });
        return `Done: ${years} years, ${fmtK(ask)} per year. You're staying.`;
      }
      const more = Math.round((ask * K.holdoutAsk) / 5) * 5;
      const e = perceivedOverall(l, t.id, p).mean;
      l.career!.heldOut = true;
      if (capSpace(l, t) >= more && (e >= K.holdoutAcceptOvr || rng.chance(0.5))) {
        signPlayer(l, p, t.id, more, years);
        adjustCareer(l, { trust: -3, happy: 6, why: 'Won a holdout' });
        return `They blinked. ${years} years at ${fmtK(more)} per year.`;
      }
      adjustCareer(l, { trust: -5 });
      return "They walked away from the table. You're headed to free agency.";
    },
  },
];

/** Roll a career event for this week or offseason step. */
export function generateCareerEvent(l: League, when: 'season' | 'offseason', key: string): void {
  const p = careerPlayer(l);
  if (!p || l.career!.retired) return;
  const rng = new Rng(`${l.seed}|pcevents|${key}`);
  const recent = l.career!.recent ?? [];
  const pool = DEFS.filter((d) => (d.when === 'any' || d.when === when) && !recent.includes(d.id));
  const w = pool.map((d) => d.weight(l, p));
  if (w.every((x) => x <= 0)) return;
  const def = rng.weighted(pool, w);
  const draft = def.build(l, p, rng.fork(def.id));
  if (!draft) return;
  l.career!.recent = [def.id, ...recent].slice(0, K.eventMemory);
  l.events.push({ uid: l.nextEventId++, defId: def.id, ...draft });
}

/** Re-sign period: the team's offer, if it wants him back (same rule as AI re-signs). */
export function contractTalks(l: League, wants: boolean): void {
  const p = careerPlayer(l);
  if (!p || p.status !== 'active' || p.teamId === null || !p.contract || p.contract.yearsLeft > 0) return;
  const t = l.teams[p.teamId]!;
  const ask = askingAav(l, p);
  const years = askingYears(p);
  if (!wants || capSpace(l, t) - ask <= 0) {
    l.events.push({
      uid: l.nextEventId++,
      defId: 'pc_contract',
      title: 'Contract Talks',
      icon: 'briefcase',
      body: `The ${t.city} ${t.name} have told your agent they're moving in a different direction. You'll be a free agent.`,
      choices: [{ id: 'ok', label: 'Understood' }],
      ctx: { team: t.id },
    });
    return;
  }
  l.events.push({
    uid: l.nextEventId++,
    defId: 'pc_contract',
    title: 'Contract Talks',
    icon: 'briefcase',
    body: `The ${t.city} ${t.name} want you back: ${years} year${years === 1 ? '' : 's'} at ${fmtK(ask)} per year. Your agent thinks there's a little more on the table, if you're willing to risk it.`,
    choices: [
      { id: 'accept', label: `Accept (${fmtK(ask)}/yr)` },
      { id: 'holdout', label: `Hold out for ${fmtK(Math.round((ask * K.holdoutAsk) / 5) * 5)}/yr` },
      { id: 'test', label: 'Test free agency' },
    ],
    ctx: { team: t.id, ask, years },
  });
}

export function resolveCareerEvent(l: League, ev: GameEvent, choice: string): string {
  const def = DEFS.find((d) => d.id === ev.defId);
  const p = careerPlayer(l);
  if (!def || !p) return '';
  const out = def.resolve(l, p, ev, choice, new Rng(`${l.seed}|pcres|${ev.uid}|${choice}`));
  careerLog(l, `${ev.title}: ${out}`, ev.icon);
  return out;
}
