// Pick a franchise from a freshly generated league. The season before is already in the books, so
// every team can be inspected (roster, cap, how it was built) before taking the job.
import { ArrowLeft, Briefcase } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { teamOutlook, type PosOutlook, type Tier } from '../../engine/ai/outlook';
import { MEDIA } from '../../engine/perception';
import { franchiseValue, newOwner } from '../../engine/owner/owner';
import { perceivedArchetype } from '../../engine/prospect-report';
import { powerRankings, type PowerRow } from '../../engine/season/power';
import { acquisition, capSummary, departures, type AcquiredHow, type CapSummary } from '../../engine/season/recap';
import { type League, type Player, type Pos, type Team } from '../../engine/types';
import { Grade, TeamSwatch } from '../components/bits';
import { ordinal, RankBar, TIER } from '../components/Needs';
import { PreviewPlayerModal } from '../components/PreviewPlayer';
import { DraftResults, FinalStandings, PlayoffResults } from '../components/SeasonRecap';
import { Badge, Button, Card, cx, Empty, KV, Select, SortTh, Tabs, useSort } from '../components/ui';
import { staffRankings } from '../../engine/staff/staff';
import { CoachRankings, SchemeFitCard, StaffTable } from './Staff';
import { money, ovrEstAs, pname, posName, posOptions, posOrder, potEstAs, teamName } from '../view';
import { MARKET_TIER_LABEL, marketTier } from '../../engine/club/market';
import { teamPlayers } from '../../engine/roster';
import { capHit, capModel } from '../../engine/cap';
import { ownerGoalFor } from '../../engine/modes/coach';
import { rulesOf, sportOf } from '../../engine/sport';
import type { TeamId } from '../../engine/ids';

type Tone = 'good' | 'accent' | 'neutral' | 'bad';

const tier = (rank: number): [string, Tone] =>
  rank <= 6 ? ['Contender', 'good'] : rank <= 16 ? ['Playoff hopeful', 'accent'] : rank <= 25 ? ['Middling', 'neutral'] : ['Rebuild', 'bad'];

const TONE_TEXT: Record<Tone, string> = { good: 'text-good', accent: 'text-accent', neutral: 'text-muted', bad: 'text-bad' };
const RANK_TONE: Record<Tier, string> = { strength: 'text-good', solid: 'text-muted', weak: 'text-warn', critical: 'text-bad' };

/** Everything the job board shows about one team. Ratings come only through the media's read (perception), never truth. */
interface JobRow {
  t: Team;
  power: PowerRow;
  label: string;
  tone: Tone;
  last: Team['history'][number] | undefined;
  cap: CapSummary;
  nextSpace: number; // $K of room under next year's cap after deals already on the books
  picks: number; // picks owned in the next draft
  firsts: number;
  starterAge: number; // average age of the media's projected starters
  units: Record<Pos, PosOutlook>;
  staff: { rating: number; rank: number }; // by reputation
}

function jobBoard(l: League): JobRow[] {
  const draft = l.season + 1; // the picker opens after this year's draft
  const staffRanks = staffRankings(l);
  return powerRankings(l).map((power) => {
    const t = l.teams[power.teamId]!;
    const [label, tone] = tier(power.rank);
    const cap = capSummary(l, t);
    const own = l.picks.filter((pk) => pk.season === draft && pk.owner === t.id);
    const outlook = teamOutlook(l, t.id, MEDIA);
    const starters = outlook.flatMap((o) => o.starters);
    return {
      t,
      power,
      label,
      tone,
      last: t.history.at(-1),
      cap,
      nextSpace: cap.nextYearCap - cap.nextYearCommitted,
      picks: own.length,
      firsts: own.filter((pk) => pk.round === 1).length,
      starterAge: starters.length ? starters.reduce((a, p) => a + p.age, 0) / starters.length : 0,
      units: Object.fromEntries(outlook.map((o) => [o.pos, o])) as Record<Pos, PosOutlook>,
      staff: staffRanks.find((s) => s.teamId === t.id)!,
    };
  });
}

