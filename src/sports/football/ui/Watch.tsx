import { Check, ChevronDown, ChevronLeft, ChevronRight, FastForward, Minus, Pause, Play, SkipForward, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { applyGame, userGameThisWeek } from '../../../engine/season/flow';
import { createSim } from '../match';
import { OFF_CALLS, OFF_LABEL } from '../match/calls';
import type { CoachSim, Decision, DecisionOption } from '../match/coach';
import { liveLine, pregameLine, spreadFor, type Line } from '../match/line';
import { wpText } from '../match/wp';
import type { Game, Team } from '../../../engine/types';
import type { GamePlan } from '../types';
import { useLeague, useStore } from '../../../store/store';
import { PlayerStats, TeamStats } from './BoxScore';
import { Badge, Button, Card, cx, IconButton, Segmented, Select, Switch, Tabs } from '../../../ui/components/ui';

const SPEEDS = [1400, 700, 350, 120, 25];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const half = (x: number) => (Math.round(x * 2) / 2).toFixed(1);
/** Favorite and spread, e.g. "KC −3.5"; "Even" inside half a point. */
function lineText(line: Line, home: Team, away: Team): string {
  const favHome = line.homeMargin >= 0;
  const s = spreadFor(line.homeMargin, favHome ? 0 : 1);
  return s > -0.5 ? 'Even' : `${(favHome ? home : away).abbrev} −${(-s).toFixed(1)}`;
}

export function Watch() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const getLive = useStore((s) => s.getLive);
  const startLive = useStore((s) => s.startLive);
  const touchLive = useStore((s) => s.touchLive);
  const endLive = useStore((s) => s.endLive);
  const nav = useNavigate();
  const simRef = useRef<CoachSim | null>(null);
  const gameRef = useRef<Game | null>(null);
  const lineRef = useRef<Line | null>(null);
  const resumedRef = useRef(false);

  // Resume the game in progress (from memory or the save), or kick off this week's game.
  if (!simRef.current) {
    const live = getLive();
    const g = live?.game ?? userGameThisWeek(l);
    if (g) {
      gameRef.current = g;
      lineRef.current = pregameLine(l, g, l.userTeamId);
      if (live) {
        simRef.current = live.sim as CoachSim; // football builds a watched game as a CoachSim (match/index.ts createLiveSim)
        resumedRef.current = true;
      } else {
        simRef.current = createSim(l, g, {
          interactive: l.settings.coachMoments,
          recordLog: true,
          playCalls: l.settings.playCalls,
        });
        simRef.current.linePrior = lineRef.current.homeMargin;
      }
    }
  }
  const sim = simRef.current;
  const game = gameRef.current;
  const [, setTick] = useState(0);
  const [running, setRunning] = useState(!resumedRef.current);
  const [speed, setSpeed] = useState(l.settings.watchSpeed ?? 2);
  const [done, setDone] = useState(() => !!sim?.isOver());
  const [breakNote, setBreakNote] = useState<string | null>(resumedRef.current ? 'Picked up where you left off. Press Play to continue.' : null);
  const rerender = () => setTick((x) => x + 1);

  // Registering the live game locks trades, signings and sims until it's finished.
  useEffect(() => {
    if (sim && game && !resumedRef.current) startLive(sim, game.id);
    return () => touchLive(true); // save the latest state when leaving the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sim || !running || done || sim.pending) return;
    const t = setTimeout(() => {
      const q = sim.q;
      const more = sim.step();
      if (!more) setDone(true);
      touchLive(!!sim.pending || !more);
      // Pause at the quarter breaks that have no decision of their own, so there's a moment to adjust.
      if (sim.interactive && (sim.q === 2 || sim.q === 4) && q === sim.q - 1) {
        setRunning(false);
        setBreakNote(`End of the ${q === 1 ? '1st' : '3rd'} quarter. Review what they're doing and adjust.`);
        touchLive(true);
      }
      rerender();
    }, SPEEDS[speed] ?? 350);
    return () => clearTimeout(t);
  });

  const choose = (id: string) => {
    if (!sim?.pending) return;
    sim.decide(id);
    setBreakNote(null);
    touchLive(true);
    rerender();
  };

  // Number keys pick an option.
  useEffect(() => {
    if (!sim?.pending) return;
    const opts = displayOrder(sim.pending);
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const n = Number(e.key);
      if (n >= 1 && n <= opts.length) choose(opts[n - 1]!.id);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  if (!sim || !game) {
    return (
      <Card title="No game to coach">
        <p className="text-[13px] text-muted">There's no unplayed game for your team this week.</p>
        <Button className="mt-3" onClick={() => nav('/')}>
          Back to dashboard
        </Button>
      </Card>
    );
  }

  const home = l.teams[game.home]!;
  const away = l.teams[game.away]!;
  const us = sim.userSide();
  const finish = () => {
    act(
      (lg) => {
        const g = lg.games.find((x) => x.id === game.id)!;
        endLive(lg);
        // Only this game: the rest of the week waits for the user to advance it.
        applyGame(lg, g, sim.result());
      },
      { inGame: true },
    );
    // Replace /watch so Back from the recap returns to where the game was started, not into next week's game.
    nav(`/game/${game.id}`, { replace: true });
  };
  const toEnd = () => {
    while (!sim.isOver()) {
      if (sim.pending) sim.decide(sim.pending.recommended, false);
      sim.step();
    }
    setDone(true);
    setBreakNote(null);
    touchLive(true);
    rerender();
  };
  const qLabel = sim.q <= 4 ? `Q${sim.q}` : 'OT';
  const clock = `${Math.floor(sim.clock / 60)}:${String(Math.floor(sim.clock % 60)).padStart(2, '0')}`;
  const possTeam = sim.teams[sim.poss];
  // Left end zone = away (matches the scoreboard). Home attacks left, away attacks right.
  const toX = (y: number) => (sim.poss === 0 ? 100 - y : y);
  const ballPct = toX(sim.ballOn);
  const opening = lineRef.current ?? { homeMargin: sim.linePrior, total: 0 };
  const live = liveLine(sim, opening);
  const wp = sim.winProbFor(us);

  return (
    <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-[1fr_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card pad={false}>
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <TeamScore t={away} score={sim.score[1]} poss={sim.poss === 1 && !done} to={sim.timeouts[1]} />
            <div className="text-center">
              <div className="text-2xl font-semibold tracking-tight text-fg tabular">{done ? 'Final' : `${qLabel} ${clock}`}</div>
              {!done && sim.phase === 'scrimmage' && (
                <div className="text-[13px] text-muted">
                  {possTeam.abbrev} · {['1st', '2nd', '3rd', '4th'][sim.down - 1]} & {sim.ballOn + sim.toGo >= 100 ? 'Goal' : sim.toGo} at {sim.spot()}
                </div>
              )}
              <div className="mt-0.5 text-xs text-faint">
                {!done && (
                  <span title="Your win probability">
                    Win prob <span className={cx('font-medium tabular', wp >= 0.6 ? 'text-good' : wp <= 0.4 ? 'text-bad' : 'text-fg')}>{wpText(wp)}</span>
                  </span>
                )}
                {!done && (
                  <span className="ml-2" title={`Opened ${lineText(opening, home, away)}, O/U ${half(opening.total)}. From your staff's read of both rosters.`}>
                    <span className="font-medium text-fg tabular">{lineText(live, home, away)}</span>
                    <span className="ml-2">
                      O/U <span className="font-medium text-fg tabular">{half(live.total)}</span>
                    </span>
                  </span>
                )}
                {game.weather && game.weather !== 'clear' && <span className="ml-2 capitalize">{game.weather}</span>}
              </div>
            </div>
            <TeamScore t={home} score={sim.score[0]} poss={sim.poss === 0 && !done} to={sim.timeouts[0]} right />
          </div>
          <div className="px-5 pb-4">
            <div className="relative h-7 overflow-hidden rounded-md border border-line bg-good-soft">
              <div className="absolute inset-y-0 left-0 w-[8%] opacity-50" style={{ background: away.color1 }} />
              <div className="absolute inset-y-0 right-0 w-[8%] opacity-50" style={{ background: home.color1 }} />
              {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((y) => (
                <div key={y} className={cx('absolute inset-y-0 w-px', y === 50 ? 'bg-fg/30' : 'bg-fg/10')} style={{ left: `${8 + y * 0.84}%` }} />
              ))}
              {sim.phase === 'scrimmage' && !done && (
                <>
                  <div
                    className="absolute inset-y-0 w-[2px] bg-warn"
                    style={{
                      left: `${8 + toX(Math.min(100, sim.ballOn + sim.toGo)) * 0.84}%`,
                    }}
                  />
                  <div className="absolute top-1/2 h-2.5 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg" style={{ left: `${8 + ballPct * 0.84}%` }} />
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            {!done ? (
              <>
                <Button
                  size="sm"
                  icon={running ? <Pause size={13} /> : <Play size={13} />}
                  onClick={() => {
                    setRunning(!running);
                    setBreakNote(null);
                    if (running) touchLive(true);
                  }}
                >
                  {running ? 'Pause' : 'Play'}
                </Button>
                <Segmented
                  value={String(speed)}
                  onChange={(v) => {
                    setSpeed(Number(v));
                    act((lg) => (lg.settings.watchSpeed = Number(v)), { inGame: true });
                  }}
                  options={SPEEDS.map((_, i) => ({
                    value: String(i),
                    label: `${i + 1}×`,
                  }))}
                />
                <Button size="sm" variant="ghost" className="ml-auto" icon={<SkipForward size={13} />} onClick={toEnd}>
                  Sim to end
                </Button>
              </>
            ) : (
              <Button variant="primary" className="ml-auto" icon={<FastForward size={14} />} onClick={finish}>
                Finish and view box score
              </Button>
            )}
          </div>
        </Card>

        {sim.interactive && <DecisionCard sim={sim} done={done} onPick={choose} />}

        <GameFeed sim={sim} away={away} home={home} />
      </div>

      <div className="flex flex-col gap-4">
        <Card title="Sideline">
          <div className="flex flex-col gap-3">
            <Switch
              checked={sim.callPlays}
              onChange={(v) => {
                sim.callPlays = v && sim.interactive;
                act((lg) => (lg.settings.playCalls = v), { inGame: true });
                rerender();
              }}
              label="Call plays on key downs"
              description={sim.interactive ? '3rd and 4th downs, red zone and the two-minute drill' : 'Turn on coach moments on the game plan page to call plays'}
            />
          </div>
        </Card>
        {!done && (
          <Adjustments
            sim={sim}
            onChange={() => {
              touchLive();
              rerender();
            }}
          />
        )}
        <Scouting
          sim={sim}
          note={breakNote}
          onResume={() => {
            setBreakNote(null);
            setRunning(true);
          }}
        />
      </div>
    </div>
  );
}

const isCallDecision = (d: Decision) => d.kind === 'offCall' || d.kind === 'defCall';

// The headline odds of an option: the engine's probability, else the first stat shown (e.g. "Convert 48%").
const oddsOf = (o: DecisionOption) => o.p ?? (parseFloat(o.stats?.[0]?.value ?? '') || 0) / 100;

/** Options in display order: play calls best odds first; other decisions as the engine lists them. */
function displayOrder(d: Decision): DecisionOption[] {
  return isCallDecision(d) ? [...d.options].sort((a, b) => oddsOf(b) - oddsOf(a)) : d.options;
}

/**
 * Always on screen while coaching, so the page doesn't jump: the pending decision, or a waiting
 * state with the last call's result. The min height matches a play-call decision.
 */
function DecisionCard({ sim, done, onPick }: { sim: CoachSim; done: boolean; onPick: (id: string) => void }) {
  const d = sim.pending;
  if (!d) return <WaitingCard sim={sim} done={done} />;
  return <PendingCard key={d.prompt} d={d} onPick={onPick} />;
}

const PANEL_MIN_H = 'min-h-[292px]';

function WaitingCard({ sim, done }: { sim: CoachSim; done: boolean }) {
  const situation =
    sim.phase === 'scrimmage'
      ? `${sim.teams[sim.poss].abbrev} ball · ${['1st', '2nd', '3rd', '4th'][sim.down - 1]} & ${sim.ballOn + sim.toGo >= 100 ? 'Goal' : sim.toGo} at ${sim.spot()}`
      : null;
  return (
    <Card
      title={
        <span className="flex items-center gap-1.5 text-muted">
          <Sparkles size={14} className="text-faint" />
          {done ? 'Game over' : 'Waiting for your next call'}
        </span>
      }
    >
      <div className={cx('flex flex-col', PANEL_MIN_H)}>
        {!done && (
          <div className="flex items-center gap-2 text-[13px] text-muted">
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-faint" style={{ animationDelay: `${i * 200}ms` }} />
              ))}
            </span>
            {sim.callPlays ? 'The staff is calling it until the next key down.' : 'The staff is calling it until the next big decision.'}
          </div>
        )}
        {!done && situation && <p className="mt-1 text-xs text-faint">{situation}</p>}
        {sim.lastCall && (
          <div className="mt-4">
            <div className="mb-1.5 text-xs font-medium text-faint">Last call</div>
            <LastCall sim={sim} />
          </div>
        )}
      </div>
    </Card>
  );
}

function PendingCard({ d, onPick }: { d: Decision; onPick: (id: string) => void }) {
  const isCall = isCallDecision(d);
  const title =
    d.kind === 'offCall' ? 'Your call on offense' : d.kind === 'defCall' ? 'Your call on defense' : d.kind.startsWith('halftime') ? 'Halftime adjustments' : 'Coach decision';
  const shown = displayOrder(d);
  const track = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => track.current?.scrollBy({ left: dir * 248, behavior: 'smooth' });
  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          <Sparkles size={14} className="text-accent" />
          {title}
        </span>
      }
      action={
        d.wp !== undefined && (
          <span className="text-xs text-muted">
            Win prob <span className="font-medium text-fg tabular">{wpText(d.wp)}</span>
          </span>
        )
      }
      className="border-accent"
    >
      <div className={PANEL_MIN_H}>
        <p className="text-[15px] text-fg">{d.prompt}</p>
        {d.scouting && <p className="mt-1 text-xs text-muted">{d.scouting}</p>}
        {isCall ? (
          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs text-faint">Sorted by odds, best first</span>
              <span className="flex gap-1">
                <IconButton label="Previous options" onClick={() => scroll(-1)}>
                  <ChevronLeft size={15} />
                </IconButton>
                <IconButton label="More options" onClick={() => scroll(1)}>
                  <ChevronRight size={15} />
                </IconButton>
              </span>
            </div>
            <div key={d.prompt} ref={track} className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-2">
              {shown.map((o, i) => (
                <div key={o.id} className="w-60 shrink-0 snap-start">
                  <OptionButton o={o} n={i + 1} recommended={o.id === d.recommended} onPick={onPick} />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {shown.map((o, i) => (
              <OptionButton key={o.id} o={o} n={i + 1} recommended={o.id === d.recommended} onPick={onPick} />
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-faint">
          {isCall ? "Odds are your staff's estimate against how this opponent has been calling it. They adjust to what you keep calling." : 'Win probabilities are estimates.'}{' '}
          Press 1–{d.options.length} to choose.
        </p>
      </div>
    </Card>
  );
}

function OptionButton({ o, n, recommended, onPick }: { o: DecisionOption; n: number; recommended: boolean; onPick: (id: string) => void }) {
  return (
    <button
      onClick={() => onPick(o.id)}
      className={cx(
        'flex h-full w-full flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors hover:border-line-strong hover:bg-hover',
        o.best ? 'border-accent bg-accent-soft' : 'border-line bg-elevated',
      )}
    >
      <div className="flex items-center gap-2">
        <span className="text-xs text-faint tabular">{n}</span>
        <span className="text-[13px] font-medium text-fg">{o.label}</span>
        {o.group && <span className="text-[11px] text-faint">{o.group}</span>}
        <span className="ml-auto flex gap-1">
          {o.best && <Badge tone="accent">Best odds</Badge>}
          {recommended && <Badge>Staff pick</Badge>}
        </span>
      </div>
      {o.detail && <span className="text-xs text-muted">{o.detail}</span>}
      {o.cost && <span className="text-xs text-warn">{o.cost}</span>}
      {o.stats && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular">
          {o.stats.map((s, i) => (
            <span key={s.label} className={i === 0 ? 'font-medium text-fg' : 'text-muted'}>
              <span className="text-faint">{s.label}</span> {s.value}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

function LastCall({ sim }: { sim: CoachSim }) {
  const c = sim.lastCall!;
  const Icon = c.good === null ? Minus : c.good ? Check : X;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-[13px]">
      <Icon size={15} className={cx('mt-0.5 shrink-0', c.good === null ? 'text-faint' : c.good ? 'text-good' : 'text-bad')} />
      <div className="min-w-0">
        <div className="text-fg">{c.text}</div>
        <div className="truncate text-xs text-faint">{c.play}</div>
      </div>
    </div>
  );
}

type Lean = 'down' | 'plan' | 'up';
const shift = (base: number, lean: Lean, step: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, base + (lean === 'down' ? -step : lean === 'up' ? step : 0)));

/** In-game changes to the user's plan. They edit this game's copy of the plan, never the saved one. */
function Adjustments({ sim, onChange }: { sim: CoachSim; onChange: () => void }) {
  const plan = sim.teams[sim.userSide()].plan;
  const base = useRef<GamePlan>({ ...plan });
  // Collapsed by default so the scouting report stays in view.
  const [open, setOpen] = useState(false);
  const changed = (['passRate', 'aggressiveness', 'tempo', 'fourthDown', 'blitzRate', 'manRate', 'focus'] as const).some((k) => plan[k] !== base.current[k]);
  const [lean, setLean] = useState<{
    pass: Lean;
    aggr: Lean;
    blitz: Lean;
    man: Lean;
  }>({ pass: 'plan', aggr: 'plan', blitz: 'plan', man: 'plan' });
  const set = (k: keyof typeof lean, v: Lean) => {
    const next = { ...lean, [k]: v };
    setLean(next);
    const b = base.current;
    plan.passRate = shift(b.passRate, next.pass, 0.1, 0.3, 0.8);
    plan.aggressiveness = shift(b.aggressiveness, next.aggr, 0.25, 0, 1);
    plan.blitzRate = shift(b.blitzRate, next.blitz, 0.12, 0, 0.6);
    plan.manRate = shift(b.manRate, next.man, 0.25, 0, 1);
    onChange();
  };
  const seg = (k: keyof typeof lean, labels: [string, string, string]) => (
    <Segmented<Lean>
      full
      value={lean[k]}
      onChange={(v) => set(k, v)}
      options={[
        { value: 'down', label: labels[0] },
        { value: 'plan', label: labels[1] },
        { value: 'up', label: labels[2] },
      ]}
    />
  );
  const row = (label: string, control: ReactNode) => (
    <div>
      <div className="mb-1 text-xs text-muted">{label}</div>
      {control}
    </div>
  );
  return (
    <Card
      pad={false}
      title={
        <button className="flex items-center gap-1.5" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown size={14} className="text-faint" /> : <ChevronRight size={14} className="text-faint" />}
          Adjustments
        </button>
      }
      subtitle={open ? 'Take effect on the next snap' : changed ? 'Changed from the game plan' : 'Run/pass, tempo, pressure, coverage, focus'}
    >
      {open && (
        <div className="flex flex-col gap-3 p-4">
          <div className="text-xs font-medium text-faint">Offense</div>
          {row('Run / pass', seg('pass', ['Run more', 'Plan', 'Pass more']))}
          {row('Aggressiveness', seg('aggr', ['Safer', 'Plan', 'Aggressive']))}
          {row(
            'Tempo',
            <Segmented<GamePlan['tempo']>
              full
              value={plan.tempo}
              onChange={(v) => {
                plan.tempo = v;
                onChange();
              }}
              options={[
                { value: 'slow', label: 'Milk it' },
                { value: 'normal', label: 'Normal' },
                { value: 'hurry', label: 'Hurry-up' },
              ]}
            />,
          )}
          {row(
            '4th downs',
            <Segmented<GamePlan['fourthDown']>
              full
              value={plan.fourthDown}
              onChange={(v) => {
                plan.fourthDown = v;
                onChange();
              }}
              options={[
                { value: 'conservative', label: 'Kick' },
                { value: 'normal', label: 'Normal' },
                { value: 'aggressive', label: 'Go for it' },
              ]}
            />,
          )}
          <div className="mt-1 text-xs font-medium text-faint">Defense</div>
          {row('Pressure', seg('blitz', ['Rush four', 'Plan', 'Blitz more']))}
          {row('Coverage', seg('man', ['More zone', 'Plan', 'More man']))}
          {row(
            'Focus',
            <Select<GamePlan['focus']>
              value={plan.focus}
              width="w-full"
              onChange={(v) => {
                plan.focus = v;
                onChange();
              }}
              options={[
                { value: 'none', label: 'Base defense' },
                { value: 'doubleWR1', label: 'Double their top receiver' },
                { value: 'stopRun', label: 'Stack the box' },
                { value: 'spyQB', label: 'Spy the quarterback' },
              ]}
            />,
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * Live scouting for the matchup on the field only: on offense, their defense and how your calls
 * are doing; on defense, their offense and what your defense has shown.
 */
function Scouting({ sim, note, onResume }: { sim: CoachSim; note: string | null; onResume: () => void }) {
  const us = sim.userSide();
  const them = us === 0 ? 1 : 0;
  // Who has (or is about to get) the ball.
  const offSide = sim.phase === 'kickoff' ? (sim.kicker === 0 ? 1 : 0) : sim.poss;
  const onOffense = offSide === us;
  const mine = sim.tend[us];
  const theirs = sim.tend[them];
  return (
    <Card
      title="Scouting report"
      subtitle={onOffense ? 'You have the ball: their defense and your offense' : 'They have the ball: their offense and your defense'}
      className={cx(note && 'border-accent')}
    >
      {note && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-md bg-accent-soft px-3 py-2 text-[13px] text-fg">
          <span>{note}</span>
          <Button size="sm" variant="primary" onClick={onResume}>
            Resume
          </Button>
        </div>
      )}
      {!sim.interactive ? (
        <p className="text-[13px] text-muted">Turn on coach moments to track tendencies live.</p>
      ) : onOffense ? (
        <div className="flex flex-col gap-4 text-[13px]">
          <CoverageStats title={`Their defense on your ${mine.dropbacks} dropbacks`} t={mine} />
          <CallTable title={`Your offense · ${mine.plays} plays`} t={mine} />
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-[13px]">
          <CallTable title={`Their offense · ${theirs.plays} plays, ${theirs.plays ? pct(theirs.dropbacks / theirs.plays) : '—'} pass`} t={theirs} />
          <CoverageStats title={`Your defense on their ${theirs.dropbacks} dropbacks`} t={theirs} />
        </div>
      )}
    </Card>
  );
}

const rate = (a: number, b: number) => (b ? pct(a / b) : '—');

/** What an offense has run this game, by call. */
function CallTable({ title, t }: { title: string; t: CoachSim['tend'][0] }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-faint">{title}</div>
      {t.plays === 0 ? (
        <p className="text-muted">Nothing yet.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Call</th>
              <th className="num">Plays</th>
              <th className="num">Avg</th>
              <th className="num">Success</th>
            </tr>
          </thead>
          <tbody>
            {OFF_CALLS.filter((c) => t.n[c] > 0)
              .sort((a, b) => t.n[b] - t.n[a])
              .map((c) => (
                <tr key={c}>
                  <td className="text-muted">{OFF_LABEL[c]}</td>
                  <td className="num">{t.n[c]}</td>
                  <td className="num">{(t.yds[c] / t.n[c]).toFixed(1)}</td>
                  <td className="num">{rate(t.succ[c], t.n[c])}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** What a defense has shown against an offense's dropbacks. */
function CoverageStats({ title, t }: { title: string; t: CoachSim['tend'][0] }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-faint">{title}</div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Blitz" value={rate(t.blitzed, t.dropbacks)} />
        <Stat label="Man" value={rate(t.man, t.dropbacks)} />
        <Stat label="Pressure" value={rate(t.pressured, t.dropbacks)} />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-elevated px-2 py-1.5">
      <div className="text-[15px] font-semibold text-fg tabular">{value}</div>
      <div className="text-[11px] text-faint">{label}</div>
    </div>
  );
}

/** Play-by-play and the live box score, as tabs. */
function GameFeed({ sim, away, home }: { sim: CoachSim; away: Team; home: Team }) {
  const [tab, setTab] = useState<'pbp' | 'box'>('pbp');
  const [side, setSide] = useState<'1' | '0'>(sim.userSide() === 0 ? '0' : '1');
  return (
    <Card pad={false}>
      <div className="px-4 pt-1">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'pbp', label: 'Play-by-play' },
            { value: 'box', label: 'Box score' },
          ]}
        />
      </div>
      {tab === 'pbp' ? (
        <ol className="flex max-h-[50vh] flex-col overflow-y-auto">
          {[...sim.log].reverse().map((line, i) => (
            <li
              key={sim.log.length - i}
              className={cx(
                'border-b border-line px-4 py-1.5 text-[13px] last:border-b-0',
                /TOUCHDOWN|INTERCEPTED|FUMBLE|SAFETY|GOOD\.|NO GOOD/.test(line) && 'font-medium text-fg',
                line.startsWith('   ') ? 'pl-8 text-faint' : 'text-muted',
              )}
            >
              {line.trim()}
            </li>
          ))}
        </ol>
      ) : (
        <div className="max-h-[50vh] overflow-y-auto">
          <TeamStats a={sim.box.teams[1]} h={sim.box.teams[0]} aName={away.abbrev} hName={home.abbrev} />
          <div className="flex items-center justify-between border-t border-line px-4 py-2">
            <span className="text-xs font-medium text-faint">Players</span>
            <Segmented
              value={side}
              onChange={setSide}
              options={[
                { value: '1', label: away.abbrev },
                { value: '0', label: home.abbrev },
              ]}
            />
          </div>
          <PlayerStats box={sim.box} side={side === '0' ? 0 : 1} />
        </div>
      )}
    </Card>
  );
}

function TeamScore({ t, score, poss, to, right }: { t: Team; score: number; poss: boolean; to: number; right?: boolean }) {
  return (
    <div className={cx('flex items-center gap-3', right && 'flex-row-reverse text-right')}>
      <div className="h-10 w-1 rounded-full" style={{ background: t.color1 }} />
      <div>
        <div className={cx('flex items-center gap-1.5 text-[13px] text-muted', right && 'flex-row-reverse')}>
          {t.city} {t.name}
          {poss && <span className="h-1.5 w-1.5 rounded-full bg-warn" title="Possession" />}
        </div>
        <div className="text-3xl font-semibold tracking-tight text-fg tabular">{score}</div>
        <div className={cx('mt-0.5 flex gap-1', right && 'justify-end')} title={`${to} timeouts`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={cx('h-1 w-3 rounded-full', i < to ? 'bg-muted' : 'bg-line-strong')} />
          ))}
        </div>
      </div>
    </div>
  );
}
