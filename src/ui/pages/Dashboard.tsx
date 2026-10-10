import { ChevronRight, ClipboardList, ListOrdered, Play } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { perceivedStrength } from '../../engine/ai/depth';
import { CONFIG } from '../../engine/config/balance';
import { advance, nextUserGame, userGameThisWeek, userWeekGame } from '../../engine/season/flow';
import { computeStandings, divisionOrder, recordStr } from '../../engine/season/standings';
import type { Game, League } from '../../engine/types';
import { useLeague, useDerived, useStore } from '../../store/store';
import { Grade, PlayerLink, Pos, TeamChip } from '../components/bits';
import { Badge, Button, Card, cx, Empty, Segmented } from '../components/ui';
import { Icon } from '../icons';
import { useGo } from '../crumbs';
import { coachArchetype, sideOfRole } from '../../engine/staff/model';
import { staffName, staffOf, teamSchemes } from '../../engine/staff/staff';
import { CoachGrade } from '../components/Staff';
import { staffAlerts } from './Staff';
import { ovrEst, pname, teamName } from '../view';
import { OwnerSummary } from './Owner';
import { activeRosterCount, onIr, teamPlayers } from '../../engine/roster';
import { isSpecialist, rulesOf, sportOf, type StatKey } from '../../engine/sport';
import { coachOf } from '../../engine/modes/mode';

export function Dashboard() {
  const l = useLeague();
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <CoachCard l={l} />
        <CurrentEvent l={l} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Division l={l} />
        <Leaders l={l} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <RecentResults l={l} />
        <Injuries l={l} />
      </div>
      <FranchiseLog l={l} />
    </div>
  );
}

function CoachCard({ l }: { l: League }) {
  const c = coachOf(l);
  if (l.owner && l.mode === 'owner')
    return (
      <Card title="Owner and general manager">
        <div className="text-lg font-semibold text-fg">{c.name}</div>
        <div className="mb-4 text-[13px] text-muted tabular">
          {c.careerW}-{c.careerL}
          {c.careerT ? `-${c.careerT}` : ''} as owner · {c.playoffApps} playoff trips · {c.titles} titles
        </div>
        <Link to="/owner" className="block transition-opacity hover:opacity-90">
          <OwnerSummary l={l} />
        </Link>
        <StaffSummary l={l} />
      </Card>
    );
  return (
    <Card title={`${sportOf(l).terms.coach} & GM`}>
      <div className="text-lg font-semibold text-fg">{c.name}</div>
      <div className="mb-4 text-[13px] text-muted tabular">
        {c.careerW}-{c.careerL}
        {c.careerT ? `-${c.careerT}` : ''} career · {c.playoffApps} playoff trips · {c.titles} titles
      </div>
      <div className="rounded-md border border-line bg-elevated px-3 py-2.5">
        <div className="text-xs text-faint">Owner's goal</div>
        <div className="text-[13px] font-medium text-fg">{c.goal.text}</div>
        {c.trust < 30 && <div className="mt-1 text-xs text-bad">Your job is in danger.</div>}
      </div>
      {c.points > 0 && (
        <Link to="/staff" className="mt-3 block rounded-md border border-accent px-3 py-2 text-[13px] text-accent transition-colors hover:bg-hover">
          {c.points} skill point{c.points === 1 ? '' : 's'} to spend on your coach
        </Link>
      )}
      <StaffSummary l={l} />
    </Card>
  );
}

function StaffSummary({ l }: { l: League }) {
  const alerts = staffAlerts(l);
  const schemes = teamSchemes(l, l.userTeamId);
  const st = sportOf(l).staff;
  return (
    <Link to="/staff" className="mt-3 block rounded-md border border-line px-3 py-2.5 transition-colors hover:bg-hover">
      <div className="mb-1 text-xs text-faint">Coaching staff</div>
      <div className="flex flex-col gap-1 text-[13px]">
        {[st.head, ...st.sides.map((sd) => st.coordinator[sd])].map((role) => {
          const s = staffOf(l, l.userTeamId, role);
          const side = sideOfRole(st, role);
          return (
            <div key={role} className="flex items-center justify-between gap-2">
              <span className="truncate">
                <span className="text-muted">{st.short[role]}</span> <span className="text-fg">{s ? staffName(s) : 'Vacant'}</span>
                {s && coachArchetype(st, s.arch)?.tier !== 'pro' && <span className="ml-1.5 text-xs text-accent">{coachArchetype(st, s.arch)?.name}</span>}
                {side && schemes[side] && <span className="ml-1.5 text-xs text-faint">{schemes[side]!.name}</span>}
              </span>
              {s && <CoachGrade l={l} s={s} />}
            </div>
          );
        })}
      </div>
      {alerts.slice(0, 2).map((a) => (
        <div key={a} className="mt-1 text-xs text-warn">
          {a}
        </div>
      ))}
    </Link>
  );
}

