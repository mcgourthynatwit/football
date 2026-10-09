// My player (§13.4): your coaches' read of you (never your true ratings), what you've been training,
// career stats and honors, game-day settings, and retirement.
import { ArrowUp, LogOut } from 'lucide-react';
import type { MomentLevel } from '../../../sports/football/match/moments';
import { PURCHASES } from '../../../engine/career/activities';
import { statSummary } from '../../../sports/football/career';
import { careerPlayer, careerTeamId } from '../../../engine/career/state';
import { CONFIG } from '../../../engine/config/balance';
import { MEDIA, perceivedAttr, perceivedOverall } from '../../../engine/perception';
import { keyAttrs } from '../../../engine/ratings';
import { useLeague, useStore } from '../../../store/store';
import { Grade, RangeBar } from '../../components/bits';
import { Button, Card, Empty, KV, PageHeader, Segmented, Switch } from '../../components/ui';
import { archetypeEst, money, potEst, viewer } from '../../view';
import { POS_COACH, ROLE_LABEL, sideOf } from '../../../sports/football/staff-defs';
import { repSkill, skillEdge, staffOf } from '../../../engine/staff/staff';
import type { League, Player, StaffRole } from '../../../engine/types';
import { ArchBadge, CoachGrade, CoachName, FitBadge } from '../../components/Staff';
import { ATTR_LABELS } from '../../../sports/football/keys';
import { football } from '../../../sports/football';
import { retireCareer } from '../../../engine/modes/career';

