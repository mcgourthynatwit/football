import {
  Activity,
  Award,
  ArrowLeftRight,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Coins,
  FastForward,
  GraduationCap,
  Handshake,
  Landmark,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  Medal,
  Megaphone,
  Moon,
  PenLine,
  Play,
  Search,
  Settings,
  Sun,
  Ticket,
  TrendingUp,
  Users,
  Sprout,
  Star,
  Wallet,
  Whistle,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ownerOf } from '../../engine/owner/owner';
import { currentPick } from '../../engine/offseason/draft';
import { advance, simUntil, userGameThisWeek, userWeekGame } from '../../engine/season/flow';
import { computeStandings, recordStr } from '../../engine/season/standings';
import { useLeague, useStore } from '../../store/store';
import { CrumbScope, useTrail } from '../crumbs';
import { getThemePref, setThemePref } from '../theme';
import { money, phaseLabel } from '../view';
import { Meter } from './bits';
import { CompareModal, CompareTray } from './Compare';
import { EventModal } from './EventModal';
import { LiveBanner, LiveDot } from './LiveGame';
import { PlayerModal } from './PlayerModal';
import { Button, cx, IconButton } from './ui';
import { capModel, capSpace } from '../../engine/cap';
import { coachOf } from '../../engine/modes/mode';
import { rulesOf } from '../../engine/sport';

const NAV: { group: string; items: [string, typeof LayoutDashboard, string][] }[] = [
  {
    group: 'Team',
    items: [
      ['/', LayoutDashboard, 'Dashboard'],
      ['/roster', Users, 'Roster'],
      ['/farm', Sprout, 'Farm system'],
      ['/depth', ListOrdered, 'Depth chart'],
      ['/plan', ClipboardList, 'Game plan'],
      ['/staff', Whistle, 'Coaching staff'],
    ],
  },
  {
    group: 'Season',
    items: [
      ['/schedule', CalendarDays, 'Schedule'],
      ['/standings', BarChart3, 'Standings'],
      ['/power', Medal, 'Power rankings'],
      ['/team-stats', Activity, 'Team stats'],
      ['/leaders', TrendingUp, 'League leaders'],
    ],
  },
  {
    group: 'Front office',
    items: [
      ['/scouting', Search, 'Scouting'],
      ['/draft', GraduationCap, 'Draft room'],
      ['/fa', PenLine, 'Free agency'],
      ['/trade', ArrowLeftRight, 'Trades'],
      ['/cap', Wallet, 'Salary cap'],
    ],
  },
  {
    group: 'League',
    items: [
      ['/prospects', Star, 'Prospects'],
      ['/coaches', Award, 'Coach rankings'],
      ['/history', Landmark, 'History'],
    ],
  },
];

// Owner mode (§14): the business pages, between the team and the season.
const BUSINESS: (typeof NAV)[number] = {
  group: 'Business',
  items: [
    ['/owner', Coins, 'Finances'],
    ['/owner/gameday', Ticket, 'Game day'],
    ['/owner/stadium', Building2, 'Stadium & deals'],
  ],
};
// Pages only a sport with a farm system has.
const FARM_PATHS = ['/farm', '/prospects'];
const navFor = (owner: boolean) => (owner ? [NAV[0]!, BUSINESS, ...NAV.slice(1)] : NAV);

const NAV_ITEMS = [...NAV, BUSINESS].flatMap((g) => g.items);
const navItem = (path: string | undefined) => NAV_ITEMS.find(([to]) => to === path);

/**
 * The sidebar item a page belongs to: its own entry, else the section its breadcrumb trail started from,
 * else a sensible home for detail pages opened directly.
 */
function useActiveNav(userTeamId: number): string | null {
  const path = useLocation().pathname;
  const trail = useTrail();
  if (navItem(path)) return path;
  const root = navItem(trail[0]?.to);
  if (root) return root[0];
  if (path.startsWith(`/team/${userTeamId}`)) return '/roster';
  if (path.startsWith('/team/')) return '/standings';
  if (path.startsWith('/game/')) return '/schedule';
  return null;
}

