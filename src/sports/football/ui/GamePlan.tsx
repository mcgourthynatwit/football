import { Lightbulb, RotateCcw } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { aiPlan, defaultPlan } from '../plan';
import { FB } from '../balance';
import { nextUserGame } from '../../../engine/season/flow';
import type { League, Team } from '../../../engine/types';
import { fbPlan, type GamePlan } from '../types';
import { useLeague, useStore } from '../../../store/store';
import { Grade, PlayerLink, Pos } from '../../../ui/components/bits';
import { Badge, Button, Card, cx, PageHeader, Segmented, Switch } from '../../../ui/components/ui';
import { ROLE_SHORT, schemeById } from '../staff-defs';
import { staffOf } from '../../../engine/staff/staff';
import { CoachGrade, CoachName, SchemeLabel } from '../../../ui/components/Staff';
import { ovrEst, pname, teamName } from '../../../ui/view';
import type { PlayerId } from '../../../engine/ids';

type Lvl = 'less' | 'normal' | 'more';
const MULT: Record<Lvl, number> = { less: 0.5, normal: 1, more: 1.8 };
const nearest = <T extends string>(v: number, table: Record<T, number>): T =>
  (Object.entries(table) as [T, number][]).reduce((best, cur) => (Math.abs(cur[1] - v) < Math.abs(best[1] - v) ? cur : best))[0];

const IDENTITY = { run: 0.46, balanced: 0.56, pass: 0.65 };
const RISK = { safe: 0.25, balanced: 0.5, bold: 0.8 };
const PRESSURE = { sit: 0.16, balanced: 0.28, heat: 0.45 };
const COVERAGE = { zone: 0.25, mixed: 0.45, man: 0.7 };

const DEF = defaultPlan();
const levelOf = (v: number, base: number): Lvl => (v / base < 0.75 ? 'less' : v / base > 1.35 ? 'more' : 'normal');