/** The coaches who shape your development and your role, and how your game fits their scheme (their read of your style). */
function MyCoaches() {
  const l = useLeague();
  const p = careerPlayer(l)!;
  const tid = careerTeamId(l);
  if (tid === null) return null;
  const side = sideOf(p.pos);
  const roles: StaffRole[] = ['hc', side === 'def' ? 'dc' : 'oc', POS_COACH[p.pos] ?? 'hc'];
  return (
    <Card title="Your coaches" subtitle="Better teachers make every training session and offseason count for more.">
      <div className="flex flex-col gap-2 text-[13px]">
        {roles.map((role) => {
          const s = staffOf(l, tid, role);
          return (
            <div key={role} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">
                <span className="text-muted">{ROLE_LABEL[role]}</span> {s ? <CoachName l={l} s={s} /> : <span className="text-faint">Vacant</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {s && (role === 'hc' || role === 'oc' || role === 'dc') && <ArchBadge s={s} />}
                {s && <CoachGrade l={l} s={s} />}
              </span>
            </div>
          );
        })}
        <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
          <span className="text-muted">Development</span>
          <span className="text-fg">{devWord(l, p, roles)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted">Scheme</span>
          <FitBadge l={l} p={p} always />
        </div>
      </div>
    </Card>
  );
}

function devWord(l: League, p: Player, roles: StaffRole[]): string {
  const tid = p.teamId;
  const e = roles.map((r) => {
    const s = staffOf(l, tid, r);
    return s ? skillEdge(repSkill(l, s, 'develop')) : -0.5;
  });
  const avg = e.reduce((a, b) => a + b, 0) / e.length;
  return avg >= 0.5 ? 'Excellent teachers' : avg >= 0.15 ? 'Good teachers' : avg > -0.25 ? 'Average teachers' : 'Weak teachers';
}

export function MyPlayer() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const p = careerPlayer(l)!;
  const c = l.career!;
  const who = careerTeamId(l) !== null ? 'your coaches' : 'the media';
  const seasons = Object.entries(p.stats).sort((a, b) => Number(b[0]) - Number(a[0]));
  return (
    <div>
      <PageHeader
        title={`${p.first} ${p.last}`}
        description={`${p.pos} · ${archetypeEst(l, p).name} · age ${p.age} · ${p.college}`}
        actions={
          !c.retired && (
            <Button
              variant="danger"
              icon={<LogOut size={14} />}
              onClick={() => {
                if (confirm(`Retire ${p.first} ${p.last}? This ends the career.`)) act((lg) => retireCareer(lg));
              }}
            >
              Retire
            </Button>
          )
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card title={`How ${who} see you`} subtitle="80% ranges. You never see your true ratings; arrows mark what you've trained this season.">
          <div className="flex flex-col gap-2.5">
            {keyAttrs(football, p.pos).map((a) => (
              <div key={a} className="relative">
                <RangeBar label={ATTR_LABELS[a]} e={perceivedAttr(l, viewer(l), p, a)} />
                {(c.trend[a] ?? 0) > 0.5 && <ArrowUp size={12} className="absolute left-[104px] top-0.5 text-good" aria-label="Trained this season" />}
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-4 border-t border-line pt-3 text-[13px]">
            <div>
              <div className="text-xs text-faint">Overall ({who})</div>
              <Grade e={perceivedOverall(l, viewer(l), p)} />
            </div>
            <div>
              <div className="text-xs text-faint">Media</div>
              <Grade e={perceivedOverall(l, MEDIA, p)} />
            </div>
            <div>
              <div className="text-xs text-faint">Ceiling</div>
              <Grade e={potEst(l, p)} />
            </div>
          </div>
        </Card>
        <div className="flex flex-col gap-4">
          <MyCoaches />
          <Card title="Game day">
            <div className="flex flex-col gap-3 text-[13px]">
              <div>
                <span className="mb-1 block text-muted">Which snaps pause for your read</span>
                <Segmented<MomentLevel>
                  full
                  value={c.level ?? 'key'}
                  onChange={(v) => act((lg) => (lg.career!.level = v), { inGame: true })}
                  options={[
                    { value: 'key', label: 'Key snaps' },
                    { value: 'more', label: 'More' },
                    { value: 'all', label: 'Every snap' },
                  ]}
                />
                <span className="mt-1 block text-xs text-faint">Key snaps: 3rd and 4th down, the red zone, and the two-minute drill. Takes effect next game.</span>
              </div>
              <Switch
                checked={c.timer !== false}
                onChange={(v) => act((lg) => (lg.career!.timer = v), { inGame: true })}
                label="Decision clock"
                description="Real time pressure. Better readers get more time; when it runs out you hold the ball too long."
              />
            </div>
          </Card>
          <Card title="Life">
            <KV
              items={[
                ['Savings', money(c.cash)],
                ['Owned', c.owned.length ? c.owned.map((id) => PURCHASES.find((x) => x.id === id)?.label ?? 'Foundation').join(', ') : 'Nothing yet'],
                ['Contract', p.contract ? `${money(p.contract.salary + p.contract.proration)}/yr, ${p.contract.yearsLeft} yr left` : 'None'],
                ['Drafted', p.draft ? `${p.draft.season} round ${p.draft.round}, pick ${p.draft.pick} (${l.teams[p.draft.teamId]!.abbrev})` : 'Undrafted'],
                ['Honors', p.awards.length ? p.awards.join(', ') : 'None yet'],
                ['Career since', c.startSeason],
              ]}
            />
          </Card>
        </div>
      </div>
      <Card title="Career stats" className="mt-4" pad={false}>
        {seasons.length === 0 ? (
          <Empty>No games yet.</Empty>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-20">Season</th>
                <th className="w-20">Team</th>
                <th className="num w-14">GP</th>
                <th>Line</th>
              </tr>
            </thead>
            <tbody>
              {seasons.map(([season, s]) => (
                <tr key={season}>
                  <td>{season}</td>
                  <td className="text-muted">{l.teams[s.teamId]?.abbrev ?? ''}</td>
                  <td className="num">{s.gp}</td>
                  <td className="text-muted">{statSummary(p, s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-faint">Forced retirement at {CONFIG.retire.forcedAge}.</p>
    </div>
  );
}
