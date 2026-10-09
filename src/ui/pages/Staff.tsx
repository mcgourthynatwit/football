// Coaching staff: your staff and budget, how the roster fits your schemes, and free-agent coaches to hire.
// Other teams' staffs are read-only under /team/:id/staff.
import { AlertTriangle, CalendarPlus, ClipboardList, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CONFIG } from '../../engine/config/balance';
import { ASSISTANT_ROLES, coachArchetype, POS_COACH, ROLE_LABEL, ROLE_SHORT, schemeById, sideOf, STAFF } from '../../sports/football/staff-defs';
import {
  applyExtend,
  applyFire,
  applyHire,
  askingSalary,
  extensionTerms,
  hireProblem,
  reputation,
  staffBudget,
  staffName,
  staffOf,
  staffPayroll,
  staffPool,
  staffRankings,
  teamSchemes,
} from '../../engine/staff/staff';
import { applyUserCoach, applyUserSchemes, buildLeft, buildProblem, canChangeSchemes, defaultBuild, isCoachMode, userCoach, type CoachBuild } from '../../engine/staff/user-coach';
import type { League, Player, Staffer, StaffRole } from '../../engine/types';
import { useDerived, useLeague, useStore } from '../../store/store';
import { CoachBuilder } from '../components/CoachBuilder';
import { ArchBadge, CoachGrade, CoachName, FitBadge, SchemeLabel, SkillGrade } from '../components/Staff';
import { Badge, Button, Card, Empty, IconButton, Modal, PageHeader, Segmented, SortTh, cx, useSort } from '../components/ui';
import { archetypeEst, money, pname, rosterFitEst, teamName } from '../view';
import { TeamSwatch } from '../components/bits';
import { TeamShell } from './TeamPages';
import { football } from '../../sports/football';
import { roleGroup, schemeFit } from '../../engine/staff/model';
import { STAFF_ROLES } from '../../sports/football/keys';
import { asTeamId, type TeamId } from '../../engine/ids';

const yrs = (n: number) => `${n} yr`;

export function StaffPage() {
  const l = useLeague();
  const me = userCoach(l);
  return (
    <>
      <PageHeader
        title="Coaching staff"
        description={
          me
            ? 'You are the head coach: you install the schemes and your coordinators run them. Every coach shapes how fast players develop. The owner pays the staff, you included, out of a separate budget, not the cap.'
            : 'Coordinators set the schemes and call the games; every coach shapes how fast players develop. The owner pays the staff out of a separate budget, not the cap.'
        }
        actions={me && <SystemsButton l={l} me={me} />}
      />
      <div className="flex flex-col gap-4">
        {isCoachMode(l) && !me && <TakeOverCard l={l} />}
        <StaffTable l={l} tid={l.userTeamId} editable />
        <SchemeFitCard l={l} tid={l.userTeamId} />
        <PoolCard l={l} />
      </div>
    </>
  );
}

export function TeamStaff() {
  const l = useLeague();
  const tid = asTeamId(Number(useParams().teamId));
  return (
    <TeamShell tid={tid} section="staff">
      <div className="flex flex-col gap-4">
        <StaffTable l={l} tid={tid} editable={false} />
        <SchemeFitCard l={l} tid={tid} />
      </div>
    </TeamShell>
  );
}

type Pending = { kind: 'fire'; role: StaffRole } | { kind: 'hire'; s: Staffer; role: StaffRole } | { kind: 'extend'; role: StaffRole };

