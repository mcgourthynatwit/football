// Football's event pack (PLAN §16.3): events that only make sense in football, merged with core's common pack
// (engine/events/events.ts) when events are drawn.
import { clamp } from '../../engine/core/rng';
import { adjust, eventPlayer, playerLabel, userRoster, weightedPlayer, type EventDef } from '../../engine/events/events';
import { intelFor } from '../../engine/intel';

export const FOOTBALL_EVENTS: EventDef[] = [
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
      const p = eventPlayer(l, ev);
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
    id: 'diva',
    when: 'season',
    weight: () => 0.8,
    build: (l, rng) => {
      const p = weightedPlayer(
        rng,
        userRoster(l).filter((x) => x.pos === 'WR' || x.pos === 'TE'),
        (x) => (100 - x.traits.character) / 25 + 0.5,
      );
      if (!p) return null;
      return {
        title: 'Social Media Meltdown',
        icon: 'smartphone',
        body: `${playerLabel(p)} posted "can't make plays if they don't throw me the ball" after the last game. 40,000 likes.`,
        choices: [
          { id: 'promise', label: 'Promise him more targets' },
          { id: 'bench', label: 'Bench him for a quarter' },
          { id: 'ignore', label: 'Ignore it' },
        ],
        ctx: { pid: p.id },
      };
    },
    resolve: (l, ev, c) => {
      const p = eventPlayer(l, ev);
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
];
