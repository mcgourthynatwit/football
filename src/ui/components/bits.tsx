import { Crown } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Estimate } from '../../engine/perception';
import type { Tier, TierId } from '../../engine/prospect-report';
import type { Team } from '../../engine/types';
import { useStore } from '../../store/store';
import { gradeInfo, gradeTone } from '../view';
import { Badge, cx } from './ui';

export function Dots({ n }: { n: number }) {
  return (
    <span className="ml-1.5 inline-flex gap-[2px] align-middle" title={`Confidence ${n}/5`} aria-label={`Confidence ${n} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={cx('inline-block h-[5px] w-[5px] rounded-full', i <= n ? 'bg-muted' : 'bg-line-strong')} />
      ))}
    </span>
  );
}

/** Letter grade + 80% range + confidence. Never shows a true rating. */
export function Grade({ e, compact = false }: { e: Estimate; compact?: boolean }) {
  const g = gradeInfo(e);
  return (
    <span className="inline-flex items-center whitespace-nowrap tabular" title={`${g.label} · 80% range ${g.lo}–${g.hi}`}>
      <span className={cx('w-7 font-semibold', gradeTone(g.letter))}>{g.letter}</span>
      {!compact && (
        <span className="w-12 text-xs text-faint">
          {g.lo}–{g.hi}
        </span>
      )}
      <Dots n={g.dots} />
    </span>
  );
}

export function RangeBar({ e, label }: { e: Estimate; label: string }) {
  const g = gradeInfo(e, true);
  return (
    <div className="grid grid-cols-[120px_1fr_84px] items-center gap-3 text-[13px]">
      <div className="truncate text-muted">{label}</div>
      <div className="relative h-1.5 rounded-full bg-elevated">
        <div className="absolute top-0 h-1.5 rounded-full bg-accent/45" style={{ left: `${g.lo}%`, width: `${Math.max(1.5, g.hi - g.lo)}%` }} />
        <div className="absolute -top-[3px] h-3 w-[2px] rounded bg-fg" style={{ left: `${e.mean}%` }} />
      </div>
      <div className="text-right tabular">
        <span className={cx('font-semibold', gradeTone(g.letter))}>{g.letter}</span>{' '}
        <span className="text-xs text-faint">
          {g.lo}–{g.hi}
        </span>
      </div>
    </div>
  );
}

export function Meter({ label, icon, value, invert = false }: { label: string; icon: ReactNode; value: number; invert?: boolean }) {
  const good = invert ? 100 - value : value; // invert: high is bad (heat)
  const tone = good >= 60 ? 'bg-good' : good >= 35 ? 'bg-warn' : 'bg-bad';
  return (
    <div className="w-28" title={`${label}: ${Math.round(value)}/100`}>
      <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
        <span className="flex items-center gap-1">
          {icon}
          {label}
        </span>
        <span className="tabular text-fg">{Math.round(value)}</span>
      </div>
      <div className="h-1 rounded-full bg-elevated">
        <div className={cx('h-1 rounded-full', tone)} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

export function TeamSwatch({ t, size = 8 }: { t: Team; size?: number }) {
  return <span className="inline-block shrink-0 rounded-[2px]" style={{ background: t.color1, width: size, height: size }} />;
}

export function TeamChip({ t, full = false, className }: { t: Team; full?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <TeamSwatch t={t} />
      <span>{full ? `${t.city} ${t.name}` : t.abbrev}</span>
    </span>
  );
}

export function PlayerLink({ id, children }: { id: number; children: ReactNode }) {
  const open = useStore((s) => s.openPlayer);
  return (
    <button
      className="text-left font-medium text-fg hover:underline hover:decoration-line-strong hover:underline-offset-2"
      onClick={(e) => {
        e.stopPropagation();
        open(id);
      }}
    >
      {children}
    </button>
  );
}

export function Pos({ children }: { children: ReactNode }) {
  return <span className="inline-block w-11 text-xs font-medium text-faint">{children}</span>;
}

const TIER_TONE: Record<TierId, 'warn' | 'good' | 'accent' | 'neutral'> = {
  lifetime: 'accent',
  generational: 'warn',
  'all-pro': 'good',
  elite: 'good',
  quality: 'accent',
  starter: 'accent',
  rotational: 'neutral',
  backup: 'neutral',
  longshot: 'neutral',
};

export function TierBadge({ t }: { t: Tier }) {
  return (
    <Badge tone={TIER_TONE[t.id]}>
      {t.id === 'lifetime' && <Crown size={11} />}
      {t.label}
    </Badge>
  );
}
