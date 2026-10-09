// Baseball's game plan (sport UI: GamePlan): the batting order for the nine the lineup card starts, and the manager's
// tendencies on the bases and with the bullpen. The nine come from the depth chart (Lineup); the bench coach platoons
// on game day, putting the platoon bat in the slot of the man he replaces.
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import { aiPlan } from '../plan';
import { HITTERS } from '../ratings';
import { BB } from '../balance';
import { bbLine, bbPlan, bbPlayer, type GamePlan } from '../types';
import type { BaseballPos } from '../keys';
import type { League, Player } from '../../../engine/types';
import { useLeague, useStore } from '../../../store/store';
import { Button, Card, IconButton, PageHeader, Segmented } from '../../../ui/components/ui';
import { avg } from './BoxScore';

const STEAL = [
  { value: 'low', label: 'Station to station', x: BB.sim.stealPresets[0]! },
  { value: 'mid', label: 'Pick spots', x: BB.sim.stealPresets[1]! },
  { value: 'high', label: 'Run', x: BB.sim.stealPresets[2]! },
] as const;
const LEASH = [
  { value: 'short', label: 'Short', d: -BB.sim.leashStep },
  { value: 'normal', label: 'Normal', d: 0 },
  { value: 'long', label: 'Long', d: BB.sim.leashStep },
] as const;

/** The nine the depth chart starts (first healthy at each spot, the DH the first at DH), in the plan's order. */
function startingNine(l: League, plan: GamePlan, teamId: number): Player[] {
  const team = l.teams[teamId]!;
  const used = new Set<number>();
  const nine: Player[] = [];
  for (const pos of HITTERS as readonly BaseballPos[]) {
    const p = team.depth[pos].map((id) => l.players[id]).find((x): x is Player => !!x && x.teamId === teamId && !used.has(x.id) && !(x.injury && x.injury.weeks > 0));
    if (!p) continue;
    used.add(p.id);
    nine.push(p);
  }
  const rank = (p: Player) => {
    const i = plan.order.indexOf(p.id);
    return i < 0 ? 99 : i;
  };
  return nine.sort((a, b) => rank(a) - rank(b));
}

export function GamePlanPage() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const open = useStore((s) => s.openPlayer);
  const team = l.teams[l.userTeamId]!;
  const plan = bbPlan(team);
  const nine = startingNine(l, plan, team.id);
  const set = (fn: (p: GamePlan) => void) => act((lg) => fn(bbPlan(lg.teams[lg.userTeamId]!)));
  const move = (i: number, d: -1 | 1) =>
    set((p) => {
      const ids = nine.map((x) => x.id);
      [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
      p.order = ids;
    });
  const stealNow = STEAL.reduce((best, s) => (Math.abs(s.x - plan.steal) < Math.abs(best.x - plan.steal) ? s : best), STEAL[1]).value;
  const leashNow = LEASH.reduce((best, s) => (Math.abs(BB.sim.hook + s.d - plan.hook) < Math.abs(BB.sim.hook + best.d - plan.hook) ? s : best), LEASH[1]).value;
  const season = l.season;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Game plan" description="Your batting order and how you manage the bases and the bullpen. Who starts at each spot is set on the depth chart." />
      <Card
        title="Batting order"
        subtitle="The bench coach platoons against the other side's starter; the platoon bat takes the slot of the man he replaces."
        pad={false}
        action={
          <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} onClick={() => set((p) => (p.order = aiPlan(l, team).order))}>
            Bench coach's order
          </Button>
        }
      >
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-10" />
            <col />
            <col className="w-14" />
            <col className="w-12" />
            <col className="w-16" />
            <col className="w-12" />
            <col className="w-12" />
            <col className="w-20" />
          </colgroup>
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Hitter</th>
              <th>Pos</th>
              <th>Bats</th>
              <th className="num">AVG</th>
              <th className="num">HR</th>
              <th className="num">SB</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {nine.map((p, i) => {
              const s = p.stats[season] ? bbLine(p.stats[season]!) : null;
              return (
                <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                  <td className="num text-faint">{i + 1}</td>
                  <td className="truncate text-fg">
                    {p.first} {p.last}
                  </td>
                  <td className="text-muted">{p.pos}</td>
                  <td className="text-muted">{bbPlayer(p).bats}</td>
                  <td className="num">{s ? avg(s.h, s.ab) : '—'}</td>
                  <td className="num">{s?.hr ?? 0}</td>
                  <td className="num">{s?.sb ?? 0}</td>
                  <td>
                    <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      <IconButton label="Bat earlier" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp size={13} />
                      </IconButton>
                      <IconButton label="Bat later" disabled={i === nine.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown size={13} />
                      </IconButton>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="On the bases" subtitle="How often you send a runner who can run.">
          <Segmented
            value={stealNow}
            onChange={(v) => set((p) => (p.steal = STEAL.find((s) => s.value === v)!.x))}
            options={STEAL.map(({ value, label }) => ({ value, label }))}
            full
          />
        </Card>
        <Card title="Starter's leash" subtitle="How deep your starters go before you look to the bullpen.">
          <Segmented
            value={leashNow}
            onChange={(v) => set((p) => (p.hook = BB.sim.hook + LEASH.find((s) => s.value === v)!.d))}
            options={LEASH.map(({ value, label }) => ({ value, label }))}
            full
          />
        </Card>
        <Card title="Bullpen" subtitle="How readily you go to it once a starter tires.">
          <Segmented<GamePlan['bullpen']>
            value={plan.bullpen}
            onChange={(v) => set((p) => (p.bullpen = v))}
            options={[
              { value: 'quick', label: 'Quick' },
              { value: 'normal', label: 'Normal' },
              { value: 'long', label: 'Patient' },
            ]}
            full
          />
        </Card>
      </div>
    </div>
  );
}
