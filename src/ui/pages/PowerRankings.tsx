import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { lastPlayedWeek, powerRankings, type PowerRow } from '../../engine/season/power';
import { useDerived, useLeague } from '../../store/store';
import { TeamChip } from '../components/bits';
import { Card, cx, PageHeader, Select, SortTh, useSort } from '../components/ui';
import { useGo } from '../crumbs';
import { teamName } from '../view';

const weekLabel = (w: number) => (w === 0 ? 'Preseason' : w <= 18 ? `Week ${w}` : (['Wild Card', 'Divisional', 'Conference', 'Final'][w - 19] ?? `Week ${w}`));
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

interface Row extends PowerRow {
  move: number | null; // places gained since the previous week (null when there's nothing to compare)
}

type Key = 'rank' | 'move' | 'team' | 'record' | 'score' | 'margin' | 'sos' | 'diff' | 'roster';

export function PowerRankings() {
  const l = useLeague();
  const go = useGo();
  const last = useDerived(() => lastPlayedWeek(l), []);
  const [picked, setPicked] = useState<number | null>(null);
  const weeks = useDerived(() => [0, ...new Set(l.games.filter((g) => g.played).map((g) => g.week))].sort((a, b) => a - b), []);
  const week = picked !== null && weeks.includes(picked) ? picked : last;
  const prevWeek = weeks[weeks.indexOf(week) - 1];

  const rows = useDerived<Row[]>(() => {
    const now = powerRankings(l, week);
    const prev = prevWeek === undefined ? null : new Map(powerRankings(l, prevWeek).map((r) => [r.teamId, r.rank]));
    return now.map((r) => ({ ...r, move: prev ? prev.get(r.teamId)! - r.rank : null }));
  }, [week, prevWeek]);

  const { sorted, sort, onSort } = useSort<Row, Key>(
    rows,
    {
      rank: (r) => r.rank,
      move: (r) => r.move ?? 0,
      team: (r) => teamName(l.teams[r.teamId]!),
      record: (r) => r.w + r.t / 2 - r.l,
      score: (r) => r.score,
      margin: (r) => r.margin,
      sos: (r) => r.sos,
      diff: (r) => r.pf - r.pa,
      roster: (r) => -r.rosterRank,
    },
    { key: 'rank', dir: 'asc' },
    ['rank', 'team'],
  );
  const th = { sort, onSort };

  const myId = l.career ? (l.players[l.career.playerId]?.teamId ?? -1) : l.userTeamId; // a career player's team (§13)
  const mine = rows.find((r) => r.teamId === myId);
  const movers = rows.filter((r) => r.move !== null).sort((a, b) => b.move! - a.move! || a.rank - b.rank);
  const riser = movers[0];
  const faller = movers.at(-1);
  const tiles: [string, string, string][] = [
    mine
      ? ['Your rank', `#${mine.rank}`, mine.move ? `${mine.move > 0 ? 'Up' : 'Down'} ${Math.abs(mine.move)} from ${weekLabel(prevWeek!)}` : `Roster read #${mine.rosterRank}`]
      : ['Your rank', '—', 'No team'],
    ['Biggest riser', riser?.move ? teamName(l.teams[riser.teamId]!) : '—', riser?.move ? `Up ${riser.move} to #${riser.rank}` : 'No movement yet'],
    ['Biggest faller', faller?.move ? teamName(l.teams[faller.teamId]!) : '—', faller?.move ? `Down ${-faller.move} to #${faller.rank}` : 'No movement yet'],
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Power rankings"
        description="Media consensus. Starts from the public read of each roster and shifts toward results (schedule-adjusted margin and record) as games are played."
        actions={weeks.length > 1 && <Select value={week} onChange={setPicked} width="w-40" options={weeks.map((w) => ({ value: w, label: weekLabel(w) }))} />}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {tiles.map(([k, v, sub]) => (
          <Card key={k}>
            <div className="text-xs text-faint">{k}</div>
            <div className="mt-1 truncate text-xl font-semibold text-fg tabular">{v}</div>
            <div className="mt-0.5 text-xs text-muted">{sub}</div>
          </Card>
        ))}
      </div>
      <Card title={weekLabel(week)} subtitle={week === 0 ? 'Roster read only' : undefined} pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh k="rank" {...th} num className="w-14">
                  #
                </SortTh>
                <SortTh k="move" {...th} num className="w-16">
                  Move
                </SortTh>
                <SortTh k="team" {...th}>
                  Team
                </SortTh>
                <SortTh k="record" {...th} num className="w-20">
                  W-L-T
                </SortTh>
                <SortTh k="score" {...th} num className="w-20">
                  Rating
                </SortTh>
                <SortTh k="margin" {...th} num className="w-20">
                  Margin
                </SortTh>
                <SortTh k="sos" {...th} num className="w-20">
                  SOS
                </SortTh>
                <SortTh k="diff" {...th} num className="w-20">
                  Pt diff
                </SortTh>
                <SortTh k="roster" {...th} num className="w-20">
                  Roster
                </SortTh>
                <th className="w-28">Last 5</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.teamId} className={cx('row-click', r.teamId === myId && 'row-selected')} onClick={() => go(`/team/${r.teamId}`)}>
                  <td className="num font-semibold">{r.rank}</td>
                  <td className="num">
                    <Move n={r.move} />
                  </td>
                  <td className="truncate">
                    <TeamChip t={l.teams[r.teamId]!} full />
                  </td>
                  <td className="num">
                    {r.w}-{r.l}
                    {r.t ? `-${r.t}` : ''}
                  </td>
                  <td className="num font-medium">{signed(r.score)}</td>
                  <td className="num text-muted">{r.w + r.l + r.t ? signed(r.margin) : '—'}</td>
                  <td className="num text-muted">{r.w + r.l + r.t ? signed(r.sos) : '—'}</td>
                  <td className={cx('num', r.pf > r.pa ? 'text-good' : r.pf < r.pa ? 'text-bad' : 'text-muted')}>
                    {r.w + r.l + r.t ? `${r.pf > r.pa ? '+' : ''}${r.pf - r.pa}` : '—'}
                  </td>
                  <td className="num text-muted">#{r.rosterRank}</td>
                  <td>
                    <Form results={r.results.slice(-5)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-faint">
        Rating, Margin and SOS are in points per game against an average team. Margin caps each game's score difference and adjusts for opponents; SOS is the average opponent
        margin. Roster is the media's rank of each starting lineup. Earlier weeks are re-ranked with today's rosters.
      </p>
    </div>
  );
}

function Move({ n }: { n: number | null }) {
  if (!n) return <span className="text-faint">—</span>;
  const I = n > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cx('inline-flex items-center gap-0.5', n > 0 ? 'text-good' : 'text-bad')}>
      <I size={12} />
      {Math.abs(n)}
    </span>
  );
}

function Form({ results }: { results: string }) {
  if (!results) return <span className="text-faint">—</span>;
  return (
    <span className="inline-flex gap-1 text-xs font-medium tabular">
      {[...results].map((c, i) => (
        <span key={i} className={c === 'W' ? 'text-good' : c === 'L' ? 'text-bad' : 'text-muted'}>
          {c}
        </span>
      ))}
    </span>
  );
}