export function Layout({ children }: { children: ReactNode }) {
  const l = useLeague();
  const path = useLocation().pathname;
  const active = useActiveNav(l.userTeamId);
  const here = navItem(path);
  const busy = useStore((s) => s.busy);
  const toast = useStore((s) => s.toast);
  const team = l.teams[l.userTeamId]!;
  const st = computeStandings(l)[team.id]!;
  const [, setTheme] = useState(getThemePref());
  const isDark = document.documentElement.dataset.theme !== 'light';
  const owner = ownerOf(l);
  return (
    <div className="flex min-h-screen bg-bg">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-bg md:flex">
        <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tracking-tight text-white" style={{ background: team.color1 }}>
            {team.abbrev}
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-fg">{team.name}</div>
            <div className="truncate text-xs text-muted tabular">
              {recordStr(st)} · {l.season}
            </div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {navFor(!!owner).map((g) => (
            <div key={g.group} className="mt-3">
              <div className="px-2 pb-1 text-[11px] font-medium text-faint">{g.group}</div>
              {g.items
                .filter(([to]) => rulesOf(l).farm || !FARM_PATHS.includes(to))
                .map(([to, I, label]) => (
                  <Link
                    key={to}
                    to={to}
                    aria-current={path === to ? 'page' : undefined}
                    className={cx(
                      'flex h-7 items-center gap-2 rounded-md px-2 text-[13px] transition-colors',
                      active === to ? 'bg-hover font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg',
                    )}
                  >
                    <I size={15} strokeWidth={1.75} />
                    {label}
                    {to === '/' && l.live && (
                      <span className="ml-auto flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-bad" title="Game in progress">
                        <LiveDot />
                        Live
                      </span>
                    )}
                  </Link>
                ))}
            </div>
          ))}
        </nav>
        <div className="flex items-center justify-between border-t border-line px-2 py-2">
          <NavLink
            to="/settings"
            className={({ isActive }) => cx('flex h-7 items-center gap-2 rounded-md px-2 text-[13px]', isActive ? 'bg-hover text-fg' : 'text-muted hover:bg-hover hover:text-fg')}
          >
            <Settings size={15} strokeWidth={1.75} />
            Settings
          </NavLink>
          <IconButton
            label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() => {
              const next = isDark ? 'light' : 'dark';
              setThemePref(next);
              setTheme(next);
            }}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </IconButton>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-5 border-b border-line bg-bg/90 px-6 backdrop-blur">
          <div className="flex items-center gap-1.5 text-[13px]">
            <span className="text-muted">{l.season}</span>
            <ChevronRight size={14} className="text-faint" />
            <span className="font-medium text-fg">{phaseLabel(l)}</span>
          </div>
          <div className="hidden gap-4 lg:flex">
            {!owner && <Meter label="Owner" icon={<Briefcase size={11} />} value={coachOf(l).trust} />}
            <Meter label="Fans" icon={<Megaphone size={11} />} value={coachOf(l).fans} />
            <Meter label="Locker room" icon={<Handshake size={11} />} value={coachOf(l).chemistry} />
          </div>
          <div className="hidden gap-4 text-xs text-muted xl:flex">
            {owner && (
              <span>
                Cash <span className={cx('font-medium tabular', owner.cash < 0 ? 'text-bad' : 'text-fg')}>{money(owner.cash)}</span>
              </span>
            )}
            <span>
              {capModel(l).roomLabel} <span className="font-medium text-fg tabular">{money(capSpace(l, team))}</span>
            </span>
            {!owner && (
              <span>
                Scouting pts <span className="font-medium text-fg tabular">{l.scoutPoints}</span>
              </span>
            )}
          </div>
          <div className="ml-auto">
            <AdvanceControls />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-6 pb-24 pt-6">
          <LiveBanner l={l} />
          <CrumbScope crumbs={here ? [{ label: here[2], to: here[0] }] : []}>{children}</CrumbScope>
        </main>
      </div>
      {!busy && <EventModal />}
      <PlayerModal />
      <CompareTray />
      <CompareModal />
      {busy && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
          <div className="flex items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 py-3 text-[13px] text-fg shadow-xl">
            <Loader2 size={16} className="animate-spin" />
            {busy}
          </div>
        </div>
      )}
      {toast && <div className="fixed bottom-5 right-5 z-[70] max-w-sm rounded-lg border border-line-strong bg-elevated px-4 py-3 text-[13px] text-fg shadow-xl">{toast}</div>}
    </div>
  );
}

export function AdvanceControls() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const runAsync = useStore((s) => s.runAsync);
  const notify = useStore((s) => s.notify);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const blocked = l.events.length > 0;
  const step = () => {
    const r = act((lg) => advance(lg));
    if (r && !r.ok && r.message) notify(r.message);
  };

  if (l.phase === 'fired')
    return (
      <Button variant="primary" onClick={() => nav('/fired')}>
        {l.mode === 'owner' ? 'Forced sale' : 'See job offers'}
      </Button>
    );

  if (l.live)
    return pathname === '/watch' ? null : (
      <Button variant="primary" icon={<Play size={14} />} onClick={() => nav('/watch')}>
        Resume game
      </Button>
    );

  if (l.phase === 'regular' || l.phase === 'playoffs') {
    const ug = userGameThisWeek(l);
    return (
      <div className="flex gap-2">
        {l.phase === 'regular' && (
          <Button
            variant="ghost"
            disabled={blocked}
            onClick={() =>
              runAsync(
                'Simulating season',
                (lg) => {
                  simUntil(lg, 'endRegular', 1);
                  return lg.phase === 'regular';
                },
                20,
              )
            }
          >
            Sim to playoffs
          </Button>
        )}
        <Button variant={ug ? 'secondary' : 'primary'} icon={<FastForward size={14} />} disabled={blocked} onClick={step}>
          {ug ? 'Quick sim' : userWeekGame(l)?.played ? (l.phase === 'playoffs' ? 'Advance round' : 'Advance week') : l.phase === 'playoffs' ? 'Sim round' : 'Sim week'}
        </Button>
        {ug && (
          <Button variant="primary" icon={<Play size={14} />} disabled={blocked} onClick={() => nav('/watch')}>
            Coach game
          </Button>
        )}
      </div>
    );
  }
  const labels: Record<string, string> = {
    seasonEnd: 'Begin offseason',
    resign: 'Open free agency',
    freeAgency: `Next day (${l.faDay}/7)`,
    preseason: 'Start season',
    draft: 'Auto-draft & finish',
  };
  return (
    <div className="flex gap-2">
      {l.phase === 'draft' && currentPick(l) && (
        <Button variant="primary" icon={<GraduationCap size={14} />} onClick={() => nav('/draft')}>
          Draft room
        </Button>
      )}
      <Button variant={l.phase === 'draft' ? 'secondary' : 'primary'} disabled={blocked} onClick={step} icon={<ChevronRight size={14} />}>
        {labels[l.phase]}
      </Button>
    </div>
  );
}
