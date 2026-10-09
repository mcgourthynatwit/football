// Baseball's team stats (sport UI: TeamStats): the season's record and rate lines from the club's box scores, its
// hitters and pitchers (sortable), and the game log.
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { asTeamId, type TeamId } from '../../../engine/ids';
import type { Game } from '../../../engine/types';
import { useDerived, useLeague, useStore } from '../../../store/store';
import { Pos, TeamChip } from '../../../ui/components/bits';
import { CompareCheck, CompareHeader } from '../../../ui/components/Compare';
import { Card, cx, Empty, PageHeader, SortTh, Tabs, useSort } from '../../../ui/components/ui';
import { useGo } from '../../../ui/crumbs';
import { TeamShell } from '../../../ui/pages/TeamPages';
import { pname, teamName } from '../../../ui/view';
import { ip } from '../display';
import { emptyLine } from '../match/game';
import { bbBox, type StatLine } from '../types';

type Tab = 'batting' | 'pitching' | 'log';
type Line = StatLine & { name: string; pos: string };
interface Totals {
  games: number;
  w: number;
  l: number;
  rs: number;
  ra: number;
  bat: StatLine;
  pitch: StatLine;
}

const rate3 = (a: number, b: number) => (b ? (a / b).toFixed(3).replace(/^0/, '') : '—');
const obp = (s: StatLine) => rate3(s.h + s.bb + s.hbp, s.ab + s.bb + s.hbp);
const slg = (s: StatLine) => rate3(s.h + s.d2 + 2 * s.d3 + 3 * s.hr, s.ab);
const eraOf = (s: StatLine) => (s.outs ? ((27 * s.er) / s.outs).toFixed(2) : '—');
const whip = (s: StatLine) => (s.outs ? ((3 * (s.ha + s.bba)) / s.outs).toFixed(2) : '—');
const num = (x: string) => (x === '—' ? -1 : Number(x.startsWith('.') ? `0${x}` : x));

const STAT_KEYS = Object.keys(emptyLine()) as (keyof StatLine)[];
function add(into: StatLine, s: StatLine) {
  for (const k of STAT_KEYS) into[k] += s[k];
}

/** The club's season from its box scores: totals and per-player lines (only what it did in this uniform). */
function seasonOf(games: Game[], tid: TeamId) {
  const lines: Record<number, Line> = {};
  const t: Totals = { games: 0, w: 0, l: 0, rs: 0, ra: 0, bat: emptyLine() as StatLine, pitch: emptyLine() as StatLine };
  for (const g of games) {
    const side: 0 | 1 = g.home === tid ? 0 : 1;
    const box = bbBox(g.box!);
    t.games++;
    t.rs += g.score![side];
    t.ra += g.score![side === 0 ? 1 : 0];
    if (g.score![side] > g.score![side === 0 ? 1 : 0]) t.w++;
    else t.l++;
    for (const id in box.players) {
      const s = box.players[id]!;
      if (s.side !== side) continue;
      const line = (lines[Number(id)] ??= { ...(emptyLine() as StatLine), name: s.name, pos: s.pos });
      add(line, s); // the box line carries gp 1 for a game he played in
      if (s.pa) add(t.bat, s);
      if (s.bf) add(t.pitch, s);
    }
  }
  return { lines, totals: t };
}

export function TeamStats() {
  const l = useLeague();
  const { teamId } = useParams();
  const tid = teamId !== undefined ? asTeamId(Number(teamId)) : l.userTeamId;
  const team = l.teams[tid]!;
  const [tab, setTab] = useState<Tab>('batting');
  const games = useDerived(() => l.games.filter((g) => g.played && g.box && (g.home === tid || g.away === tid)).sort((a, b) => a.week - b.week || a.id - b.id), [tid]);
  const { lines, totals } = useDerived(() => seasonOf(games, tid), [games]);
  const rows = Object.entries(lines).map(([id, s]) => ({ id: Number(id), s }));

  const body =
    games.length === 0 ? (
      <Card>
        <Empty>No games played yet this season. Box scores are only kept for the current season.</Empty>
      </Card>
    ) : (
      <>
        <Summary t={totals} />
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'batting', label: 'Batting', count: rows.filter((r) => r.s.pa > 0).length },
            { value: 'pitching', label: 'Pitching', count: rows.filter((r) => r.s.bf > 0).length },
            { value: 'log', label: 'Game log', count: games.length },
          ]}
        />
        {tab === 'batting' && <StatTable rows={rows.filter((r) => r.s.pa > 0)} cols={BATTING} initial="pa" tid={tid} />}
        {tab === 'pitching' && <StatTable rows={rows.filter((r) => r.s.bf > 0)} cols={PITCHING} initial="outs" tid={tid} />}
        {tab === 'log' && <GameLog games={games} tid={tid} />}
      </>
    );

  if (teamId !== undefined)
    return (
      <TeamShell tid={tid} section="stats">
        <div className="flex flex-col gap-4">{body}</div>
      </TeamShell>
    );
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Team stats" description={`${teamName(team)} · ${l.season} season`} />
      {body}
    </div>
  );
}

