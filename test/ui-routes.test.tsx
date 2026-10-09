// Every route renders with every sport (PLAN §16.6 R6 exit; baseball from R7): the coach, owner and career apps, on a league one week
// into the season, through react-dom/server (no DOM needed). Route paths are read from the route tables, so a new
// page is covered as soon as it's routed. A sport without its widgets fails at registration or at render.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import '../src/sports/ui';
import { advance, applyCutDown, rosterLimitProblem } from '../src/engine/season/flow';
import { setUserTeam } from '../src/engine/gen/league';
import { startOwner } from '../src/engine/owner/owner';
import { applyUserCoach, defaultBuild } from '../src/engine/staff/user-coach';
import { sportOf } from '../src/engine/sport';
import { asTeamId } from '../src/engine/ids';
import type { League } from '../src/engine/types';
import { useStore } from '../src/store/store';
import { CoachRoutes } from '../src/ui/App';
import { CareerRoutes } from '../src/ui/pages/career/CareerApp';
import { registerSportUi, sportUi, type SportUi } from '../src/ui/sport-ui';
import { createRookie } from '../src/sports/football/career';
import { testLeague } from './fixtures';

const ROOT = join(import.meta.dirname, '..');
const paths = (file: string) => [...readFileSync(join(ROOT, file), 'utf8').matchAll(/path="([^"]+)"/g)].map((m) => m[1]!).filter((p) => p !== '*');

/** A league a week into the season, so standings, box scores and stats exist. */
function weekOne(l: League): League {
  for (let guard = 0; guard < 40 && !(l.phase === 'regular' && l.week >= 2); guard++) {
    if (l.phase === 'preseason' && l.userTeamId >= 0 && rosterLimitProblem(l)) applyCutDown(l, l.teams[l.userTeamId]!);
    l.events = [];
    const r = advance(l);
    if (!r.ok) throw new Error(`stuck in ${l.phase}: ${r.message ?? ''}`);
  }
  return l;
}

function render(l: League, path: string, routes: React.ReactNode): string {
  const state = { league: l, saveId: 'ui-routes', rev: useStore.getState().rev + 1 };
  useStore.setState(state);
  Object.assign(useStore.getInitialState(), state); // server rendering reads the store's initial state
  return renderToString(<MemoryRouter initialEntries={[path]}>{routes}</MemoryRouter>);
}

function fill(l: League, path: string): string {
  const game = l.games.find((g) => g.played)!;
  return path.replace(':teamId', String(l.teams[3]!.id)).replace(':id', String(game.id));
}

describe('every route renders with football', () => {
  let coach: League;
  let owner: League;
  let career: League;
  beforeAll(() => {
    coach = testLeague('ui-routes');
    setUserTeam(coach, asTeamId(5));
    applyUserCoach(coach, defaultBuild(sportOf(coach).staff));
    weekOne(coach);
    owner = testLeague('ui-routes-owner');
    setUserTeam(owner, asTeamId(9));
    startOwner(owner, asTeamId(9));
    weekOne(owner);
    career = testLeague('ui-routes-career');
    createRookie(career, { first: 'Sam', last: 'Rivers', pos: 'QB', archetype: 'gunslinger', stock: 'day2' });
    weekOne(career);
  });

  it('coach mode', () => {
    for (const path of paths('src/ui/App.tsx').filter((p) => !p.startsWith('/owner'))) {
      const html = render(coach, fill(coach, path), <CoachRoutes owner={false} />);
      expect(html.length, path).toBeGreaterThan(200);
    }
  });

  it('owner mode', () => {
    for (const path of paths('src/ui/App.tsx')) {
      const html = render(owner, fill(owner, path), <CoachRoutes owner />);
      expect(html.length, path).toBeGreaterThan(200);
    }
  });

  it('career mode', () => {
    for (const path of paths('src/ui/pages/career/CareerApp.tsx')) {
      const html = render(career, fill(career, path), <CareerRoutes />);
      expect(html.length, path).toBeGreaterThan(200);
    }
  });

  it('a sport must register every widget, and a league of an unregistered sport fails to render', () => {
    const { Watch: _, ...partial } = sportUi(coach);
    expect(() => registerSportUi('curling', partial as SportUi)).toThrow(/without Watch/);
    expect(() => sportUi({ sport: 'curling' })).toThrow(/No UI registered/);
  });
});

describe('every route renders with baseball', () => {
  let coach: League;
  let owner: League;
  beforeAll(() => {
    coach = testLeague('ui-routes-bb', 'You', { sport: 'baseball', priorSeason: false });
    setUserTeam(coach, asTeamId(5));
    applyUserCoach(coach, defaultBuild(sportOf(coach).staff));
    weekOne(coach);
    owner = testLeague('ui-routes-bb-owner', 'You', { sport: 'baseball', priorSeason: false });
    setUserTeam(owner, asTeamId(9));
    startOwner(owner, asTeamId(9));
    weekOne(owner);
  });

  it('coach mode', () => {
    for (const path of paths('src/ui/App.tsx').filter((p) => !p.startsWith('/owner'))) {
      const html = render(coach, fill(coach, path), <CoachRoutes owner={false} />);
      expect(html.length, path).toBeGreaterThan(200);
    }
  });

  it('owner mode', () => {
    for (const path of paths('src/ui/App.tsx')) {
      const html = render(owner, fill(owner, path), <CoachRoutes owner />);
      expect(html.length, path).toBeGreaterThan(200);
    }
  });
});
