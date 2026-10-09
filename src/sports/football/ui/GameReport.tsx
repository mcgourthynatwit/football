// Football's game report (sport UI: GameReport): the box score of a played game.
import { TeamSwatch } from '../../../ui/components/bits';
import { Card, cx } from '../../../ui/components/ui';
import { useGo } from '../../../ui/crumbs';
import { teamName } from '../../../ui/view';
import type { Game, League } from '../../../engine/types';
import { PlayerStats, TeamStats } from './BoxScore';
import { DecisionLog } from './DecisionLog';
import { FilmReview } from './FilmReview';
import { fbBox, fbDecision, fbMoment } from '../types';

/** A finished game below its header: scoreboard by quarter, the user's decisions and moments, team and player stats, scoring, drives, play-by-play. */
export function GameReport({ l, g }: { l: League; g: Game }) {
  const go = useGo();
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const box = fbBox(g.box!);
  return (
    <div className="flex flex-col gap-4">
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
      {g.decisions && g.decisions.length > 0 && <DecisionLog decisions={g.decisions.map(fbDecision)} />}
      {g.moments && g.moments.length > 0 && <FilmReview moments={g.moments.map(fbMoment)} />}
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
