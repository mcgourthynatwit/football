// Owner mode (§14) events: the business side's BitLife moments. Food poisoning and stadium incidents
// come from the suppliers, crews and stadium you chose; the rest are a random weekly pool.
// Ids start with `ow_`; events.ts routes them here. The last choice is the passive one (auto-resolve).
import { CONFIG } from '../config/balance';
import { Rng } from '../core/rng';
import { applyMoraleChange } from '../morale';
import type { GameEvent, League, OwnerState } from '../types';
import { adjustFans, earn, ownerLog, ownerOf, refTicket, spend } from './owner';
import { addNews } from '../news';
import { fmtMoney } from '../format';
import { teamPlayers } from '../roster';
import { capHit } from '../cap';
import { coachOf } from '../modes/mode';
import { indexed } from '../sport';

const O = CONFIG.ownerMode;

type Draft = Omit<GameEvent, 'uid' | 'defId'>;

interface OwnerEventDef {
  id: string;
  /** Weight in the random weekly pool (0 = never random: only queued or triggered). */
  weight: (l: League, o: OwnerState) => number;
  build: (l: League, o: OwnerState, rng: Rng) => Draft | null;
  resolve: (l: League, o: OwnerState, ev: GameEvent, choice: string, rng: Rng) => string;
}


const DEFS: OwnerEventDef[] = [
  {
    id: 'ow_poison',
    weight: () => 0,
    build: (l) => ({
      title: 'Bad Hot Dogs',
      icon: 'siren',
      body: 'Dozens of fans report food poisoning after the home game. Local news traced it to one of your concession stands. The budget wholesaler says its product was fine.',
      choices: [
        { id: 'deny', label: 'Deny everything', hint: 'Saves money. Fans and reporters may not forget.' },
        { id: 'refund', label: `Refund, apologize, switch to the national contractor (${fmtMoney(indexed(l, 1_500))})`, hint: 'The honest play.' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c, rng) => {
      if (c === 'deny') {
        adjustFans(l, -4);
        if (rng.chance(0.4)) {
          spend(o, 'other', indexed(l, 4_000));
          return `A class action followed. You settled for ${fmtMoney(indexed(l, 4_000))}.`;
        }
        return 'The story fades after a few days. The comments section doesn’t.';
      }
      spend(o, 'other', indexed(l, 1_500));
      adjustFans(l, -1);
      o.suppliers.food = 'contract';
      return 'Refunds went out and the new supplier starts next week. Most fans accept the apology.';
    },
  },
  {
    id: 'ow_incident',
    weight: () => 0,
    build: (l, o) => ({
      title: 'Incident in Section 118',
      icon: 'alert',
      body: `A railing gave way during a celebration in the stands and several fans were hurt. ${o.stadium.condition < 50 ? 'The stadium is showing its age, and the lawyers know it.' : 'The crews say it was inspected this month.'}`,
      choices: [
        { id: 'fight', label: 'Fight it in court', hint: 'Cheap if you win. Expensive and ugly if you don’t.' },
        { id: 'settle', label: `Settle with the families (${fmtMoney(indexed(l, 3_000))})` },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c, rng) => {
      if (c === 'fight') {
        if (rng.chance(o.stadium.condition < 50 ? 0.3 : 0.6)) {
          spend(o, 'other', indexed(l, 800));
          return 'The jury sided with you. Legal costs were modest.';
        }
        spend(o, 'other', indexed(l, 9_000));
        adjustFans(l, -4);
        return `You lost, and the verdict was ${fmtMoney(indexed(l, 9_000))}. The testimony about the stadium made the front page.`;
      }
      spend(o, 'other', indexed(l, 3_000));
      adjustFans(l, -1);
      return 'The families settled. The section reopens next week with new railings.';
    },
  },
  {
    id: 'ow_boycott',
    weight: (l, o) => (o.prices.ticket > refTicket(l, o.market) * 1.25 && coachOf(l).fans < 55 ? 2 : 0),
    build: (l, o) => ({
      title: 'Fans Organize a Boycott',
      icon: 'megaphone',
      body: `A supporters’ group is calling on fans to skip the next home game over ticket prices. Your average ticket is $${o.prices.ticket}; the local papers say a fair price is closer to $${refTicket(l, o.market)}.`,
      choices: [
        { id: 'cut', label: `Cut prices to $${refTicket(l, o.market)}` },
        { id: 'promo', label: `Throw a free food night (${fmtMoney(indexed(l, 600))})` },
        { id: 'hold', label: 'Hold firm', hint: 'Fans down.' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c) => {
      if (c === 'cut') {
        o.prices.ticket = refTicket(l, o.market);
        adjustFans(l, 4);
        return 'The group declares victory. So do you, quietly.';
      }
      if (c === 'promo') {
        spend(o, 'other', indexed(l, 600));
        adjustFans(l, 2);
        return 'Free hot dogs soften the mood, a little.';
      }
      adjustFans(l, -3);
      return 'Some seats sit empty in protest. The group vows to keep going.';
    },
  },
  {
    id: 'ow_suite',
    weight: () => 0.5,
    build: (l, o) => {
      const star = teamPlayers(l, o.teamId).sort((a, b) => capHit(b.contract) - capHit(a.contract))[0];
      if (!star) return null;
      return {
        title: 'A Suite for the Family',
        icon: 'star',
        body: `${star.pos} ${star.first} ${star.last}’s agent calls: his client would love a luxury suite for his family this season, on the house. A leased suite goes for ${fmtMoney(indexed(l, O.stadium.suiteLease * o.market))}.`,
        choices: [
          { id: 'grant', label: 'Give him the suite', hint: 'Revenue lost, a happy star.' },
          { id: 'refuse', label: 'Offer tickets instead' },
        ],
        ctx: { pid: star.id },
      };
    },
    resolve: (l, o, ev, c) => {
      const p = l.players[Number(ev.ctx.pid)];
      if (!p) return 'He moved on before you could answer.';
      if (c === 'grant') {
        spend(o, 'other', indexed(l, O.stadium.suiteLease * o.market));
        applyMoraleChange(l, p, 8, 'Family suite from the owner');
        return `${p.last}’s mother sends a handwritten thank-you note.`;
      }
      applyMoraleChange(l, p, -5, 'Owner said no to a suite');
      return `${p.last} takes the tickets. His agent mentions it to a reporter.`;
    },
  },
  {
    id: 'ow_viral',
    weight: (l) => (coachOf(l).fans >= 55 ? 0.6 : 0.15),
    build: (l) => ({
      title: 'A Shirt Goes Viral',
      icon: 'sparkles',
      body: 'A fan-made slogan from last week’s game is everywhere online. Your merch team could have an official version in stores by the weekend if you pay for a rush order.',
      choices: [
        { id: 'rush', label: `Rush production (${fmtMoney(indexed(l, 1_500))})`, hint: 'Likely a big week, if the moment lasts.' },
        { id: 'ride', label: 'Let the licensed partners handle it' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c, rng) => {
      if (c === 'rush') {
        spend(o, 'goods', indexed(l, 1_500));
        if (rng.chance(0.7)) {
          earn(o, 'merch', indexed(l, 4_500));
          adjustFans(l, 1);
          return `Sold out in two days: ${fmtMoney(indexed(l, 4_500))} in sales.`;
        }
        earn(o, 'merch', indexed(l, 600));
        return 'By the time the shirts arrived, the internet had moved on.';
      }
      earn(o, 'merch', indexed(l, 1_000));
      return `A licensing check for ${fmtMoney(indexed(l, 1_000))} shows up.`;
    },
  },
  {
    id: 'ow_union',
    weight: (_l, o) => (o.suppliers.staffing === 'lean' ? 1.2 : 0.15),
    build: (l) => ({
      title: 'Stadium Workers Threaten a Walkout',
      icon: 'megaphone',
      body: 'Concession and custodial workers say they are understaffed and underpaid, and will walk out before the next home game unless something changes.',
      choices: [
        { id: 'hardball', label: 'Play hardball', hint: 'Maybe they fold. Maybe the next home game has no beer.' },
        { id: 'raise', label: `Hire more crew and raise pay (${fmtMoney(indexed(l, 1_000))})`, hint: 'Staffing moves to standard crews.' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c, rng) => {
      if (c === 'hardball') {
        if (rng.chance(0.55)) return 'They blinked. The walkout never happened.';
        spend(o, 'other', indexed(l, 1_800));
        adjustFans(l, -3);
        return 'They walked. Lines were an hour long and the beer ran out in the second quarter.';
      }
      spend(o, 'other', indexed(l, 1_000));
      if (o.suppliers.staffing === 'lean') o.suppliers.staffing = 'standard';
      adjustFans(l, 1);
      return 'The union ratifies the deal. The concourse runs smoothly again.';
    },
  },
  {
    id: 'ow_lender',
    weight: (_l, o) => (o.cash < 0 ? 1.5 : 0.1),
    build: (l) => ({
      title: 'A Bridge Loan',
      icon: 'receipt',
      body: `A private credit fund offers ${fmtMoney(indexed(l, 40_000))} today, no questions, to be repaid as ${fmtMoney(indexed(l, 48_000))} of debt.`,
      choices: [
        { id: 'take', label: 'Take the money' },
        { id: 'pass', label: 'Pass' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c) => {
      if (c === 'take') {
        o.cash += indexed(l, 40_000);
        o.debt += indexed(l, 48_000);
        return 'The wire lands within the hour. So does the first statement.';
      }
      return 'You’ll find the money somewhere else.';
    },
  },
  {
    id: 'ow_gala',
    weight: (l) => (coachOf(l).fans < 45 ? 0.8 : 0.3),
    build: (l) => ({
      title: 'Community Foundation Gala',
      icon: 'hand-heart',
      body: 'The team foundation wants you to headline its annual gala, with a matching gift from the club. The press will be there.',
      choices: [
        { id: 'host', label: `Headline it and write the check (${fmtMoney(indexed(l, 800))})`, hint: 'Fans up.' },
        { id: 'skip', label: 'Send a video message' },
      ],
      ctx: {},
    }),
    resolve: (l, o, _ev, c) => {
      if (c === 'host') {
        spend(o, 'other', indexed(l, 800));
        adjustFans(l, 3);
        return 'Your speech about "giving back" gets a standing ovation.';
      }
      return 'The video plays to polite applause.';
    },
  },
];

const byId = new Map(DEFS.map((d) => [d.id, d]));

function push(l: League, o: OwnerState, id: string, rng: Rng) {
  if (l.events.some((e) => e.defId === id)) return;
  const def = byId.get(id);
  const draft = def?.build(l, o, rng.fork(id));
  if (draft) l.events.push({ uid: l.nextEventId++, defId: id, ...draft });
}

/** End of a regular-season or playoff week: incidents from the gate, then maybe a random event. */
export function generateOwnerEvents(l: League): void {
  const o = ownerOf(l);
  if (!o) return;
  const rng = new Rng(l.seed).fork('owner-ev', l.season, l.week);
  for (const id of o.pending) push(l, o, id, rng);
  o.pending = [];
  if (l.phase !== 'regular' || o.forced) return;
  if (rng.chance(O.eventChance)) {
    const recent = o.recent;
    const pool = DEFS.filter((d) => !recent.includes(d.id) && !l.events.some((e) => e.defId === d.id));
    const w = pool.map((d) => d.weight(l, o));
    if (!w.some((x) => x > 0)) return;
    const id = rng.weighted(pool, w).id;
    o.recent = [id, ...recent].slice(0, O.eventMemory);
    push(l, o, id, rng);
  }
}

export function resolveOwnerEvent(l: League, ev: GameEvent, choice: string): string {
  const def = byId.get(ev.defId);
  const o = l.owner;
  if (!def || !o) return '';
  const out = def.resolve(l, o, ev, choice, new Rng(`${l.seed}|owres|${ev.uid}|${choice}`));
  ownerLog(l, `${ev.title}: ${out}`, ev.icon);
  addNews(l, `${ev.title}: ${out}`, 'event', ev.icon);
  return out;
}
