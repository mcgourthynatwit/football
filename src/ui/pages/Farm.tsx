// The farm system (club/farm.ts) for sports that have one: your prospects (level, our read, ETA, who plays every
// day, call-ups), and the league's prospect rankings and farm-system rankings. Minor-league games aren't shown or
// managed; a prospect's level and line are the story.
import { ArrowUpFromLine, Star } from 'lucide-react';
import { useState } from 'react';
import { applyCallUp, eta, farmLevel, farmRankings, levelName, setFarmPriority, topProspects } from '../../engine/club/farm';
import { MEDIA } from '../../engine/perception';
import { farmPlayers } from '../../engine/roster';
import { rulesOf, sportOf } from '../../engine/sport';
import type { League, Player } from '../../engine/types';
import { useDerived, useLeague, useStore } from '../../store/store';
import { Grade, Pos, TeamChip } from '../components/bits';
import { CompareCheck, CompareHeader } from '../components/Compare';
import { Badge, Button, Card, cx, Empty, PageHeader, SortTh, Tabs, useSort } from '../components/ui';
import { useGo } from '../crumbs';
import { etaText, ovrEst, pname, potEst, viewer } from '../view';

const etaSort = (l: League, p: Player): number => {
  const e = eta(l, viewer(l), p);
  return e === 'ready' ? 0 : e ? e[0] - l.season : 99;
};

function NoFarm() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Farm system" description="Prospects a club controls off its active roster, developing in the minor leagues." />
      <Card>
        <Empty>This league's sport has no farm system: draftees join the active roster.</Empty>
      </Card>
    </div>
  );
}

