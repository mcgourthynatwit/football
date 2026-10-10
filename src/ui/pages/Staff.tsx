// Coaching staff: your staff and budget, how the roster fits your schemes, and free-agent coaches to hire.
// Other teams' staffs are read-only under /team/:id/staff.
import { AlertTriangle, CalendarPlus, ClipboardList, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CONFIG } from '../../engine/config/balance';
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
import { applyUserSchemes, canChangeSchemes, skillPointCost, spendCoachPoint, userCoach, type CoachBuild } from '../../engine/staff/user-coach';
import { SKILL_LABEL, SKILLS } from '../../engine/staff/staff';
import { coachOf } from '../../engine/modes/mode';
import type { League, Player, Staffer, StaffRole } from '../../engine/types';
import { useDerived, useLeague, useStore } from '../../store/store';
import { CoachBuilder } from '../components/CoachBuilder';
import { ArchBadge, CoachGrade, CoachName, FitBadge, SchemeLabel, SkillGrade } from '../components/Staff';
import { Badge, Button, Card, Empty, IconButton, Modal, PageHeader, Segmented, SortTh, cx, useSort } from '../components/ui';
import { archetypeEst, money, pname, rosterFitEst, teamName } from '../view';
import { TeamSwatch } from '../components/bits';
import { TeamShell } from './TeamPages';
import { coachArchetype, roleGroup, schemeById, schemeFit, type RoleGroup, type StaffSpec } from '../../engine/staff/model';
import { asTeamId, type TeamId } from '../../engine/ids';
import { sportOf } from '../../engine/sport';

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
        {me && <SkillPoints l={l} me={me} />}
        <StaffTable l={l} tid={l.userTeamId} editable />
        <SchemeFitCard l={l} tid={l.userTeamId} />
        <PoolCard l={l} />
      </div>
    </>
  );
}

