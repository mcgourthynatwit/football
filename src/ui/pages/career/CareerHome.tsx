// Player career home (§13.2): who you are right now, this week's energy and activities, the next game,
// free-agent offers, and the life log. Ratings only ever appear as your coaches' (or the media's) read.
import { Play, ShoppingBag, Zap } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ACTIVITIES, activityBlock, activityDetail, applyActivity, applyPurchase, nextOpponent, purchaseBlock, PURCHASES, upkeep, type ActivityGroup } from '../../../engine/career/activities';
import { statSummary } from '../../../sports/football/career';
import { careerPlayer, careerTeamId } from '../../../engine/career/state';
import { CONFIG } from '../../../engine/config/balance';
import { perceivedAttr } from '../../../engine/perception';
import { letterGrade } from '../../../engine/ratings';
import { computeStandings, recordStr } from '../../../engine/season/standings';
import { readQuality } from '../../../sports/football/match/moments';
import type { League } from '../../../engine/types';
import { useLeague, useStore } from '../../../store/store';
import { Grade, TeamSwatch } from '../../components/bits';
import { Badge, Button, Card, cx, Empty, KV } from '../../components/ui';
import { Icon } from '../../icons';
import { DepthTable, roomNote } from './CareerDepth';
import { FitBadge } from '../../components/Staff';
import { archetypeEst, gradeTone, money, ovrEst, potEst, teamName, viewer } from '../../view';
import { football } from '../../../sports/football';
import { acceptOffer, careerWeekGame } from '../../../engine/modes/career';

const K = CONFIG.career;
const GROUPS: [ActivityGroup, string][] = [
  ['train', 'Training'],
  ['team', 'Team'],
  ['life', 'Life'],
];

/** Where he stands on his team's depth chart, in words. */
export function depthStatus(l: League): { text: string; tone: 'good' | 'warn' | 'bad' | 'neutral' } {
  const p = careerPlayer(l)!;
  if (l.career!.retired) return { text: 'Retired', tone: 'neutral' };
  const tid = careerTeamId(l);
  if (tid === null) return { text: 'Free agent', tone: 'bad' };
  if (p.injury && p.injury.weeks > 0) return { text: `Injured: ${p.injury.desc}, ~${p.injury.weeks} wk`, tone: 'bad' };
  if (p.suspension > 0) return { text: `Suspended ${p.suspension} game${p.suspension === 1 ? '' : 's'}`, tone: 'bad' };
  const i = l.teams[tid]!.depth[p.pos].indexOf(p.id);
  if (i >= 0 && i < football.starters[p.pos]) return { text: 'Starter', tone: 'good' };
  return { text: `${p.pos}${i + 1} on the depth chart`, tone: 'warn' };
}

/** How well he's reading defenses right now, from his coaches' read of his awareness (never the truth). */
export function readWord(l: League): string {
  const p = careerPlayer(l)!;
  const c = l.career!;
  const opp = nextOpponent(l);
  const r = readQuality(perceivedAttr(l, viewer(l), p, 'awr').mean, c.film && c.film.teamId === opp ? c.film.level : 0, p.experience);
  return r >= 0.7 ? 'Sharp' : r >= 0.45 ? 'Solid' : r >= 0.25 ? 'Developing' : 'Raw';
}

export function CareerHome() {
  const l = useLeague();
  const c = l.career!;
  const p = careerPlayer(l)!;
  if (c.retired) return <Retired />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Hero />
        <Week />
        <Shop />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <NextGame />
        {p.status === 'fa' ? <Offers /> : <Room />}
        <Season />
        <LifeLog />
      </div>
    </div>
  );
}

