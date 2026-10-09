import { ArrowDownRight, ArrowUpRight, Bot, FastForward, Search, SkipForward, Star } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CONFIG } from '../../engine/config/balance';
import { aiSelect, consensusBoard, currentPick, makePick, projectedDraftOrder, prospects, runDraftUntilUser, simOnePick, type DraftOrderBasis } from '../../engine/offseason/draft';
import { applyPickDeal, pickName, remainingDraftPicks, tradeDownOffers, tradeUpOffers, type PickDeal } from '../../engine/trade/draft-trade';
import { applyAutoScout, applyScout, pickInRange, setAutoScout, userPickWindows } from '../../engine/scouting';
import { advance, autoScoutBeforeDraft } from '../../engine/season/flow';
import { computeStandings, recordStr } from '../../engine/season/standings';
import { rookieSalary } from '../../engine/ratings';
import type { AutoScoutFocus, AutoScoutSettings, League, Player, Pos } from '../../engine/types';
import { sportOf } from '../../engine/sport';
import { useLeague, useStore, useDerived } from '../../store/store';
import { Grade, PlayerLink, TeamChip, TierBadge } from '../components/bits';
import { AthleticScore, DrillCell } from '../components/Combine';
import { CompareCheck, CompareHeader } from '../components/Compare';
import { Badge, Button, Card, cx, Empty, IconButton, PageHeader, Segmented, Select, SortTh, Switch, useSort } from '../components/ui';
import { archetypeEst, consensusTier, money, ovrEst, pname, posOptions, posOrder, potEst } from '../view';
import { ScoutStaff } from '../components/ScoutStaff';
import { facilityScoutPoints } from '../../engine/club/facilities';
import { draftYearCapSpace } from '../../engine/cap';
import { intelFor, intelOf } from '../../engine/intel';
import type { PickId } from '../../engine/ids';

const ht = (i: number) => `${Math.floor(i / 12)}'${i % 12}"`;
type BoardCol = string; // the fixed columns, plus one per measured test (sport.measurables)

// Unmeasured drills sort last in either direction of their natural order.

function useBoard(pos: Pos | 'ALL', tagged: boolean, init: BoardCol, near = false) {
  const l = useLeague();
  const rows = useDerived(() => {
    const cons = consensusBoard(l);
    const rank = new Map(cons.map((p, i) => [p.id, i + 1]));
    const windows = userPickWindows(l);
    return prospects(l)
      .map((p) => {
        const r = rank.get(p.id) ?? 999;
        return {
          p,
          rank: r,
          range: pickInRange(windows, r),
          ovr: ovrEst(l, p),
          pot: potEst(l, p),
          tier: consensusTier(l, p),
          arch: archetypeEst(l, p),
          ath: sportOf(l).athleticScore(l, p) ?? -1,
        };
      })
      .filter((x) => (pos === 'ALL' || x.p.pos === pos) && (!tagged || intelOf(l, x.p.id).tag) && (!near || x.range));
  }, [pos, tagged, near]);
  type Row = (typeof rows)[number];
  const M = sportOf(l).measurables;
  return useSort<Row, BoardCol>(
    rows,
    {
      cons: (r) => r.rank,
      tier: (r) => r.tier.rank * 1000 + r.rank,
      arch: (r) => `${r.arch.name} ${r.rank + 1000}`,
      pos: (r) => posOrder(l)[r.p.pos] * 1000 + r.rank,
      name: (r) => `${r.p.last} ${r.p.first}`,
      college: (r) => r.p.college,
      age: (r) => r.p.age,
      size: (r) => r.p.height * 1000 + r.p.weight,
      ht: (r) => r.p.height,
      wt: (r) => r.p.weight,
      ...Object.fromEntries(M.tests.map((d) => [d.key, (r: Row) => M.value(r.p, d.key) ?? (d.lowerBetter ? 99 : -1)])),
      ath: (r) => r.ath,
      ovr: (r) => r.ovr.mean,
      pot: (r) => r.pot.mean,
      scouted: (r) => intelOf(l, r.p.id).points + (intelOf(l, r.p.id).interviewed ? 0.5 : 0),
      range: (r) => (r.range ? r.range.overall * 1000 + r.rank : 1e9),
    },
    { key: init, dir: init === 'cons' ? 'asc' : 'desc' },
    ['cons', 'tier', 'pos', 'arch', 'name', 'college', 'age', ...M.tests.filter((d) => d.lowerBetter).map((d) => d.key), 'range'],
  );
}

