// Player card, scouting (PLAN §4.5): who looks at a prospect, the extra checks, and each scout's own report.
import { HeartPulse, Mic, Search, Stethoscope, Video } from 'lucide-react';
import { useState } from 'react';
import { CONFIG } from '../../engine/config/balance';
import { scoutRead } from '../../engine/perception';
import { SCOUT_GONE, scoutById, teamScouts } from '../../engine/scouts';
import { applyInterview, applyMedical, applyScout, applyWorkout, medicalsLeft, workoutsLeft } from '../../engine/scouting';
import type { League, Player, Scout } from '../../engine/types';
import { useStore } from '../../store/store';
import { Grade } from './bits';
import { Button, Select } from './ui';
import { SCOUT_GROUP_LABEL } from '../../sports/football/scouting';
import { intelOf } from '../../engine/intel';
import type { ScoutId } from '../../engine/ids';

export const scoutName = (s: Scout) => `${s.first} ${s.last}`;
export const scoutLabel = (s: Scout) => `${scoutName(s)} · ${s.specialty ? SCOUT_GROUP_LABEL[s.specialty as keyof typeof SCOUT_GROUP_LABEL] : 'Generalist'}`;

/** Scouting buttons on a prospect or another club's player. */
export function ScoutActions({ l, p }: { l: League; p: Player }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [who, setWho] = useState<ScoutId | 0>(0); // 0 = let the staff choose
  const staff = teamScouts(l);
  const run = (fn: (lg: League) => string | null) => {
    const err = act(fn);
    if (err) notify(err);
  };
  const scoutOpts: { value: ScoutId | 0; label: string }[] = [{ value: 0, label: 'Best fit' }, ...staff.map((s) => ({ value: s.id, label: scoutLabel(s) }))];
  if (p.status !== 'prospect') {
    if (p.teamId === l.userTeamId || p.status !== 'active') return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {staff.length > 1 && <Select value={who} onChange={setWho} options={scoutOpts} width="w-56" />}
        <Button size="sm" icon={<Video size={13} />} disabled={l.scoutPoints < 2} onClick={() => act((lg) => applyScout(lg, lg.players[p.id]!, 2, who || undefined))}>
          Pro scouting report · 2 pts
        </Button>
      </div>
    );
  }
  const W = CONFIG.scouts.workout;
  const M = CONFIG.scouts.medical;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {staff.length > 1 && <Select value={who} onChange={setWho} options={scoutOpts} width="w-56" />}
        <Button size="sm" icon={<Search size={13} />} disabled={l.scoutPoints < 1} onClick={() => act((lg) => applyScout(lg, lg.players[p.id]!, 1, who || undefined))}>
          Scout · 1 pt
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          icon={<Mic size={13} />}
          disabled={l.scoutPoints < CONFIG.league.interviewCost || intelOf(l, p.id).interviewed}
          onClick={() => act((lg) => applyInterview(lg, lg.players[p.id]!))}
        >
          {intelOf(l, p.id).interviewed ? 'Interviewed' : `Interview · ${CONFIG.league.interviewCost} pts`}
        </Button>
        <Button
          size="sm"
          icon={<HeartPulse size={13} />}
          disabled={!!intelOf(l, p.id).workout || l.scoutPoints < W.cost || workoutsLeft(l) <= 0}
          title="A private workout: a much closer look, and part of the college-tape hype (or doubt) falls away for your staff."
          onClick={() => run((lg) => applyWorkout(lg, lg.players[p.id]!))}
        >
          {intelOf(l, p.id).workout ? 'Worked out' : `Workout · ${W.cost} pts (${workoutsLeft(l)} left)`}
        </Button>
        <Button
          size="sm"
          icon={<Stethoscope size={13} />}
          disabled={!!intelOf(l, p.id).medical || l.scoutPoints < M.cost || medicalsLeft(l) <= 0}
          title="Your doctors examine him: durability and how he handles pain."
          onClick={() => run((lg) => applyMedical(lg, lg.players[p.id]!))}
        >
          {intelOf(l, p.id).medical ? 'Medical done' : `Medical · ${M.cost} pt (${medicalsLeft(l)} left)`}
        </Button>
      </div>
      <span className="text-xs text-faint">
        {l.scoutPoints} pts · scouted {intelOf(l, p.id).points}×
      </span>
    </div>
  );
}

/** Each scout's own read of a prospect: where they disagree is where a cross-check pays. */
export function ScoutReports({ l, p }: { l: League; p: Player }) {
  const looks = intelOf(l, p.id).looks;
  if (p.status !== 'prospect' || !looks) return null;
  const rows = Object.entries(looks)
    .map(([id, n]) => ({ s: scoutById(l, Number(id)), n }))
    .filter((r): r is { s: Scout; n: number } => !!r.s)
    .sort((a, b) => b.n - a.n);
  if (!rows.length) return null;
  return (
    <div className="rounded-lg border border-line">
      <div className="flex items-baseline justify-between border-b border-line px-4 py-2.5">
        <h4 className="text-[13px] font-medium text-fg">Scout reports</h4>
        <span className="text-xs text-faint">Each scout's own read. Your staff's range above blends them.</span>
      </div>
      <table className="tbl table-fixed">
        <colgroup>
          <col />
          <col className="w-20" />
          <col className="w-40" />
          <col className="w-40" />
        </colgroup>
        <thead>
          <tr>
            <th>Scout</th>
            <th className="num">Looks</th>
            <th>Now</th>
            <th>Ceiling</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ s, n }) => {
            const r = scoutRead(l, s, p);
            return (
              <tr key={s.id}>
                <td className="truncate text-fg">
                  {scoutLabel(s)}
                  {s.teamId === SCOUT_GONE && <span className="ml-1.5 text-xs text-faint">(left)</span>}
                </td>
                <td className="num">{n}</td>
                <td>
                  <Grade e={r.ovr} />
                </td>
                <td>
                  <Grade e={r.pot} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
