// Team-needs views shared by the free agency and trade pages and the player card.
// Everything comes from the user's perception via teamOutlook (never truth).
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { biggestNeeds, teamOutlook, type PosOutlook, type Tier } from '../../engine/ai/outlook';
import { playerGrade } from '../../engine/ratings';
import type { League, Player, Pos } from '../../engine/types';
import { useDerived, useStore } from '../../store/store';
import { gradeInfo, gradeTone, money, ovrEst, pname, posName } from '../view';
import { Grade } from './bits';
import { CompareCheck } from './Compare';
import { Badge, Card, cx } from './ui';
import { teamPlayers } from '../../engine/roster';
import { capHit } from '../../engine/cap';
import { sportOf } from '../../engine/sport';

export const TIER: Record<Tier, { label: string; tone: 'good' | 'neutral' | 'warn' | 'bad'; bar: string }> = {
  strength: { label: 'Strength', tone: 'good', bar: 'bg-good' },
  solid: { label: 'Solid', tone: 'neutral', bar: 'bg-muted' },
  weak: { label: 'Weak', tone: 'warn', bar: 'bg-warn' },
  critical: { label: 'Critical', tone: 'bad', bar: 'bg-bad' },
};

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

export function Trend({ delta }: { delta: number }) {
  const d = Math.round(delta);
  if (Math.abs(delta) < 1)
    return (
      <span className="inline-flex items-center text-faint" title="No meaningful change">
        <Minus size={12} />
      </span>
    );
  const up = delta > 0;
  return (
    <span className={cx('inline-flex items-center gap-0.5 tabular', up ? 'text-good' : delta <= -3 ? 'text-bad' : 'text-warn')}>
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {up ? '+' : ''}
      {d}
    </span>
  );
}

export function RankBar({ rank, tier }: { rank: number; tier: Tier }) {
  return (
    <div className="h-1 w-full rounded-full bg-elevated">
      <div className={cx('h-1 rounded-full', TIER[tier].bar)} style={{ width: `${((33 - rank) / 32) * 100}%` }} />
    </div>
  );
}

export function useUserOutlook(l: League): PosOutlook[] {
  return useDerived(() => teamOutlook(l, l.userTeamId), [l.userTeamId]);
}

/** Compact "biggest needs" card for pages where the user is shopping for players. */
export function NeedsBar({ l, active, onPick }: { l: League; active?: Pos | 'ALL'; onPick: (p: Pos) => void }) {
  const outlook = useUserOutlook(l);
  const now = biggestNeeds(l, outlook, 'now', 4);
  const next = biggestNeeds(l, outlook, 'next', 4).filter((o) => !now.some((n) => n.pos === o.pos));
  return (
    <Card pad={false} className="mb-4">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3 px-4 py-3">
        <NeedGroup l={l} title="Biggest needs" items={now} empty="No glaring holes." active={active} onPick={onPick} horizon="now" />
        {next.length > 0 && <NeedGroup l={l} title="Next season" items={next} empty="" active={active} onPick={onPick} horizon="next" />}
      </div>
    </Card>
  );
}

