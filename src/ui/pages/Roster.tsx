import { ArrowRightLeft, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { autoDepth } from '../../engine/ai/depth';
import { rosterBestTradeValues } from '../../engine/trade/trade';
import type { League, Player, Pos } from '../../engine/types';
import { useLeague, useStore, useDerived } from '../../store/store';
import { Grade, TeamChip } from '../components/bits';
import { Badge, Button, Card, IconButton, PageHeader, Select, SortTh, Tabs, cx, useSort } from '../components/ui';
import { RosterOutlook } from './RosterOutlook';
import { FarmPage } from './Farm';
import { TeamShell, useTeamNav } from './TeamPages';
import { CompareCheck, CompareHeader } from '../components/Compare';
import { MoodBadge } from '../components/Mood';
import { MoveHint, MoveModal } from '../components/PositionMove';
import { FitBadge } from '../components/Staff';
import { MEDIA } from '../../engine/perception';
import { archetypeEst, money, mood, ovrEst, pname, posName, posOptions, posOrder, potEst, viewer } from '../view';
import { activeRosterCount, onBlock, onIr, teamPlayers } from '../../engine/roster';
import { capHit } from '../../engine/cap';
import { rulesOf, sportOf } from '../../engine/sport';
import { asTeamId } from '../../engine/ids';

type RosterCol = 'pos' | 'name' | 'age' | 'ovr' | 'pot' | 'cap' | 'yrs' | 'tv' | 'status';

/** Higher = needs attention: injuries, then suspensions, trade block, unhappy players. */
function statusScore(l: League, p: Player): number {
  let v = 0;
  if (p.injury && p.injury.weeks > 0) v += 100 + p.injury.weeks;
  if (p.suspension > 0) v += 50 + p.suspension;
  if (onBlock(l, p)) v += 10;
  if (p.morale < 55) v += (55 - p.morale) / 10;
  return v;
}

export function Roster() {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const { teamId } = useParams();
  const tid = teamId !== undefined ? asTeamId(Number(teamId)) : l.userTeamId;
  const mine = tid === l.userTeamId;
  // What other teams would pay, as in the player card's Trade interest tab: only for the user's own roster outside career mode.
  const showTv = mine && !l.career;
  const [filter, setFilter] = useState<Pos | 'ALL'>('ALL');
  const [moving, setMoving] = useState<number | null>(null);
  // Under /team/:id the players/outlook split is a route (section tabs); on the user's own Roster page it's local.
  const inTeam = teamId !== undefined;
  const outlookRoute = useLocation().pathname.endsWith('/outlook');
  const [localTab, setLocalTab] = useState<'players' | 'outlook' | 'farm'>('players');
  const teamNav = useTeamNav(tid);
  const tab = inTeam ? (outlookRoute ? 'outlook' : 'players') : localTab;
  const setTab = (t: 'players' | 'outlook' | 'farm') => (inTeam ? teamNav(t === 'outlook' ? 'outlook' : 'roster') : setLocalTab(t));
  const rows = useDerived(() => {
    const tvs = showTv ? rosterBestTradeValues(l, tid) : null;
    return teamPlayers(l, tid)
      .filter((p) => filter === 'ALL' || p.pos === filter)
      .map((p) => ({ p, e: ovrEst(l, p), pot: potEst(l, p), m: tid === l.userTeamId ? mood(l, p) : null, tv: tvs?.get(p.id) ?? null }));
  }, [tid, filter, showTv]);
  type Row = (typeof rows)[number];
  const { sorted, sort, onSort } = useSort<Row, RosterCol>(
    rows,
    {
      pos: (r) => posOrder(l)[r.p.pos] * 1000 - r.e.mean,
      name: (r) => `${r.p.last} ${r.p.first}`,
      age: (r) => r.p.age,
      ovr: (r) => r.e.mean,
      pot: (r) => (r.p.age <= 26 ? r.pot.mean : -1),
      cap: (r) => capHit(r.p.contract),
      yrs: (r) => r.p.contract?.yearsLeft ?? 0,
      tv: (r) => r.tv?.value ?? 0,
      status: (r) => statusScore(l, r.p),
    },
    { key: 'pos', dir: 'asc' },
    ['pos', 'name', 'age'],
  );
  const th = { sort, onSort };

  const whose = mine
    ? ''
    : l.career
      ? tid === viewer(l)
        ? " · grades are your coaches' read"
        : viewer(l) === MEDIA
          ? " · grades are the media's read"
          : " · grades are your team's scouting read"
      : " · grades are your scouts' view of another team";
  const rosterNote = `${activeRosterCount(l, tid)} of ${rulesOf(l).rosterMax} active${whose}`;
  const filterSelect = tab === 'players' && <Select value={filter} onChange={setFilter} options={posOptions(l)} />;
  const body =
    tab === 'outlook' ? (
      <RosterOutlook
        l={l}
        teamId={tid}
        onPickPos={(pos) => {
          setFilter(pos);
          setTab('players');
        }}
      />
    ) : (
      <Card pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <CompareHeader />
                <SortTh k="pos" {...th} className="w-16">
                  Pos
                </SortTh>
                <SortTh k="name" {...th}>
                  Name
                </SortTh>
                <SortTh k="age" {...th} num className="w-16">
                  Age
                </SortTh>
                <SortTh k="ovr" {...th} className="w-44">
                  Overall
                </SortTh>
                <SortTh k="pot" {...th} className="w-32">
                  Potential
                </SortTh>
                <SortTh k="cap" {...th} num className="w-28">
                  Cap hit
                </SortTh>
                <SortTh k="yrs" {...th} num className="w-16">
                  Yrs
                </SortTh>
                {showTv && (
                  <SortTh k="tv" {...th} num className="w-36">
                    Trade value
                  </SortTh>
                )}
                <SortTh k="status" {...th} className="w-48">
                  Status
                </SortTh>
                {mine && <th className="w-10" />}
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ p, e, pot, m, tv }) => {
                return (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      <span className="ml-2 text-xs font-normal text-faint">
                        {archetypeEst(l, p).name}
                        {p.contract?.rookie && p.experience === 0 && ' · Rookie'}
                      </span>
                    </td>
                    <td className="num">{p.age}</td>
                    <td>
                      <Grade e={e} />
                    </td>
                    <td>{p.age <= 26 ? <Grade e={pot} compact /> : <span className="text-faint">—</span>}</td>
                    <td className="num">{money(capHit(p.contract))}</td>
                    <td className="num">{p.contract?.yearsLeft ?? '—'}</td>
                    {showTv && (
                      <td className="num" title={tv ? `Highest bid: ${l.teams[tv.teamId]!.city} ${l.teams[tv.teamId]!.name}` : 'No team sees him as a positive asset'}>
                        {tv ? (
                          <>
                            <TeamChip t={l.teams[tv.teamId]!} className="mr-2 text-xs text-faint" />
                            <span className="font-medium">{Math.round(tv.value).toLocaleString()}</span>
                          </>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                    )}
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {p.injury && p.injury.weeks > 0 && (
                          <Badge tone="bad">
                            {p.injury.weeks >= 17 ? 'Out for season' : `Out ${p.injury.weeks} wk`}
                            {onIr(l, p) ? ' · IR' : ''}
                          </Badge>
                        )}
                        {p.suspension > 0 && <Badge tone="warn">Suspended {p.suspension}</Badge>}
                        {onBlock(l, p) && <Badge tone="accent">Trade block</Badge>}
                        {m && (m.tone === 'warn' || m.tone === 'bad' || m.tags.some((t) => t.tone !== 'good')) && <MoodBadge m={m} gripe />}
                        <MoveHint l={l} p={p} />
                        <FitBadge l={l} p={p} teamId={tid} />
                      </div>
                    </td>
                    {mine && (
                      <td className="!py-1 text-right" onClick={(ev) => ev.stopPropagation()}>
                        <IconButton label="Change position" onClick={() => setMoving(p.id)}>
                          <ArrowRightLeft size={14} />
                        </IconButton>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {moving !== null && l.players[moving] && <MoveModal l={l} p={l.players[moving]!} onClose={() => setMoving(null)} />}
      </Card>
    );

  if (inTeam)
    return (
      <TeamShell tid={tid} section={tab === 'outlook' ? 'outlook' : 'roster'} actions={filterSelect}>
        {tab === 'players' && <div className="mb-3 text-xs text-muted">{rosterNote}</div>}
        {body}
      </TeamShell>
    );
  return (
    <div>
      <PageHeader title="Roster" description={rosterNote} actions={filterSelect} />
      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'players', label: 'Players' },
            ...(rulesOf(l).farm ? [{ value: 'farm' as const, label: 'Farm system' }] : []),
            { value: 'outlook', label: 'Team outlook' },
          ]}
        />
      </div>
      {tab === 'farm' ? <FarmPage embedded /> : body}
    </div>
  );
}

/** The positions in one of the sport's groups (offense, defense, special teams). */
export const groupPositions = (l: League, id: string): readonly Pos[] => sportOf(l).positionGroups.find((g) => g.id === id)?.positions ?? [];

export function DepthChart() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const open = useStore((s) => s.openPlayer);
  const [tab, setTab] = useState<string>(sportOf(l).positionGroups[0]!.id);
  const team = l.teams[l.userTeamId]!;
  const move = (pos: Pos, i: number, d: number) =>
    act((lg) => {
      const arr = lg.teams[lg.userTeamId]!.depth[pos];
      const j = i + d;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j]!, arr[i]!];
    });
  return (
    <div>
      <PageHeader
        title="Depth chart"
        description="Starters play. Injured and suspended players are skipped automatically on game day."
        actions={
          <Button icon={<Wand2 size={14} />} onClick={() => act((lg) => autoDepth(lg, lg.teams[lg.userTeamId]!))}>
            Sort by our grades
          </Button>
        }
      />
      <Tabs value={tab} onChange={setTab} tabs={sportOf(l).positionGroups.map((g) => ({ value: g.id, label: g.label }))} />
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groupPositions(l, tab).map((pos) => (
          <Card key={pos} title={posName(l, pos)} subtitle={`${sportOf(l).starters[pos]} starter${sportOf(l).starters[pos] > 1 ? 's' : ''}`} pad={false}>
            <table className="tbl">
              <tbody>
                {team.depth[pos].map((id, i) => {
                  const p = l.players[id]!;
                  const starter = i < sportOf(l).starters[pos];
                  const out = (p.injury && p.injury.weeks > 0) || p.suspension > 0;
                  return (
                    <tr
                      key={id}
                      className={cx('row-click', out && 'opacity-50', i === sportOf(l).starters[pos] - 1 && team.depth[pos].length > sportOf(l).starters[pos] && 'starter-cut')}
                      onClick={() => open(id)}
                    >
                      <td className="w-8 text-faint tabular">{i + 1}</td>
                      <td>
                        <span className={cx(starter ? 'font-medium text-fg' : 'text-muted')}>{pname(p)}</span>
                        {out && <span className="ml-2 text-xs text-bad">{p.suspension > 0 ? 'Suspended' : 'Injured'}</span>}
                      </td>
                      <td className="w-20">
                        <Grade e={ovrEst(l, p)} compact />
                      </td>
                      <td className="w-16 !py-1 text-right" onClick={(e) => e.stopPropagation()}>
                        <IconButton label="Move up" disabled={i === 0} onClick={() => move(pos, i, -1)}>
                          <ChevronUp size={14} />
                        </IconButton>
                        <IconButton label="Move down" disabled={i === team.depth[pos].length - 1} onClick={() => move(pos, i, 1)}>
                          <ChevronDown size={14} />
                        </IconButton>
                      </td>
                    </tr>
                  );
                })}
                {team.depth[pos].length === 0 && (
                  <tr>
                    <td className="text-faint">No players at this position.</td>
                  </tr>
                )}
              </tbody>
            </table>
            {team.depth[pos].length > sportOf(l).starters[pos] && (
              <div className="border-t border-line px-4 py-1.5 text-[11px] text-faint">Rows 1–{sportOf(l).starters[pos]} start</div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