/** The user's farm. `embedded` on the Roster page's Farm tab (no page header of its own). */
export function FarmPage({ embedded = false }: { embedded?: boolean }) {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const open = useStore((s) => s.openPlayer);
  const notify = useStore((s) => s.notify);
  const farm = rulesOf(l).farm;
  const team = l.teams[l.userTeamId];
  const players = useDerived(() => (team && farm ? farmPlayers(l, team.id) : []), [team?.id]);
  const rank = useDerived(() => (farm && team ? farmRankings(l).find((r) => r.teamId === team.id) : undefined), [team?.id]);
  const top = useDerived(() => new Map(farm ? topProspects(l).map((r) => [r.p.id, r.rank]) : []), []);
  const { sorted, sort, onSort } = useSort<Player, 'name' | 'age' | 'level' | 'now' | 'pot' | 'eta' | 'rank'>(
    players,
    {
      name: (p) => p.last,
      age: (p) => p.age,
      level: (p) => farmLevel(l, l.userTeamId, p),
      now: (p) => ovrEst(l, p).mean,
      pot: (p) => potEst(l, p).mean,
      eta: (p) => etaSort(l, p),
      rank: (p) => top.get(p.id) ?? 999,
    },
    { key: 'level', dir: 'desc' },
    ['name', 'age', 'eta', 'rank'],
  );
  if (!farm || !team) return <NoFarm />;
  const th = { sort, onSort };
  const priority = new Set(team.farmPriority);
  const season = l.season - 1;
  return (
    <div className="flex flex-col gap-4">
      {embedded ? (
        <p className="text-[13px] text-muted">{`${players.length} of ${farm.max} prospects${rank ? ` · farm ranked #${rank.rank} of ${l.teams.length}` : ''} · ${priority.size} of ${farm.priorityMax} playing every day. Levels follow your staff's read; call a prospect up when he's ready, since rushing one costs him development.`}</p>
      ) : (
        <PageHeader
          title="Farm system"
          description={`${players.length} of ${farm.max} prospects${rank ? ` · farm ranked #${rank.rank} of ${l.teams.length}` : ''} · ${priority.size} of ${farm.priorityMax} playing every day. Levels follow your staff's read; call a prospect up when he's ready, since rushing one costs him development.`}
        />
      )}
      <Card pad={false}>
        {players.length === 0 ? (
          <Empty>No prospects in the farm. Draftees start here.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl table-fixed">
              <colgroup>
                <col className="w-9" />
                <col className="w-60" />
                <col className="w-14" />
                <col className="w-20" />
                <col className="w-24" />
                <col className="w-24" />
                <col className="w-24" />
                <col className="w-20" />
                <col />
                <col className="w-44" />
              </colgroup>
              <thead>
                <tr>
                  <CompareHeader />
                  <SortTh k="name" {...th}>
                    Prospect
                  </SortTh>
                  <SortTh k="age" {...th} num>
                    Age
                  </SortTh>
                  <SortTh k="level" {...th}>
                    Level
                  </SortTh>
                  <SortTh k="now" {...th}>
                    Now
                  </SortTh>
                  <SortTh k="pot" {...th}>
                    Ceiling
                  </SortTh>
                  <SortTh k="eta" {...th}>
                    ETA
                  </SortTh>
                  <SortTh k="rank" {...th} num>
                    Top 100
                  </SortTh>
                  <th>Last season</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => {
                  const m = p.minors[season];
                  const on = priority.has(p.id);
                  return (
                    <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                      <CompareCheck id={p.id} />
                      <td className="truncate">
                        <Pos>{p.pos}</Pos>
                        <span className="font-medium text-fg">{pname(p)}</span>
                      </td>
                      <td className="num">{p.age}</td>
                      <td>{levelName(l, farmLevel(l, l.userTeamId, p))}</td>
                      <td>
                        <Grade e={ovrEst(l, p)} compact />
                      </td>
                      <td>
                        <Grade e={potEst(l, p)} compact />
                      </td>
                      <td className="tabular">{etaText(l, p)}</td>
                      <td className="num">{top.get(p.id) ?? ''}</td>
                      <td className="truncate text-xs text-muted">{m ? `${levelName(l, m.level)} · ${sportOf(l).stats.line(p.pos, m.line)}` : 'Not yet'}</td>
                      <td className="!py-1 text-right" onClick={(e) => e.stopPropagation()}>
                        <span className="inline-flex gap-1">
                          <Button
                            size="sm"
                            variant={on ? 'primary' : 'ghost'}
                            icon={<Star size={13} />}
                            title={on ? 'Playing every day' : 'Make him an everyday player'}
                            onClick={() => {
                              const why = act((lg) => setFarmPriority(lg, lg.teams[lg.userTeamId]!, p.id, !on));
                              if (why) notify(why);
                            }}
                          >
                            {on ? 'Everyday' : 'Priority'}
                          </Button>
                          <Button
                            size="sm"
                            icon={<ArrowUpFromLine size={13} />}
                            onClick={() => {
                              const why = act((lg) => applyCallUp(lg, lg.players[p.id]!));
                              if (why !== undefined) notify(why ?? `${p.last} is called up.`);
                            }}
                          >
                            Call up
                          </Button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

type ProspectTab = 'top' | 'farms';

export function ProspectsPage() {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const go = useGo();
  const [tab, setTab] = useState<ProspectTab>('top');
  const farm = rulesOf(l).farm;
  const top = useDerived(() => (farm ? topProspects(l) : []), []);
  const farms = useDerived(() => (farm ? farmRankings(l) : []), []);
  if (!farm) return <NoFarm />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Prospects" description="The consensus read on the league's best prospects, and how every farm system stacks up." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'top', label: `Top ${top.length}` },
          { value: 'farms', label: 'Farm systems' },
        ]}
      />
      {tab === 'top' ? (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="tbl table-fixed">
              <colgroup>
                <col className="w-9" />
                <col className="w-12" />
                <col className="w-60" />
                <col className="w-44" />
                <col className="w-14" />
                <col className="w-20" />
                <col className="w-24" />
                <col className="w-24" />
                <col className="w-24" />
              </colgroup>
              <thead>
                <tr>
                  <CompareHeader />
                  <th className="num">#</th>
                  <th>Prospect</th>
                  <th>Club</th>
                  <th className="num">Age</th>
                  <th>Level</th>
                  <th>Now</th>
                  <th>Ceiling</th>
                  <th>ETA</th>
                </tr>
              </thead>
              <tbody>
                {top.map(({ p, rank }) => (
                  <tr key={p.id} className={cx('row-click', p.teamId === l.userTeamId && 'bg-hover')} onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="num text-faint">{rank}</td>
                    <td className="truncate">
                      <Pos>{p.pos}</Pos>
                      <span className="font-medium text-fg">{pname(p)}</span>
                    </td>
                    <td className="truncate">{p.teamId !== null && <TeamChip t={l.teams[p.teamId]!} />}</td>
                    <td className="num">{p.age}</td>
                    <td>{p.status === 'active' ? <Badge tone="accent">Majors</Badge> : levelName(l, farmLevel(l, p.teamId!, p))}</td>
                    <td>
                      <Grade e={ovrEst(l, p)} compact />
                    </td>
                    <td>
                      <Grade e={potEst(l, p)} compact />
                    </td>
                    <td className="tabular">{p.status === 'active' ? 'Arrived' : etaText(l, p, MEDIA)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card pad={false}>
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-12 num">#</th>
                <th>Club</th>
                <th className="num w-28">In the top {top.length}</th>
                <th>Best prospect</th>
              </tr>
            </thead>
            <tbody>
              {farms.map((r) => {
                const t = l.teams[r.teamId]!;
                return (
                  <tr key={r.teamId} className={cx('row-click', r.teamId === l.userTeamId && 'bg-hover')} onClick={() => go(`/team/${t.id}`)}>
                    <td className="num text-faint">{r.rank}</td>
                    <td>
                      <TeamChip t={t} full />
                    </td>
                    <td className="num">{r.ranked}</td>
                    <td className="truncate text-muted">{r.best ? `${r.best.pos} ${pname(r.best)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-faint">Rankings are the public consensus. The grades are your scouts' read, and your club's rows are highlighted.</p>
    </div>
  );
}
