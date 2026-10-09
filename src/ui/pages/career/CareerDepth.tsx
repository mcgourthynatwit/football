// Depth chart in a player career (§13): read-only, set by your team's coaching staff. Coach trust is
// what moves you (careerDepthBonus), so the page shows where you stand and who's ahead of you.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { careerPlayer, careerTeamId } from '../../../engine/career/state';
import type { League, Pos } from '../../../engine/types';
import { useLeague, useStore } from '../../../store/store';
import { Grade } from '../../components/bits';
import { Badge, Card, cx, Empty, PageHeader, Tabs } from '../../components/ui';
import { ovrEst, pname, POS_NAMES } from '../../view';
import { GROUPS } from '../Roster';
import { football } from '../../../sports/football';

/** One position's depth, top down. The career player's row is highlighted. `limit` trims long lists. */
export function DepthTable({ l, pos, limit }: { l: League; pos: Pos; limit?: number }) {
  const open = useStore((s) => s.openPlayer);
  const tid = careerTeamId(l);
  const me = l.career?.playerId;
  if (tid === null) return <Empty>No team.</Empty>;
  const ids = l.teams[tid]!.depth[pos];
  const n = football.starters[pos];
  const mine = me !== undefined ? ids.indexOf(me) : -1;
  // Show the top of the chart, and always the career player's own row.
  const shown = limit ? ids.slice(0, Math.max(limit, mine + 1)) : ids;
  if (!ids.length) return <Empty>No players at this position.</Empty>;
  return (
    <table className="tbl">
      <tbody>
        {shown.map((id, i) => {
          const p = l.players[id]!;
          const out = (p.injury && p.injury.weeks > 0) || p.suspension > 0;
          return (
            <tr key={id} className={cx('row-click', id === me && 'row-selected', out && 'opacity-50', i === n - 1 && shown.length > n && 'starter-cut')} onClick={() => open(id)}>
              <td className="w-8 text-faint tabular">{i + 1}</td>
              <td>
                <span className={cx(i < n ? 'font-medium text-fg' : 'text-muted')}>{pname(p)}</span>
                {id === me && (
                  <span className="ml-2">
                    <Badge tone="accent">You</Badge>
                  </span>
                )}
                {out && <span className="ml-2 text-xs text-bad">{p.suspension > 0 ? 'Suspended' : `Injured, ~${p.injury!.weeks} wk`}</span>}
              </td>
              <td className="w-12 text-xs text-faint tabular">{p.age}</td>
              <td className="w-20">
                <Grade e={ovrEst(l, p)} compact />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Where he stands in his position room, in words, with what moves him. */
export function roomNote(l: League): string {
  const p = careerPlayer(l)!;
  const tid = careerTeamId(l);
  if (tid === null) return 'Sign with a team to get on a depth chart.';
  const ids = l.teams[tid]!.depth[p.pos];
  const i = ids.indexOf(p.id);
  const n = football.starters[p.pos];
  const trust = Math.round(l.career!.trust);
  if (i < n) return `You're starting. Coach trust (${trust}) keeps you there. Bad games and off-field trouble can cost you the job.`;
  const ahead = l.players[ids[n - 1]!]!;
  return `${pname(ahead)} starts ahead of you. The staff sets the chart from their grades plus how much they trust you (${trust} now): good games, good reads and extra time with the coaches move you up.`;
}

export function CareerDepth() {
  const l = useLeague();
  const nav = useNavigate();
  const p = careerPlayer(l)!;
  const tid = careerTeamId(l);
  const [tab, setTab] = useState<keyof typeof GROUPS>(() => (GROUPS.offense.includes(p.pos) ? 'offense' : 'defense'));
  if (tid === null)
    return (
      <div>
        <PageHeader title="Depth chart" />
        <Card>
          <p className="text-[13px] text-muted">You don't have a team. Sign with one to get on a depth chart.</p>
        </Card>
      </div>
    );
  const team = l.teams[tid]!;
  return (
    <div>
      <PageHeader title="Depth chart" description={`${team.city} ${team.name}. Set by the coaching staff every week; injured and suspended players are skipped on game day.`} />
      <Card title={`Your room: ${POS_NAMES[p.pos]}`} pad={false} className="mb-4 max-w-2xl">
        <p className="border-b border-line px-4 py-2 text-xs text-muted">{roomNote(l)}</p>
        <DepthTable l={l} pos={p.pos} />
      </Card>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'offense', label: 'Offense' },
          { value: 'defense', label: 'Defense' },
          { value: 'special', label: 'Special teams' },
        ]}
      />
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {GROUPS[tab].map((pos) => (
          <Card key={pos} title={POS_NAMES[pos]} subtitle={`${football.starters[pos]} starter${football.starters[pos] > 1 ? 's' : ''}`} pad={false}>
            <DepthTable l={l} pos={pos} />
          </Card>
        ))}
      </div>
      <p className="mt-3 text-xs text-faint">
        Grades are your coaches' read.{' '}
        <button className="text-accent hover:underline" onClick={() => nav(`/team/${tid}`)}>
          Full roster
        </button>
      </p>
    </div>
  );
}