const BASIS: Record<DraftOrderBasis, string> = {
  set: 'Draft order is set',
  final: "Final order from last season's standings",
  standings: 'Based on current standings',
  projection: 'No games yet · projected from preseason rankings',
};

function ProjectedPicks() {
  const l = useLeague();
  const { rows, basis, poolSize, room } = useDerived(
    () => ({ rows: userPickWindows(l), basis: projectedDraftOrder(l).basis, poolSize: prospects(l).length, room: draftYearCapSpace(l, l.teams[l.userTeamId]!) }),
    [],
  );
  const st = basis === 'standings' ? computeStandings(l) : null;
  const w = CONFIG.scouting.rangeBadgeSds;
  // Rookie deals are flat, so the cap hit is the slot's scale salary; earlier slots cost more.
  const total = rows.reduce((s, r) => s + rookieSalary(l, r.overall), 0);
  const most = rows.reduce((s, r) => s + rookieSalary(l, r.best), 0);
  const least = rows.reduce((s, r) => s + rookieSalary(l, r.worst), 0);
  const nextYear = l.season !== l.draftClassSeason;
  return (
    <Card title="Projected picks" subtitle={`${l.draftClassSeason} draft · ${BASIS[basis]}`} pad={false}>
      {rows.length === 0 ? (
        <Empty>You don't own any picks in this draft.</Empty>
      ) : (
        <>
          <div className="max-h-64 overflow-y-auto">
            <table className="tbl table-fixed">
              <colgroup>
                <col className="w-16" />
                <col className="w-24" />
                <col />
                <col className="w-36" />
                <col className="w-24" />
              </colgroup>
              <thead>
                <tr>
                  <th>Round</th>
                  <th className="num">Pick</th>
                  <th>From</th>
                  <th className="num">Cap hit</th>
                  <th className="num">Board</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const from = l.teams[r.from]!;
                  const lo = Math.max(1, Math.round(r.center - w * r.sd));
                  const hi = Math.min(Math.max(poolSize, 1), Math.round(r.center + w * r.sd));
                  const swing = rookieSalary(l, r.best) - rookieSalary(l, r.worst);
                  return (
                    <tr key={r.overall}>
                      <td className="text-muted">{r.round}</td>
                      <td className="num">
                        <span className="font-medium text-fg">#{r.overall}</span>
                        {r.best !== r.worst && (
                          <span className="block text-xs text-faint">
                            {r.best}–{r.worst}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <TeamChip t={from} />
                          {st && <span className="text-xs text-faint tabular">{recordStr(st[from.id]!)}</span>}
                          {from.id !== l.userTeamId && <span className="text-xs text-faint">via trade</span>}
                        </span>
                      </td>
                      <td className="num">
                        <span className="text-fg">{money(rookieSalary(l, r.overall))}</span>
                        {swing > 0 && <span className="block text-xs text-faint">±{money(Math.round(swing / 2))} swing</span>}
                      </td>
                      <td className="num text-muted">
                        {lo}–{hi}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line px-4 py-2.5 text-[13px]">
            <span className="text-muted">
              Class cap hit <span className="font-medium text-fg tabular">{money(total)}</span>
              {most !== least && (
                <span className="text-faint">
                  {' '}
                  · {money(least)}–{money(most)} depending on finish
                </span>
              )}
            </span>
            <span className="text-muted">
              {nextYear ? 'Next-season room' : 'Cap room'} <span className="tabular text-fg">{money(room)}</span> →{' '}
              <span className={cx('font-medium tabular', room - total < 0 ? 'text-bad' : 'text-fg')}>{money(room - total)}</span>
            </span>
          </div>
        </>
      )}
      {nextYear && rows.length > 0 && (
        <p className="px-4 pb-3 text-xs text-faint">Next-season room counts contracts running past this season at next year's cap, before re-signings.</p>
      )}
    </Card>
  );
}

const FOCUS: { value: AutoScoutFocus; label: string }[] = [
  { value: 'range', label: 'My picks' },
  { value: 'needs', label: 'Team needs' },
  { value: 'top', label: 'Top of board' },
];
const FOCUS_HINT: Record<AutoScoutFocus, string> = {
  range: 'Prospects expected to be on the board at your picks, earlier rounds first.',
  needs: 'Good prospects at the positions where your roster is thinnest.',
  top: 'The best prospects on the consensus board.',
};
const RESERVES = [0, 5, 10, 20, 40].map((v) => ({ value: v, label: `Keep ${v} pts` }));

function AutoScoutCard() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const cfg = l.settings.autoScout;
  const set = (patch: Partial<AutoScoutSettings>) => act((lg) => setAutoScout(lg, patch));
  const spendable = Math.max(0, l.scoutPoints - cfg.reserve);
  return (
    <Card title="Auto-scouting" subtitle="Your staff spends points above the reserve each week, and before the draft if you skip it">
      <div className="flex flex-col gap-4">
        <Switch checked={cfg.enabled} onChange={(v) => set({ enabled: v })} label="Staff scouts automatically" />
        <div className={cx('flex flex-col gap-4', !cfg.enabled && 'opacity-60')}>
          <div>
            <Segmented value={cfg.focus} onChange={(v) => set({ focus: v })} options={FOCUS} full />
            <p className="mt-1.5 text-xs text-muted">{FOCUS_HINT[cfg.focus]} Targets always get extra looks.</p>
          </div>
          <Switch
            checked={cfg.interviews}
            onChange={(v) => set({ interviews: v })}
            label="Interview prospects they've scouted"
            description={`${CONFIG.league.interviewCost} pts each`}
          />
          <div className="flex items-center justify-between gap-3">
            <Select value={cfg.reserve} onChange={(v) => set({ reserve: v })} options={RESERVES} width="w-36" />
            <Button
              size="sm"
              icon={<Search size={13} />}
              disabled={spendable === 0}
              onClick={() => {
                const r = act((lg) => applyAutoScout(lg));
                if (!r) return;
                notify(
                  r.points ? `Scouts spent ${r.points} pts on ${r.prospects} prospects${r.interviews ? ` · ${r.interviews} interviews` : ''}.` : 'Nothing left worth scouting.',
                );
              }}
            >
              Spend {spendable} pts now
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function Scouting() {
  const l = useLeague();
  const lead = sportOf(l).measurables.tests.find((t) => t.headline);
  const act = useStore((s) => s.act);
  const open = useStore((s) => s.openPlayer);
  const nav = useNavigate();
  const [pos, setPos] = useState<Pos | 'ALL'>('ALL');
  const [tagged, setTagged] = useState(false);
  const [near, setNear] = useState(false);
  const [view, setView] = useState<'board' | 'combine' | 'scouts'>('board');
  const { sorted: rows, sort, onSort } = useBoard(pos, tagged, 'cons', near);
  const th = { sort, onSort };
  const measured = rows[0]?.p.measured;
  return (
    <div>
      <PageHeader
        title="Scouting"
        description={`${l.draftClassSeason} draft class · ${l.scoutPoints} scouting points available`}
        actions={
          <>
            {l.phase === 'draft' && (
              <Button variant="primary" onClick={() => nav('/draft')}>
                Draft room
              </Button>
            )}
            <Select value={pos} onChange={setPos} options={posOptions(l)} />
          </>
        }
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <ProjectedPicks />
        <AutoScoutCard />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-3xl text-[13px] text-muted">
          You earn about {CONFIG.league.scoutPointsPerWeek + facilityScoutPoints(l)} points per regular-season week and {CONFIG.league.scoutPointsPreDraft} at the combine. Scouting
          tightens your ranges; interviews reveal makeup, medicals durability, and workouts see past some of the college tape the whole league is fooled by.
          {!measured && ' Combine measurables arrive at draft time.'}
        </p>
        <div className="flex items-center gap-6">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'board' as const, label: 'Board' },
              { value: 'combine' as const, label: 'Combine' },
              { value: 'scouts' as const, label: 'Scouts' },
            ]}
          />
          <div className="w-44">
            <Switch checked={near} onChange={setNear} label="Near my picks" />
          </div>
          <div className="w-40">
            <Switch checked={tagged} onChange={setTagged} label="Targets only" />
          </div>
        </div>
      </div>
      {view === 'scouts' && <ScoutStaff />}
      {view === 'combine' && <CombineBoard rows={rows} th={th} measured={!!measured} />}
      {view === 'board' && (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <CompareHeader />
                  <SortTh k="cons" {...th} className="w-16">
                    Cons.
                  </SortTh>
                  <SortTh k="tier" {...th} className="w-32">
                    Projection
                  </SortTh>
                  <SortTh k="pos" {...th} className="w-16">
                    Pos
                  </SortTh>
                  <SortTh k="name" {...th}>
                    Name
                  </SortTh>
                  <SortTh k="arch" {...th} className="w-36">
                    Type
                  </SortTh>
                  <SortTh k="college" {...th}>
                    College
                  </SortTh>
                  <SortTh k="age" {...th} num className="w-16">
                    Age
                  </SortTh>
                  <SortTh k="size" {...th} className="w-28">
                    Ht / Wt
                  </SortTh>
                  {lead && (
                    <SortTh k={lead.key} {...th} num className="w-16">
                      <span title={lead.label}>{lead.short}</span>
                    </SortTh>
                  )}
                  <SortTh k="ovr" {...th} className="w-24">
                    Now
                  </SortTh>
                  <SortTh k="pot" {...th} className="w-40">
                    Ceiling
                  </SortTh>
                  <SortTh k="range" {...th} className="w-20">
                    In range
                  </SortTh>
                  <SortTh k="scouted" {...th} num className="w-24">
                    Scouted
                  </SortTh>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 250).map(({ p, rank, range, ovr, pot, tier, arch }) => (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="text-faint tabular">{rank}</td>
                    <td>
                      <TierBadge t={tier} />
                    </td>
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      {intelOf(l, p.id).tag && <Star size={12} className="ml-1.5 inline fill-warn text-warn" />}
                    </td>
                    <td className="truncate text-muted">{arch.name}</td>
                    <td className="text-muted">
                      {p.college}
                      {p.smallSchool && <span className="ml-1.5 text-xs text-faint">small</span>}
                    </td>
                    <td className="num">{p.age}</td>
                    <td className="text-muted tabular">
                      {ht(p.height)} / {p.weight}
                    </td>
                    {lead && <LeadCell l={l} p={p} k={lead.key} />}
                    <td>
                      <Grade e={ovr} compact />
                    </td>
                    <td>
                      <Grade e={pot} />
                    </td>
                    <td>{range ? <Badge tone="accent">#{range.overall}</Badge> : <span className="text-faint">—</span>}</td>
                    <td className="num text-muted">
                      {intelOf(l, p.id).points}×{intelOf(l, p.id).interviewed && <span className="ml-1 text-xs">· int</span>}
                    </td>
                    <td className="!py-1 text-right" onClick={(e) => e.stopPropagation()}>
                      <IconButton label="Scout (1 pt)" disabled={l.scoutPoints < 1} onClick={() => act((lg) => applyScout(lg, lg.players[p.id]!))}>
                        <Search size={14} />
                      </IconButton>
                      <IconButton
                        label={intelOf(l, p.id).tag ? 'Remove target' : 'Mark as target'}
                        onClick={() =>
                          act((lg) => {
                            const it = intelFor(lg, p.id);
                            it.tag = it.tag ? undefined : 'Target';
                          })
                        }
                      >
                        <Star size={14} className={cx(intelOf(l, p.id).tag && 'fill-warn text-warn')} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <Empty>No prospects match.</Empty>}
          </div>
        </Card>
      )}
    </div>
  );
}

type BoardRow = ReturnType<typeof useBoard>['sorted'][number];
type SortProps = Pick<ReturnType<typeof useBoard>, 'sort' | 'onSort'>;

/** Every drill side by side, toned by percentile at the position (public once measured). */
function CombineBoard({ rows, th, measured }: { rows: BoardRow[]; th: SortProps; measured: boolean }) {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  return (
    <Card
      pad={false}
      subtitle={
        measured
          ? 'Green is the top fifth at the position, red the bottom fifth. Athletic score is the average percentile across the movement drills, 0 to 10.'
          : 'Drills are run at the combine, right before the draft. Heights and weights are college listings until then.'
      }
      title="Combine"
    >
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <CompareHeader />
              <SortTh k="cons" {...th} className="w-14">
                Cons.
              </SortTh>
              <SortTh k="pos" {...th} className="w-14">
                Pos
              </SortTh>
              <SortTh k="name" {...th} className="min-w-44">
                Name
              </SortTh>
              <SortTh k="ht" {...th} num className="w-14">
                Ht
              </SortTh>
              <SortTh k="wt" {...th} num className="w-14">
                Wt
              </SortTh>
              {sportOf(l).measurables.tests.map((d) => (
                <SortTh key={d.key} k={d.key} {...th} num className="w-16">
                  <span title={d.label}>{d.short}</span>
                </SortTh>
              ))}
              <SortTh k="ath" {...th} num className="w-20">
                Athletic
              </SortTh>
              <SortTh k="pot" {...th} className="w-24">
                Ceiling
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 250).map(({ p, rank, pot }) => (
              <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                <CompareCheck id={p.id} />
                <td className="text-faint tabular">{rank}</td>
                <td className="text-muted">{p.pos}</td>
                <td className="truncate font-medium text-fg">{pname(p)}</td>
                <td className={cx('num', !p.measured && 'text-muted')}>{ht(p.height)}</td>
                <td className={cx('num', !p.measured && 'text-muted')}>{p.weight}</td>
                {sportOf(l).measurables.tests.map((d) => (
                  <DrillCell key={d.key} l={l} p={p} k={d.key} />
                ))}
                <td className="num">
                  <AthleticScore l={l} p={p} />
                </td>
                <td>
                  <Grade e={pot} compact />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No prospects match.</Empty>}
      </div>
    </Card>
  );
}

export function DraftRoom() {
  const l = useLeague();
  const lead = sportOf(l).measurables.tests.find((t) => t.headline);
  const act = useStore((s) => s.act);
  const open = useStore((s) => s.openPlayer);
  const [pos, setPos] = useState<Pos | 'ALL'>('ALL');
  const { sorted: rows, sort, onSort } = useBoard(pos, false, 'pot');
  const th = { sort, onSort };
  const pick = currentPick(l);
  const d = l.draft;
  if (l.phase !== 'draft' || !d) {
    const mine = l.picks.filter((p) => p.owner === l.userTeamId).sort((a, b) => a.season - b.season || a.round - b.round);
    return (
      <div>
        <PageHeader title="Draft room" description="The draft happens after free agency." />
        <Card title="Your picks" pad={false}>
          <table className="tbl">
            <tbody>
              {mine.map((p) => (
                <tr key={p.id}>
                  <td className="w-20">{p.season}</td>
                  <td>Round {p.round}</td>
                  <td className="text-muted">{p.originalTeam !== l.userTeamId ? `via ${l.teams[p.originalTeam]!.abbrev}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    );
  }
  const onClock = pick ? l.teams[pick.owner]! : null;
  const userUp = pick?.owner === l.userTeamId;
  const myPicks = d.log.filter((x) => x.teamId === l.userTeamId);
  return (
    <div>
      <PageHeader
        title="Draft room"
        description={pick ? `Pick ${pick.overall} · Round ${pick.round} · ${onClock!.city} ${onClock!.name} on the clock` : 'The draft is complete'}
        actions={
          <>
            {pick && !userUp && (
              <>
                <Button icon={<SkipForward size={14} />} onClick={() => act((lg) => simOnePick(lg))}>
                  Sim 1 pick
                </Button>
                <Button variant="primary" icon={<FastForward size={14} />} onClick={() => act((lg) => runDraftUntilUser(lg))}>
                  Sim to my pick
                </Button>
              </>
            )}
            {userUp && (
              <Button
                icon={<Bot size={14} />}
                onClick={() =>
                  act((lg) => {
                    autoScoutBeforeDraft(lg);
                    makePick(lg, aiSelect(lg, lg.userTeamId).id);
                  })
                }
              >
                Let staff pick
              </Button>
            )}
            <Button variant={pick ? 'ghost' : 'primary'} onClick={() => act((lg) => advance(lg))}>
              {pick ? 'Auto-draft rest' : 'Finish draft'}
            </Button>
          </>
        }
      />
      {userUp && (
        <div className="mb-4 rounded-lg border border-accent bg-accent-soft px-4 py-2.5 text-[13px] font-medium text-fg">You're on the clock. Select a player from the board.</div>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Card
          title="Board"
          pad={false}
          action={
            <>
              <Select value={pos} onChange={setPos} options={posOptions(l)} width="w-40" />
            </>
          }
        >
          <div className="max-h-[68vh] overflow-y-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <CompareHeader />
                  <SortTh k="cons" {...th} className="w-16">
                    Cons.
                  </SortTh>
                  <SortTh k="tier" {...th} className="w-32">
                    Projection
                  </SortTh>
                  <SortTh k="pos" {...th} className="w-16">
                    Pos
                  </SortTh>
                  <SortTh k="name" {...th}>
                    Name
                  </SortTh>
                  {lead && (
                    <SortTh k={lead.key} {...th} num className="w-16">
                      <span title={lead.label}>{lead.short}</span>
                    </SortTh>
                  )}
                  <SortTh k="ovr" {...th} className="w-24">
                    Now
                  </SortTh>
                  <SortTh k="pot" {...th} className="w-40">
                    Ceiling
                  </SortTh>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 120).map(({ p, rank, ovr, pot, tier, arch }) => (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="text-faint tabular">{rank}</td>
                    <td>
                      <TierBadge t={tier} />
                    </td>
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      {intelOf(l, p.id).tag && <Star size={12} className="ml-1.5 inline fill-warn text-warn" />}
                      <span className="ml-2 text-xs font-normal text-faint">
                        {arch.name} · {p.college}
                      </span>
                    </td>
                    {lead && <LeadCell l={l} p={p} k={lead.key} />}
                    <td>
                      <Grade e={ovr} compact />
                    </td>
                    <td>
                      <Grade e={pot} />
                    </td>
                    <td className="!py-1 text-right" onClick={(e) => e.stopPropagation()}>
                      {userUp && (
                        <Button size="sm" variant="primary" onClick={() => act((lg) => makePick(lg, p.id))}>
                          Draft
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="flex flex-col gap-4">
          {pick && <PickTrades />}
          <Card title="Your class" pad={false}>
            {myPicks.length === 0 ? (
              <Empty>No picks yet.</Empty>
            ) : (
              <table className="tbl">
                <tbody>
                  {myPicks.map((x) => {
                    const p = l.players[x.playerId]!;
                    return (
                      <tr key={x.pickId} className="row-click" onClick={() => open(p.id)}>
                        <td className="w-12 text-faint tabular">{x.overall}</td>
                        <td className="w-12 text-muted">{p.pos}</td>
                        <td className="font-medium text-fg">{pname(p)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Pick ticker" pad={false}>
            <div className="max-h-[50vh] overflow-y-auto">
              <table className="tbl">
                <tbody>
                  {[...d.log].reverse().map((x) => {
                    const p = l.players[x.playerId]!;
                    return (
                      <tr key={x.pickId} className={x.teamId === l.userTeamId ? 'row-selected' : ''}>
                        <td className="w-10 text-faint tabular">{x.overall}</td>
                        <td className="w-14">
                          <TeamChip t={l.teams[x.teamId]!} />
                        </td>
                        <td>
                          <span className="mr-1.5 text-xs text-faint">{p.pos}</span>
                          <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.log.length === 0 && <Empty>No picks made yet.</Empty>}
            </div>
          </Card>
          {pick && (
            <Card title="On the clock">
              <div className="flex items-center justify-between text-[13px]">
                <TeamChip t={onClock!} full />
                <Badge tone={userUp ? 'accent' : 'neutral'}>#{pick.overall}</Badge>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** User-view chart points: what you send against what comes back. */
function DealValue({ d }: { d: PickDeal }) {
  const net = d.valueGet - d.valueGive;
  return (
    <span className="text-xs text-faint tabular" title="Pick value on your chart (send → receive)">
      {Math.round(d.valueGive)} → {Math.round(d.valueGet)}{' '}
      <span className={cx(net >= 0 ? 'text-good' : 'text-bad')}>
        ({net >= 0 ? '+' : ''}
        {Math.round(net)})
      </span>
    </span>
  );
}

function PickTrades() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [tab, setTab] = useState<'up' | 'down'>('up');
  const [chosen, setChosen] = useState<PickId | null>(null);
  const myPicks = useDerived(() => remainingDraftPicks(l).filter((pk) => pk.owner === l.userTeamId), []);
  const downId = myPicks.some((pk) => pk.id === chosen) ? chosen! : (myPicks[0]?.id ?? null);
  const up = useDerived(() => (tab === 'up' ? tradeUpOffers(l) : []), [tab]);
  const [range, setRange] = useState<{ pickId: PickId; from: number; to: number } | null>(null);
  const downPick = myPicks.find((pk) => pk.id === downId);
  const lastSlot = l.draft?.order.length ?? 0;
  const { downSpan, downMaxSpan } = CONFIG.draftTrade;
  // The range belongs to the pick it was set for; a new pick starts from the slots right behind it.
  const minFrom = (downPick?.overall ?? 0) + 1;
  const from = range?.pickId === downId ? Math.max(range.from, minFrom) : minFrom;
  const to = range?.pickId === downId ? Math.min(Math.max(range.to, from), from + downMaxSpan - 1, lastSlot) : Math.min(from + downSpan - 1, lastSlot);
  const setFrom = (v: number) => downId !== null && setRange({ pickId: downId, from: v, to: Math.max(to, v) });
  const setTo = (v: number) => downId !== null && setRange({ pickId: downId, from, to: v });
  const slotOpts = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => ({ value: a + i, label: `#${a + i}` }));
  const down = useDerived(() => (tab === 'down' && downId !== null ? tradeDownOffers(l, downId, from, to) : []), [tab, downId, from, to]);
  const take = (d: PickDeal) => {
    const ev = act((lg) => applyPickDeal(lg, d));
    notify(ev?.accept ? 'Trade accepted.' : (ev?.reason ?? 'They backed out.'));
  };
  const names = (d: PickDeal, side: 'give' | 'get') => d[side].map((pk) => pickName(l, pk)).join(', ');
  return (
    <Card
      title="Pick trades"
      subtitle={tab === 'up' ? 'Picks ahead of your next one, and what their owners want' : 'Pick the slots you would move down to'}
      pad={false}
      action={
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'up' as const, label: 'Trade up' },
            { value: 'down' as const, label: 'Trade down' },
          ]}
        />
      }
    >
      {tab === 'up' &&
        (up.length === 0 ? (
          <Empty>You're on the clock.</Empty>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            <table className="tbl">
              <tbody>
                {up.map(({ target, deal, reason }) => (
                  <tr key={target.id}>
                    <td className="w-12 font-medium text-fg tabular">#{target.overall}</td>
                    <td className="w-16">
                      <TeamChip t={l.teams[target.owner]!} />
                    </td>
                    <td className="text-[13px]">
                      {deal ? (
                        <>
                          <span className="block text-muted">Send {names(deal, 'give')}</span>
                          <DealValue d={deal} />
                        </>
                      ) : (
                        <span className="text-xs text-faint">{reason ?? 'No package works.'}</span>
                      )}
                    </td>
                    <td className="!py-1 text-right">
                      {deal && (
                        <Button size="sm" icon={<ArrowUpRight size={13} />} onClick={() => take(deal)}>
                          Trade
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {tab === 'down' &&
        (downId === null ? (
          <Empty>You have no picks left in this draft.</Empty>
        ) : (
          <>
            <div className="flex flex-col gap-2 border-b border-line px-4 py-2 text-[13px] text-muted">
              <div className="flex items-center justify-between gap-3">
                Shop pick
                <Select value={downId} onChange={setChosen} options={myPicks.map((pk) => ({ value: pk.id, label: `#${pk.overall} · Round ${pk.round}` }))} width="w-40" />
              </div>
              <div className="flex items-center justify-between gap-3">
                Move down to
                <span className="flex items-center gap-1.5">
                  <Select value={from} onChange={setFrom} options={slotOpts(minFrom, lastSlot)} width="w-20" />
                  <span className="text-faint">to</span>
                  <Select value={to} onChange={setTo} options={slotOpts(from, Math.min(from + downMaxSpan - 1, lastSlot))} width="w-20" />
                </span>
              </div>
            </div>
            {down.length === 0 ? (
              <Empty>No other team picks in that range.</Empty>
            ) : (
              <div className="max-h-96 overflow-y-auto">
                <table className="tbl">
                  <tbody>
                    {down.map(({ target, deal: d }) => (
                      <tr key={target.id}>
                        <td className="w-12 font-medium text-fg tabular">#{target.overall}</td>
                        <td className="w-16">
                          <TeamChip t={l.teams[target.owner]!} />
                        </td>
                        <td className="text-[13px]">
                          {d ? (
                            <>
                              <span className="block text-muted">Get {names(d, 'get')}</span>
                              <DealValue d={d} />
                            </>
                          ) : (
                            <span className="text-xs text-faint">Too close to your slot: they won't move up for it.</span>
                          )}
                        </td>
                        <td className="!py-1 text-right">
                          {d && (
                            <Button size="sm" icon={<ArrowDownRight size={13} />} onClick={() => take(d)}>
                              Accept
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ))}
    </Card>
  );
}

/** The sport's lead measured test (football: the 40), or a dash before it's measured. */
function LeadCell({ l, p, k }: { l: League; p: Player; k: string }) {
  const M = sportOf(l).measurables;
  const v = M.value(p, k);
  return <td className="num">{v === undefined ? <span className="text-faint">—</span> : M.format(k, v)}</td>;
}