/** The user's game is final; the rest of the week waits for them to advance it. */
function WeekResult({ l, g }: { l: League; g: Game }) {
  const nav = useNavigate();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const us = g.home === l.userTeamId ? 0 : 1;
  const opp = l.teams[us === 0 ? g.away : g.home]!;
  const [mine, theirs] = [g.score![us], g.score![us === 0 ? 1 : 0]];
  const result = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
  const round = l.phase === 'playoffs';
  return (
    <Card
      title={`${round ? 'Playoff game' : `Week ${l.week}`} · Final`}
      action={
        <>
          <Button size="sm" onClick={() => nav(`/game/${g.id}`)}>
            View recap
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={<ChevronRight size={13} />}
            onClick={() => {
              const r = act((lg) => advance(lg));
              if (r && !r.ok && r.message) notify(r.message);
            }}
          >
            {round ? 'Advance round' : 'Advance week'}
          </Button>
        </>
      }
    >
      <div className="flex items-baseline gap-3">
        <span className={cx('text-2xl font-semibold tabular', result === 'W' ? 'text-good' : result === 'L' ? 'text-bad' : 'text-fg')}>
          {result} {mine}–{theirs}
        </span>
        <span className="text-[13px] text-muted">
          {g.home === l.userTeamId ? 'vs' : 'at'} {teamName(opp)}
          {g.ot ? ' (OT)' : ''}
        </span>
      </div>
      <p className="mt-2 text-[13px] text-muted">The rest of the league plays when you advance the {round ? 'round' : 'week'}.</p>
    </Card>
  );
}

