// BitLife-style random life events for the franchise. Many are driven by hidden traits, and
// resolving them often reveals those traits — events are an information source, not just flavor.
import { clamp, Rng } from '../core/rng';
import { perceivedOverall } from '../perception';
import { keyAttrs, posOverall } from '../ratings';
import type { GameEvent, League, Player, Staffer } from '../types';
import { askingAav } from '../offseason/market';
import { assetValue, evaluateTrade, executeTrade, teamAssets, tradeWindowOpen, type Asset } from '../trade/trade';
import { fixDepth } from '../ai/depth';
import { consensusBoard } from '../offseason/draft';
import { computeStandings } from '../season/standings';
import { rememberMorale } from '../morale';
import { resolveCareerEvent } from '../career/events';
import { allowsEvent, coachOf } from '../modes/mode';
import { roleGroup } from '../staff/model';
import { applyFire, reputation, staffName, staffOf } from '../staff/staff';
import { resolveOwnerEvent } from '../owner/events';
import { addNews } from '../news';
import { fmtM } from '../format';
import { sportOf } from '../sport';
import { CONFIG } from '../config/balance';
import { onBlock, releasePlayer, retirePlayer, setBlock, teamPlayers } from '../roster';
import { applyExtension, capHit, capSpace } from '../cap';
import { intelFor } from '../intel';
import { asPickId, asPlayerId, asTeamId } from '../ids';

type Draft = Omit<GameEvent, 'uid' | 'defId'>;

interface EventDef {
  id: string;
  when: 'season' | 'offseason' | 'any';
  weight: (l: League) => number;
  build: (l: League, rng: Rng) => Draft | null;
  resolve: (l: League, ev: GameEvent, choice: string, rng: Rng) => string;
}

const nm = (p: Player) => `${p.pos} ${p.first} ${p.last}`;
const P = (l: League, ev: GameEvent, key = 'pid') => l.players[Number(ev.ctx[key])];

export function adjust(l: League, d: { trust?: number; fans?: number; chem?: number }) {
  const c = coachOf(l);
  if (d.trust) c.trust = clamp(c.trust + d.trust, 0, 100);
  if (d.fans) c.fans = clamp(c.fans + d.fans, 0, 100);
  if (d.chem) c.chemistry = clamp(c.chemistry + d.chem, 0, 100);
}

function roster(l: League): Player[] {
  return teamPlayers(l, l.userTeamId);
}

function weightedPlayer(rng: Rng, players: Player[], w: (p: Player) => number): Player | null {
  if (!players.length) return null;
  return rng.weighted(players, players.map(w));
}

const stars = (l: League) => roster(l).filter((p) => perceivedOverall(l, l.userTeamId, p).mean >= 78);