const record = (h: { w: number; l: number; t: number }) => `${h.w}-${h.l}${h.t ? `-${h.t}` : ''}`;
const spaceTone = (k: number) => (k < 5000 ? 'text-bad' : k > 30000 ? 'text-good' : 'text-fg');

type Tab = 'teams' | 'coaches' | 'standings' | 'playoffs' | 'draft';

export function FranchisePicker({ league: l, owner = false, onBack, onTake }: { league: League; owner?: boolean; onBack: () => void; onTake: (teamId: TeamId) => void }) {
  // The preview league never changes, so build the board once.
  const [board] = useState(() => jobBoard(l));
  const [tab, setTab] = useState<Tab>('teams');
  const [team, setTeam] = useState<TeamId | null>(null);
  // The open player card and whose read it shows: the media's from league views, a team's own from its preview.
  const [card, setCard] = useState<{ id: number; as: TeamId } | null>(null);
  const last = l.history.at(-1);
  const cardPlayer = card && l.players[card.id];
  const modal = card && cardPlayer && <PreviewPlayerModal l={l} p={cardPlayer} as={card.as} onClose={() => setCard(null)} />;

  if (team !== null)
    return (
      <>
        <TeamPreview
          l={l}
          teamId={team}
          row={board.find((r) => r.t.id === team)!}
          onBack={() => setTeam(null)}
          onTake={() => onTake(team)}
          owner={owner}
          onPlayer={(id) => setCard({ id, as: team })}
        />
        {modal}
      </>
    );

  const champ = last && l.teams[last.champion]!;
  return (
    <div className="mx-auto max-w-[1400px] px-6 py-10">
      <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} onClick={onBack}>
        Back
      </Button>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">Choose your franchise</h1>
      <p className="mt-1 text-[13px] text-muted">
        {l.name}.{' '}
        {champ && (
          <>
            The {last.season} season is in the books: the {teamName(champ)} won the {l.champName}.{' '}
          </>
        )}
        Open any team to look at its roster, cap and offseason before you take the job. Expectations are the media's read, and they can be wrong.
      </p>
      <div className="mt-6 mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'teams', label: 'Teams' },
            { value: 'coaches', label: 'Coaches' },
            ...(last
              ? [
                  { value: 'standings' as const, label: `${last.season} standings` },
                  { value: 'playoffs' as const, label: `${last.season} playoffs & awards` },
                  { value: 'draft' as const, label: `${l.season} draft` },
                ]
              : []),
          ]}
        />
      </div>
      {tab === 'teams' && <JobBoard l={l} rows={board} onTeam={setTeam} />}
      {tab === 'coaches' && <CoachRankings l={l} onTeam={setTeam} />}
      {tab === 'standings' && last && <FinalStandings l={l} season={last.season} onTeam={setTeam} />}
      {tab === 'playoffs' && last && <PlayoffResults l={l} h={last} onTeam={setTeam} />}
      {tab === 'draft' && <DraftResults l={l} season={l.season} onTeam={setTeam} onPlayer={(id) => setCard({ id, as: MEDIA })} compare={false} />}
      {modal}
    </div>
  );
}

const HOW_TONE: Record<AcquiredHow, string> = {
  draft: 'text-accent',
  undrafted: 'text-accent',
  fa: 'text-good',
  resign: 'text-fg',
  trade: 'text-warn',
  original: 'text-faint',
};

type RosterCol = 'pos' | 'name' | 'age' | 'exp' | 'ovr' | 'pot' | 'cap' | 'yrs' | 'how';