export function StaffTable({ l, tid, editable }: { l: League; tid: TeamId; editable: boolean }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [pending, setPending] = useState<Pending | null>(null);
  const budget = staffBudget(l);
  const pay = staffPayroll(l, tid);
  const dead = l.teams[tid]?.staffDead ?? 0;
  const rank = useDerived(() => staffRankings(l).find((r) => r.teamId === tid)!, [tid]);
  const run = (fn: (lg: League) => string | null | void) => {
    const err = act((lg) => fn(lg));
    if (typeof err === 'string') notify(err);
    setPending(null);
  };
  return (
    <Card
      title="Staff"
      subtitle={
        <>
          Staff overall {rank.rating} · #{rank.rank} of {l.teams.length} · budget {money(pay)} of {money(budget)}
          {dead > 0 && ` · ${money(dead)} in buyouts this league year`}
        </>
      }
      pad={false}
    >
      <div className="overflow-x-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-36" />
            <col className="w-40" />
            <col className="w-12" />
            <col className="w-40" />
            <col className="w-28" />
            <col className="w-28" />
            <col className="w-12" />
            <col className="w-12" />
            <col className="w-12" />
            <col className="w-20" />
            <col className="w-12" />
            {editable && <col className="w-20" />}
          </colgroup>
          <thead>
            <tr>
              <th>Role</th>
              <th>Coach</th>
              <th className="num">Age</th>
              <th>Archetype</th>
              <th>Scheme</th>
              <th>Overall</th>
              <th title="Game planning">Plan</th>
              <th title="Development">Dev</th>
              <th title="Leadership">Lead</th>
              <th className="num">Salary</th>
              <th className="num">Yrs</th>
              {editable && <th />}
            </tr>
          </thead>
          <tbody>
            {STAFF_ROLES.map((role) => {
              const s = staffOf(l, tid, role);
              const ownSystems = !!staffOf(l, tid, 'hc')?.schemes;
              return (
                <tr key={role}>
                  <td className="text-muted">{ROLE_LABEL[role]}</td>
                  {s ? (
                    <>
                      <td className="truncate">
                        <CoachName l={l} s={s} />
                        {s.user && (
                          <span className="ml-1.5">
                            <Badge tone="accent">You</Badge>
                          </span>
                        )}
                      </td>
                      <td className="num">{s.age}</td>
                      <td>
                        <ArchBadge s={s} />
                      </td>
                      <td className={s.schemes ? undefined : 'truncate'}>
                        {s.schemes ? (
                          <span className="flex flex-col text-xs leading-4">
                            <SchemeLabel scheme={schemeById(s.schemes.off)} />
                            <SchemeLabel scheme={schemeById(s.schemes.def)} />
                          </span>
                        ) : ownSystems && (role === 'oc' || role === 'dc') ? (
                          <span className="text-muted" title="He runs the system the head coach installed.">
                            Runs yours
                          </span>
                        ) : (
                          <SchemeLabel scheme={schemeById(s.scheme)} />
                        )}
                      </td>
                      <td>
                        <CoachGrade l={l} s={s} />
                      </td>
                      <td>{role === 'hc' || role === 'oc' || role === 'dc' ? <SkillGrade l={l} s={s} k="tactics" /> : <span className="text-faint">—</span>}</td>
                      <td>
                        <SkillGrade l={l} s={s} k="develop" />
                      </td>
                      <td>
                        <SkillGrade l={l} s={s} k="lead" />
                      </td>
                      <td className="num">{money(s.salary)}</td>
                      <td className={cx('num', !s.user && s.yearsLeft <= 1 && 'text-warn')}>{s.user ? '—' : s.yearsLeft}</td>
                      {editable && s.user && <td />}
                      {editable && !s.user && (
                        <td>
                          <div className="flex justify-end gap-1">
                            <IconButton label="Extend" onClick={() => setPending({ kind: 'extend', role })}>
                              <CalendarPlus size={14} />
                            </IconButton>
                            <IconButton label="Fire" onClick={() => setPending({ kind: 'fire', role })}>
                              <UserMinus size={14} />
                            </IconButton>
                          </div>
                        </td>
                      )}
                    </>
                  ) : (
                    <td colSpan={editable ? 11 : 10}>
                      <Badge tone="warn">
                        <AlertTriangle size={11} />
                        Vacant
                      </Badge>
                      <span className="ml-2 text-xs text-muted">
                        {role === 'oc' || role === 'dc'
                          ? 'An interim is calling plays with no scheme. Hire from the pool below.'
                          : 'Nobody is coaching this group. Hire from the pool below.'}
                        {editable && ' If it is still empty at kickoff of week 1, the front office fills it.'}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pending && <ConfirmStaff l={l} tid={tid} p={pending} onClose={() => setPending(null)} run={run} />}
    </Card>
  );
}

function ConfirmStaff({ l, tid, p, onClose, run }: { l: League; tid: TeamId; p: Pending; onClose: () => void; run: (fn: (lg: League) => string | null | void) => void }) {
  const cur = staffOf(l, tid, p.role);
  const buyout = cur ? Math.round(cur.salary * Math.min(CONFIG.staff.buyout, cur.yearsLeft)) : 0;
  if (p.kind === 'extend' && cur) {
    const t = extensionTerms(l, cur);
    return (
      <Modal title={`Extend ${staffName(cur)}?`} onClose={onClose}>
        <p className="text-[13px] text-muted">
          {yrs(t.years)} left in all at {money(t.salary)} a year (now {money(cur.salary)}, {yrs(cur.yearsLeft)} left).
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run((lg) => applyExtend(lg, tid, p.role))}>
            Extend
          </Button>
        </div>
      </Modal>
    );
  }
  if (p.kind === 'fire' && cur) {
    return (
      <Modal title={`Fire ${staffName(cur)}?`} onClose={onClose}>
        <p className="text-[13px] text-muted">
          His {money(buyout)} buyout counts against this league year's staff budget. The {ROLE_LABEL[p.role].toLowerCase()} chair stays empty until you hire someone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={() => run((lg) => void applyFire(lg, tid, p.role))}>
            Fire
          </Button>
        </div>
      </Modal>
    );
  }
  if (p.kind === 'hire') {
    const ask = askingSalary(l, p.s, p.role);
    return (
      <Modal title={`Hire ${staffName(p.s)}?`} onClose={onClose}>
        <p className="text-[13px] text-muted">
          {ROLE_LABEL[p.role]} for {yrs(CONFIG.staff.hireYears[roleGroup(STAFF, p.role)])} at {money(ask)} a year.
          {cur && ` ${staffName(cur)} is let go; his ${money(buyout)} buyout counts against this year's budget.`}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run((lg) => applyHire(lg, tid, p.s.id, p.role))}>
            Hire
          </Button>
        </div>
      </Modal>
    );
  }
  return null;
}

/** Starters on each side of the ball by our read of how they fit the current schemes. */
export function SchemeFitCard({ l, tid }: { l: League; tid: TeamId }) {
  const schemes = teamSchemes(l, tid);
  const rows = useDerived(() => starterFits(l, tid), [tid]);
  return (
    <Card title="Scheme fit" subtitle="Each starter's style, as scouted, against the schemes. Fits play and develop a little better; poor fits worse, and they notice." pad>
      <div className="grid gap-6 md:grid-cols-2">
        {(['off', 'def'] as const).map((side) => {
          const scheme = side === 'off' ? schemes.off : schemes.def;
          const list = rows.filter((r) => sideOf(r.p.pos) === side);
          const fits = list.filter((r) => r.fit > 0);
          const poor = list.filter((r) => r.fit < 0);
          return (
            <div key={side}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <div className="text-[13px] font-semibold text-fg">
                  {side === 'off' ? 'Offense' : 'Defense'} · <SchemeLabel scheme={scheme} />
                </div>
                <div className="text-xs text-muted tabular">
                  {fits.length} fit · {poor.length} poor · {list.length - fits.length - poor.length} neutral
                </div>
              </div>
              {!scheme ? <Empty>No coordinator, no scheme.</Empty> : <FitList l={l} rows={[...fits, ...poor]} />}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function FitList({ l, rows }: { l: League; rows: { p: Player; fit: number }[] }) {
  const open = useStore((s) => s.openPlayer);
  if (!rows.length) return <p className="text-xs text-faint">Every starter is a neutral fit.</p>;
  return (
    <table className="tbl">
      <tbody>
        {rows.map(({ p }) => (
          <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
            <td className="w-12 text-muted">{p.pos}</td>
            <td className="font-medium text-fg">
              {pname(p)}
              <span className="ml-2 text-xs font-normal text-faint">{archetypeEst(l, p).name}</span>
            </td>
            <td className="w-24 text-right">
              <FitBadge l={l} p={p} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function starterFits(l: League, tid: TeamId): { p: Player; fit: number }[] {
  const t = l.teams[tid]!;
  const schemes = teamSchemes(l, tid);
  const out: { p: Player; fit: number }[] = [];
  for (const pos of Object.keys(POS_COACH) as (keyof typeof POS_COACH)[]) {
    const side = sideOf(pos);
    const scheme = side === 'off' ? schemes.off : side === 'def' ? schemes.def : null;
    if (!scheme) continue;
    for (const id of t.depth[pos].slice(0, football.starters[pos])) {
      const p = l.players[id];
      if (p) out.push({ p, fit: schemeFit(scheme, pos, archetypeEst(l, p).id) });
    }
  }
  return out;
}

type PoolCol = 'name' | 'age' | 'grade' | 'ask' | 'fit';
type RoleFilter = 'hc' | 'oc' | 'dc' | 'assistants';

function PoolCard({ l }: { l: League }) {
  const tid = l.userTeamId;
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [filter, setFilter] = useState<RoleFilter>('oc');
  // A head coach who installs his own systems (the user) makes a coordinator's scheme moot, and his chair isn't for hire.
  const me = userCoach(l);
  const [pending, setPending] = useState<Pending | null>(null);
  const roles: StaffRole[] = filter === 'assistants' ? [...ASSISTANT_ROLES] : [filter];
  const rows = useDerived(
    () =>
      roles
        .flatMap((r) => staffPool(l, r))
        .map((s) => {
          const rf = rosterFitEst(l, tid, schemeById(s.scheme));
          return { s, rep: reputation(l, s), ask: askingSalary(l, s), rf, problem: hireProblem(l, tid, s) };
        }),
    [filter],
  );
  const { sorted, sort, onSort } = useSort<(typeof rows)[number], PoolCol>(
    rows,
    { name: (r) => r.s.last, age: (r) => r.s.age, grade: (r) => r.rep, ask: (r) => r.ask, fit: (r) => r.rf.fit - r.rf.poor },
    { key: 'grade', dir: 'desc' },
    ['name', 'age'],
  );
  const th = { sort, onSort };
  const coord = (filter === 'oc' || filter === 'dc') && !me;
  const run = (fn: (lg: League) => string | null | void) => {
    const err = act((lg) => fn(lg));
    if (typeof err === 'string') notify(err);
    setPending(null);
  };
  return (
    <Card
      title="Available coaches"
      subtitle="Free agents. The best coaches are usually employed: watch for firings and expiring deals each offseason."
      action={
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            ...(me ? [] : [{ value: 'hc' as const, label: 'HC' }]),
            { value: 'oc', label: 'OC' },
            { value: 'dc', label: 'DC' },
            { value: 'assistants', label: 'Position coaches' },
          ]}
        />
      }
      pad={false}
    >
      {sorted.length === 0 ? (
        <Empty>Nobody available right now.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh k="name" {...th}>
                  Coach
                </SortTh>
                {filter === 'assistants' && <th className="w-20">Role</th>}
                <SortTh k="age" {...th} num className="w-14">
                  Age
                </SortTh>
                {filter !== 'assistants' && <th className="w-44">Archetype</th>}
                {coord && <th className="w-32">Scheme</th>}
                {coord && (
                  <SortTh k="fit" {...th} className="w-36">
                    Our starters
                  </SortTh>
                )}
                <SortTh k="grade" {...th} className="w-28">
                  Overall
                </SortTh>
                <SortTh k="ask" {...th} num className="w-24">
                  Asking
                </SortTh>
                <th className="w-28" />
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ s, ask, rf, problem }) => (
                <tr key={s.id}>
                  <td className="truncate">
                    <CoachName l={l} s={s} />
                  </td>
                  {filter === 'assistants' && <td className="text-muted">{ROLE_SHORT[s.role]}</td>}
                  <td className="num">{s.age}</td>
                  {filter !== 'assistants' && (
                    <td>
                      <ArchBadge s={s} />
                    </td>
                  )}
                  {coord && (
                    <td>
                      <SchemeLabel scheme={schemeById(s.scheme)} />
                    </td>
                  )}
                  {coord && (
                    <td className="text-xs tabular">
                      <span className="text-good">{rf.fit} fit</span>
                      <span className="text-faint"> · </span>
                      <span className={rf.poor ? 'text-warn' : 'text-faint'}>{rf.poor} poor</span>
                    </td>
                  )}
                  <td>
                    <CoachGrade l={l} s={s} />
                  </td>
                  <td className="num">{money(ask)}</td>
                  <td className="text-right">
                    <Button size="sm" icon={<UserPlus size={13} />} disabled={!!problem} title={problem ?? undefined} onClick={() => setPending({ kind: 'hire', s, role: s.role })}>
                      {staffOf(l, tid, s.role) ? 'Replace' : 'Hire'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pending && <ConfirmStaff l={l} tid={tid} p={pending} onClose={() => setPending(null)} run={run} />}
    </Card>
  );
}

/** One line for the dashboard: vacancies, expiring deals. */
export function staffAlerts(l: League): string[] {
  const out: string[] = [];
  const tid = l.userTeamId;
  for (const role of STAFF_ROLES) {
    const s = staffOf(l, tid, role);
    if (!s) out.push(`No ${ROLE_LABEL[role].toLowerCase()}.`);
    else if (!s.user && s.yearsLeft <= 1 && (l.phase === 'regular' || l.phase === 'playoffs' || l.phase === 'seasonEnd'))
      out.push(`${ROLE_LABEL[role]} ${staffName(s)} is in the last year of his deal.`);
  }
  return out;
}

type RankMode = 'staffs' | 'hc' | 'coord' | 'pos';
type CoachCol = 'rank' | 'name' | 'age' | 'ovr' | 'team';

/** League-wide coach rankings by reputation: whole staffs, or individual coaches by job. */
export function CoachRankings({ l, onTeam }: { l: League; onTeam: (teamId: TeamId) => void }) {
  const [mode, setMode] = useState<RankMode>('staffs');
  return (
    <Card
      title="Coach rankings"
      subtitle="By reputation. The dots show how established a coach is; a short track record can mislead."
      action={
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'staffs', label: 'Staffs' },
            { value: 'hc', label: 'Head coaches' },
            { value: 'coord', label: 'Coordinators' },
            { value: 'pos', label: 'Position coaches' },
          ]}
        />
      }
      pad={false}
    >
      {mode === 'staffs' ? <StaffRankTable l={l} onTeam={onTeam} /> : <CoachRankTable l={l} mode={mode} onTeam={onTeam} />}
    </Card>
  );
}

function StaffRankTable({ l, onTeam }: { l: League; onTeam: (teamId: TeamId) => void }) {
  const rows = useDerived(() => staffRankings(l), []);
  const cell = (tid: TeamId, role: StaffRole) => {
    const s = staffOf(l, tid, role);
    if (!s) return <span className="text-faint">Vacant</span>;
    const scheme = schemeById(s.scheme);
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <CoachGrade l={l} s={s} />
          <span className="truncate">
            <CoachName l={l} s={s} />
          </span>
        </div>
        <div className="mt-0.5 truncate text-xs text-faint">
          {coachArchetype(s.arch)?.tier !== 'pro' && <span className="text-accent">{coachArchetype(s.arch)?.name}</span>}
          {coachArchetype(s.arch)?.tier !== 'pro' && scheme && ' · '}
          {scheme?.name}
        </div>
      </div>
    );
  };
  return (
    <div className="overflow-x-auto">
      <table className="tbl table-fixed">
        <colgroup>
          <col className="w-12" />
          <col className="w-56" />
          <col className="w-20" />
          <col />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Team</th>
            <th className="num">Staff</th>
            <th>Head coach</th>
            <th>Offensive coordinator</th>
            <th>Defensive coordinator</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const t = l.teams[r.teamId]!;
            return (
              <tr key={r.teamId} className="row-click" onClick={() => onTeam(r.teamId)}>
                <td className="num font-semibold">{r.rank}</td>
                <td>
                  <span className="flex items-center gap-2">
                    <TeamSwatch t={t} size={10} />
                    <span className="truncate font-medium text-fg">{teamName(t)}</span>
                  </span>
                </td>
                <td className="num font-semibold">{r.rating}</td>
                <td>{cell(r.teamId, 'hc')}</td>
                <td>{cell(r.teamId, 'oc')}</td>
                <td>{cell(r.teamId, 'dc')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CoachRankTable({ l, mode, onTeam }: { l: League; mode: Exclude<RankMode, 'staffs'>; onTeam: (teamId: TeamId) => void }) {
  const roles: StaffRole[] = mode === 'hc' ? ['hc'] : mode === 'coord' ? ['oc', 'dc'] : [...ASSISTANT_ROLES];
  const rows = useDerived(() => {
    const list = l.teams.flatMap((t) => roles.map((r) => staffOf(l, t.id, r)).filter((s): s is Staffer => s !== null));
    const byOvr = [...list].sort((a, b) => reputation(l, b) - reputation(l, a) || a.id - b.id);
    return byOvr.map((s, i) => ({ s, rank: i + 1, rep: reputation(l, s) }));
  }, [mode]);
  const { sorted, sort, onSort } = useSort<(typeof rows)[number], CoachCol>(
    rows,
    { rank: (r) => r.rank, name: (r) => r.s.last, age: (r) => r.s.age, ovr: (r) => r.rep, team: (r) => teamName(l.teams[r.s.teamId!]!) },
    { key: 'rank', dir: 'asc' },
    ['rank', 'name', 'age', 'team'],
  );
  const th = { sort, onSort };
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <SortTh k="rank" {...th} num className="w-12">
              #
            </SortTh>
            <SortTh k="name" {...th}>
              Coach
            </SortTh>
            {mode !== 'hc' && <th className="w-20">Role</th>}
            <SortTh k="team" {...th} className="w-52">
              Team
            </SortTh>
            <SortTh k="age" {...th} num className="w-14">
              Age
            </SortTh>
            {mode !== 'pos' && <th className="w-44">Archetype</th>}
            {mode === 'coord' && <th className="w-32">Scheme</th>}
            <SortTh k="ovr" {...th} className="w-28">
              Overall
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ s, rank }) => {
            const t = l.teams[s.teamId!]!;
            return (
              <tr key={s.id} className="row-click" onClick={() => onTeam(t.id)}>
                <td className="num font-semibold">{rank}</td>
                <td className="truncate">
                  <CoachName l={l} s={s} />
                </td>
                {mode !== 'hc' && <td className="text-muted">{ROLE_SHORT[s.role]}</td>}
                <td>
                  <span className="flex items-center gap-2">
                    <TeamSwatch t={t} size={10} />
                    <span className="truncate">{teamName(t)}</span>
                  </span>
                </td>
                <td className="num">{s.age}</td>
                {mode !== 'pos' && (
                  <td>
                    <ArchBadge s={s} />
                  </td>
                )}
                {mode === 'coord' && (
                  <td>
                    <SchemeLabel scheme={schemeById(s.scheme)} />
                  </td>
                )}
                <td>
                  <CoachGrade l={l} s={s} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** League page: the rankings, opening a team's staff tab. */
export function CoachRankingsPage() {
  const l = useLeague();
  const nav = useNavigate();
  return (
    <>
      <PageHeader title="Coach rankings" description="Every staff and coach in the league, by reputation." />
      <CoachRankings l={l} onTeam={(id) => nav(`/team/${id}/staff`)} />
    </>
  );
}

/** Coach mode, offseason only: change the offense and defense the user installs. */
function SystemsButton({ l, me }: { l: League; me: Staffer }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [open, setOpen] = useState(false);
  const cur: CoachBuild = { arch: me.arch, schemes: { ...me.schemes! }, tactics: me.tactics, develop: me.develop, lead: me.lead };
  const [build, setBuild] = useState<CoachBuild>(cur);
  const can = canChangeSchemes(l);
  return (
    <>
      <Button
        icon={<ClipboardList size={14} />}
        disabled={!can}
        title={can ? undefined : 'New systems go in over the offseason.'}
        onClick={() => {
          setBuild(cur);
          setOpen(true);
        }}
      >
        Change systems
      </Button>
      {open && (
        <Modal title="Change systems" width="max-w-3xl" onClose={() => setOpen(false)}>
          <CoachBuilder l={l} teamId={l.userTeamId} value={build} onChange={setBuild} schemesOnly />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                const err = act((lg) => applyUserSchemes(lg, build.schemes));
                if (typeof err === 'string') notify(err);
                setOpen(false);
              }}
            >
              Install
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Coach-mode saves from before the user was the head coach: build the coach and take over the chair. */
function TakeOverCard({ l }: { l: League }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [open, setOpen] = useState(false);
  const [build, setBuild] = useState<CoachBuild>(() => defaultBuild(STAFF));
  const problem = buildProblem(STAFF, build);
  const hc = staffOf(l, l.userTeamId, 'hc');
  return (
    <Card title="You're the head coach now">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-muted">
          As head coach and GM you build your own coach: skills from a pool of points, an archetype, and the offense and defense you install.
          {hc && ` ${staffName(hc)} steps aside; the owner covers what's left on his deal.`}
        </p>
        <Button variant="primary" onClick={() => setOpen(true)}>
          Build your coach
        </Button>
      </div>
      {open && (
        <Modal title="Build your head coach" width="max-w-5xl" onClose={() => setOpen(false)}>
          <CoachBuilder l={l} teamId={l.userTeamId} value={build} onChange={setBuild} />
          <div className="mt-4 flex items-center justify-end gap-2">
            {buildLeft(STAFF, build) > 0 && <span className="mr-auto text-[13px] text-warn">{buildLeft(STAFF, build)} points unspent</span>}
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!!problem}
              title={problem ?? undefined}
              onClick={() => {
                const err = act((lg) => applyUserCoach(lg, build));
                if (typeof err === 'string') notify(err);
                setOpen(false);
              }}
            >
              Take over
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}
