// Baseball's live game (sport UI: Watch): the user's next game this week, plate appearance by plate appearance, with
// the bench coach's calls (steals, going to the bullpen) when coach moments are on.
import { FastForward, Pause, Play, SkipForward, StepForward } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { applyGame, userGameThisWeek } from '../../../engine/season/flow';
import type { Game } from '../../../engine/types';
import { useLeague, useStore } from '../../../store/store';
import { Badge, Button, Card, cx, Segmented } from '../../../ui/components/ui';
import { teamName } from '../../../ui/view';
import { createLiveSim } from '../match';
import type { BaseballSim } from '../match/game';
import { Batting, LineScore, Pitching } from './BoxScore';

const SPEEDS = [1600, 800, 400, 120, 25]; // ms per plate appearance

export function Watch() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const getLive = useStore((s) => s.getLive);
  const startLive = useStore((s) => s.startLive);
  const touchLive = useStore((s) => s.touchLive);
  const endLive = useStore((s) => s.endLive);
  const nav = useNavigate();
  const simRef = useRef<BaseballSim | null>(null);
  const gameRef = useRef<Game | null>(null);
  const resumedRef = useRef(false);

  // Resume the game in progress (from memory or the save), or start the user's next game this week.
  if (!simRef.current) {
    const live = getLive();
    const g = live?.game ?? userGameThisWeek(l);
    if (g) {
      gameRef.current = g;
      if (live) {
        simRef.current = live.sim as unknown as BaseballSim; // baseball's live match is the sim itself (match/index.ts)
        resumedRef.current = true;
      } else simRef.current = createLiveSim(l, g);
    }
  }
  const sim = simRef.current;
  const game = gameRef.current;
  const [, setTick] = useState(0);
  const [running, setRunning] = useState(!resumedRef.current);
  const [speed, setSpeed] = useState(Math.min(SPEEDS.length - 1, l.settings.watchSpeed ?? 2));
  const [done, setDone] = useState(() => !!sim?.isOver());
  const rerender = () => setTick((x) => x + 1);

  // Registering the live game locks trades, signings and sims until it's finished.
  useEffect(() => {
    if (sim && game && !resumedRef.current) startLive(sim, game.id);
    return () => touchLive(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stepOnce = () => {
    if (!sim || sim.pending) return;
    const more = sim.step();
    if (!more) setDone(true);
    touchLive(!!sim.pending || !more);
    rerender();
  };

  useEffect(() => {
    if (!sim || !running || done || sim.pending) return;
    const t = setTimeout(stepOnce, SPEEDS[speed] ?? 400);
    return () => clearTimeout(t);
  });

  if (!sim || !game) {
    return (
      <Card title="No game to manage">
        <p className="text-[13px] text-muted">Your club has no unplayed game left this week.</p>
        <Button className="mt-3" onClick={() => nav('/')}>
          Back to dashboard
        </Button>
      </Card>
    );
  }

  const home = l.teams[game.home]!;
  const away = l.teams[game.away]!;
  const choose = (id: string) => {
    sim.decide(id);
    touchLive(true);
    rerender();
  };
  const toEnd = () => {
    sim.simToEnd();
    setDone(true);
    touchLive(true);
    rerender();
  };
  const finish = () => {
    act(
      (lg) => {
        const g = lg.games.find((x) => x.id === game.id)!;
        endLive(lg);
        applyGame(lg, g, sim.result()); // only this game: the rest of the week waits for the user to advance it
      },
      { inGame: true },
    );
    nav(`/game/${game.id}`, { replace: true });
  };

  const sit = sim.situation();
  const recent = sim.log.slice(-14).reverse();
  return (
    <div className="flex flex-col gap-4">
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="text-[15px] font-semibold text-fg">
            {teamName(away)} at {teamName(home)}
          </div>
          <Badge tone={done ? 'neutral' : 'accent'}>{sim.clockLabel()}</Badge>
          {game.series && (
            <span className="text-[13px] text-muted">
              Game {game.series.n} of {game.series.bestOf}
            </span>
          )}
        </div>
        <LineScore box={sim.box} home={home} away={away} score={sim.score} live={done ? undefined : { inning: sim.inning, half: sim.half }} />
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          {!done && (
            <>
              <Button size="sm" icon={running ? <Pause size={13} /> : <Play size={13} />} onClick={() => setRunning(!running)} disabled={!!sim.pending}>
                {running ? 'Pause' : 'Play'}
              </Button>
              <Button size="sm" variant="ghost" icon={<StepForward size={13} />} onClick={stepOnce} disabled={!!sim.pending || running}>
                Next batter
              </Button>
              <Segmented<string>
                value={String(speed)}
                onChange={(v) => setSpeed(Number(v))}
                options={['Slow', 'Steady', 'Brisk', 'Fast', 'Instant'].map((label, i) => ({ value: String(i), label }))}
              />
              <Button size="sm" variant="ghost" className="ml-auto" icon={<SkipForward size={13} />} onClick={toEnd}>
                Sim to the end
              </Button>
            </>
          )}
          {done && (
            <Button variant="primary" className="ml-auto" icon={<FastForward size={14} />} onClick={finish}>
              Finish and view box score
            </Button>
          )}
        </div>
      </Card>

      {!done && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <Card title="At the plate">
            <div className="flex items-center gap-5">
              <Diamond bases={sim.bases} />
              <div className="flex min-w-0 flex-col gap-1 text-[13px]">
                <div className="truncate text-fg">
                  <span className="text-faint">Batting </span>
                  {sit.batter.name}
                </div>
                <div className="truncate text-muted">
                  <span className="text-faint">Pitching </span>
                  {sit.pitcher.name} <span className="text-faint">· {sit.pitches} pitches</span>
                </div>
                <Outs n={sim.outs} />
              </div>
            </div>
          </Card>
          {sim.pending ? (
            <Card title="Your call" subtitle={sim.pending.prompt}>
              <div className="flex flex-col gap-2">
                {sim.pending.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => choose(o.id)}
                    className="flex items-center justify-between rounded-md border border-line bg-elevated px-3 py-2 text-left hover:border-accent"
                  >
                    <span>
                      <span className="text-[13px] text-fg">{o.label}</span>
                      {o.detail && <span className="ml-2 text-[12px] text-muted">{o.detail}</span>}
                    </span>
                    {o.id === sim.pending!.recommended && <Badge tone="accent">Bench coach</Badge>}
                  </button>
                ))}
              </div>
            </Card>
          ) : (
            <Card title="Last play">
              <p className="text-[13px] text-muted">{sim.lastPlay || 'Play ball.'}</p>
            </Card>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Play-by-play" pad={false}>
          <ol className="max-h-[50vh] overflow-y-auto">
            {recent.map((line, i) => (
              <li key={i} className={cx('border-b border-line px-4 py-1.5 text-[13px] last:border-b-0', i === 0 ? 'text-fg' : 'text-muted')}>
                {line.trim()}
              </li>
            ))}
          </ol>
        </Card>
        <Card title={teamName(sim.userSide() === 0 ? home : away)} pad={false}>
          <Batting box={sim.box} side={sim.userSide()} title="Batting" />
          <Pitching box={sim.box} side={sim.userSide()} title="Pitching" />
        </Card>
      </div>
    </div>
  );
}

/** First, second and third, filled when occupied. */
function Diamond({ bases }: { bases: readonly number[] }) {
  const base = (on: boolean, x: number, y: number) => (
    <rect x={x - 7} y={y - 7} width={14} height={14} transform={`rotate(45 ${x} ${y})`} className={on ? 'fill-accent stroke-accent' : 'fill-none stroke-line'} strokeWidth={1.5} />
  );
  return (
    <svg width={72} height={60} viewBox="0 0 72 60" aria-label="Bases">
      {base(bases[1]! >= 0, 36, 12)}
      {base(bases[2]! >= 0, 12, 36)}
      {base(bases[0]! >= 0, 60, 36)}
    </svg>
  );
}

function Outs({ n }: { n: number }) {
  return (
    <div className="flex items-center gap-1.5 text-[12px] text-faint">
      Outs
      {[0, 1, 2].map((i) => (
        <span key={i} className={cx('inline-block h-2 w-2 rounded-full', i < n ? 'bg-accent' : 'bg-line')} />
      ))}
    </div>
  );
}