function TeamPreview({
  l,
  teamId,
  row,
  onBack,
  onTake,
  onPlayer,
  owner,
}: {
  l: League;
  teamId: TeamId;
  row: JobRow;
  onBack: () => void;
  onTake: () => void;
  onPlayer: (id: number) => void;
  owner: boolean;
}) {
  const t = l.teams[teamId]!;
  const [filter, setFilter] = useState<Pos | 'ALL'>('ALL');
  const h = t.history.at(-1);
  const { cap } = row;
  const goal = ownerGoalFor(l, teamId);
  // Owner mode: what the club would look like on day one (a throwaway state; the preview league isn't touched).
  const [biz] = useState(() => (owner ? newOwner(l, teamId) : null));
  const roster = teamPlayers(l, teamId).map((p) => ({ p, e: ovrEstAs(l, teamId, p), pot: potEstAs(l, teamId, p), a: acquisition(l, p) }));
  type Row = (typeof roster)[number];
  const moved = (how: AcquiredHow[]) => roster.filter((r) => how.includes(r.a.how) && r.a.season === l.season);
  const drafted = moved(['draft']).sort((a, b) => a.p.draft!.pick - b.p.draft!.pick);
  const signed = moved(['fa', 'undrafted', 'trade']).sort((a, b) => capHit(b.p.contract) - capHit(a.p.contract));
  const resigned = moved(['resign']).sort((a, b) => capHit(b.p.contract) - capHit(a.p.contract));
  const gone = departures(l, teamId)
    .map((d) => ({ ...d, e: ovrEstAs(l, teamId, d.p) }))
    .sort((a, b) => b.e.mean - a.e.mean);

  const { sorted, sort, onSort } = useSort<Row, RosterCol>(
    roster.filter((r) => filter === 'ALL' || r.p.pos === filter),
    {
      pos: (r) => posOrder(l)[r.p.pos] * 1000 - r.e.mean,
      name: (r) => `${r.p.last} ${r.p.first}`,
      age: (r) => r.p.age,
      exp: (r) => r.p.experience,
      ovr: (r) => r.e.mean,
      pot: (r) => (r.p.age <= 26 ? r.pot.mean : -1),
      cap: (r) => capHit(r.p.contract),
      yrs: (r) => r.p.contract?.yearsLeft ?? 0,
      how: (r) => `${r.a.how === 'original' ? 'z' : r.a.how}${r.a.label}`,
    },
    { key: 'pos', dir: 'asc' },
    ['pos', 'name', 'age', 'exp', 'how'],
  );
  const th = { sort, onSort };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} onClick={onBack}>
        All teams
      </Button>
      <div className="mt-4 mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <TeamSwatch t={t} size={20} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">{teamName(t)}</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {t.conf === 0 ? 'East' : 'West'} {['North', 'South', 'East', 'West'][t.div]} ·{' '}
              {t.roof === 'dome' ? 'Dome' : `${t.climate[0]!.toUpperCase()}${t.climate.slice(1)} climate`} · power rank #{row.power.rank}
            </p>
          </div>
        </div>
        <Button variant="primary" icon={<Briefcase size={14} />} onClick={onTake}>
          {owner ? 'Buy the club' : 'Take the job'}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Expectations">
          <KV
            items={[
              ['Power rank', `#${row.power.rank} of ${l.teams.length}`],
              ['Media outlook', <Badge tone={row.tone}>{row.label}</Badge>],
              ['Coaching staff', `${row.staff.rating} overall · #${row.staff.rank} of ${l.teams.length}`],
              [owner ? 'Fans expect' : "Owner's goal", goal.text],
              ...(biz
                ? ([
                    ['Market size', `${MARKET_TIER_LABEL[marketTier(biz.market)]} (×${biz.market.toFixed(2)})`],
                    ['Stadium', `${biz.stadium.capacity.toLocaleString()} seats · ${biz.stadium.suites} suites · condition ${biz.stadium.condition}`],
                    ['Franchise value', money(franchiseValue(l, biz))],
                  ] as [ReactNode, ReactNode][])
                : []),
              ...(h
                ? ([
                    [`${h.season} record`, `${h.w}-${h.l}${h.t ? `-${h.t}` : ''}${h.seed ? ` · #${h.seed} seed` : ''}`],
                    [`${h.season} finish`, h.result],
                    ['Points for / against', `${h.pf} / ${h.pa}`],
                  ] as [ReactNode, ReactNode][])
                : []),
            ]}
          />
        </Card>
        <Card title={`Salary cap · ${l.season}`}>
          <KV
            items={[
              ['Cap', money(cap.cap)],
              ['Payroll', money(cap.payroll)],
              ['Dead money', money(cap.dead)],
              [capModel(l).roomLabel, <span className={spaceTone(cap.space)}>{money(cap.space)}</span>],
              [`Committed for ${l.season + 1}`, `${money(cap.nextYearCommitted)} of ${money(cap.nextYearCap)}`],
              [`${l.season + 1} space`, money(row.nextSpace)],
            ]}
          />
        </Card>
        <Card title={`${l.season} offseason`}>
          <KV
            items={[
              ['Drafted', drafted.length],
              ['Signed in free agency', signed.length],
              ['Re-signed', resigned.length],
              ['Departed', gone.length],
              ['Roster', `${roster.length} of ${rulesOf(l).rosterMax}`],
              ['Avg starter age', row.starterAge.toFixed(1)],
              [`${l.season + 1} draft picks`, `${row.picks}${row.firsts !== 1 ? ` · ${row.firsts} first-rounders` : ''}`],
            ]}
          />
        </Card>
      </div>

      <UnitCard l={l} units={row.units} />

      <div className="mt-4 flex flex-col gap-4">
        <StaffTable l={l} tid={teamId} editable={false} />
        <SchemeFitCard l={l} tid={teamId} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <MoveList title="Draft class" empty="No picks made." rows={drafted} extra={(r) => `R${r.p.draft!.round} #${r.p.draft!.pick}`} onPlayer={onPlayer} />
        <MoveList title="Free-agent signings" empty="No outside signings." rows={signed} extra={(r) => contractStr(r.p)} onPlayer={onPlayer} />
        <MoveList title="Re-signed" empty="Nobody re-signed." rows={resigned} extra={(r) => contractStr(r.p)} onPlayer={onPlayer} />
        <Card title="Departures" subtitle={`Played for the ${t.name} in ${l.season - 1}`} pad={false}>
          {gone.length === 0 ? (
            <Empty>Nobody left.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {gone.slice(0, 12).map(({ p, e, to }) => (
                  <tr key={p.id} className="row-click" onClick={() => onPlayer(p.id)}>
                    <td className="w-14 text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">{pname(p)}</td>
                    <td className="w-36">
                      <Grade e={e} compact />
                    </td>
                    <td className="w-24 text-right text-muted">{to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {gone.length > 12 && <p className="px-4 py-2 text-xs text-faint">and {gone.length - 12} more</p>}
        </Card>
      </div>

      <Card
        className="mt-4"
        title="Roster"
        subtitle="Grades are this front office's own read of its players, the same view you'll inherit."
        pad={false}
        action={<Select value={filter} onChange={setFilter} options={posOptions(l)} />}
      >
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh k="pos" {...th} className="w-16">
                  Pos
                </SortTh>
                <SortTh k="name" {...th}>
                  Name
                </SortTh>
                <SortTh k="age" {...th} num className="w-14">
                  Age
                </SortTh>
                <SortTh k="exp" {...th} num className="w-14">
                  Exp
                </SortTh>
                <SortTh k="ovr" {...th} className="w-44">
                  Overall
                </SortTh>
                <SortTh k="pot" {...th} className="w-28">
                  Potential
                </SortTh>
                <SortTh k="cap" {...th} num className="w-24">
                  Cap hit
                </SortTh>
                <SortTh k="yrs" {...th} num className="w-14">
                  Yrs
                </SortTh>
                <SortTh k="how" {...th} className="w-40">
                  Acquired
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ p, e, pot, a }) => (
                <tr key={p.id} className="row-click" onClick={() => onPlayer(p.id)}>
                  <td className="text-muted">{p.pos}</td>
                  <td className="font-medium text-fg">
                    {pname(p)}
                    <span className="ml-2 text-xs font-normal text-faint">{perceivedArchetype(l, teamId, p).name}</span>
                  </td>
                  <td className="num">{p.age}</td>
                  <td className="num text-muted">{p.experience === 0 ? 'R' : p.experience}</td>
                  <td>
                    <Grade e={e} />
                  </td>
                  <td>{p.age <= 26 ? <Grade e={pot} compact /> : <span className="text-faint">—</span>}</td>
                  <td className="num">{money(capHit(p.contract))}</td>
                  <td className="num">{p.contract?.yearsLeft ?? '—'}</td>
                  <td className={cx('truncate', HOW_TONE[a.how])}>
                    {a.label}
                    {a.how !== 'original' && a.season !== l.season && <span className="ml-1 text-xs text-faint">{a.season}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mt-6 flex justify-end">
        <Button variant="primary" icon={<Briefcase size={14} />} onClick={onTake}>
          {owner ? `Buy the ${t.name}` : `Take the ${t.name} job`}
        </Button>
      </div>
    </div>
  );
}

type BoardCol = 'rank' | 'team' | 'record' | 'space' | 'next' | 'picks' | 'age' | 'staff' | Pos;

function JobBoard({ l, rows, onTeam }: { l: League; rows: JobRow[]; onTeam: (id: TeamId) => void }) {
  const posSort = Object.fromEntries(sportOf(l).positions.map((pos) => [pos, (r: JobRow) => r.units[pos].rank])) as Record<Pos, (r: JobRow) => number>;
  const { sorted, sort, onSort } = useSort<JobRow, BoardCol>(
    rows,
    {
      rank: (r) => r.power.rank,
      team: (r) => teamName(r.t),
      record: (r) => (r.last ? r.last.w + r.last.t / 2 - r.last.l : 0),
      space: (r) => r.cap.space,
      next: (r) => r.nextSpace,
      picks: (r) => r.picks + r.firsts / 10,
      age: (r) => r.starterAge,
      staff: (r) => r.staff.rank,
      ...posSort,
    },
    { key: 'rank', dir: 'asc' },
    ['rank', 'team', 'age', 'staff', ...sportOf(l).positions],
  );
  const th = { sort, onSort };
  const prior = rows[0]?.last?.season;
  return (
    <>
      <Card pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh k="rank" {...th} num className="w-12">
                  #
                </SortTh>
                <SortTh k="team" {...th}>
                  Team
                </SortTh>
                <SortTh k="record" {...th} num className="w-20">
                  {prior ?? 'Last'}
                </SortTh>
                <SortTh k="space" {...th} num className="w-24">
                  {capModel(l).roomLabel}
                </SortTh>
                <SortTh k="next" {...th} num className="w-24">
                  {l.season + 1} room
                </SortTh>
                <SortTh k="picks" {...th} num className="w-20">
                  Picks
                </SortTh>
                <SortTh k="age" {...th} num className="w-14">
                  Age
                </SortTh>
                <SortTh k="staff" {...th} num className="w-16">
                  Staff
                </SortTh>
                {sportOf(l).positions.map((pos) => (
                  <SortTh key={pos} k={pos} {...th} num className="w-11 px-1.5!">
                    {pos}
                  </SortTh>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.t.id} className="row-click" onClick={() => onTeam(r.t.id)}>
                  <td className="num font-semibold">{r.power.rank}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <TeamSwatch t={r.t} size={10} />
                      <span className="truncate font-medium text-fg">{teamName(r.t)}</span>
                    </div>
                    <div className="mt-0.5 truncate pl-[18px] text-xs text-faint">
                      <span className={TONE_TEXT[r.tone]}>{r.label}</span>
                      {r.last && ` · ${r.last.result}`}
                    </div>
                  </td>
                  <td className="num">{r.last ? record(r.last) : '—'}</td>
                  <td className={cx('num', spaceTone(r.cap.space))}>{money(r.cap.space)}</td>
                  <td className="num text-muted">{money(r.nextSpace)}</td>
                  <td className="num">
                    {r.picks}
                    {r.firsts !== 1 && <span className={cx('ml-1 text-xs', r.firsts ? 'text-good' : 'text-warn')}>{r.firsts ? `${r.firsts}×R1` : 'no R1'}</span>}
                  </td>
                  <td className="num text-muted">{r.starterAge.toFixed(1)}</td>
                  <td
                    className={cx('num', r.staff.rank <= 8 ? 'text-good' : r.staff.rank >= 25 ? 'text-warn' : 'text-fg')}
                    title={`Coaching staff: ${r.staff.rating} overall, ${ordinal(r.staff.rank)}`}
                  >
                    {r.staff.rank}
                  </td>
                  {sportOf(l).positions.map((pos) => {
                    const u = r.units[pos];
                    return (
                      <td key={pos} className={cx('num px-1.5!', RANK_TONE[u.tier])} title={`${posName(l, pos)}: ${ordinal(u.rank)} (${TIER[u.tier].label.toLowerCase()})`}>
                        {u.rank}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-faint">
        # is the preseason power ranking. Position columns rank each starting unit against the league, 1 = best (green top 8, amber 21–27, red 28 and below). Room is next year's
        cap minus the deals already on the books. Picks are owned selections in the {l.season + 1} draft. Age is the average age of the projected starters. Staff ranks the coaching
        staff by reputation (Coaches tab for the full list). Every grade here is the media's read and can be wrong.
      </p>
    </>
  );
}

function UnitCard({ l, units }: { l: League; units: Record<Pos, PosOutlook> }) {
  return (
    <Card className="mt-4" title="Position groups" subtitle="Each starting unit ranked against the league, by the media's read." pad={false}>
      <div className="grid sm:grid-cols-2">
        {sportOf(l).positions.map((pos) => {
          const u = units[pos];
          return (
            <div key={pos} className="flex items-center gap-3 border-b border-line px-4 py-2">
              <span className="w-12 shrink-0 text-xs text-muted">{pos}</span>
              <div className="w-24 shrink-0">
                <div className="flex items-baseline justify-between">
                  <span className={cx('text-[13px] font-medium tabular', RANK_TONE[u.tier])}>{ordinal(u.rank)}</span>
                  <span className="text-[11px] text-faint">{TIER[u.tier].label}</span>
                </div>
                <RankBar rank={u.rank} tier={u.tier} />
              </div>
              <Grade e={u.starterGrade} compact />
              <span className="min-w-0 flex-1 truncate text-right text-xs text-faint">{u.risks.join(' · ')}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function contractStr(p: Player): string {
  const c = p.contract;
  return c ? `${money(capHit(c))} · ${c.yearsLeft} yr${c.yearsLeft === 1 ? '' : 's'}` : '';
}

interface MoveRow {
  p: Player;
  e: ReturnType<typeof ovrEstAs>;
}

function MoveList<R extends MoveRow>({
  title,
  empty,
  rows,
  extra,
  onPlayer,
}: {
  title: string;
  empty: string;
  rows: R[];
  extra: (r: R) => string;
  onPlayer: (id: number) => void;
}) {
  return (
    <Card title={title} pad={false}>
      {rows.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <table className="tbl">
          <tbody>
            {rows.map((r) => (
              <tr key={r.p.id} className="row-click" onClick={() => onPlayer(r.p.id)}>
                <td className="w-14 text-muted">{r.p.pos}</td>
                <td className="font-medium text-fg">
                  {pname(r.p)}
                  <span className="ml-2 text-xs text-faint">{r.p.age}</span>
                </td>
                <td className="w-36">
                  <Grade e={r.e} compact />
                </td>
                <td className="w-36 text-right text-muted tabular">{extra(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
