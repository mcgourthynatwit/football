import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { teamGames, teamPlayerLines, teamTotals, type GameScope, type TeamGame, type TeamPlayerLine, type TeamTotals } from '../team-stats';
import { useDerived, useLeague, useStore } from '../../../store/store';
import { Pos, TeamChip } from '../../../ui/components/bits';
import { CompareCheck, CompareHeader } from '../../../ui/components/Compare';
import { Badge, Card, cx, Empty, PageHeader, Segmented, SortTh, Tabs, useSort } from '../../../ui/components/ui';
import { useGo } from '../../../ui/crumbs';
import { pname, teamName } from '../../../ui/view';
import { TeamShell } from '../../../ui/pages/TeamPages';
import type { TeamBox } from '../types';
import { asTeamId, type TeamId } from '../../../engine/ids';

type Tab = 'team' | 'log' | 'players';

const rate = (a: number, b: number) => (b ? a / b : 0);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const wkLabel = (w: number) => (w <= 18 ? String(w) : (['WC', 'DIV', 'CONF', 'FINAL'][w - 19] ?? String(w)));

/** Standard passer rating (four components, each capped to 0–2.375). */
function passerRating(s: TeamPlayerLine): number {
  if (!s.pa) return 0;
  const c = (x: number) => Math.max(0, Math.min(2.375, x));
  const a = c((s.pc / s.pa - 0.3) * 5);
  const b = c((s.py / s.pa - 3) * 0.25);
  const t = c((s.ptd / s.pa) * 20);
  const i = c(2.375 - (s.pint / s.pa) * 25);
  return ((a + b + t + i) / 6) * 100;
}

export function TeamStats() {
  const l = useLeague();
  const { teamId } = useParams();
  const tid = teamId !== undefined ? asTeamId(Number(teamId)) : l.userTeamId;
  const team = l.teams[tid]!;
  const [tab, setTab] = useState<Tab>('team');
  const [scope, setScope] = useState<GameScope>('regular');
  const hasPlayoffs = useDerived(() => teamGames(l.games, tid, 'playoffs').length > 0, [tid]);
  const effScope = hasPlayoffs ? scope : 'regular';
  const games = useDerived(() => teamGames(l.games, tid, effScope), [tid, effScope]);
  const lines = useDerived(() => teamPlayerLines(games), [games]);
  const totals = useDerived(() => teamTotals(games), [games]);
  // League ranks only make sense over the regular season, where every team plays the same count.
  const league = useDerived(() => (effScope === 'regular' ? l.teams.map((t) => teamTotals(teamGames(l.games, t.id, 'regular'))).filter((t) => t.games > 0) : null), [effScope]);

  const scopePicker = hasPlayoffs && (
    <Segmented
      value={scope}
      onChange={setScope}
      options={[
        { value: 'regular', label: 'Regular season' },
        { value: 'playoffs', label: 'Playoffs' },
        { value: 'all', label: 'All' },
      ]}
    />
  );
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
            { value: 'team', label: 'Team' },
            { value: 'log', label: 'Game log', count: games.length },
            { value: 'players', label: 'Players', count: Object.keys(lines).length },
          ]}
        />
        {tab === 'team' && <TeamTable t={totals} league={league} />}
        {tab === 'log' && <GameLog games={games} />}
        {tab === 'players' && <PlayerTables lines={lines} tid={tid} />}
      </>
    );

  if (teamId !== undefined)
    return (
      <TeamShell tid={tid} section="stats" actions={scopePicker}>
        <div className="flex flex-col gap-4">{body}</div>
      </TeamShell>
    );
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Team stats" description={`${teamName(team)} · ${l.season} season`} actions={scopePicker} />
      {body}
    </div>
  );
}