function Summary({ t }: { t: Totals }) {
  const diff = t.rs - t.ra;
  const tiles: [string, ReactNode, string][] = [
    ['Record', `${t.w}-${t.l}`, `${t.games} game${t.games === 1 ? '' : 's'}`],
    ['Runs per game', `${(t.rs / t.games).toFixed(2)} – ${(t.ra / t.games).toFixed(2)}`, `${diff >= 0 ? '+' : ''}${diff} run differential`],
    ['Batting', `${rate3(t.bat.h, t.bat.ab)} / ${obp(t.bat)} / ${slg(t.bat)}`, `${t.bat.hr} HR · ${t.bat.sb} SB`],
    ['Pitching', `${eraOf(t.pitch)} ERA`, `${whip(t.pitch)} WHIP · ${t.pitch.ka} SO`],
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map(([k, v, sub]) => (
        <Card key={k}>
          <div className="text-xs text-faint">{k}</div>
          <div className="mt-1 text-xl font-semibold text-fg tabular">{v}</div>
          <div className="mt-0.5 text-xs text-muted">{sub}</div>
        </Card>
      ))}
    </div>
  );
}

interface Col {
  key: string;
  label: string;
  get: (s: Line) => number;
  fmt?: (s: Line) => string;
}
const BATTING: Col[] = [
  { key: 'gp', label: 'G', get: (s) => s.gp },
  { key: 'pa', label: 'PA', get: (s) => s.pa },
  { key: 'avg', label: 'AVG', get: (s) => num(rate3(s.h, s.ab)), fmt: (s) => rate3(s.h, s.ab) },
  { key: 'obp', label: 'OBP', get: (s) => num(obp(s)), fmt: obp },
  { key: 'slg', label: 'SLG', get: (s) => num(slg(s)), fmt: slg },
  { key: 'hr', label: 'HR', get: (s) => s.hr },
  { key: 'rbi', label: 'RBI', get: (s) => s.rbi },
  { key: 'r', label: 'R', get: (s) => s.r },
  { key: 'sb', label: 'SB', get: (s) => s.sb },
  { key: 'bb', label: 'BB', get: (s) => s.bb },
  { key: 'so', label: 'SO', get: (s) => s.so },
];
const PITCHING: Col[] = [
  { key: 'gp', label: 'G', get: (s) => s.gp },
  { key: 'gs', label: 'GS', get: (s) => s.gs },
  { key: 'w', label: 'W', get: (s) => s.w },
  { key: 'l', label: 'L', get: (s) => s.l },
  { key: 'sv', label: 'SV', get: (s) => s.sv },
  { key: 'outs', label: 'IP', get: (s) => s.outs, fmt: (s) => ip(s.outs) },
  { key: 'era', label: 'ERA', get: (s) => -num(eraOf(s)), fmt: eraOf },
  { key: 'whip', label: 'WHIP', get: (s) => -num(whip(s)), fmt: whip },
  { key: 'ka', label: 'SO', get: (s) => s.ka },
  { key: 'bba', label: 'BB', get: (s) => s.bba },
  { key: 'hra', label: 'HR', get: (s) => s.hra },
];

type Row = { id: number; s: Line };

function StatTable({ rows, cols, initial, tid }: { rows: Row[]; cols: Col[]; initial: string; tid: TeamId }) {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const get: Record<string, (r: Row) => number | string> = { name: (r) => l.players[r.id]?.last ?? r.s.name };
  for (const c of cols) get[c.key] = (r) => c.get(r.s);
  const { sorted, sort, onSort } = useSort<Row, string>(rows, get, { key: initial, dir: 'desc' }, ['name']);
  const th = { sort, onSort };
  return (
    <Card pad={false}>
      <div className="overflow-x-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-9" />
            <col className="w-56" />
            {cols.map((c) => (
              <col key={c.key} className="w-14" />
            ))}
          </colgroup>
          <thead>
            <tr>
              <CompareHeader />
              <SortTh k="name" {...th}>
                Player
              </SortTh>
              {cols.map((c) => (
                <SortTh key={c.key} k={c.key} {...th} num>
                  {c.label}
                </SortTh>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const p = l.players[r.id];
              const gone = p?.teamId !== tid;
              return (
                <tr key={r.id} className="row-click" onClick={() => open(r.id)}>
                  <CompareCheck id={r.id} />
                  <td className="truncate">
                    <Pos>{r.s.pos}</Pos>
                    <span className={gone ? 'text-muted' : 'font-medium text-fg'}>{p ? pname(p) : r.s.name}</span>
                    {gone && <span className="ml-2 text-xs text-faint">Former</span>}
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className="num">
                      {c.fmt ? c.fmt(r.s) : c.get(r.s)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function GameLog({ games, tid }: { games: Game[]; tid: TeamId }) {
  const l = useLeague();
  const go = useGo();
  return (
    <Card pad={false}>
      <div className="max-h-[70vh] overflow-y-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-16">Week</th>
              <th>Opponent</th>
              <th className="w-24">Result</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const side = g.home === tid ? 0 : 1;
              const opp = l.teams[side === 0 ? g.away : g.home]!;
              const won = g.score![side] > g.score![side === 0 ? 1 : 0];
              return (
                <tr key={g.id} className="row-click" onClick={() => go(`/game/${g.id}`)}>
                  <td className="text-muted">{g.playoffRound ? 'Post' : g.week}</td>
                  <td>
                    <span className="mr-1.5 text-faint">{side === 0 ? 'vs' : 'at'}</span>
                    <TeamChip t={opp} />
                  </td>
                  <td className={cx('tabular', won ? 'text-good' : 'text-bad')}>
                    {won ? 'W' : 'L'} {g.score![side]}-{g.score![side === 0 ? 1 : 0]}
                    {g.ot ? <span className="ml-1 text-xs text-faint">({g.box ? bbBox(g.box).innings[0].length : ''})</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
