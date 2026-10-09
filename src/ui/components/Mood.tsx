import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { MoodDriver, MoodReport, MoodTag } from '../../engine/morale';
import { Badge, Hover, cx } from './ui';

/** 1–3 pips for how hard a driver pushes; the mood scale itself is never shown as a number. */
function Pips({ delta }: { delta: number }) {
  const n = Math.abs(delta) >= 9 ? 3 : Math.abs(delta) >= 4 ? 2 : 1;
  return (
    <span
      className={cx('inline-flex w-9 shrink-0 gap-0.5 pt-1', delta > 0 ? 'text-good' : 'text-bad')}
      aria-label={`${delta > 0 ? 'lifts' : 'hurts'} mood, ${['slightly', 'moderately', 'strongly'][n - 1]}`}
    >
      {[0, 1, 2].map((i) => (
        <span key={i} className={cx('h-1.5 w-2 rounded-sm', i < n ? 'bg-current' : 'bg-line-strong')} />
      ))}
    </span>
  );
}

function DriverRow({ d }: { d: MoodDriver }) {
  return (
    <li className="flex gap-2">
      <Pips delta={d.delta} />
      <div className="min-w-0">
        <div className="font-medium text-fg">{d.label}</div>
        <div className="text-muted">{d.why}</div>
        {d.fix && (
          <div className="mt-0.5 text-fg">
            <span className="text-faint">Fix: </span>
            {d.fix}
          </div>
        )}
      </div>
    </li>
  );
}

export function MoodBreakdown({ m }: { m: MoodReport }) {
  const Trend = m.trend === 'up' ? TrendingUp : m.trend === 'down' ? TrendingDown : Minus;
  const shown = m.drivers.slice(0, 5);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{m.label}</span>
        <span className={cx('inline-flex items-center gap-1', m.trend === 'up' ? 'text-good' : m.trend === 'down' ? 'text-bad' : 'text-faint')}>
          <Trend size={12} />
          {m.trend === 'up' ? 'Improving' : m.trend === 'down' ? 'Slipping' : 'Steady'}
        </span>
      </div>
      <p className="mt-0.5 text-faint">Mood affects whether he re-signs, what he asks for, and whether he asks out.</p>
      {shown.length ? (
        <ul className="mt-2.5 space-y-2 border-t border-line pt-2.5">
          {shown.map((d) => (
            <DriverRow key={d.key} d={d} />
          ))}
        </ul>
      ) : (
        <p className="mt-2.5 border-t border-line pt-2.5 text-muted">Nothing in particular on his mind.</p>
      )}
    </div>
  );
}

/** Mood badge with the full breakdown on hover. `gripe` appends the top grievance tag. */
export function MoodBadge({ m, gripe }: { m: MoodReport; gripe?: boolean }) {
  const top = gripe ? m.tags.find((t) => t.tone !== 'good') : undefined;
  return (
    <Hover content={<MoodBreakdown m={m} />}>
      <Badge tone={m.tone}>
        {m.label}
        {top && <span className="font-normal opacity-80">· {top.label}</span>}
      </Badge>
    </Hover>
  );
}

export function MoodTagBadge({ t }: { t: MoodTag }) {
  return (
    <Hover
      width={260}
      content={
        <div>
          <div className="text-[13px] font-semibold">{t.label}</div>
          <div className="mt-0.5 text-muted">{t.why}</div>
          {t.fix && (
            <div className="mt-1.5">
              <span className="text-faint">Fix: </span>
              {t.fix}
            </div>
          )}
        </div>
      }
    >
      <Badge tone={t.tone}>{t.label}</Badge>
    </Hover>
  );
}