export function GamePlanPage() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const team = l.teams[l.userTeamId]!;
  const plan = fbPlan(team);
  const set = (fn: (p: GamePlan) => void) => act((lg) => fn(fbPlan(lg.teams[lg.userTeamId]!)));
  const g = nextUserGame(l);
  const opp = g ? l.teams[g.home === team.id ? g.away : g.home]! : null;

  const risk = nearest(plan.aggressiveness, RISK);

  return (
    <div>
      <PageHeader
        title="Game plan"
        description={opp ? `Preparing for the ${teamName(opp)}${g ? ` · ${g.week <= 18 ? `Week ${g.week}` : 'Playoffs'}` : ''}` : 'Your standing plan for every game'}
        actions={
          <Button icon={<RotateCcw size={14} />} onClick={() => act((lg) => (lg.teams[lg.userTeamId]!.plan = aiPlan(lg, lg.teams[lg.userTeamId]!)))}>
            Reset to staff plan
          </Button>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-4">
          <Card title="Offense">
            <Row label="Identity" help="How often you throw on early downs. Situations (3rd & long, two-minute drill, protecting a lead) still adjust it.">
              <Segmented
                value={nearest(plan.passRate, IDENTITY)}
                onChange={(v) => set((p) => (p.passRate = IDENTITY[v]))}
                options={[
                  { value: 'run', label: 'Run first' },
                  { value: 'balanced', label: 'Balanced' },
                  { value: 'pass', label: 'Pass first' },
                ]}
              />
            </Row>
            <Row label="Risk" help="Deep shots, 4th-down attempts and two-point tries.">
              <Segmented
                value={risk}
                onChange={(v) =>
                  set((p) => {
                    p.aggressiveness = RISK[v];
                    p.fourthDown = v === 'safe' ? 'conservative' : v === 'bold' ? 'aggressive' : 'normal';
                  })
                }
                options={[
                  { value: 'safe', label: 'Conservative' },
                  { value: 'balanced', label: 'Balanced' },
                  { value: 'bold', label: 'Aggressive' },
                ]}
              />
            </Row>
            <Row label="Tempo" help="Hurry-up runs more plays and tires defenses; slow bleeds the clock.">
              <Segmented
                value={plan.tempo}
                onChange={(v) => set((p) => (p.tempo = v))}
                options={[
                  { value: 'slow', label: 'Slow' },
                  { value: 'normal', label: 'Normal' },
                  { value: 'hurry', label: 'Hurry-up' },
                ]}
              />
            </Row>
            <FocalPoints l={l} team={team} set={set} />
            <div className="mt-2 border-t border-line pt-4">
              <div className="mb-1 text-xs font-medium text-faint">Play-calling emphasis</div>
              <Emphasis
                label="Quick passes"
                help="Short, safe throws. Beats zone and pressure."
                value={levelOf(plan.concepts.quick, DEF.concepts.quick)}
                onChange={(v) => set((p) => (p.concepts.quick = DEF.concepts.quick * MULT[v]))}
              />
              <Emphasis
                label="Intermediate"
                help="Moves the chains on 3rd down."
                value={levelOf(plan.concepts.medium, DEF.concepts.medium)}
                onChange={(v) => set((p) => (p.concepts.medium = DEF.concepts.medium * MULT[v]))}
              />
              <Emphasis
                label="Deep shots"
                help="Big plays and interceptions. Best vs man and blitz."
                value={levelOf(plan.concepts.deep, DEF.concepts.deep)}
                onChange={(v) => set((p) => (p.concepts.deep = DEF.concepts.deep * MULT[v]))}
              />
              <Emphasis
                label="Screens"
                help="Punishes blitz-heavy defenses."
                value={levelOf(plan.concepts.screen, DEF.concepts.screen)}
                onChange={(v) => set((p) => (p.concepts.screen = DEF.concepts.screen * MULT[v]))}
              />
              <Emphasis
                label="Play action"
                help="Deadly when defenses stack the box."
                value={levelOf(plan.concepts.playAction, DEF.concepts.playAction)}
                onChange={(v) => set((p) => (p.concepts.playAction = DEF.concepts.playAction * MULT[v]))}
              />
              <Emphasis
                label="Inside runs"
                help="Leans on your interior line."
                value={levelOf(plan.runMix.inside, DEF.runMix.inside)}
                onChange={(v) => set((p) => (p.runMix.inside = DEF.runMix.inside * MULT[v]))}
              />
              <Emphasis
                label="Outside runs"
                help="Leans on running back speed."
                value={levelOf(plan.runMix.outside, DEF.runMix.outside)}
                onChange={(v) => set((p) => (p.runMix.outside = DEF.runMix.outside * MULT[v]))}
              />
            </div>
          </Card>

          <Card title="Defense">
            <Row label="Pressure" help="Blitzing creates sacks, but leaves screens and deep shots open.">
              <Segmented
                value={nearest(plan.blitzRate, PRESSURE)}
                onChange={(v) => set((p) => (p.blitzRate = PRESSURE[v]))}
                options={[
                  { value: 'sit', label: 'Sit back' },
                  { value: 'balanced', label: 'Balanced' },
                  { value: 'heat', label: 'Bring heat' },
                ]}
              />
            </Row>
            <Row label="Coverage" help="Man relies on your corners winning one-on-one; zone relies on awareness.">
              <Segmented
                value={nearest(plan.manRate, COVERAGE)}
                onChange={(v) => set((p) => (p.manRate = COVERAGE[v]))}
                options={[
                  { value: 'zone', label: 'Mostly zone' },
                  { value: 'mixed', label: 'Mixed' },
                  { value: 'man', label: 'Mostly man' },
                ]}
              />
            </Row>
            <div className="mt-2 border-t border-line pt-4">
              <div className="mb-2 text-xs font-medium text-faint">Game-week focus</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <FocusCard
                  active={plan.focus === 'none'}
                  onClick={() => set((p) => (p.focus = 'none'))}
                  title="Base defense"
                  pro="Sound everywhere"
                  con="No special answer for a star"
                />
                <FocusCard
                  active={plan.focus === 'doubleWR1'}
                  onClick={() => set((p) => (p.focus = 'doubleWR1'))}
                  title="Double their top receiver"
                  pro="Takes away their best target"
                  con="Other receivers and the run get easier"
                />
                <FocusCard
                  active={plan.focus === 'stopRun'}
                  onClick={() => set((p) => (p.focus = 'stopRun'))}
                  title="Stack the box"
                  pro="Shuts down the run game"
                  con="Vulnerable to play action"
                />
                <FocusCard
                  active={plan.focus === 'spyQB'}
                  onClick={() => set((p) => (p.focus = 'spyQB'))}
                  title="Spy the quarterback"
                  pro="Fewer scrambles"
                  con="Slightly less pass rush"
                />
              </div>
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <OpponentReport l={l} opp={opp} />
          <Card title="Coach moments">
            <Switch
              checked={l.settings.coachMoments}
              onChange={(v) => act((lg) => (lg.settings.coachMoments = v), { inGame: true })}
              label="Pause for big decisions"
              description="4th downs, two-point tries and halftime adjustments when you coach a game."
            />
            <div className="mt-3">
              <Switch
                checked={l.settings.playCalls}
                onChange={(v) => act((lg) => (lg.settings.playCalls = v), { inGame: true })}
                label="Call plays on key downs"
                description="3rd and 4th downs, red zone and the two-minute drill, on both sides of the ball."
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="grid items-center gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
      <div>
        <div className="text-[13px] font-medium text-fg">{label}</div>
        <div className="text-xs text-faint">{help}</div>
      </div>
      <div className="sm:justify-self-end">{children}</div>
    </div>
  );
}

