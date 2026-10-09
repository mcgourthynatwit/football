import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { powerRankings } from '../../engine/season/power';
import { computeStandings, recordStr } from '../../engine/season/standings';
import { useDerived, useLeague } from '../../store/store';
import { Card, Empty, PageHeader, Tabs } from '../components/ui';
import { Crumbs, useBase, type Crumb } from '../crumbs';
import { teamName } from '../view';
import { GameRow, usePowerRanks } from './LeaguePages';
import { asTeamId, type TeamId } from '../../engine/ids';

export type TeamSection = 'roster' | 'outlook' | 'schedule' | 'stats' | 'staff';

const SECTIONS: { value: TeamSection; label: string; path: string }[] = [
  { value: 'roster', label: 'Roster', path: '' },
  { value: 'outlook', label: 'Outlook', path: '/outlook' },
  { value: 'schedule', label: 'Schedule', path: '/schedule' },
  { value: 'stats', label: 'Team stats', path: '/stats' },
  { value: 'staff', label: 'Coaching staff', path: '/staff' },
];

// Team pages opened without a trail (a pasted URL) hang off Standings.
export const TEAM_ROOT: Crumb = { label: 'Standings', to: '/standings' };

export const teamPath = (tid: TeamId, s: TeamSection = 'roster') => `/team/${tid}${SECTIONS.find((x) => x.value === s)!.path}`;

/** Switch between a team's sections, keeping the trail that led to the team. */
export function useTeamNav(tid: TeamId) {
  const nav = useNavigate();
  const base = useBase(TEAM_ROOT);
  return (s: TeamSection) => nav(teamPath(tid, s), { state: { trail: base } });
}

/** Shared chrome for /team/:id pages: breadcrumbs, header, and section tabs. */
export function TeamShell({
  tid,
  section,
  description,
  actions,
  children,
}: {
  tid: TeamId;
  section: TeamSection;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const l = useLeague();
  const team = l.teams[tid]!;
  const go = useTeamNav(tid);
  const st = computeStandings(l)[tid]!;
  const power = useDerived(() => powerRankings(l).find((r) => r.teamId === tid)!.rank, [tid]);
  const here: Crumb[] = [{ label: teamName(team), to: teamPath(tid) }];
  if (section !== 'roster') here.push({ label: SECTIONS.find((s) => s.value === section)!.label, to: teamPath(tid, section) });
  return (
    <Crumbs root={TEAM_ROOT} here={here}>
      <PageHeader
        title={teamName(team)}
        description={
          description ?? (
            <>
              {recordStr(st)} · {l.season} · power rank #{power}
              {tid === l.userTeamId && ' · your team'}
            </>
          )
        }
        actions={actions}
      />
      <div className="mb-4">
        <Tabs value={section} onChange={go} tabs={SECTIONS.map((s) => ({ value: s.value, label: s.label }))} />
      </div>
      {children}
    </Crumbs>
  );
}

export function TeamSchedule() {
  const l = useLeague();
  const tid = asTeamId(Number(useParams().teamId));
  const games = l.games.filter((g) => g.home === tid || g.away === tid).sort((a, b) => a.week - b.week);
  const ranks = usePowerRanks();
  return (
    <TeamShell tid={tid} section="schedule">
      <Card title={`${l.season} schedule`} pad={false}>
        {games.length === 0 ? (
          <Empty>No schedule yet.</Empty>
        ) : (
          <table className="tbl">
            <tbody>
              {games.map((g) => (
                <GameRow key={g.id} g={g} perspective={tid} ranks={ranks} />
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </TeamShell>
  );
}
