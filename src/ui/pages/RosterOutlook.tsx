import { biggestNeeds, teamOutlook, type PosOutlook, type Tier } from '../../engine/ai/outlook';
import { ordinal, RankBar, TIER, Trend } from '../components/Needs';
import type { Estimate } from '../../engine/perception';
import type { League, Pos } from '../../engine/types';
import { useDerived } from '../../store/store';
import { sportOf } from '../../engine/sport';
import { Grade } from '../components/bits';
import { Badge, Card, cx, Empty, SortTh, useSort } from '../components/ui';
import { gradeInfo, gradeTone, money, posName, posOrder, viewer } from '../view';
import { playerGrade } from '../../engine/ratings';
import type { TeamId } from '../../engine/ids';

export function RosterOutlook({ l, teamId, onPickPos }: { l: League; teamId: TeamId; onPickPos: (p: Pos) => void }) {
  const outlook = useDerived(() => teamOutlook(l, teamId, viewer(l)), [teamId]);
  const byPos = new Map(outlook.map((o) => [o.pos, o]));
  const needsNow = biggestNeeds(l, outlook, 'now');
  const needsNext = biggestNeeds(l, outlook, 'next');

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_340px]">
        <Card title="Position strength" subtitle="Starters vs. the league by your scouts' grades · arrows project next season if expiring players leave">
          <div className="flex flex-col gap-4">
            {sportOf(l).positionGroups.map(({ label, positions }) => (
              <div key={label}>
                <div className="mb-2 text-xs font-medium text-faint">{label}</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {positions.map((pos) => {
                    const o = byPos.get(pos)!;
                    const g = gradeInfo(o.starterGrade);
                    return (
                      <button
                        key={pos}
                        onClick={() => onPickPos(pos)}
                        title={`${posName(l, pos)} — view players`}
                        className="group relative overflow-hidden rounded-md border border-line bg-elevated px-3 pb-2.5 pt-2 text-left transition-colors hover:border-line-strong hover:bg-hover"
                      >
                        <div className="flex items-baseline justify-between">
                          <span className="text-xs font-medium text-muted">{pos}</span>
                          <Trend delta={o.delta} />
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className={cx('text-xl font-semibold', gradeTone(g.letter))}>{g.letter}</span>
                          <span className="text-xs text-faint tabular">{ordinal(o.rank)}</span>
                        </div>
                        <div className="mt-2">
                          <RankBar rank={o.rank} tier={o.tier} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Biggest needs" pad={false}>
          <NeedList
            title="Right now"
            items={needsNow}
            empty="No glaring holes."
            render={(o) => `${ordinal(o.rank)} in the league${o.risks[0] ? ` · ${o.risks[0]}` : ''}`}
            onPick={onPickPos}
          />
          <div className="border-t border-line" />
          <NeedList
            title="Next season"
            items={needsNext}
            empty="Nothing major on the horizon."
            render={(o) =>
              `${o.risks.filter((r) => !r.startsWith('No reliable') && !r.startsWith('Projected')).join(' · ') || 'Expected to slip'} · falls to ${playerGrade(o.nextGrade)}`
            }
            onPick={onPickPos}
          />
        </Card>
      </div>
      <DetailTable l={l} outlook={outlook} onPickPos={onPickPos} />
    </div>
  );
}

function NeedList({ title, items, empty, render, onPick }: { title: string; items: PosOutlook[]; empty: string; render: (o: PosOutlook) => string; onPick: (p: Pos) => void }) {
  return (
    <div className="px-4 py-3">
      <div className="mb-2 text-xs font-medium text-faint">{title}</div>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((o) => (
            <li key={o.pos}>
              <button className="flex w-full items-start gap-3 rounded-md px-1 py-1 text-left hover:bg-hover" onClick={() => onPick(o.pos)}>
                <span className="w-10 shrink-0 text-[13px] font-medium text-fg">{o.pos}</span>
                <span className="text-[13px] text-muted">{render(o)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Col = 'pos' | 'grade' | 'rank' | 'depth' | 'age' | 'exp' | 'cap' | 'next' | 'tier';
const TIER_ORDER: Record<Tier, number> = { strength: 0, solid: 1, weak: 2, critical: 3 };

function DetailTable({ l, outlook, onPickPos }: { l: League; outlook: PosOutlook[]; onPickPos: (p: Pos) => void }) {
  const { sorted, sort, onSort } = useSort<PosOutlook, Col>(
    outlook,
    {
      pos: (o) => posOrder(l)[o.pos],
      grade: (o) => o.starterGrade.mean,
      rank: (o) => o.rank,
      depth: (o) => o.count - o.want,
      age: (o) => o.avgAge,
      exp: (o) => o.expiring,
      cap: (o) => o.cap,
      next: (o) => o.delta,
      tier: (o) => TIER_ORDER[o.tier],
    },
    { key: 'pos', dir: 'asc' },
    ['pos', 'rank', 'tier'],
  );
  const th = { sort, onSort };
  if (!outlook.length) return <Empty>No players.</Empty>;
  return (
    <Card title="Position detail" subtitle="Click a row to see the players · next season assumes expiring contracts aren't renewed" pad={false}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <SortTh k="pos" {...th}>
                Position
              </SortTh>
              <SortTh k="grade" {...th} className="w-40">
                Starters
              </SortTh>
              <SortTh k="rank" {...th} className="w-36">
                League rank
              </SortTh>
              <SortTh k="depth" {...th} className="w-36">
                Depth
              </SortTh>
              <SortTh k="age" {...th} num className="w-24">
                Avg age
              </SortTh>
              <SortTh k="exp" {...th} num className="w-24">
                Expiring
              </SortTh>
              <SortTh k="cap" {...th} num className="w-28">
                Cap
              </SortTh>
              <SortTh k="next" {...th} className="w-32">
                Next season
              </SortTh>
              <SortTh k="tier" {...th} className="w-24">
                Outlook
              </SortTh>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((o) => (
              <tr key={o.pos} className="row-click" onClick={() => onPickPos(o.pos)}>
                <td>
                  <span className="font-medium text-fg">{o.pos}</span>
                  <span className="ml-2 text-xs text-faint">{posName(l, o.pos)}</span>
                </td>
                <td>
                  <Grade e={o.starterGrade} />
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <span className="w-9 tabular">{ordinal(o.rank)}</span>
                    <div className="w-16">
                      <RankBar rank={o.rank} tier={o.tier} />
                    </div>
                  </div>
                </td>
                <td>
                  <span className={cx('tabular', o.count < o.want - 1 ? 'text-warn' : 'text-muted')}>
                    {o.count}/{o.want}
                  </span>
                  {o.bestBackup && (
                    <span className="ml-2">
                      <BackupGrade e={o.bestBackup} />
                    </span>
                  )}
                </td>
                <td className="num">{o.avgAge ? o.avgAge.toFixed(1) : '—'}</td>
                <td className={cx('num', o.expiring > 0 ? 'text-warn' : 'text-faint')}>{o.expiring || '—'}</td>
                <td className="num text-muted">{money(o.cap)}</td>
                <td>
                  <span className={cx('mr-2 font-semibold', gradeTone(playerGrade(o.nextGrade)))}>{playerGrade(o.nextGrade)}</span>
                  <Trend delta={o.delta} />
                </td>
                <td>
                  <Badge tone={TIER[o.tier].tone}>{TIER[o.tier].label}</Badge>
                </td>
                <td className="min-w-64 !whitespace-normal text-xs text-muted">{o.risks.join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function BackupGrade({ e }: { e: Estimate }) {
  const g = gradeInfo(e);
  return (
    <span className="text-xs text-faint">
      backup <span className={cx('font-medium', gradeTone(g.letter))}>{g.letter}</span>
    </span>
  );
}
