// Game day in a player career (§13.3): the game from your player's side. The AI coaches call it; on key
// snaps it pauses for your read (pre-snap, pocket, target, hole, contact), with an optional decision clock.
import { Eye, FastForward, Pause, Play, SkipForward, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { applyCareerGame, createCareerSim, statSummary } from '../../../sports/football/career';
import { careerPlayer } from '../../../engine/career/state';
import type { Decision } from '../../../sports/football/match/coach';
import { GameSim } from '../../../sports/football/match/moments';
import { wpText } from '../../../sports/football/match/wp';
import type { Game, Team } from '../../../engine/types';
import { useLeague, useStore } from '../../../store/store';
import { FilmReview } from '../../components/FilmReview';
import { Button, Card, cx, Segmented } from '../../components/ui';
import { depthStatus } from './CareerHome';
import type { MomentKind } from '../../../sports/football/types';
import { careerWeekGame } from '../../../engine/modes/career';

type Speed = 'slow' | 'normal' | 'fast' | 'skip';
const DELAY: Record<Speed, number> = { slow: 1000, normal: 450, fast: 120, skip: 120 };
const OTHER_SIDE_MS = 8; // "Skip to my snaps": the other offense's plays fly by

const TITLE: Record<MomentKind, string> = {
  qbAudible: 'Pre-snap read',
  qbPocket: 'Pressure',
  qbRead: 'Make the read',
  rbHole: 'Read the blocks',
  rbContact: 'Contact',
};

export function PlayGame() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const getLive = useStore((s) => s.getLive);
  const startLive = useStore((s) => s.startLive);
  const touchLive = useStore((s) => s.touchLive);
  const endLive = useStore((s) => s.endLive);
  const nav = useNavigate();
  const simRef = useRef<GameSim | null>(null);
  const gameRef = useRef<Game | null>(null);
  const resumedRef = useRef(false);

  if (!simRef.current) {
    const live = getLive();
    const wk = careerWeekGame(l);
    const g = live?.game ?? (wk && !wk.played ? wk : undefined);
    if (g && (live || l.events.length === 0)) {
      gameRef.current = g;
      simRef.current = live?.sim instanceof GameSim ? live.sim : createCareerSim(l, g);
      resumedRef.current = !!live;
    }
  }
  const sim = simRef.current;
  const game = gameRef.current;
  const [, setTick] = useState(0);
  const [running, setRunning] = useState(!resumedRef.current);
  const [speed, setSpeed] = useState<Speed>('normal');
  const [done, setDone] = useState(() => !!sim?.isOver());
  const rerender = () => setTick((x) => x + 1);

  useEffect(() => {
    if (sim && game && !resumedRef.current) startLive(sim, game.id);
    return () => touchLive(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sim || !running || done || sim.pending) return;
    const ours = sim.focus ? sim.poss === sim.focus.side : true;
    const t = setTimeout(
      () => {
        const more = sim.step();
        if (!more) setDone(true);
        touchLive(!!sim.pending || !more);
        rerender();
      },
      speed === 'skip' && !ours ? OTHER_SIDE_MS : DELAY[speed],
    );
    return () => clearTimeout(t);
  });

  const choose = (id: string) => {
    if (!sim?.pending) return;
    sim.decide(id);
    setRunning(true);
    touchLive(true);
    rerender();
  };

  useEffect(() => {
    if (!sim?.pending) return;
    const opts = sim.pending.options;
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const n = Number(e.key);
      if (n >= 1 && n <= opts.length) choose(opts[n - 1]!.id);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const p = careerPlayer(l)!;
  if (!sim || !game) {
    return (
      <Card title="No game to play">
        <p className="text-[13px] text-muted">{l.events.length ? 'Settle what’s waiting first.' : `There's no unplayed game for you this week. ${depthStatus(l).text}.`}</p>
        <Button className="mt-3" onClick={() => nav('/')}>
          Back home
        </Button>
      </Card>
    );
  }

  const home = l.teams[game.home]!;
  const away = l.teams[game.away]!;
  const side = sim.focus?.side ?? 0;
  const line = sim.box.players[p.id];
  const finish = () => {
    act(
      (lg) => {
        const g = lg.games.find((x) => x.id === game.id)!;
        endLive(lg);
        applyCareerGame(lg, g, sim);
      },
      { inGame: true },
    );
    nav(`/game/${game.id}`, { replace: true });
  };
  const toEnd = () => {
    while (!sim.isOver()) {
      if (sim.pending) sim.decide(sim.pending.recommended, false);
      sim.step();
    }
    setDone(true);
    touchLive(true);
    rerender();
  };
  // QBs play from the top of the chart; backs rotate, so RB2 still gets carries.
  const onField = sim.teams[side].g[p.pos].slice(0, p.pos === 'RB' ? 2 : 1).some((x) => x.id === p.id);
  const clock = `${Math.floor(sim.clock / 60)}:${String(Math.floor(sim.clock % 60)).padStart(2, '0')}`;
  const wp = sim.winProbFor(side);

  return (
    <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-[1fr_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card pad={false}>
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <Score t={away} score={sim.score[1]} poss={sim.poss === 1 && !done} mine={side === 1} />
            <div className="text-center">
              <div className="text-2xl font-semibold tracking-tight text-fg tabular">{done ? 'Final' : `${sim.q <= 4 ? `Q${sim.q}` : 'OT'} ${clock}`}</div>
              {!done && sim.phase === 'scrimmage' && (
                <div className="text-[13px] text-muted">
                  {sim.teams[sim.poss].abbrev} · {['1st', '2nd', '3rd', '4th'][sim.down - 1]} & {sim.ballOn + sim.toGo >= 100 ? 'Goal' : sim.toGo} at {sim.spot()}
                </div>
              )}
              {!done && <div className="mt-0.5 text-xs text-faint">Win prob {wpText(wp)}</div>}
            </div>
            <Score t={home} score={sim.score[0]} poss={sim.poss === 0 && !done} mine={side === 0} right />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            {!done ? (
              <>
                <Button size="sm" icon={running ? <Pause size={13} /> : <Play size={13} />} disabled={!!sim.pending} onClick={() => setRunning(!running)}>
                  {running ? 'Pause' : 'Play'}
                </Button>
                <Segmented<Speed>
                  value={speed}
                  onChange={setSpeed}
                  options={[
                    { value: 'slow', label: 'Slow' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'fast', label: 'Fast' },
                    { value: 'skip', label: 'Skip to my snaps' },
                  ]}
                />
                <Button size="sm" variant="ghost" className="ml-auto" icon={<SkipForward size={13} />} onClick={toEnd}>
                  Sim to end
                </Button>
              </>
            ) : (
              <Button variant="primary" className="ml-auto" icon={<FastForward size={14} />} onClick={finish}>
                Finish and see the film
              </Button>
            )}
          </div>
        </Card>

        {sim.pending ? (
          <MomentCard key={`${sim.moments.length}|${sim.pending.kind}|${sim.clock}`} d={sim.pending} timer={l.career!.timer} onPick={choose} />
        ) : (
          <Card>
            <p className="text-[13px] text-muted">
              {done
                ? 'Game over.'
                : !onField
                  ? `You're on the sideline (${depthStatus(l).text.toLowerCase()}). If the starter goes down, you're in.`
                  : sim.poss === side
                    ? 'Your offense has the ball. The next key snap is yours.'
                    : 'Your defense is on the field.'}
            </p>
          </Card>
        )}

        <Card title="Play-by-play" pad={false}>
          <ol className="max-h-[420px] overflow-y-auto">
            {[...sim.log]
              .slice(-40)
              .reverse()
              .map((text, i) => {
                const me = text.includes(`${p.first[0]}. ${p.last}`);
                return (
                  <li
                    key={sim.log.length - i}
                    className={cx(
                      'border-b border-line px-4 py-1.5 text-[13px] last:border-b-0',
                      me ? 'font-medium text-fg' : 'text-muted',
                      text.startsWith('   ') && 'pl-8 text-faint',
                    )}
                  >
                    {text.trim()}
                  </li>
                );
              })}
          </ol>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card title="Your game">
          <p className="text-[13px] text-fg">{statSummary(p, line)}</p>
          <p className="mt-1 text-xs text-faint">
            {sim.moments.length} moment{sim.moments.length === 1 ? '' : 's'} so far · {sim.moments.filter((m) => m.good === true).length} right reads
          </p>
        </Card>
        {sim.moments.length > 0 && <FilmReview moments={sim.moments} limit={6} />}
      </div>
    </div>
  );
}

function Score({ t, score, poss, mine, right }: { t: Team; score: number; poss: boolean; mine: boolean; right?: boolean }) {
  return (
    <div className={cx('flex min-w-0 items-center gap-3', right && 'flex-row-reverse text-right')}>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white" style={{ background: t.color1 }}>
        {t.abbrev}
      </div>
      <div className="min-w-0">
        <div className={cx('truncate text-[13px]', mine ? 'font-semibold text-fg' : 'text-muted')}>
          {t.name}
          {poss && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-warn align-middle" title="Ball" />}
        </div>
        <div className="text-2xl font-semibold text-fg tabular">{score}</div>
      </div>
    </div>
  );
}

function MomentCard({ d, timer, onPick }: { d: Decision; timer: boolean; onPick: (id: string) => void }) {
  const kind = d.kind as MomentKind;
  return (
    <Card
      className="border-accent"
      title={
        <span className="flex items-center gap-1.5">
          <Eye size={14} className="text-accent" />
          {TITLE[kind] ?? 'Your read'}
        </span>
      }
      action={timer && d.timer ? <Clock seconds={d.timer} onExpire={() => onPick('timeout')} /> : undefined}
    >
      <p className="text-[15px] text-fg">{d.prompt}</p>
      {d.look && <p className="mt-1 text-[13px] font-medium text-accent">{d.look}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {d.options.map((o, i) => (
          <button
            key={o.id}
            onClick={() => onPick(o.id)}
            className="flex h-full w-full flex-col gap-1 rounded-md border border-line bg-elevated px-3 py-2 text-left transition-colors hover:border-accent hover:bg-accent-soft"
          >
            <span className="flex items-baseline gap-2">
              <span className="text-xs text-faint tabular">{i + 1}</span>
              <span className="text-[13px] font-medium text-fg">{o.label}</span>
            </span>
            {o.detail && <span className="text-xs text-muted">{o.detail}</span>}
            {o.stats && o.stats.length > 0 && (
              <span className="flex flex-wrap gap-x-3 text-xs">
                {o.stats.map((s) => (
                  <span key={s.label} className="text-faint">
                    {s.label} <span className="font-medium text-fg">{s.value}</span>
                  </span>
                ))}
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-faint">What you see is your read, not the truth. Press 1–{d.options.length} to choose.</p>
    </Card>
  );
}

/** Decision clock: counts down and answers 'timeout' when it runs out. */
function Clock({ seconds, onExpire }: { seconds: number; onExpire: () => void }) {
  const [left, setLeft] = useState(seconds);
  const fired = useRef(false);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const rem = seconds - (performance.now() - start) / 1000;
      if (rem <= 0) {
        if (!fired.current) {
          fired.current = true;
          onExpire();
        }
        return;
      }
      setLeft(rem);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const frac = Math.max(0, left / seconds);
  return (
    <span className="flex items-center gap-2 text-xs text-muted" title="Decision clock">
      <Timer size={13} className={frac < 0.3 ? 'text-bad' : ''} />
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-elevated">
        <span className={cx('block h-1.5 rounded-full', frac < 0.3 ? 'bg-bad' : 'bg-accent')} style={{ width: `${frac * 100}%` }} />
      </span>
      <span className="w-8 tabular">{left.toFixed(1)}s</span>
    </span>
  );
}