const DEFS: EventDef[] = [
  {
    id: 'arrest',
    when: 'any',
    weight: () => 1.1,
    build: (l, rng) => {
      const p = weightedPlayer(rng, roster(l), (x) => Math.pow((100 - x.traits.character) / 50, 3));
      if (!p) return null;
      return {
        title: 'Late-Night Trouble',
        icon: 'siren',
        body: `${nm(p)} was arrested after an altercation outside a nightclub. The video is everywhere. Reporters are camped outside the facility.`,
        choices: [
          { id: 'suspend', label: 'Suspend him 2 games', hint: 'Owner and fans approve' },
          { id: 'stand', label: 'Stand by your player', hint: 'Locker room appreciates it; fans don’t' },
          { id: 'cut', label: 'Release him', hint: 'Dead money hits the cap' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return 'The situation resolved itself.';
      intelFor(l, p.id).revealed.character = true;
      if (c === 'suspend') {
        p.suspension += 2;
        p.morale = clamp(p.morale - 15, 0, 100);
        adjust(l, { trust: 3, fans: 3, chem: -1 });
        return `${p.last} is suspended two games. The owner calls it "the right message."`;
      }
      if (c === 'stand') {
        adjust(l, { trust: -5, fans: -6, chem: 3 });
        p.morale = clamp(p.morale + 10, 0, 100);
        if (rng.chance(0.35)) {
          p.suspension += 1;
          return `You backed ${p.last}, but the league office suspended him a game anyway. Fans are furious.`;
        }
        return `You backed ${p.last}. The locker room rallies around him; talk radio does not.`;
      }
      const dead = releasePlayer(l, p);
      adjust(l, { trust: 4, fans: 4, chem: -2 });
      return `${p.last} is released. ${dead ? `${fmtM(dead)} in dead money hits this year's cap.` : ''}`;
    },
  },
  {
    id: 'workhorse',
    when: 'any',
    weight: () => 1,
    build: (l, rng) => {
      const p = weightedPlayer(
        rng,
        roster(l).filter((x) => x.age <= 27),
        (x) => Math.pow(x.traits.workEthic / 50, 3),
      );
      if (!p) return null;
      return {
        title: 'First In, Last Out',
        icon: 'dumbbell',
        body: `Your strength staff says ${nm(p)} has been in the building at 5 a.m. every day this week, then stays late watching film.`,
        choices: [
          { id: 'praise', label: 'Praise him in front of the team' },
          { id: 'reps', label: 'Give him extra practice reps' },
          { id: 'note', label: 'Make a note of it' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (!p) return 'Noted.';
      intelFor(l, p.id).revealed.workEthic = true;
      if (c === 'praise') {
        p.morale = clamp(p.morale + 10, 0, 100);
        adjust(l, { chem: 3 });
        return `The room notices. ${p.last} beams.`;
      }
      if (c === 'reps') {
        const gain = (p.traits.workEthic - 40) / 25;
        for (const a of keyAttrs(sportOf(l), p.pos)) p.ratings[a] = clamp(p.ratings[a] + gain, CONFIG.dev.ratingMin, CONFIG.dev.ratingMax);
        return gain > 0.8 ? `${p.last} soaks it up — coaches see real growth.` : `The extra reps don't seem to move the needle much.`;
      }
      return 'Filed away.';
    },
  },
  {
    id: 'contract_demand',
    when: 'any',
    weight: (l) => (stars(l).some((p) => (p.contract?.yearsLeft ?? 9) <= 1 && !p.contract?.rookie) ? 1.2 : 0),
    build: (l, rng) => {
      const pool = stars(l).filter((p) => (p.contract?.yearsLeft ?? 9) <= 1 && !p.contract?.rookie);
      if (!pool.length) return null;
      const p = rng.pick(pool);
      const ask = Math.round(askingAav(l, p) * 1.05);
      return {
        title: 'Pay Me Now',
        icon: 'dollar',
        body: `${nm(p)}'s agent calls: his client wants an extension now — ${fmtM(ask)} per year for 4 years — or he'll "reevaluate his future."`,
        choices: [
          { id: 'extend', label: `Extend him (${fmtM(ask)}/yr × 4)`, hint: capSpace(l, l.teams[l.userTeamId]!) >= ask ? '' : 'Not enough cap space!' },
          { id: 'later', label: 'Promise to talk after the season' },
          { id: 'refuse', label: 'Refuse' },
        ],
        ctx: { pid: p.id, ask },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p || p.teamId !== l.userTeamId) return 'He is no longer on the roster.';
      const ask = Number(ev.ctx.ask);
      if (c === 'extend') {
        const extra = ask - capHit(p.contract);
        if (capSpace(l, l.teams[l.userTeamId]!) < Math.max(0, extra)) {
          p.morale = clamp(p.morale - 10, 0, 100);
          return `You don't have the cap room. ${p.last}'s camp is not pleased.`;
        }
        applyExtension(l, p, ask, 4);
        p.morale = clamp(p.morale + 20, 0, 100);
        adjust(l, { fans: 3, chem: 2 });
        return `Done deal: ${p.last} signs a 4-year, ${fmtM(ask * 4)} extension.`;
      }
      if (c === 'later') {
        if (rng.chance(p.traits.character / 100)) {
          p.morale = clamp(p.morale - 3, 0, 100);
          return `${p.last} accepts. "We're good," he says. You believe him.`;
        }
        p.morale = clamp(p.morale - 12, 0, 100);
        adjust(l, { chem: -2 });
        return `${p.last} goes quiet in the building. This isn't over.`;
      }
      p.morale = clamp(p.morale - 22, 0, 100);
      adjust(l, { chem: -4 });
      if (rng.chance(0.35)) {
        setBlock(l, p, 'Requested a trade');
        return `${p.last} formally requests a trade. He's been placed on the trade block.`;
      }
      return `${p.last} is unhappy but reports to work.`;
    },
  },
  {
    id: 'locker_fight',
    when: 'season',
    weight: (l) => (coachOf(l).chemistry < 60 ? 1.2 : 0.6),
    build: (l, rng) => {
      const r = roster(l);
      const a = weightedPlayer(
        rng,
        r.filter((p) => p.age >= 28),
        (p) => (100 - p.traits.character) / 20 + 1,
      );
      const b = weightedPlayer(
        rng,
        r.filter((p) => p.age <= 24),
        (p) => (100 - p.traits.character) / 20 + 1,
      );
      if (!a || !b) return null;
      return {
        title: 'Locker Room Scuffle',
        icon: 'swords',
        body: `Veteran ${nm(a)} and rookie ${nm(b)} got into it after practice. Punches were thrown. Half the team saw it.`,
        choices: [
          { id: 'both', label: 'Fine them both' },
          { id: 'vet', label: 'Side with the veteran' },
          { id: 'ignore', label: 'Let them work it out' },
        ],
        ctx: { a: a.id, b: b.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const a = P(l, ev, 'a');
      const b = P(l, ev, 'b');
      if (!a || !b) return 'It blew over.';
      if (c === 'both') {
        a.morale -= 8;
        b.morale -= 8;
        adjust(l, { chem: 2, trust: 1 });
        return 'Fines issued. Order restored.';
      }
      if (c === 'vet') {
        a.morale += 8;
        b.morale -= 15;
        adjust(l, { chem: -1 });
        return `${a.last} appreciates the backing. ${b.last} sulks.`;
      }
      if (rng.chance(0.5)) {
        adjust(l, { chem: 5 });
        return `They hashed it out over dinner. Now they're inseparable.`;
      }
      adjust(l, { chem: -7 });
      return 'It festered. Cliques are forming in the locker room.';
    },
  },
  {
    id: 'owner_meddle',
    when: 'season',
    weight: () => 0.7,
    build: (l, rng) => {
      const young = roster(l).filter((p) => p.age <= 24 && p.draft && p.draft.round <= 2);
      if (!young.length) return null;
      const p = rng.pick(young);
      return {
        title: 'The Owner Has Thoughts',
        icon: 'briefcase',
        body: `The owner calls you upstairs. "The fans want to see ${p.first} ${p.last} play. Start him at ${p.pos} this week. Tickets, coach. Tickets."`,
        choices: [
          { id: 'comply', label: 'Move him to the top of the depth chart' },
          { id: 'refuse', label: "Respectfully decline — it's your depth chart" },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (!p || p.teamId !== l.userTeamId) return 'Moot point now.';
      const team = l.teams[l.userTeamId]!;
      if (c === 'comply') {
        team.depth[p.pos] = [p.id, ...team.depth[p.pos].filter((x) => x !== p.id)];
        adjust(l, { trust: 7, fans: 2, chem: -3 });
        return `${p.last} is your new starter. The veteran he replaced is not thrilled.`;
      }
      adjust(l, { trust: -8, chem: 3 });
      return 'The owner hangs up without saying goodbye.';
    },
  },
  {
    id: 'media_qb',
    when: 'season',
    weight: () => 0.9,
    build: (l) => {
      const qbId = l.teams[l.userTeamId]!.depth.QB[0];
      const p = qbId !== undefined ? l.players[qbId] : undefined;
      if (!p) return null;
      return {
        title: 'Press Conference Ambush',
        icon: 'mic',
        body: `A columnist asks whether ${p.first} ${p.last} is "really the guy." Cameras are rolling.`,
        choices: [
          { id: 'defend', label: '"He\'s our quarterback. Period."' },
          { id: 'challenge', label: '"He knows he has to play better."' },
          { id: 'none', label: '"Next question."' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return '';
      if (c === 'defend') {
        p.morale = clamp(p.morale + 12, 0, 100);
        adjust(l, { chem: 2, fans: -1 });
        return `${p.last} texts you a thumbs-up.`;
      }
      if (c === 'challenge') {
        p.morale = clamp(p.morale - 10, 0, 100);
        intelFor(l, p.id).revealed.coachability = true;
        if (rng.chance(p.traits.coachability / 100)) {
          l.weekBoosts[l.userTeamId] = (l.weekBoosts[l.userTeamId] ?? 0) + 1.2;
          return `${p.last} responds with the best practice week of his career. The team feels it.`;
        }
        adjust(l, { chem: -3 });
        return `${p.last} takes it personally. The QB room is tense.`;
      }
      return 'The clip goes mildly viral. You look like a grump.';
    },
  },
  {
    id: 'injury_scare',
    when: 'season',
    weight: () => 1,
    build: (l, rng) => {
      const s = stars(l).filter((p) => !p.injury);
      if (!s.length) return null;
      const p = rng.pick(s);
      return {
        title: 'Tweaked Hamstring',
        icon: 'stethoscope',
        body: `${nm(p)} felt something in his hamstring at practice. The trainers say it's minor — probably.`,
        choices: [
          { id: 'rest', label: 'Rest him this week' },
          { id: 'play', label: 'He plays. We need him.' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return '';
      if (c === 'rest') {
        p.injury = { weeks: 1, desc: 'hamstring (precaution)' };
        return `${p.last} sits this week as a precaution.`;
      }
      intelFor(l, p.id).revealed.injuryProne = true;
      if (rng.chance(0.15 + p.traits.injuryProne / 250)) {
        const w = rng.int(3, 6);
        p.injury = { weeks: w, desc: 'hamstring strain' };
        adjust(l, { fans: -3 });
        return `He tried. It popped on the first series of practice. ${p.last} is out ${w} weeks.`;
      }
      adjust(l, { chem: 1 });
      return `${p.last} is fine. Crisis averted.`;
    },
  },
  {
    id: 'film_tendency',
    when: 'season',
    weight: () => 0.9,
    build: (l) => {
      const g = l.games.find((x) => x.week === l.week && !x.played && (x.home === l.userTeamId || x.away === l.userTeamId));
      if (!g) return null;
      const opp = l.teams[g.home === l.userTeamId ? g.away : g.home]!;
      return {
        title: 'Film Room Breakthrough',
        icon: 'film',
        body: `Your coordinators think they've cracked a tell in the ${opp.name}' pre-snap alignment. Installing a counter means late nights.`,
        choices: [
          { id: 'install', label: 'Install the counter package' },
          { id: 'simple', label: 'Keep it simple this week' },
        ],
        ctx: {},
      };
    },
    resolve: (l, _ev, c, rng) => {
      if (c === 'install') {
        const b = rng.chance(0.7) ? 1.5 : -0.5;
        l.weekBoosts[l.userTeamId] = (l.weekBoosts[l.userTeamId] ?? 0) + b;
        return b > 0 ? 'The players pick it up quickly. You like your edge this week.' : 'The install is messy. Some guys look confused in walkthroughs.';
      }
      adjust(l, { chem: 2 });
      return 'Players appreciate a lighter week.';
    },
  },
  {
    id: 'charity',
    when: 'any',
    weight: () => 0.7,
    build: (l, rng) => {
      const p = weightedPlayer(rng, roster(l), (x) => Math.pow(x.traits.character / 50, 3));
      if (!p) return null;
      return {
        title: 'Community Hero',
        icon: 'handshake',
        body: `${nm(p)} is hosting a free youth camp this weekend and asked if you'd come.`,
        choices: [
          { id: 'attend', label: 'Show up and coach a drill' },
          { id: 'note', label: 'Send a signed ball' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (p) intelFor(l, p.id).revealed.character = true;
      if (c === 'attend') {
        adjust(l, { fans: 4, chem: 2 });
        if (p) p.morale = clamp(p.morale + 8, 0, 100);
        return 'Local news runs the story. Kids go home wearing your team colors.';
      }
      adjust(l, { fans: 1 });
      return 'A nice gesture.';
    },
  },
  {
    id: 'diva',
    when: 'season',
    weight: () => 0.8,
    build: (l, rng) => {
      const p = weightedPlayer(
        rng,
        roster(l).filter((x) => x.pos === 'WR' || x.pos === 'TE'),
        (x) => (100 - x.traits.character) / 25 + 0.5,
      );
      if (!p) return null;
      return {
        title: 'Social Media Meltdown',
        icon: 'smartphone',
        body: `${nm(p)} posted "can't make plays if they don't throw me the ball" after the last game. 40,000 likes.`,
        choices: [
          { id: 'promise', label: 'Promise him more targets' },
          { id: 'bench', label: 'Bench him for a quarter' },
          { id: 'ignore', label: 'Ignore it' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (!p) return '';
      if (c === 'promise') {
        p.morale = clamp(p.morale + 12, 0, 100);
        adjust(l, { chem: -3 });
        return `${p.last} is happy. Your QB is less happy about being told where to throw.`;
      }
      if (c === 'bench') {
        p.morale = clamp(p.morale - 15, 0, 100);
        adjust(l, { chem: 3, trust: 1 });
        return `Message sent. ${p.last} deletes the post.`;
      }
      adjust(l, { chem: -3 });
      return 'The story runs for three more news cycles.';
    },
  },
  {
    id: 'family',
    when: 'season',
    weight: () => 0.5,
    build: (l, rng) => {
      const p = rng.pick(roster(l));
      if (!p) return null;
      return {
        title: 'Family Emergency',
        icon: 'home',
        body: `${nm(p)}'s father was rushed to the hospital back home. He wants to be there but says he'll play if you need him.`,
        choices: [
          { id: 'leave', label: 'Go be with your family' },
          { id: 'his', label: 'Leave it up to him' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return '';
      if (c === 'leave') {
        p.suspension += 1;
        p.morale = clamp(p.morale + 15, 0, 100);
        adjust(l, { chem: 6 });
        return `${p.last} misses a game. The team plays with his number on their wrists.`;
      }
      if (rng.chance(0.6)) {
        adjust(l, { chem: 1 });
        return `${p.last} stays, but his mind is elsewhere.`;
      }
      p.suspension += 1;
      return `${p.last} decides to go home. He'll miss this week.`;
    },
  },
  {
    id: 'mentor',
    when: 'any',
    weight: () => 0.8,
    build: (l, rng) => {
      const r = roster(l);
      const vet = weightedPlayer(
        rng,
        r.filter((p) => p.age >= 29),
        (p) => p.traits.character,
      );
      const kid = vet ? r.find((p) => p.pos === vet.pos && p.age <= 23) : undefined;
      if (!vet || !kid) return null;
      return {
        title: 'Passing the Torch',
        icon: 'graduation',
        body: `${nm(vet)} wants to take rookie ${kid.first} ${kid.last} under his wing — extra film sessions, his personal trainer, the works.`,
        choices: [
          { id: 'yes', label: 'Love it. Make it happen.' },
          { id: 'no', label: 'Keep the focus on this season' },
        ],
        ctx: { vet: vet.id, kid: kid.id },
      };
    },
    resolve: (l, ev, c) => {
      const vet = P(l, ev, 'vet');
      const kid = P(l, ev, 'kid');
      if (!vet || !kid) return '';
      if (c === 'yes') {
        kid.potential = clamp(kid.potential + 1.5 + vet.traits.character / 60, 0, 99);
        vet.morale += 6;
        adjust(l, { chem: 3 });
        return `${kid.last} is glued to ${vet.last}'s hip. The staff swears he's learning faster.`;
      }
      return 'Understood.';
    },
  },
  {
    id: 'trade_offer',
    when: 'any',
    weight: (l) => (tradeWindowOpen(l) ? 1.3 : 0),
    build: (l, rng) => buildTradeOffer(l, rng),
    resolve: (l, ev, c) => {
      if (c !== 'accept') return 'You pass. They say to call if anything changes.';
      const ai = asTeamId(Number(ev.ctx.team));
      const want: Asset = { kind: 'player', id: asPlayerId(Number(ev.ctx.want)) };
      const give: Asset = ev.ctx.giveKind === 'pick' ? { kind: 'pick', id: asPickId(Number(ev.ctx.give)) } : { kind: 'player', id: asPlayerId(Number(ev.ctx.give)) };
      const e = evaluateTrade(l, ai, l.userTeamId, [want], [give]);
      if (!e.accept) return `The deal fell through: ${e.reason}`;
      executeTrade(l, l.userTeamId, ai, [want], [give]);
      return 'Trade completed.';
    },
  },
  {
    id: 'losing_streak',
    when: 'season',
    weight: (l) => (streak(l) <= -3 ? 3 : 0),
    build: () => ({
      title: 'Rock Bottom',
      icon: 'trending-down',
      body: `Three straight losses. The talk shows are calling for your job and the locker room is quiet.`,
      choices: [
        { id: 'meeting', label: 'Call a players-only meeting' },
        { id: 'practice', label: 'Full-pads practice all week' },
        { id: 'scapegoat', label: 'Fire an assistant coach' },
      ],
      ctx: {},
    }),
    resolve: (l, _ev, c, rng) => {
      if (c === 'meeting') {
        if (rng.chance(coachOf(l).chemistry / 100)) {
          adjust(l, { chem: 8 });
          return 'Leaders step up. Something clicked in there.';
        }
        adjust(l, { chem: -4 });
        return 'The meeting devolves into finger pointing.';
      }
      if (c === 'practice') {
        l.weekBoosts[l.userTeamId] = (l.weekBoosts[l.userTeamId] ?? 0) + 1;
        adjust(l, { chem: -4 });
        return 'The team is sharper — and sore, and grumpy.';
      }
      adjust(l, { trust: 5, chem: -4, fans: 2 });
      // The least-regarded position coach takes the fall; his chair stays empty until you hire (Staff page).
      const st = sportOf(l).staff;
      const goat = st.roles
        .filter((r) => roleGroup(st, r) === 'assistant')
        .map((r) => staffOf(l, l.userTeamId, r))
        .filter((s): s is Staffer => s !== null)
        .sort((a, b) => reputation(l, a) - reputation(l, b) || a.id - b.id)[0];
      if (goat) {
        applyFire(l, l.userTeamId, goat.role, { quiet: true });
        return `You let ${st.label[goat.role].toLowerCase()} ${staffName(goat)} go. The owner likes the accountability; the staff is spooked. The chair is open on the Staff page.`;
      }
      return 'The owner likes the accountability. The staff is spooked.';
    },
  },
  {
    id: 'hot_streak',
    when: 'season',
    weight: (l) => (streak(l) >= 3 ? 2.5 : 0),
    build: () => ({
      title: 'The City Is Buzzing',
      icon: 'flame',
      body: `Three straight wins. Sold-out crowds, jersey sales spiking, and a reporter asks if this team can win it all.`,
      choices: [
        { id: 'humble', label: '"One game at a time."' },
        { id: 'guarantee', label: '"We\'re winning the whole thing."' },
      ],
      ctx: {},
    }),
    resolve: (l, _ev, c) => {
      if (c === 'humble') {
        adjust(l, { chem: 2, trust: 1 });
        return 'Boring, but effective.';
      }
      adjust(l, { fans: 8, chem: 3, trust: -2 });
      return 'The quote is on the front page. The owner winces. The fans go nuts.';
    },
  },
  {
    id: 'hazing',
    when: 'offseason',
    weight: () => 0.6,
    build: () => ({
      title: 'Rookie Dinner Bill',
      icon: 'receipt',
      body: `The veterans stuck the rookies with a $68,000 dinner bill. One rookie's agent is complaining to the media.`,
      choices: [
        { id: 'crack', label: 'Ban rookie hazing' },
        { id: 'laugh', label: "Laugh it off — it's tradition" },
      ],
      ctx: {},
    }),
    resolve: (l, _ev, c) => {
      if (c === 'crack') {
        adjust(l, { chem: -3, trust: 2, fans: 1 });
        return 'The vets grumble. The rookies are relieved.';
      }
      adjust(l, { chem: 3, fans: -2 });
      return 'The team bonds. The story gets a few eye rolls online.';
    },
  },
  {
    id: 'scout_tip',
    when: 'any',
    weight: (l) => (Object.values(l.players).some((p) => p.status === 'prospect') ? 1 : 0),
    build: (l, rng) => {
      const board = consensusBoard(l);
      if (board.length < 120) return null;
      // Real sleepers are more likely, but scouts can be wrong.
      const pool = board.slice(60, 220);
      const p = rng.chance(0.6) ? pool.reduce((a, b) => (b.potential > a.potential ? b : a), pool[0]!) : rng.pick(pool);
      const rank = board.indexOf(p) + 1;
      return {
        title: 'A Scout’s Hunch',
        icon: 'search',
        body: `One of your area scouts is pounding the table for ${nm(p)} out of ${p.college} (consensus #${rank}). "Nobody's talking about this kid. They will be."`,
        choices: [
          { id: 'cross', label: 'Send a cross-checker (3 scouting pts)' },
          { id: 'ignore', label: 'Scouts always have a guy' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (!p || c !== 'cross') return 'Noted.';
      if (l.scoutPoints < 3) return 'Not enough scouting points.';
      l.scoutPoints -= 3;
      intelFor(l, p.id).points += 5;
      intelFor(l, p.id).tag ??= 'Sleeper?';
      return `Report filed on ${p.last}. Check his player card for the tighter evaluation.`;
    },
  },
  {
    id: 'retire_ponder',
    when: 'offseason',
    weight: (l) => (roster(l).some((p) => p.age >= 32 && posOverall(sportOf(l), p.ratings, p.pos) >= 72) ? 1.2 : 0),
    build: (l, rng) => {
      const pool = roster(l).filter((p) => p.age >= 32 && posOverall(sportOf(l), p.ratings, p.pos) >= 72);
      if (!pool.length) return null;
      const p = rng.pick(pool);
      return {
        title: 'One More Year?',
        icon: 'hourglass',
        body: `${nm(p)} (age ${p.age}) is thinking about retirement. His body is sore and his kids are growing up.`,
        choices: [
          { id: 'convince', label: 'Fly out and convince him to return' },
          { id: 'respect', label: 'Respect his decision' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return '';
      if (c === 'convince') {
        if (rng.chance(0.65)) {
          p.morale = clamp(p.morale + 10, 0, 100);
          return `${p.last} is back for one more run.`;
        }
        retirePlayer(l, p);
        return `${p.last} thanks you, but he's done. He retires.`;
      }
      retirePlayer(l, p);
      adjust(l, { chem: 2 });
      return `${p.last} retires. The team holds a send-off.`;
    },
  },
  {
    id: 'ultimatum',
    when: 'season',
    weight: (l) => (coachOf(l).trust < 30 && l.week >= 6 ? 2.5 : 0),
    build: () => ({
      title: 'Summoned Upstairs',
      icon: 'alert',
      body: `The owner is losing patience. "I need to hear you say it: will we make the playoffs?"`,
      choices: [
        { id: 'promise', label: '"We will make the playoffs."' },
        { id: 'honest', label: '"We\'re building something. Trust the process."' },
      ],
      ctx: {},
    }),
    resolve: (l, _ev, c) => {
      if (c === 'promise') {
        adjust(l, { trust: 10 });
        coachOf(l).goal = { text: 'Make the playoffs (you promised!)', wins: 0, kind: 'playoffs' };
        return 'The owner nods slowly. You had better deliver.';
      }
      adjust(l, { trust: -4, chem: 3 });
      return 'The owner is unconvinced. The players respect the honesty.';
    },
  },
  {
    id: 'gambling',
    when: 'any',
    weight: () => 0.35,
    build: (l, rng) => {
      const p = weightedPlayer(rng, roster(l), (x) => Math.pow((100 - x.traits.character) / 40, 4));
      if (!p || p.traits.character > 45) return null;
      return {
        title: 'League Investigation',
        icon: 'dice',
        body: `The league office is investigating ${nm(p)} over alleged betting activity. Investigators want interviews.`,
        choices: [
          { id: 'cooperate', label: 'Cooperate fully' },
          { id: 'lawyer', label: 'Lawyer up and fight it' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c, rng) => {
      const p = P(l, ev);
      if (!p) return '';
      intelFor(l, p.id).revealed.character = true;
      if (c === 'cooperate') {
        if (rng.chance(0.5)) {
          adjust(l, { trust: 2 });
          return `${p.last} is cleared. The owner appreciates the transparency.`;
        }
        p.suspension += 4;
        adjust(l, { fans: -3 });
        return `${p.last} is suspended 4 games.`;
      }
      adjust(l, { fans: -5 });
      if (rng.chance(0.3)) {
        p.suspension += 6;
        return `The fight fails. ${p.last} gets 6 games.`;
      }
      return 'The investigation stalls. The cloud lingers.';
    },
  },
  {
    id: 'breakout',
    when: 'any',
    weight: () => 0.9,
    build: (l) => {
      // Genuinely under-perceived young players are the ones who "flash" in practice.
      const young = roster(l).filter((p) => p.age <= 25);
      let best: Player | null = null;
      let gap = 2;
      for (const p of young) {
        const g = posOverall(sportOf(l), p.ratings, p.pos) - perceivedOverall(l, l.userTeamId, p).mean;
        if (g > gap) {
          gap = g;
          best = p;
        }
      }
      if (!best) return null;
      return {
        title: 'Practice Squad Standout',
        icon: 'star',
        body: `${nm(best)} has been making plays all week in practice. A couple of coaches think he's better than his spot on the depth chart.`,
        choices: [
          { id: 'look', label: 'Take a closer look (+info)' },
          { id: 'promote', label: 'Bump him up the depth chart' },
        ],
        ctx: { pid: best.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = P(l, ev);
      if (!p) return '';
      intelFor(l, p.id).points += 4;
      if (c === 'promote' && p.teamId === l.userTeamId) {
        const team = l.teams[l.userTeamId]!;
        const arr = team.depth[p.pos].filter((x) => x !== p.id);
        arr.splice(Math.max(0, Math.min(arr.length, 1)), 0, p.id);
        team.depth[p.pos] = arr;
        p.morale = clamp(p.morale + 10, 0, 100);
        return `${p.last} moves up. Your evaluation of him sharpens.`;
      }
      return `Your staff re-grades ${p.last}. Check his card.`;
    },
  },
];

function streak(l: League): number {
  const st = computeStandings(l)[l.userTeamId];
  if (!st || !st.streak) return 0;
  const n = Number(st.streak.slice(1));
  return st.streak[0] === 'W' ? n : st.streak[0] === 'L' ? -n : 0;
}

function buildTradeOffer(l: League, rng: Rng): Draft | null {
  const all = roster(l).filter((p) => !p.contract?.rookie || p.age > 23);
  // Players you've put on the block draw calls first.
  const block = all.filter((p) => onBlock(l, p));
  const mine = block.length && rng.chance(0.75) ? block : all;
  const teams = l.teams.filter((t) => t.id !== l.userTeamId);
  for (let attempt = 0; attempt < 8; attempt++) {
    const ai = rng.pick(teams);
    // AI targets a user player it values and that would start for it.
    const targets = mine
      .map((p) => ({ p, v: assetValue(l, ai.id, { kind: 'player', id: p.id }, true) }))
      .filter((x) => x.v > (onBlock(l, x.p) ? 15 : 60))
      .sort((a, b) => b.v - a.v)
      .slice(0, 6);
    if (!targets.length) continue;
    const t = rng.pick(targets);
    if (l.teams[l.userTeamId]!.depth.QB[0] === t.p.id) continue;
    // Best AI asset it'd give that still leaves it ahead under its own valuation.
    const budget = t.v / (1 + 0.12);
    const aiAssets = teamAssets(l, ai.id)
      .map((a) => ({ a, v: assetValue(l, ai.id, a, false) }))
      .filter((x) => x.v <= budget && x.v >= budget * 0.45)
      .sort((a, b) => b.v - a.v);
    const give = aiAssets[0];
    if (!give) continue;
    const e = evaluateTrade(l, ai.id, l.userTeamId, [{ kind: 'player', id: t.p.id }], [give.a]);
    if (!e.accept) continue;
    const giveTxt =
      give.a.kind === 'pick'
        ? (() => {
            const pk = l.picks.find((x) => x.id === give.a.id)!;
            const orig = l.teams[pk.originalTeam]!;
            return `their ${pk.season} round ${pk.round} pick${pk.originalTeam !== ai.id ? ` (via ${orig.abbrev})` : ''}`;
          })()
        : (() => {
            const gp = l.players[give.a.id]!;
            return nm(gp);
          })();
    return {
      title: 'Incoming Trade Offer',
      icon: 'phone',
      body: `The ${ai.city} ${ai.name} GM calls about ${nm(t.p)}. They're offering ${giveTxt}.`,
      choices: [
        { id: 'accept', label: 'Accept the trade' },
        { id: 'decline', label: 'Decline' },
      ],
      ctx: { team: ai.id, want: t.p.id, give: give.a.id, giveKind: give.a.kind },
    };
  }
  return null;
}

export function generateEvents(l: League, when: 'season' | 'offseason', count: number, rngSeed: string): void {
  const rng = new Rng(`${l.seed}|events|${rngSeed}`);
  const recent = new Set(l.events.map((e) => e.defId));
  for (let i = 0; i < count; i++) {
    const pool = DEFS.filter((d) => (d.when === 'any' || d.when === when) && !recent.has(d.id) && allowsEvent(l, d.id));
    const w = pool.map((d) => d.weight(l));
    if (w.every((x) => x <= 0)) return;
    const def = rng.weighted(pool, w);
    const draft = def.build(l, rng.fork(def.id, i));
    if (!draft) continue;
    recent.add(def.id);
    l.events.push({ uid: l.nextEventId++, defId: def.id, ...draft });
  }
}

export function resolveEvent(l: League, uid: number, choice: string): string {
  const idx = l.events.findIndex((e) => e.uid === uid);
  if (idx < 0) return '';
  const ev = l.events[idx]!;
  l.events.splice(idx, 1);
  if (ev.defId.startsWith('pc_')) return resolveCareerEvent(l, ev, choice); // player career (§13.2)
  if (ev.defId.startsWith('ow_')) return resolveOwnerEvent(l, ev, choice); // owner mode (§14)
  const def = DEFS.find((d) => d.id === ev.defId);
  if (!def) return '';
  const before = new Map(roster(l).map((p) => [p.id, p.morale]));
  const out = def.resolve(l, ev, choice, new Rng(`${l.seed}|evres|${uid}|${choice}`));
  const picked = ev.choices.find((c) => c.id === choice)?.label;
  for (const [id, m] of before) {
    const p = l.players[id];
    if (p) rememberMorale(l, p, p.morale - m, picked ? `${ev.title} (${picked.toLowerCase()})` : ev.title);
  }
  fixDepth(l, l.teams[l.userTeamId]!);
  addNews(l, `${ev.title}: ${out}`, 'event', ev.icon);
  return out;
}

/** When simming many weeks at once, unresolved events take the last (most passive) choice. */
export function autoResolveEvents(l: League) {
  while (l.events.length) {
    const ev = l.events[0]!;
    resolveEvent(l, ev.uid, ev.choices[ev.choices.length - 1]!.id);
  }
}
