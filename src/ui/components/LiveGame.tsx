import { ChevronRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { League } from '../../engine/types';
import { useStore } from '../../store/store';
import { cx } from './ui';

/** The coached game in progress, if any. Re-renders as it advances. */
export function useLiveGame(l: League) {
  useStore((s) => s.liveTick);
  const getLive = useStore((s) => s.getLive);
  return l.live ? getLive() : null;
}

/** Pulsing "live" dot. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cx('relative flex h-2 w-2 shrink-0', className)} aria-hidden>
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bad opacity-60" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-bad" />
    </span>
  );
}

/** Strip above every page (except the game itself) while a coached game is in progress. */
export function LiveBanner({ l }: { l: League }) {
  const live = useLiveGame(l);
  const nav = useNavigate();
  const { pathname } = useLocation();
  if (!live || pathname === '/watch') return null;
  const { sim, game } = live;
  const home = l.teams[game.home]!;
  const away = l.teams[game.away]!;
  const over = sim.isOver();
  const clock = `${Math.floor(sim.clock / 60)}:${String(Math.floor(sim.clock % 60)).padStart(2, '0')}`;
  return (
    <button
      onClick={() => nav('/watch')}
      className="mb-5 flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-accent bg-accent-soft px-4 py-2.5 text-left text-[13px] transition-colors hover:bg-hover"
    >
      <span className="flex items-center gap-2 font-semibold text-fg">
        <LiveDot />
        {over ? 'Final, not yet finished' : 'Game in progress'}
      </span>
      <span className="font-medium text-fg tabular">
        {away.abbrev} {sim.score[1]} – {sim.score[0]} {home.abbrev}
      </span>
      {!over && <span className="text-muted tabular">{sim.q <= 4 ? `Q${sim.q}` : 'OT'} {clock}</span>}
      <span className="text-muted">Trades, signings and sims are locked until it's finished.</span>
      <span className="ml-auto flex items-center gap-0.5 font-medium text-accent">
        {over ? 'Finish game' : 'Resume game'}
        <ChevronRight size={14} />
      </span>
    </button>
  );
}