function Hero() {
  const l = useLeague();
  const p = careerPlayer(l)!;
  const tid = careerTeamId(l);
  const team = tid !== null ? l.teams[tid]! : null;
  const d = depthStatus(l);
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {team && <TeamSwatch t={team} size={12} />}
            <h1 className="truncate text-xl font-semibold tracking-tight text-fg">
              {p.first} {p.last}
            </h1>
            <Badge tone={d.tone === 'neutral' ? 'neutral' : d.tone === 'good' ? 'good' : d.tone === 'warn' ? 'warn' : 'bad'}>{d.text}</Badge>
          </div>
          <div className="mt-1 text-[13px] text-muted">
            {p.pos} · {archetypeEst(l, p).name} · {team ? teamName(team) : 'No team'} · age {p.age} · season {p.experience + 1}
          </div>
        </div>
        <div className="flex gap-6 text-[13px]">
          <div>
            <div className="text-xs text-faint">{team ? "Coaches' grade" : 'Media grade'}</div>
            <Grade e={ovrEst(l, p)} />
          </div>
          <div>
            <div className="text-xs text-faint">Ceiling</div>
            <Grade e={potEst(l, p)} />
          </div>
          <div>
            <div className="text-xs text-faint">Contract</div>
            <div className="font-medium text-fg tabular">{p.contract ? `${money(p.contract.salary + p.contract.proration)} · ${p.contract.yearsLeft} yr` : 'None'}</div>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Week() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const c = l.career!;
  const inSeason = l.phase === 'regular' || l.phase === 'playoffs';
  const max = inSeason ? K.energyPerWeek : K.energyOffseason;
  return (
    <Card
      title={inSeason ? 'This week' : 'This offseason step'}
      subtitle="Every action costs energy. Unused energy turns into rest."
      action={
        <span className="flex items-center gap-1.5 text-xs text-muted" title="Energy left">
          <Zap size={13} />
          <span className="flex gap-1">
            {Array.from({ length: Math.max(max + (c.owned.includes('trainer') ? 1 : 0), c.energy) }, (_, i) => (
              <span key={i} className={cx('inline-block h-2 w-2 rounded-full', i < c.energy ? 'bg-accent' : 'bg-line-strong')} />
            ))}
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {GROUPS.map(([g, label]) => (
          <div key={g}>
            <div className="mb-1.5 text-xs font-medium text-faint">{label}</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {ACTIVITIES.filter((a) => a.group === g).map((a) => {
                const why = activityBlock(l, a);
                return (
                  <button
                    key={a.id}
                    disabled={!!why}
                    onClick={() => {
                      const out = act((lg) => applyActivity(lg, a.id));
                      if (out) notify(out.text);
                    }}
                    className="flex items-start gap-2.5 rounded-md border border-line-strong px-3 py-2 text-left transition-colors hover:border-accent hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-45"
                  >
                    <Icon name={a.icon} size={15} className="mt-0.5 shrink-0 text-muted" />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-fg">{a.label}</span>
                      <span className="block text-xs text-muted">{activityDetail(l, a)}</span>
                      <span className="mt-0.5 block text-xs text-faint">{why ?? `${a.energy} energy${a.cash ? ` · ${money(a.cash)}` : ''}`}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Shop() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const c = l.career!;
  return (
    <Card title="Lifestyle" subtitle={`Upkeep ${money(upkeep(l))} a week · savings ${money(c.cash)}`}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {PURCHASES.map((item) => {
          const why = purchaseBlock(l, item.id);
          const s = K.shop[item.id];
          const owned = c.owned.includes(item.id);
          return (
            <div key={item.id} className={cx('flex items-start gap-2.5 rounded-md border px-3 py-2', owned ? 'border-accent bg-accent-soft' : 'border-line')}>
              <Icon name={item.icon} size={15} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-fg">{item.label}</div>
                <div className="text-xs text-muted">{item.detail}</div>
                <div className="mt-0.5 text-xs text-faint">
                  {money(s.cost)} · {money(s.upkeep)}/wk
                </div>
              </div>
              {!owned && (
                <Button size="sm" icon={<ShoppingBag size={12} />} disabled={!!why} title={why ?? undefined} onClick={() => act((lg) => applyPurchase(lg, item.id))}>
                  Buy
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function NextGame() {
  const l = useLeague();
  const nav = useNavigate();
  const p = careerPlayer(l)!;
  const tid = careerTeamId(l);
  const g = careerWeekGame(l);
  const c = l.career!;
  if (tid === null) return <Card title="Game day">{p.status === 'fa' ? 'No team, no game. Find a team first.' : 'No game.'}</Card>;
  if (!g)
    return (
      <Card title="Game day">
        <p className="text-[13px] text-muted">{l.phase === 'regular' ? 'Bye week.' : l.phase === 'playoffs' ? 'Your season is over.' : 'No games in the offseason.'}</p>
      </Card>
    );
  const home = g.home === tid;
  const opp = l.teams[home ? g.away : g.home]!;
  const st = computeStandings(l);
  const film = c.film && c.film.teamId === opp.id ? c.film.level : 0;
  return (
    <Card
      title={`${l.phase === 'playoffs' ? 'Playoffs' : `Week ${l.week}`}: ${home ? 'vs.' : 'at'} ${opp.city} ${opp.name}`}
      subtitle={`${opp.abbrev} ${st[opp.id] ? recordStr(st[opp.id]!) : ''}`}
      action={
        !g.played && (
          <Button variant="primary" size="sm" icon={<Play size={13} />} disabled={l.events.length > 0} onClick={() => nav('/play')}>
            Play
          </Button>
        )
      }
    >
      {g.played ? (
        <p className="text-[13px] text-muted">
          Final: {g.score![home ? 0 : 1]}-{g.score![home ? 1 : 0]}.{' '}
          <button className="text-accent hover:underline" onClick={() => nav(`/game/${g.id}`)}>
            Box score and film
          </button>
        </p>
      ) : (
        <KV
          items={[
            ['Your status', depthStatus(l).text],
            ['Film study', film ? `${film}/2 sessions on ${opp.abbrev}` : 'None yet'],
            ['Your read', readWord(l)],
            ['Moments', c.level === 'all' ? 'Every snap' : c.level === 'more' ? 'Key snaps and more' : 'Key snaps'],
          ]}
        />
      )}
    </Card>
  );
}

function Room() {
  const l = useLeague();
  const nav = useNavigate();
  const p = careerPlayer(l)!;
  return (
    <Card
      title={`Depth chart: ${p.pos}`}
      pad={false}
      action={
        <Button size="sm" variant="ghost" onClick={() => nav('/depth')}>
          Full chart
        </Button>
      }
    >
      <p className="border-b border-line px-4 py-2 text-xs text-muted">{roomNote(l)}</p>
      <DepthTable l={l} pos={p.pos} limit={4} />
    </Card>
  );
}

function Offers() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const p = careerPlayer(l)!;
  const offers = l.faOffers.filter((o) => o.playerId === p.id).sort((a, b) => b.aav - a.aav);
  const st = computeStandings(l);
  return (
    <Card title="Free agent offers" subtitle={l.phase === 'freeAgency' ? `Day ${l.faDay} of ${CONFIG.fa.days}. Offers expire when free agency ends.` : undefined} pad={false}>
      {offers.length === 0 ? (
        <Empty>{l.phase === 'freeAgency' ? 'No offers yet. Teams make offers each day.' : 'No offers. Call your agent.'}</Empty>
      ) : (
        <table className="tbl">
          <tbody>
            {offers.map((o) => {
              const t = l.teams[o.teamId]!;
              return (
                <tr key={o.teamId}>
                  <td>
                    <span className="flex items-center gap-1.5">
                      <TeamSwatch t={t} />
                      {teamName(t)}
                    </span>
                    <span className="text-xs text-faint">{st[t.id] ? recordStr(st[t.id]!) : ''}</span>
                  </td>
                  <td className="w-28">
                    <FitBadge l={l} p={p} teamId={o.teamId} always />
                  </td>
                  <td className="num">
                    {money(o.aav)} × {o.years}
                  </td>
                  <td className="w-20 text-right">
                    <Button size="sm" variant="primary" onClick={() => act((lg) => acceptOffer(lg, o.teamId))}>
                      Sign
                    </Button>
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

function Season() {
  const l = useLeague();
  const nav = useNavigate();
  const p = careerPlayer(l)!;
  const grades = l
    .career!.grades.filter((g) => g.season === l.season)
    .slice(-6)
    .reverse();
  return (
    <Card title={`${l.season} season`} subtitle={statSummary(p, p.stats[l.season])} pad={false}>
      {grades.length === 0 ? (
        <Empty>No games yet.</Empty>
      ) : (
        <table className="tbl">
          <tbody>
            {grades.map((g) => {
              const game = l.games.find((x) => x.id === g.gameId);
              return (
                <tr key={g.gameId} className={game ? 'row-click' : ''} onClick={() => game && nav(`/game/${game.id}`)}>
                  <td className="text-muted">{g.week > 18 ? 'Playoffs' : `Week ${g.week}`}</td>
                  <td>
                    {g.perf !== null ? <span className={cx('font-semibold', gradeTone(letterGrade(g.perf)))}>{letterGrade(g.perf)}</span> : <span className="text-faint">DNP</span>}
                  </td>
                  <td className="text-xs text-muted">{g.read !== null ? `${g.read}% right reads` : 'simmed'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function LifeLog() {
  const l = useLeague();
  const log = l.career!.log.slice(0, 25);
  return (
    <Card title="Life" pad={false}>
      <ul className="max-h-[520px] overflow-y-auto">
        {log.map((e, i) => (
          <li key={i} className="flex items-start gap-2.5 border-b border-line px-4 py-2 text-[13px] last:border-b-0">
            <Icon name={e.icon} size={14} className={cx('mt-0.5 shrink-0', e.tone === 'good' ? 'text-good' : e.tone === 'bad' ? 'text-bad' : 'text-muted')} />
            <span className="min-w-0 text-fg">
              {e.text}
              <span className="ml-1.5 text-xs text-faint">
                {e.season} · {e.phase === 'regular' ? `wk ${e.week}` : e.phase === 'playoffs' ? 'playoffs' : 'offseason'}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Retired() {
  const l = useLeague();
  const setLeague = useStore((s) => s.setLeague);
  const p = careerPlayer(l)!;
  const c = l.career!;
  const seasons = Object.keys(p.stats).length;
  const tot = Object.values(p.stats).reduce((a, s) => ({ py: a.py + s.py, ptd: a.ptd + s.ptd, ry: a.ry + s.ry, rtd: a.rtd + s.rtd, gp: a.gp + s.gp }), {
    py: 0,
    ptd: 0,
    ry: 0,
    rtd: 0,
    gp: 0,
  });
  return (
    <div className="mx-auto max-w-2xl">
      <Card title="Career over">
        <p className="text-[15px] text-fg">
          {p.first} {p.last} retired after {p.experience} season{p.experience === 1 ? '' : 's'}.
        </p>
        <div className="mt-4">
          <KV
            items={[
              ['Seasons with stats', seasons],
              ['Games', tot.gp],
              ...(p.pos === 'QB' ? ([['Passing', `${tot.py} yds, ${tot.ptd} TD`]] as [string, string][]) : []),
              ['Rushing', `${tot.ry} yds, ${tot.rtd} TD`],
              ['Honors', p.awards.length ? p.awards.join(', ') : 'None'],
              ['Savings', money(c.cash)],
              ['Fame', Math.round(c.fame)],
            ]}
          />
        </div>
        <Button className="mt-5" variant="primary" onClick={() => setLeague(null, null)}>
          Main menu
        </Button>
      </Card>
    </div>
  );
}