// The depth slots the sim draws targets and carries from (see chooseTarget / runPlay).
const FOCAL_SLOTS = [
  ['WR', 3],
  ['TE', 1],
  ['RB', 2],
] as const;

function FocalPoints({ l, team, set }: { l: League; team: Team; set: (fn: (p: GamePlan) => void) => void }) {
  const featured = fbPlan(team).featured;
  const max = FB.sim.featured.maxPlayers;
  const slotIds: PlayerId[] = FOCAL_SLOTS.flatMap(([pos, n]) => team.depth[pos].slice(0, n));
  const ids = [...slotIds, ...featured.filter((id) => !slotIds.includes(id))];
  const toggle = (id: PlayerId) =>
    set((p) => {
      const cur = p.featured;
      p.featured = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    });
  return (
    <div className="mt-2 border-t border-line pt-4">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <span className="text-xs font-medium text-faint">Focal points</span>
        <span className="text-xs text-faint">
          {featured.length} of {max}
        </span>
      </div>
      <p className="mb-2 text-xs text-faint">
        Scheme touches for up to {max} playmakers. They see more targets and carries, but the quarterback forces throws into tighter windows and defenses roll coverage their way as
        the game goes on.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {ids.map((id) => {
          const pl = l.players[id];
          if (!pl) return null;
          const on = featured.includes(id);
          const full = !on && featured.length >= max;
          return (
            <button
              key={id}
              onClick={() => toggle(id)}
              disabled={full}
              aria-pressed={on}
              className={cx(
                'flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-[13px] transition-colors',
                on ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover',
                full && 'cursor-not-allowed opacity-50 hover:bg-transparent',
              )}
            >
              <span className="flex min-w-0 items-center">
                <Pos>{pl.pos}</Pos>
                <span className="truncate text-fg">{pname(pl)}</span>
                {!slotIds.includes(id) && (
                  <span className="ml-2">
                    <Badge tone="warn">Not starting</Badge>
                  </span>
                )}
              </span>
              <Grade e={ovrEst(l, pl)} compact />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Emphasis({ label, help, value, onChange }: { label: string; help: string; value: Lvl; onChange: (v: Lvl) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <span className="text-[13px] text-fg">{label}</span>
        <span className="ml-2 text-xs text-faint">{help}</span>
      </div>
      <Segmented
        value={value}
        onChange={onChange}
        options={[
          { value: 'less', label: 'Less' },
          { value: 'normal', label: 'Normal' },
          { value: 'more', label: 'More' },
        ]}
      />
    </div>
  );
}

function FocusCard({ active, onClick, title, pro, con }: { active: boolean; onClick: () => void; title: string; pro: string; con: string }) {
  return (
    <button
      onClick={onClick}
      className={cx('rounded-md border px-3 py-2.5 text-left transition-colors', active ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover')}
      aria-pressed={active}
    >
      <div className="text-[13px] font-medium text-fg">{title}</div>
      <div className="mt-0.5 text-xs text-good">+ {pro}</div>
      <div className="text-xs text-bad">− {con}</div>
    </button>
  );
}

function tendency(v: number, lo: number, hi: number, labels: [string, string, string]) {
  return v < lo ? labels[0] : v > hi ? labels[2] : labels[1];
}

function counters(l: League, opp: Team): string[] {
  const out: string[] = [];
  if (fbPlan(opp).blitzRate > 0.33) out.push('They blitz a lot — call more screens and quick passes.');
  if (fbPlan(opp).manRate > 0.55) out.push('Heavy man coverage — take more deep shots if your receivers can win.');
  if (fbPlan(opp).manRate < 0.35) out.push('Zone-heavy — quick passes and intermediate routes find the soft spots.');
  if (fbPlan(opp).passRate < 0.5) out.push('Run-first offense — consider stacking the box.');
  const wr = opp.depth.WR[0];
  if (wr !== undefined && ovrEst(l, l.players[wr]!).mean >= 82) out.push(`${pname(l.players[wr]!)} is their top threat — doubling him is an option.`);
  const qb = opp.depth.QB[0];
  if (qb !== undefined && ovrEst(l, l.players[qb]!).mean < 68) out.push('Their quarterback looks shaky — bringing pressure could force mistakes.');
  return out.length ? out : ['No obvious weakness. Play your game.'];
}

function OpponentReport({ l, opp }: { l: League; opp: Team | null }) {
  if (!opp)
    return (
      <Card title="Opponent">
        <p className="text-[13px] text-muted">No upcoming game.</p>
      </Card>
    );
  const p = fbPlan(opp);
  const coach = (role: 'hc' | 'oc' | 'dc') => staffOf(l, opp.id, role);
  return (
    <Card title="Scouting report" subtitle={teamName(opp)} pad={false}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line px-4 py-3 text-[13px]">
        {(['hc', 'oc', 'dc'] as const).map((role) => {
          const s = coach(role);
          return (
            <Fragment key={role}>
              <span className="text-muted">{ROLE_SHORT[role]}</span>
              <span className="flex items-center justify-end gap-2 text-right">
                {s ? (
                  <>
                    <CoachName l={l} s={s} />
                    <CoachGrade l={l} s={s} />
                  </>
                ) : (
                  <span className="text-faint">Vacant</span>
                )}
              </span>
            </Fragment>
          );
        })}
        <span className="text-muted">Schemes</span>
        <span className="text-right text-fg">
          <SchemeLabel scheme={schemeById(coach('oc')?.scheme)} /> · <SchemeLabel scheme={schemeById(coach('dc')?.scheme)} />
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
        <span className="text-muted">Offense</span>
        <span className="text-right text-fg">{tendency(p.passRate, 0.52, 0.6, ['Run first', 'Balanced', 'Pass first'])}</span>
        <span className="text-muted">Pressure</span>
        <span className="text-right text-fg">{tendency(p.blitzRate, 0.22, 0.33, ['Rarely blitz', 'Balanced', 'Blitz often'])}</span>
        <span className="text-muted">Coverage</span>
        <span className="text-right text-fg">{tendency(p.manRate, 0.38, 0.55, ['Mostly zone', 'Mixed', 'Mostly man'])}</span>
        <span className="text-muted">4th downs</span>
        <span className="text-right capitalize text-fg">{p.fourthDown === 'normal' ? 'Balanced' : p.fourthDown}</span>
      </div>
      <div className="border-t border-line px-4 py-3">
        <div className="mb-2 text-xs font-medium text-faint">Key players (our read)</div>
        {(['QB', 'RB', 'WR', 'EDGE', 'CB'] as const).map((pos) => {
          const id = opp.depth[pos][0];
          if (id === undefined) return null;
          const pl = l.players[id]!;
          return (
            <div key={pos} className="flex items-center justify-between py-1 text-[13px]">
              <span>
                <Pos>{pos}</Pos>
                <PlayerLink id={id}>{pname(pl)}</PlayerLink>
              </span>
              <Grade e={ovrEst(l, pl)} compact />
            </div>
          );
        })}
      </div>
      <div className="border-t border-line px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-faint">
          <Lightbulb size={13} />
          Staff suggestions
        </div>
        <ul className="flex flex-col gap-1.5 text-[13px] text-fg">
          {counters(l, opp).map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
