// The player-career shell (§13.4): sidebar, meters, the week's advance controls, and the shared modals.
import {
  BarChart3,
  CalendarDays,
  ChevronRight,
  FastForward,
  HeartPulse,
  Home,
  Landmark,
  ListOrdered,
  Loader2,
  LogOut,
  Medal,
  Moon,
  Play,
  Smile,
  Sun,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
  Handshake,
  Megaphone,
  Briefcase,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { careerPlayer, careerTeamId } from '../../../engine/career/state';
import { computeStandings, recordStr } from '../../../engine/season/standings';
import { useLeague, useStore } from '../../../store/store';
import { Meter } from '../../components/bits';
import { CompareModal, CompareTray } from '../../components/Compare';
import { EventModal } from '../../components/EventModal';
import { PlayerModal } from '../../components/PlayerModal';
import { Button, cx, IconButton } from '../../components/ui';
import { CrumbScope } from '../../crumbs';
import { getThemePref, setThemePref } from '../../theme';
import { money, phaseLabel } from '../../view';
import { careerWeekGame, simCareer } from '../../../engine/modes/career';
import { advance } from '../../../engine/season/flow';

type NavItem = [string, typeof Home, string];

export function CareerLayout({ children }: { children: ReactNode }) {
  const l = useLeague();
  const path = useLocation().pathname;
  const busy = useStore((s) => s.busy);
  const toast = useStore((s) => s.toast);
  const setLeague = useStore((s) => s.setLeague);
  const [, setTheme] = useState(getThemePref());
  const isDark = document.documentElement.dataset.theme !== 'light';
  const p = careerPlayer(l)!;
  const c = l.career!;
  const tid = careerTeamId(l);
  const team = tid !== null ? l.teams[tid]! : null;
  const st = team ? computeStandings(l)[team.id] : undefined;
  const nav: { group: string; items: NavItem[] }[] = [
    {
      group: 'Career',
      items: [
        ['/', Home, 'Home'],
        ['/play', Play, 'Game day'],
        ['/me', UserRound, 'My player'],
        ['/depth', ListOrdered, 'Depth chart'],
      ],
    },
    {
      group: 'League',
      items: [
        ...(team ? ([[`/team/${team.id}`, Users, 'My team']] as NavItem[]) : []),
        ['/schedule', CalendarDays, 'Schedule'],
        ['/standings', BarChart3, 'Standings'],
        ['/power', Medal, 'Power rankings'],
        ['/leaders', TrendingUp, 'League leaders'],
        ['/history', Landmark, 'History'],
      ],
    },
  ];
  const here = nav.flatMap((g) => g.items).find(([to]) => to === path);
  return (
    <div className="flex min-h-screen bg-bg">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-bg md:flex">
        <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tracking-tight text-white"
            style={{ background: team?.color1 ?? 'var(--elevated)' }}
          >
            {p.pos}
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-fg">
              {p.first} {p.last}
            </div>
            <div className="truncate text-xs text-muted tabular">
              {c.retired ? 'Retired' : team ? `${team.abbrev} · ${st ? recordStr(st) : ''}` : 'Free agent'} · {l.season}
            </div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {nav.map((g) => (
            <div key={g.group} className="mt-3">
              <div className="px-2 pb-1 text-[11px] font-medium text-faint">{g.group}</div>
              {g.items.map(([to, I, label]) => (
                <Link
                  key={to}
                  to={to}
                  aria-current={path === to ? 'page' : undefined}
                  className={cx(
                    'flex h-7 items-center gap-2 rounded-md px-2 text-[13px] transition-colors',
                    path === to ? 'bg-hover font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  <I size={15} strokeWidth={1.75} />
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="flex items-center justify-between border-t border-line px-2 py-2">
          <button className="flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-fg" onClick={() => setLeague(null, null)}>
            <LogOut size={15} strokeWidth={1.75} />
            Main menu
          </button>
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
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px]">
            <span className="text-muted">{l.season}</span>
            <ChevronRight size={14} className="text-faint" />
            <span className="font-medium text-fg">{phaseLabel(l)}</span>
          </div>
          <div className="hidden gap-4 xl:flex">
            <Meter label="Coach trust" icon={<Briefcase size={11} />} value={c.trust} />
            <Meter label="Locker room" icon={<Handshake size={11} />} value={c.chem} />
            <Meter label="Fame" icon={<Megaphone size={11} />} value={c.fame} />
            <Meter label="Health" icon={<HeartPulse size={11} />} value={c.health} />
            <Meter label="Happiness" icon={<Smile size={11} />} value={p.morale} />
          </div>
          <div className="hidden items-center gap-1.5 text-xs text-muted lg:flex" title="Personal savings">
            <Wallet size={13} />
            <span className="font-medium text-fg tabular">{money(c.cash)}</span>
          </div>
          <div className="ml-auto">
            <CareerAdvance />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-6 pb-24 pt-6">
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

/** Advance the week (or offseason step); on game day, play it or sim it. */
export function CareerAdvance() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const runAsync = useStore((s) => s.runAsync);
  const notify = useStore((s) => s.notify);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const c = l.career!;
  if (c.retired) return null;
  const blocked = l.events.length > 0;
  const step = () => {
    const r = act((lg) => advance(lg));
    if (r && !r.ok && r.message) notify(r.message);
  };
  if (l.live)
    return pathname === '/play' ? null : (
      <Button variant="primary" icon={<Play size={14} />} onClick={() => nav('/play')}>
        Resume game
      </Button>
    );
  if (l.phase === 'regular' || l.phase === 'playoffs') {
    const g = careerWeekGame(l);
    const ready = g && !g.played;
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
                  simCareer(lg, 'endRegular', 1);
                  return lg.phase === 'regular';
                },
                20,
              )
            }
          >
            Sim to playoffs
          </Button>
        )}
        <Button variant={ready ? 'secondary' : 'primary'} icon={<FastForward size={14} />} disabled={blocked} onClick={step}>
          {ready ? 'Sim game' : g?.played ? 'Next week' : 'Sim week'}
        </Button>
        {ready && (
          <Button variant="primary" icon={<Play size={14} />} disabled={blocked} onClick={() => nav('/play')}>
            Play game
          </Button>
        )}
      </div>
    );
  }
  const labels: Record<string, string> = {
    seasonEnd: 'Begin offseason',
    resign: 'Open free agency',
    freeAgency: `Next day (${l.faDay}/7)`,
    draft: 'Go to training camp',
    preseason: 'Start season',
    fired: 'Continue',
  };
  return (
    <Button variant="primary" disabled={blocked} onClick={step} icon={<ChevronRight size={14} />}>
      {labels[l.phase]}
    </Button>
  );
}
