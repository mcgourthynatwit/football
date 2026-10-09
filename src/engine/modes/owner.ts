// Owner mode (PLAN §14, §16.3): coach mode plus the club's books. Nobody fires the owner; the bank or the league can
// force a sale. The owner builds his own facilities, and coach-mode calls from "the owner" don't come up.
import { addNews } from '../news';
import { generateOwnerEvents } from '../owner/events';
import { OWNER_VOICE_EVENTS, ownerOf } from '../owner/hooks';
import { applyOwnerWeek, bailOut, buyFranchise, closeOwnerSeason, openOwnerProjects, openOwnerYear } from '../owner/owner';
import { coachMode, reviewForOwner, startJob } from './coach';
import type { Mode } from './mode';
import { coachOf } from './mode';

export const ownerMode: Mode = {
  ...coachMode,
  id: 'owner',
  allowsEvent: (l, defId) => !(ownerOf(l) && OWNER_VOICE_EVENTS.has(defId)),
  ownedFacility(l, teamId, id) {
    const o = ownerOf(l);
    return o && o.teamId === teamId ? o.facilities[id] : null;
  },
  ticks: {
    // The week's books and business events, before the week's front-office work (§14).
    week: [
      { id: 'owner-books', order: 30, run: (l) => applyOwnerWeek(l) },
      { id: 'owner-events', order: 31, run: (l) => generateOwnerEvents(l) },
    ],
    newYear: [{ id: 'owner-year', order: 55, run: (l) => openOwnerYear(l) }],
    preseason: [...(coachMode.ticks.preseason ?? []), { id: 'owner-projects', order: 55, run: (l) => openOwnerProjects(l) }],
  },
  reviewSeason(l, res, wins, record) {
    const met = reviewForOwner(l, res, wins);
    addNews(l, `Season review: ${record}, ${res.label}. Fan expectation (${coachOf(l).goal.text}) ${met ? 'met' : 'missed'}.`, 'career', met ? 'briefcase' : 'alert');
    l.phase = closeOwnerSeason(l, res.champion) ? 'fired' : 'seasonEnd';
  },
  seasonOpener: (l) => `Week 1 is here. The fans expect you to ${coachOf(l).goal.text.charAt(0).toLowerCase() + coachOf(l).goal.text.slice(1)}.`,
  takeJob: (l, teamId) => startJob(l, teamId, () => buyFranchise(l, teamId), `You've bought the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}. Fresh start.`),
  stayOnJob(l) {
    if (bailOut(l)) return; // refused: not an insolvency sale
    l.phase = 'seasonEnd';
    addNews(l, `You kept the ${l.teams[l.userTeamId]!.city} ${l.teams[l.userTeamId]!.name} with your own money.`, 'career', 'handshake');
  },
};