function CurrentEvent({ l }: { l: League }) {
  const nav = useNavigate();
  const team = l.teams[l.userTeamId]!;
  const st = computeStandings(l);
  const lastHist = l.history.at(-1);

  if (l.phase === 'regular' || l.phase === 'playoffs') {
    const done = userWeekGame(l);
    if (done?.played && done.score) return <WeekResult l={l} g={done} />;
    const g = userGameThisWeek(l);
    if (!g)
      return (
        <Card title={l.phase === 'playoffs' ? 'Playoffs' : `Week ${l.week}`}>
          <p className="text-[13px] text-muted">
            {l.phase === 'playoffs' ? 'Your season is over. The playoffs continue without you.' : 'Bye week. Rest up, then check the depth chart.'}
          </p>
        </Card>
      );
    const opp = l.teams[g.home === team.id ? g.away : g.home]!;
    return (
      <Card
        title={`${l.phase === 'playoffs' ? 'Playoff game' : `Week ${l.week}`} · ${g.home === team.id ? 'vs' : 'at'} ${teamName(opp)}`}
        action={
          <>
            <Button size="sm" icon={<ClipboardList size={13} />} onClick={() => nav('/plan')}>
              Game plan
            </Button>
            <Button size="sm" variant="primary" icon={<Play size={13} />} onClick={() => nav('/watch')}>
              {l.live ? 'Resume game' : 'Coach game'}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-4">
          <Stat label="Opponent record" value={recordStr(st[opp.id]!)} />
          <Stat label="Their roster (our read)" value={Math.round(perceivedStrength(l, opp, l.userTeamId))} />
          <Stat label="Our roster" value={Math.round(perceivedStrength(l, team, l.userTeamId))} />
        </div>
      </Card>
    );
  }
  if (l.phase === 'preseason') {
    const n = activeRosterCount(l, team.id);
    const over = n > rulesOf(l).rosterMax;
    const first = nextUserGame(l);
    const opp = first ? l.teams[first.home === team.id ? first.away : first.home] : null;
    return (
      <Card
        title="Training camp"
        action={
          <>
            <Button size="sm" icon={<ListOrdered size={13} />} onClick={() => nav('/depth')}>
              Depth chart
            </Button>
            <Button size="sm" icon={<ClipboardList size={13} />} onClick={() => nav('/plan')}>
              Game plan
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-4">
          <Stat label="Roster" value={`${n} / ${rulesOf(l).rosterMax}`} tone={over ? 'bad' : undefined} />
          <Stat label="Week 1" value={opp ? `${first!.home === team.id ? 'vs' : 'at'} ${opp.abbrev}` : '—'} />
          <Stat label="Owner's goal" value={coachOf(l).goal.text} small />
        </div>
        <p className="mt-3 text-[13px] text-muted">
          {over
            ? `Cut down to ${rulesOf(l).rosterMax} before week 1. Open a player from the roster and release him.`
            : 'Roster is set. Tune your depth chart and game plan, then start the season.'}
        </p>
      </Card>
    );
  }
  if (l.phase === 'seasonEnd' && lastHist) {
    const awards: [string, number | undefined][] = [
      ['MVP', lastHist.mvp],
      ['Offensive POY', lastHist.opoy],
      ['Defensive POY', lastHist.dpoy],
      ['Offensive ROY', lastHist.oroy],
      ['Defensive ROY', lastHist.droy],
    ];
    return (
      <Card title={`${lastHist.season} season review`}>
        <p className="text-[13px] text-fg">
          You finished <b>{lastHist.userRecord}</b> · {lastHist.userResult}. {teamName(l.teams[lastHist.champion]!)} won the {l.champName}.
        </p>
        <div className="mt-3 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
          {awards.map(([k, id]) =>
            id !== undefined && l.players[id] ? (
              <div key={k} className="flex justify-between gap-2">
                <span className="text-muted">{k}</span>
                <PlayerLink id={id}>{pname(l.players[id]!)}</PlayerLink>
              </div>
            ) : null,
          )}
        </div>
      </Card>
    );
  }
  const simple: Record<string, [string, string, string, string]> = {
    resign: [
      'Re-sign period',
      `${teamPlayers(l, team.id).filter((p) => p.contract && p.contract.yearsLeft <= 0).length} expiring contracts. Extend, tag one, or let them walk.`,
      '/fa',
      'Manage contracts',
    ],
    freeAgency: [`Free agency · day ${l.faDay} of ${CONFIG.fa.days}`, 'Make offers, then advance the day. Players weigh money, winning and playing time.', '/fa', 'Free agents'],
    draft: ['Draft week', `Combine numbers are public. ${l.scoutPoints} scouting points left to spend.`, '/draft', 'Draft room'],
    fired: ['You have been fired', 'A few teams with openings have called.', '/fired', 'Job offers'],
  };
  const s = simple[l.phase];
  if (!s) return <Card title="Offseason">{null}</Card>;
  return (
    <Card
      title={s[0]}
      action={
        <Button size="sm" variant="primary" onClick={() => nav(s[2])}>
          {s[3]}
        </Button>
      }
    >
      <p className="text-[13px] text-muted">{s[1]}</p>
    </Card>
  );
}

function Stat({ label, value, tone, small }: { label: string; value: React.ReactNode; tone?: 'bad'; small?: boolean }) {
  return (
    <div>
      <div className="text-xs text-faint">{label}</div>
      <div className={`${small ? 'text-[13px]' : 'text-lg'} font-semibold tabular ${tone === 'bad' ? 'text-bad' : 'text-fg'}`}>{value}</div>
    </div>
  );
}

function Division({ l }: { l: League }) {
  const team = l.teams[l.userTeamId]!;
  const st = computeStandings(l);
  const div = divisionOrder(l, team.conf, team.div, st);
  return (
    <Card
      title="Division"
      pad={false}
      action={
        <Link to="/standings" className="text-xs text-muted hover:text-fg">
          All standings
        </Link>
      }
    >
      <table className="tbl table-fixed">
        <colgroup>
          <col />
          <col className="w-20" />
          <col className="w-16" />
          <col className="w-14" />
        </colgroup>
        <thead>
          <tr>
            <th>Team</th>
            <th className="num">W-L-T</th>
            <th className="num">Diff</th>
            <th className="num">Strk</th>
          </tr>
        </thead>
        <tbody>
          {div.map((id) => {
            const s = st[id]!;
            return (
              <tr key={id} className={id === team.id ? 'font-medium' : ''}>
                <td>
                  <TeamChip t={l.teams[id]!} full />
                </td>
                <td className="num">{recordStr(s)}</td>
                <td className="num text-muted">
                  {s.pf - s.pa > 0 ? '+' : ''}
                  {s.pf - s.pa}
                </td>
                <td className="num text-muted">{s.streak || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function Leaders({ l }: { l: League }) {
  const sp = sportOf(l);
  const cats = sp.stats.leaders.filter((c) => c.featured);
  const [cat, setCat] = useState<string>(cats[0]?.key ?? '');
  const hasStats = useDerived(() => Object.values(l.players).some((p) => (p.stats[l.season]?.gp ?? 0) > 0), []);
  if (!hasStats) {
    const top = Object.values(l.players)
      .filter((p) => p.status === 'active' && !isSpecialist(sp, p.pos))
      .map((p) => ({ p, e: ovrEst(l, p) }))
      .sort((a, b) => b.e.mean - a.e.mean)
      .slice(0, 8);
    return (
      <Card title="Top players" subtitle="Preseason · by our grades" pad={false}>
        <table className="tbl">
          <tbody>
            {top.map(({ p, e }, i) => (
              <tr key={p.id}>
                <td className="w-8 text-faint tabular">{i + 1}</td>
                <td>
                  <Pos>{p.pos}</Pos>
                  <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                </td>
                <td className="text-muted">{p.teamId !== null ? <TeamChip t={l.teams[p.teamId]!} /> : '—'}</td>
                <td className="num">
                  <Grade e={e} compact />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    );
  }
  const key = cat as StatKey;
  const top = Object.values(l.players)
    .filter((p) => (p.stats[l.season]?.[key] ?? 0) > 0)
    .sort((a, b) => b.stats[l.season]![key] - a.stats[l.season]![key])
    .slice(0, 6);
  return (
    <Card title="League leaders" pad={false} action={<Segmented value={cat} onChange={setCat} options={cats.map((c) => ({ value: c.key as string, label: c.short }))} />}>
      <table className="tbl">
        <tbody>
          {top.map((p, i) => {
            const s = p.stats[l.season]!;
            return (
              <tr key={p.id} className={s.teamId === l.userTeamId ? 'row-selected' : ''}>
                <td className="w-8 text-faint tabular">{i + 1}</td>
                <td>
                  <Pos>{p.pos}</Pos>
                  <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                </td>
                <td className="text-muted">
                  <TeamChip t={l.teams[s.teamId]!} />
                </td>
                <td className="num font-medium">{s[key]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function RecentResults({ l }: { l: League }) {
  const go = useGo();
  const team = l.teams[l.userTeamId]!;
  const recent = l.games
    .filter((g) => g.played && (g.home === team.id || g.away === team.id))
    .slice(-5)
    .reverse();
  return (
    <Card title="Recent results" pad={false}>
      {recent.length === 0 ? (
        <Empty>No games played yet.</Empty>
      ) : (
        <table className="tbl">
          <tbody>
            {recent.map((g) => {
              const home = g.home === team.id;
              const my = home ? g.score![0] : g.score![1];
              const their = home ? g.score![1] : g.score![0];
              const o = l.teams[home ? g.away : g.home]!;
              const r = my > their ? 'W' : my < their ? 'L' : 'T';
              return (
                <tr key={g.id} className="row-click" onClick={() => go(`/game/${g.id}`)}>
                  <td className="w-16 text-faint">{g.playoffRound ? ['', 'WC', 'DIV', 'CONF', 'FINAL'][g.playoffRound] : `Wk ${g.week}`}</td>
                  <td>
                    <Badge tone={r === 'W' ? 'good' : r === 'L' ? 'bad' : 'neutral'}>{r}</Badge>
                    <span className="ml-2 text-muted">{home ? 'vs' : 'at'}</span> <TeamChip t={o} full />
                  </td>
                  <td className="num font-medium">
                    {my}–{their}
                    {g.ot ? ' OT' : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Injuries({ l }: { l: League }) {
  const injured = teamPlayers(l, l.userTeamId).filter((p) => (p.injury && p.injury.weeks > 0) || p.suspension > 0);
  return (
    <Card title="Injury report" subtitle={injured.length ? `${injured.length} unavailable` : undefined} pad={false}>
      {injured.length === 0 ? (
        <Empty>Clean bill of health.</Empty>
      ) : (
        <table className="tbl">
          <tbody>
            {injured.map((p) => (
              <tr key={p.id}>
                <td>
                  <Pos>{p.pos}</Pos>
                  <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                </td>
                <td className="text-muted">{p.suspension > 0 ? 'Suspended' : p.injury!.desc}</td>
                <td className="num">
                  {p.suspension > 0 ? (
                    <Badge tone="warn">{p.suspension} gm</Badge>
                  ) : (
                    <Badge tone={onIr(l, p) ? 'bad' : 'warn'}>
                      {p.injury!.weeks >= 17 ? 'Season' : `${p.injury!.weeks} wk`}
                      {onIr(l, p) ? ' · IR' : ''}
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function FranchiseLog({ l }: { l: League }) {
  return (
    <Card title="Franchise log" pad={false}>
      {l.news.length === 0 ? (
        <Empty>Your story starts now.</Empty>
      ) : (
        <ul className="max-h-96 overflow-y-auto">
          {l.news.slice(0, 80).map((n, i) => (
            <li key={i} className="flex items-start gap-3 border-b border-line px-4 py-2 text-[13px] last:border-b-0">
              <Icon name={n.icon} kind={n.kind} className="mt-0.5 shrink-0 text-faint" />
              <span className="w-20 shrink-0 text-xs text-faint tabular">
                {n.season}
                {n.week ? ` · W${n.week}` : ''}
              </span>
              <span className="text-fg">{n.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