/** Coach mode: the skill points you've earned on the job, and what they buy. */
function SkillPoints({ l, me }: { l: League; me: Staffer }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const c = coachOf(l);
  const U = CONFIG.staff.userCoach;
  return (
    <Card
      title="Your skill points"
      subtitle={`${c.points} to spend. You earn them each season: a season on the job, meeting the owner's goal, playoff runs and titles, and young players who develop under you.`}
    >
      <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
        <div className="flex flex-col gap-2">
          {SKILLS.map((k) => {
            const cost = skillPointCost(me[k]);
            return (
              <div key={k} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="text-muted">{SKILL_LABEL[k]}</span>
                <span className="flex items-center gap-3">
                  <span className="w-8 text-right font-medium text-fg tabular">{me[k]}</span>
                  <Button
                    size="sm"
                    disabled={c.points < cost || me[k] >= U.max}
                    onClick={() => {
                      const why = act((lg) => spendCoachPoint(lg, k));
                      if (why) notify(why);
                    }}
                  >
                    +1 · {cost} pt{cost === 1 ? '' : 's'}
                  </Button>
                </span>
              </div>
            );
          })}
          <span className="text-xs text-faint">
            A point a step up to {U.costAbove}, two beyond it; skills cap at {U.max}.
          </span>
        </div>
        <div className="text-[13px]">
          <div className="mb-1 text-xs font-medium text-faint">Recently earned</div>
          {c.pointLog.length === 0 ? (
            <div className="text-muted">Nothing yet: your first points come at the end of the season.</div>
          ) : (
            c.pointLog.map((e, i) => (
              <div key={i} className="flex justify-between gap-2 text-muted">
                <span className="truncate">
                  {e.season} · {e.text}
                </span>
                <span className="text-good tabular">+{e.points}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </Card>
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
  const dead = l.teams[tid]!.staffDead;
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
            {sportOf(l).staff.roles.map((role) => {
              const s = staffOf(l, tid, role);
              const ownSystems = !!staffOf(l, tid, sportOf(l).staff.head)?.schemes;
              return (
                <tr key={role}>
                  <td className="text-muted">{sportOf(l).staff.label[role]}</td>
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
                        <ArchBadge l={l} s={s} />
                      </td>
                      <td className={s.schemes ? undefined : 'truncate'}>
                        {s.schemes ? (
                          <span className="flex flex-col text-xs leading-4">
                            {sportOf(l).staff.sides.map((sd) => (
                              <SchemeLabel key={sd} scheme={schemeById(sportOf(l).staff, s.schemes![sd])} />
                            ))}
                          </span>
                        ) : ownSystems && isCoord(sportOf(l).staff, role) ? (
                          <span className="text-muted" title="He runs the system the head coach installed.">
                            Runs yours
                          </span>
                        ) : (
                          <SchemeLabel scheme={schemeById(sportOf(l).staff, s.scheme)} />
                        )}
                      </td>
                      <td>
                        <CoachGrade l={l} s={s} />
                      </td>
                      <td>{roleGroup(sportOf(l).staff, role) !== 'assistant' ? <SkillGrade l={l} s={s} k="tactics" /> : <span className="text-faint">—</span>}</td>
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
                        {isCoord(sportOf(l).staff, role)
                          ? 'An interim is calling plays with no scheme. Hire from the pool below.'
                          : 'Nobody is coaching this group. Hire from the pool below.'}
                        {editable && ' If it is still empty when the season starts, the front office fills it.'}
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
          His {money(buyout)} buyout counts against this league year's staff budget. The {sportOf(l).staff.label[p.role].toLowerCase()} chair stays empty until you hire someone.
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
          {sportOf(l).staff.label[p.role]} for {yrs(CONFIG.staff.hireYears[roleGroup(sportOf(l).staff, p.role)])} at {money(ask)} a year.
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
        {sportOf(l).staff.sides.map((side) => {
          const scheme = schemes[side];
          const list = rows.filter((r) => sportOf(l).staff.sideOf[r.p.pos] === side);
          const fits = list.filter((r) => r.fit > 0);
          const poor = list.filter((r) => r.fit < 0);
          return (
            <div key={side}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <div className="text-[13px] font-semibold text-fg">
                  {cap(sportOf(l).staff.sideNoun[side])} · <SchemeLabel scheme={scheme} />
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
  for (const pos of sportOf(l).positions) {
    const side = sportOf(l).staff.sideOf[pos];
    const scheme = side ? schemes[side] : null;
    if (!scheme) continue;
    for (const id of t.depth[pos].slice(0, sportOf(l).starters[pos])) {
      const p = l.players[id];
      if (p) out.push({ p, fit: schemeFit(scheme, pos, archetypeEst(l, p).id) });
    }
  }
  return out;
}

/** The chairs of one kind: the head coach, the coordinators, or the position coaches. */
const rolesIn = (st: StaffSpec, g: RoleGroup): StaffRole[] => st.roles.filter((r) => roleGroup(st, r) === g);
const isCoord = (st: StaffSpec, r: StaffRole) => roleGroup(st, r) === 'coord';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type PoolCol = 'name' | 'age' | 'grade' | 'ask' | 'fit';
type RoleFilter = StaffRole | 'assistants';

function PoolCard({ l }: { l: League }) {
  const tid = l.userTeamId;
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const st = sportOf(l).staff;
  const [filter, setFilter] = useState<RoleFilter>(st.coordinator[st.sides[0]!]);
  // A head coach who installs his own systems (the user) makes a coordinator's scheme moot, and his chair isn't for hire.
  const me = userCoach(l);
  const [pending, setPending] = useState<Pending | null>(null);
  const roles: StaffRole[] = filter === 'assistants' ? rolesIn(st, 'assistant') : [filter];
  const rows = useDerived(
    () =>
      roles
        .flatMap((r) => staffPool(l, r))
        .map((s) => {
          const rf = rosterFitEst(l, tid, schemeById(sportOf(l).staff, s.scheme));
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
  const coord = filter !== 'assistants' && isCoord(st, filter) && !me;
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
            ...(me ? [] : [{ value: st.head as RoleFilter, label: st.short[st.head] }]),
            ...st.sides.map((sd) => ({ value: st.coordinator[sd] as RoleFilter, label: st.short[st.coordinator[sd]] })),
            { value: 'assistants' as RoleFilter, label: 'Position coaches' },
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
                  {filter === 'assistants' && <td className="text-muted">{sportOf(l).staff.short[s.role]}</td>}
                  <td className="num">{s.age}</td>
                  {filter !== 'assistants' && (
                    <td>
                      <ArchBadge l={l} s={s} />
                    </td>
                  )}
                  {coord && (
                    <td>
                      <SchemeLabel scheme={schemeById(sportOf(l).staff, s.scheme)} />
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
  for (const role of sportOf(l).staff.roles) {
    const s = staffOf(l, tid, role);
    if (!s) out.push(`No ${sportOf(l).staff.label[role].toLowerCase()}.`);
    else if (!s.user && s.yearsLeft <= 1 && (l.phase === 'regular' || l.phase === 'playoffs' || l.phase === 'seasonEnd'))
      out.push(`${sportOf(l).staff.label[role]} ${staffName(s)} is in the last year of his deal.`);
  }
  return out;
}

type RankMode = 'staffs' | RoleGroup;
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
            { value: 'head', label: 'Head coaches' },
            { value: 'coord', label: 'Coordinators' },
            { value: 'assistant', label: 'Position coaches' },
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
  const st = sportOf(l).staff;
  const rows = useDerived(() => staffRankings(l), []);
  const cell = (tid: TeamId, role: StaffRole) => {
    const s = staffOf(l, tid, role);
    if (!s) return <span className="text-faint">Vacant</span>;
    const scheme = schemeById(sportOf(l).staff, s.scheme);
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <CoachGrade l={l} s={s} />
          <span className="truncate">
            <CoachName l={l} s={s} />
          </span>
        </div>
        <div className="mt-0.5 truncate text-xs text-faint">
          {coachArchetype(sportOf(l).staff, s.arch)?.tier !== 'pro' && <span className="text-accent">{coachArchetype(sportOf(l).staff, s.arch)?.name}</span>}
          {coachArchetype(sportOf(l).staff, s.arch)?.tier !== 'pro' && scheme && ' · '}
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
            {[st.head, ...st.sides.map((sd) => st.coordinator[sd])].map((r) => (
              <th key={r}>{st.label[r]}</th>
            ))}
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
                {[st.head, ...st.sides.map((sd) => st.coordinator[sd])].map((role) => (
                  <td key={role}>{cell(r.teamId, role)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CoachRankTable({ l, mode, onTeam }: { l: League; mode: Exclude<RankMode, 'staffs'>; onTeam: (teamId: TeamId) => void }) {
  const roles = rolesIn(sportOf(l).staff, mode);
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
            {mode !== 'head' && <th className="w-20">Role</th>}
            <SortTh k="team" {...th} className="w-52">
              Team
            </SortTh>
            <SortTh k="age" {...th} num className="w-14">
              Age
            </SortTh>
            {mode !== 'assistant' && <th className="w-44">Archetype</th>}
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
                {mode !== 'head' && <td className="text-muted">{sportOf(l).staff.short[s.role]}</td>}
                <td>
                  <span className="flex items-center gap-2">
                    <TeamSwatch t={t} size={10} />
                    <span className="truncate">{teamName(t)}</span>
                  </span>
                </td>
                <td className="num">{s.age}</td>
                {mode !== 'assistant' && (
                  <td>
                    <ArchBadge l={l} s={s} />
                  </td>
                )}
                {mode === 'coord' && (
                  <td>
                    <SchemeLabel scheme={schemeById(sportOf(l).staff, s.scheme)} />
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