function NeedGroup({
  l,
  title,
  items,
  empty,
  active,
  onPick,
  horizon,
}: {
  l: League;
  title: string;
  items: PosOutlook[];
  empty: string;
  active?: Pos | 'ALL';
  onPick: (p: Pos) => void;
  horizon: 'now' | 'next';
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-xs font-medium text-faint">{title}</div>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">{empty}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {items.map((o) => {
            const letter = horizon === 'now' ? gradeInfo(o.starterGrade).letter : playerGrade(o.nextGrade);
            const why = horizon === 'now' ? `${ordinal(o.rank)} in the league` : o.risks.filter((r) => !r.startsWith('No reliable')).join(' · ') || 'Expected to slip';
            return (
              <button
                key={o.pos}
                onClick={() => onPick(o.pos)}
                title={`${posName(l, o.pos)} · ${why}${o.risks.length && horizon === 'now' ? ` · ${o.risks.join(' · ')}` : ''} — show only ${o.pos}`}
                className={cx(
                  'flex items-center gap-2 rounded-md border px-2.5 py-1 text-[13px] transition-colors hover:border-line-strong hover:bg-hover',
                  active === o.pos ? 'border-accent bg-accent-soft' : 'border-line bg-elevated',
                )}
              >
                <span className="font-medium text-fg">{o.pos}</span>
                <span className={cx('font-semibold', gradeTone(letter))}>{letter}</span>
                {horizon === 'now' ? <span className="text-xs text-faint tabular">{ordinal(o.rank)}</span> : <Trend delta={o.delta} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Where a player from outside the building would slot into the user's depth at his position. */
export function RosterFit({ l, p }: { l: League; p: Player }) {
  const openPlayer = useStore((s) => s.openPlayer);
  const outlook = useUserOutlook(l);
  const o = outlook.find((x) => x.pos === p.pos);
  const room = useDerived(
    () =>
      teamPlayers(l, l.userTeamId)
        .filter((x) => x.pos === p.pos)
        .map((x) => ({ p: x, e: ovrEst(l, x) }))
        .sort((a, b) => b.e.mean - a.e.mean),
    [p.pos],
  );
  if (!o) return null;
  const e = ovrEst(l, p);
  const slot = room.filter((r) => r.e.mean > e.mean).length;
  const n = sportOf(l).starters[p.pos];
  const verdict = slot < n ? (n === 1 ? 'Would start' : `Would start (${p.pos}${slot + 1})`) : slot < n + 1 ? 'Top backup' : 'Depth';
  const verdictTone = slot < n ? 'good' : slot < n + 1 ? 'neutral' : 'warn';
  const rows = [...room.slice(0, slot).map((r) => ({ ...r, cand: false })), { p, e, cand: true }, ...room.slice(slot).map((r) => ({ ...r, cand: false }))];

  return (
    <div className="mt-5 rounded-lg border border-line">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span className="font-semibold text-fg">Your {p.pos} room</span>
          <span className="text-muted">
            Starters <span className={cx('font-semibold', gradeTone(gradeInfo(o.starterGrade).letter))}>{gradeInfo(o.starterGrade).letter}</span>
          </span>
          <span className="text-muted tabular">{ordinal(o.rank)} in league</span>
          <Badge tone={TIER[o.tier].tone}>{TIER[o.tier].label}</Badge>
          <span className="flex items-center gap-1 text-muted">
            Next yr <Trend delta={o.delta} />
          </span>
        </div>
        <Badge tone={verdictTone}>{verdict}</Badge>
      </div>
      <table className="tbl">
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.p.id} className={cx(r.cand ? 'row-selected' : 'row-click')} onClick={r.cand ? undefined : () => openPlayer(r.p.id)}>
              <CompareCheck id={r.p.id} />
              <td className="w-12 text-xs text-faint tabular">{i < n ? `${p.pos}${i + 1}` : i === n ? 'Backup' : 'Depth'}</td>
              <td>
                <span className={cx('font-medium', r.cand ? 'text-accent' : 'text-fg')}>{pname(r.p)}</span>
                <span className="ml-1.5 text-xs text-faint">{r.p.age}</span>
                {r.p.injury && r.p.injury.weeks > 0 && <span className="ml-2 text-xs text-bad">Inj {r.p.injury.weeks >= 17 ? 'season' : `${r.p.injury.weeks}w`}</span>}
              </td>
              <td className="w-44">
                <Grade e={r.e} />
              </td>
              <td className="num w-28 text-xs text-muted">
                {r.cand
                  ? p.status === 'fa'
                    ? 'Free agent'
                    : p.status === 'prospect'
                      ? 'Prospect'
                      : `${money(capHit(p.contract))} · ${p.contract?.yearsLeft ?? 0}y`
                  : `${money(capHit(r.p.contract))} · ${r.p.contract?.yearsLeft ?? 0}y`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {o.risks.length > 0 && <div className="border-t border-line px-4 py-2 text-xs text-muted">{o.risks.join(' · ')}</div>}
    </div>
  );
}