function Summary({ t }: { t: TeamTotals }) {
  const diff = t.pf - t.pa;
  const margin = t.them.turnovers - t.us.turnovers;
  const tiles: [string, ReactNode, string][] = [
    ['Record', `${t.w}-${t.l}${t.t ? `-${t.t}` : ''}`, `${t.games} games`],
    ['Points per game', `${rate(t.pf, t.games).toFixed(1)} – ${rate(t.pa, t.games).toFixed(1)}`, `${diff >= 0 ? '+' : ''}${diff} differential`],
    ['Yards per game', `${rate(t.us.yards, t.games).toFixed(1)} – ${rate(t.them.yards, t.games).toFixed(1)}`, 'gained – allowed'],
    [
      'Turnover margin',
      <span className={margin > 0 ? 'text-good' : margin < 0 ? 'text-bad' : undefined}>{`${margin > 0 ? '+' : ''}${margin}`}</span>,
      `${t.them.turnovers} takeaways · ${t.us.turnovers} giveaways`,
    ],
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

// ---------- Team vs opponents ----------

interface StatDef {
  label: string;
  val: (b: TeamBox, pts: number, games: number) => number;
  fmt: (n: number) => string;
  higherBetter: boolean; // from the offense's point of view; the defense column ranks the reverse
  noRank?: boolean;
}

const f1 = (n: number) => n.toFixed(1);
const fPct = (n: number) => `${(n * 100).toFixed(1)}%`;

const STAT_GROUPS: { title: string; rows: StatDef[] }[] = [
  {
    title: 'Scoring',
    rows: [
      { label: 'Points per game', val: (_b, p, g) => rate(p, g), fmt: f1, higherBetter: true },
      { label: 'Red zone TD rate', val: (b) => rate(b.rzTd, b.rzAtt), fmt: fPct, higherBetter: true },
      { label: 'Field goals', val: (b) => rate(b.fgm, b.fga), fmt: fPct, higherBetter: true },
    ],
  },
  {
    title: 'Offense',
    rows: [
      { label: 'Yards per game', val: (b, _p, g) => rate(b.yards, g), fmt: f1, higherBetter: true },
      { label: 'Yards per play', val: (b) => rate(b.yards, b.plays), fmt: (n) => n.toFixed(2), higherBetter: true },
      { label: 'First downs per game', val: (b, _p, g) => rate(b.firstDowns, g), fmt: f1, higherBetter: true },
      { label: '3rd down conversion', val: (b) => rate(b.thirdConv, b.thirdAtt), fmt: fPct, higherBetter: true },
      { label: '4th down conversion', val: (b) => rate(b.fourthConv, b.fourthAtt), fmt: fPct, higherBetter: true },
      { label: 'Time of possession', val: (b, _p, g) => rate(b.top, g), fmt: clock, higherBetter: true },
    ],
  },
  {
    title: 'Passing',
    rows: [
      { label: 'Pass yards per game', val: (b, _p, g) => rate(b.passYds, g), fmt: f1, higherBetter: true },
      { label: 'Completion rate', val: (b) => rate(b.passCmp, b.passAtt), fmt: fPct, higherBetter: true },
      { label: 'Attempts per game', val: (b, _p, g) => rate(b.passAtt, g), fmt: f1, higherBetter: true, noRank: true },
      { label: 'Sacked per game', val: (b, _p, g) => rate(b.sacked, g), fmt: f1, higherBetter: false },
      { label: 'Interceptions thrown', val: (b) => b.ints, fmt: String, higherBetter: false },
    ],
  },
  {
    title: 'Rushing',
    rows: [
      { label: 'Rush yards per game', val: (b, _p, g) => rate(b.rushYds, g), fmt: f1, higherBetter: true },
      { label: 'Yards per carry', val: (b) => rate(b.rushYds, b.rushAtt), fmt: (n) => n.toFixed(2), higherBetter: true },
      { label: 'Carries per game', val: (b, _p, g) => rate(b.rushAtt, g), fmt: f1, higherBetter: true, noRank: true },
    ],
  },
  {
    title: 'Ball security & discipline',
    rows: [
      { label: 'Turnovers', val: (b) => b.turnovers, fmt: String, higherBetter: false },
      { label: 'Fumbles lost', val: (b) => b.fumLost, fmt: String, higherBetter: false },
      { label: 'Penalties per game', val: (b, _p, g) => rate(b.penalties, g), fmt: f1, higherBetter: false, noRank: true },
      { label: 'Penalty yards per game', val: (b, _p, g) => rate(b.penYds, g), fmt: f1, higherBetter: false, noRank: true },
    ],
  },
];

const ours = (d: StatDef, t: TeamTotals) => d.val(t.us, t.pf, t.games);
const theirs = (d: StatDef, t: TeamTotals) => d.val(t.them, t.pa, t.games);

/** 1 = best. Ties share the better rank. */
function rankOf(v: number, all: number[], higherBetter: boolean) {
  return 1 + all.filter((x) => (higherBetter ? x > v : x < v)).length;
}

function RankCell({ r, n }: { r: number | null; n: number }) {
  if (r === null) return <td className="num text-faint">—</td>;
  const tone = r <= Math.round(n / 4) ? 'text-good' : r > n - Math.round(n / 4) ? 'text-bad' : 'text-muted';
  return <td className={cx('num text-xs', tone)}>{r}</td>;
}

function TeamTable({ t, league }: { t: TeamTotals; league: TeamTotals[] | null }) {
  const n = league?.length ?? 0;
  return (
    <Card pad={false}>
      <div className="overflow-x-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col />
            <col className="w-28" />
            <col className="w-14" />
            <col className="w-28" />
            <col className="w-14" />
          </colgroup>
          {STAT_GROUPS.map((g, gi) => (
            <tbody key={g.title}>
              <tr>
                <th className={cx(gi > 0 && 'border-t border-line')}>{g.title}</th>
                <th className={cx('num', gi > 0 && 'border-t border-line')}>Team</th>
                <th className={cx('num', gi > 0 && 'border-t border-line')}>{league ? 'Rk' : ''}</th>
                <th className={cx('num', gi > 0 && 'border-t border-line')}>Opponents</th>
                <th className={cx('num', gi > 0 && 'border-t border-line')}>{league ? 'Rk' : ''}</th>
              </tr>
              {g.rows.map((d) => {
                const us = ours(d, t);
                const them = theirs(d, t);
                const ranked = league && !d.noRank;
                return (
                  <tr key={d.label}>
                    <td className="text-muted">{d.label}</td>
                    <td className="num font-medium">{d.fmt(us)}</td>
                    {league ? (
                      <RankCell
                        r={
                          ranked
                            ? rankOf(
                                us,
                                league.map((x) => ours(d, x)),
                                d.higherBetter,
                              )
                            : null
                        }
                        n={n}
                      />
                    ) : (
                      <td />
                    )}
                    <td className="num">{d.fmt(them)}</td>
                    {league ? (
                      <RankCell
                        r={
                          ranked
                            ? rankOf(
                                them,
                                league.map((x) => theirs(d, x)),
                                !d.higherBetter,
                              )
                            : null
                        }
                        n={n}
                      />
                    ) : (
                      <td />
                    )}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

// ---------- Game log ----------

type LogCol = 'wk' | 'opp' | 'res' | 'yds' | 'pass' | 'rush' | 'fd' | 'third' | 'to' | 'oyds' | 'take' | 'top';

function GameLog({ games }: { games: TeamGame[] }) {
  const l = useLeague();
  const go = useGo();
  const { sorted, sort, onSort } = useSort<TeamGame, LogCol>(
    games,
    {
      wk: (g) => g.game.week,
      opp: (g) => l.teams[g.opp]!.abbrev,
      res: (g) => g.pf - g.pa,
      yds: (g) => g.us.yards,
      pass: (g) => g.us.passYds,
      rush: (g) => g.us.rushYds,
      fd: (g) => g.us.firstDowns,
      third: (g) => rate(g.us.thirdConv, g.us.thirdAtt),
      to: (g) => g.us.turnovers,
      oyds: (g) => g.them.yards,
      take: (g) => g.them.turnovers,
      top: (g) => g.us.top,
    },
    { key: 'wk', dir: 'asc' },
    ['wk', 'opp'],
  );
  const th = { sort, onSort };
  return (
    <Card pad={false}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <SortTh k="wk" {...th} className="w-16">
                Wk
              </SortTh>
              <SortTh k="opp" {...th}>
                Opponent
              </SortTh>
              <SortTh k="res" {...th} num className="w-32">
                Result
              </SortTh>
              <SortTh k="yds" {...th} num className="w-16">
                Yds
              </SortTh>
              <SortTh k="pass" {...th} num className="w-24">
                Pass
              </SortTh>
              <SortTh k="rush" {...th} num className="w-24">
                Rush
              </SortTh>
              <SortTh k="fd" {...th} num className="w-14">
                1st
              </SortTh>
              <SortTh k="third" {...th} num className="w-16">
                3rd
              </SortTh>
              <SortTh k="to" {...th} num className="w-14">
                TO
              </SortTh>
              <SortTh k="oyds" {...th} num className="w-20">
                Opp yds
              </SortTh>
              <SortTh k="take" {...th} num className="w-16">
                Take
              </SortTh>
              <SortTh k="top" {...th} num className="w-16">
                TOP
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {sorted.map((g) => {
              const res = g.pf > g.pa ? 'W' : g.pf < g.pa ? 'L' : 'T';
              return (
                <tr key={g.game.id} className="row-click" onClick={() => go(`/game/${g.game.id}`)}>
                  <td className="text-faint">{wkLabel(g.game.week)}</td>
                  <td>
                    <span className="inline-flex items-center gap-2">
                      <span className="w-4 text-muted">{g.side === 0 ? 'vs' : 'at'}</span>
                      <TeamChip t={l.teams[g.opp]!} full />
                    </span>
                  </td>
                  <td className="num">
                    <span className="inline-flex items-center gap-2">
                      <Badge tone={res === 'W' ? 'good' : res === 'L' ? 'bad' : 'neutral'}>{res}</Badge>
                      <span className="font-medium">
                        {g.pf}–{g.pa}
                      </span>
                      {g.game.ot && <span className="text-xs text-faint">OT</span>}
                    </span>
                  </td>
                  <td className="num">{g.us.yards}</td>
                  <td className="num text-muted">
                    {g.us.passCmp}/{g.us.passAtt} · {g.us.passYds}
                  </td>
                  <td className="num text-muted">
                    {g.us.rushAtt} · {g.us.rushYds}
                  </td>
                  <td className="num text-muted">{g.us.firstDowns}</td>
                  <td className="num text-muted">
                    {g.us.thirdConv}/{g.us.thirdAtt}
                  </td>
                  <td className={cx('num', g.us.turnovers > 0 ? 'text-bad' : 'text-muted')}>{g.us.turnovers}</td>
                  <td className="num">{g.them.yards}</td>
                  <td className={cx('num', g.them.turnovers > 0 ? 'text-good' : 'text-muted')}>{g.them.turnovers}</td>
                  <td className="num text-muted">{clock(g.us.top)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ---------- Player stats ----------

type Row = { id: number; s: TeamPlayerLine };

interface ColDef {
  key: string;
  label: string;
  get: (s: TeamPlayerLine) => number;
  fmt?: (s: TeamPlayerLine) => string;
}

const avg = (a: number, b: number) => (b ? (a / b).toFixed(1) : '—');

const PLAYER_GROUPS: { title: string; has: (s: TeamPlayerLine) => boolean; initial: string; cols: ColDef[] }[] = [
  {
    title: 'Passing',
    has: (s) => s.pa > 0,
    initial: 'py',
    cols: [
      { key: 'gp', label: 'GP', get: (s) => s.gp },
      { key: 'pc', label: 'Cmp', get: (s) => s.pc },
      { key: 'pa', label: 'Att', get: (s) => s.pa },
      { key: 'pct', label: 'Pct', get: (s) => rate(s.pc, s.pa), fmt: (s) => pct(s.pc, s.pa) },
      { key: 'py', label: 'Yds', get: (s) => s.py },
      { key: 'ypa', label: 'Y/A', get: (s) => rate(s.py, s.pa), fmt: (s) => avg(s.py, s.pa) },
      { key: 'ptd', label: 'TD', get: (s) => s.ptd },
      { key: 'pint', label: 'Int', get: (s) => s.pint },
      { key: 'sk', label: 'Sk', get: (s) => s.sk },
      { key: 'rate', label: 'Rate', get: passerRating, fmt: (s) => passerRating(s).toFixed(1) },
    ],
  },
  {
    title: 'Rushing',
    has: (s) => s.ra > 0,
    initial: 'ry',
    cols: [
      { key: 'gp', label: 'GP', get: (s) => s.gp },
      { key: 'ra', label: 'Car', get: (s) => s.ra },
      { key: 'ry', label: 'Yds', get: (s) => s.ry },
      { key: 'ypc', label: 'Avg', get: (s) => rate(s.ry, s.ra), fmt: (s) => avg(s.ry, s.ra) },
      { key: 'rtd', label: 'TD', get: (s) => s.rtd },
      { key: 'fum', label: 'Fum', get: (s) => s.fum },
    ],
  },
  {
    title: 'Receiving',
    has: (s) => s.tg > 0,
    initial: 'recy',
    cols: [
      { key: 'gp', label: 'GP', get: (s) => s.gp },
      { key: 'tg', label: 'Tgt', get: (s) => s.tg },
      { key: 'rec', label: 'Rec', get: (s) => s.rec },
      { key: 'recy', label: 'Yds', get: (s) => s.recy },
      { key: 'ypr', label: 'Avg', get: (s) => rate(s.recy, s.rec), fmt: (s) => avg(s.recy, s.rec) },
      { key: 'rectd', label: 'TD', get: (s) => s.rectd },
    ],
  },
  {
    title: 'Defense',
    has: (s) => s.tkl + s.sacks + s.dint + s.pd + s.ff > 0,
    initial: 'tkl',
    cols: [
      { key: 'gp', label: 'GP', get: (s) => s.gp },
      { key: 'tkl', label: 'Tkl', get: (s) => s.tkl },
      { key: 'sacks', label: 'Sck', get: (s) => s.sacks },
      { key: 'dint', label: 'Int', get: (s) => s.dint },
      { key: 'pd', label: 'PD', get: (s) => s.pd },
      { key: 'ff', label: 'FF', get: (s) => s.ff },
    ],
  },
  {
    title: 'Kicking',
    has: (s) => s.fga + s.xpa > 0,
    initial: 'fgm',
    cols: [
      { key: 'fgm', label: 'FGM', get: (s) => s.fgm },
      { key: 'fga', label: 'FGA', get: (s) => s.fga },
      { key: 'fgp', label: 'FG%', get: (s) => rate(s.fgm, s.fga), fmt: (s) => pct(s.fgm, s.fga) },
      { key: 'xpm', label: 'XPM', get: (s) => s.xpm },
      { key: 'xpa', label: 'XPA', get: (s) => s.xpa },
    ],
  },
  {
    title: 'Punting',
    has: (s) => s.pun > 0,
    initial: 'puny',
    cols: [
      { key: 'pun', label: 'Punts', get: (s) => s.pun },
      { key: 'puny', label: 'Yds', get: (s) => s.puny },
      { key: 'pavg', label: 'Avg', get: (s) => rate(s.puny, s.pun), fmt: (s) => avg(s.puny, s.pun) },
    ],
  },
];

function PlayerTables({ lines, tid }: { lines: Record<number, TeamPlayerLine>; tid: TeamId }) {
  const rows: Row[] = Object.entries(lines).map(([id, s]) => ({ id: Number(id), s }));
  return (
    <div className="flex flex-col gap-4">
      {PLAYER_GROUPS.map((g) => {
        const r = rows.filter((x) => g.has(x.s));
        return r.length ? <StatTable key={g.title} title={g.title} rows={r} cols={g.cols} initial={g.initial} tid={tid} /> : null;
      })}
    </div>
  );
}

function StatTable({ title, rows, cols, initial, tid }: { title: string; rows: Row[]; cols: ColDef[]; initial: string; tid: TeamId }) {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const name = (r: Row) => {
    const p = l.players[r.id];
    return p ? pname(p) : r.s.name;
  };
  const get: Record<string, (r: Row) => number | string> = { name: (r) => l.players[r.id]?.last ?? r.s.name };
  for (const c of cols) get[c.key] = (r) => c.get(r.s);
  const { sorted, sort, onSort } = useSort<Row, string>(rows, get, { key: initial, dir: 'desc' }, ['name']);
  const th = { sort, onSort };
  return (
    <Card title={title} pad={false}>
      <div className="overflow-x-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-9" />
            <col className="w-64" />
            {cols.map((c) => (
              <col key={c.key} className="w-16" />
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
              const gone = l.players[r.id]?.teamId !== tid;
              return (
                <tr key={r.id} className="row-click" onClick={() => open(r.id)}>
                  <CompareCheck id={r.id} />
                  <td className="truncate">
                    <Pos>{r.s.pos}</Pos>
                    <span className={gone ? 'text-muted' : 'font-medium text-fg'}>{name(r)}</span>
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
