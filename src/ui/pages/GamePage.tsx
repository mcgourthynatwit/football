import { useParams } from 'react-router-dom';
import { useLeague } from '../../store/store';
import { TeamSwatch } from '../components/bits';
import { PlayerStats, TeamStats } from '../components/BoxScore';
import { DecisionLog } from '../components/DecisionLog';
import { FilmReview } from '../components/FilmReview';
import { Card, cx } from '../components/ui';
import { Crumbs, useGo, type Crumb } from '../crumbs';
import type { Game } from '../../engine/types';
import { teamName } from '../view';

export function GamePage() {
  const l = useLeague();
  const { id } = useParams();
  const g = l.games.find((x) => x.id === Number(id));
  if (!g || !g.played || !g.box)
    return (
      <Card title="Game not found">
        <p className="text-[13px] text-muted">Box scores from past seasons aren't kept.</p>
      </Card>
    );
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const when = (g.playoffRound ? ['', 'Wild Card', 'Divisional', 'Conference Championship', l.champName][g.playoffRound] : undefined) ?? `Week ${g.week}`;
  const here: Crumb[] = [{ label: `${when} · ${away.abbrev} at ${home.abbrev}`, to: `/game/${g.id}` }];
  return (
    <Crumbs root={GAME_ROOT} here={here}>
      <GameBody g={g} when={when} />
    </Crumbs>
  );
}

// Box scores opened without a trail hang off Schedule.
const GAME_ROOT: Crumb = { label: 'Schedule', to: '/schedule' };

function GameBody({ g, when }: { g: Game; when: string }) {
  const l = useLeague();
  const go = useGo();
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const box = g.box!;
  return (
    <div className="flex flex-col gap-4">
      <div className="text-[13px] text-muted">
        {when} · {g.season}
        {g.weather && g.weather !== 'clear' ? ` · ${g.weather}` : ''}
      </div>
      <Card pad={false}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Team</th>
              {['1', '2', '3', '4'].map((q) => (
                <th key={q} className="num w-14">
                  {q}
                </th>
              ))}
              <th className="num w-16">Final</th>
            </tr>
          </thead>
          <tbody>
            {([1, 0] as const).map((side) => {
              const t = side === 0 ? home : away;
              const won = g.score![side] > g.score![side === 0 ? 1 : 0];
              return (
                <tr key={side}>
                  <td className={cx('text-[15px]', won ? 'font-semibold text-fg' : 'text-muted')}>
                    <button type="button" className="inline-flex items-center gap-2 hover:underline" onClick={() => go(`/team/${t.id}`)}>
                      <TeamSwatch t={t} size={10} />
                      {teamName(t)}
                    </button>
                  </td>
                  {box.quarters[side].map((q, i) => (
                    <td key={i} className="num text-muted">
                      {q}
                    </td>
                  ))}
                  <td className={cx('num text-[15px]', won ? 'font-semibold text-fg' : 'text-muted')}>
                    {g.score![side]}
                    {g.ot ? <span className="ml-1 text-xs text-faint">OT</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      {g.decisions && g.decisions.length > 0 && <DecisionLog decisions={g.decisions} />}
      {g.moments && g.moments.length > 0 && <FilmReview moments={g.moments} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Team stats" pad={false}>
          <TeamStats a={box.teams[1]} h={box.teams[0]} aName={away.abbrev} hName={home.abbrev} />
        </Card>
        <Card title="Scoring summary" pad={false}>
          <ul>
            {box.scoring.map((s, i) => (
              <li key={i} className="border-b border-line px-4 py-1.5 text-[13px] text-muted last:border-b-0">
                {s}
              </li>
            ))}
          </ul>
          {box.injuries.length > 0 && (
            <div className="border-t border-line px-4 py-3">
              <div className="mb-1 text-xs font-medium text-faint">Injuries</div>
              {box.injuries.map((s, i) => (
                <div key={i} className="text-[13px] text-bad">
                  {s}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {([1, 0] as const).map((side) => (
          <Card key={side} title={teamName(side === 0 ? home : away)} pad={false}>
            <PlayerStats box={box} side={side} />
          </Card>
        ))}
      </div>
      <Card title="Drives" pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Team</th>
                <th>Qtr</th>
                <th>Start</th>
                <th className="num">Plays</th>
                <th className="num">Yards</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {box.drives.map((d, i) => (
                <tr key={i}>
                  <td>{(d.team === 0 ? home : away).abbrev}</td>
                  <td className="text-muted">{d.q > 4 ? 'OT' : d.q}</td>
                  <td className="text-muted">{d.start}</td>
                  <td className="num">{d.plays}</td>
                  <td className="num">{d.yards}</td>
                  <td
                    className={
                      d.result === 'Touchdown' ? 'text-good' : d.result === 'Field goal' ? 'text-info' : /Interception|Fumble|Downs/.test(d.result) ? 'text-bad' : 'text-muted'
                    }
                  >
                    {d.result}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {g.log && g.log.length > 0 && (
        <Card title="Play-by-play" pad={false}>
          <ol className="max-h-[60vh] overflow-y-auto">
            {g.log.map((line, i) => (
              <li
                key={i}
                className={cx(
                  'border-b border-line px-4 py-1.5 text-[13px] last:border-b-0',
                  /TOUCHDOWN|INTERCEPTED|FUMBLE|SAFETY/.test(line) ? 'font-medium text-fg' : 'text-muted',
                  line.startsWith('   ') && 'pl-8 text-faint',
                )}
              >
                {line.trim()}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
