// Baseball's game report (sport UI: GameReport): the line score, both sides' batting and pitching, the scoring, the
// user's managing decisions and the play-by-play.
import { Card, cx } from '../../../ui/components/ui';
import { teamName } from '../../../ui/view';
import type { Game, League } from '../../../engine/types';
import { bbBox, bbDecision, type DecisionRecord } from '../types';
import { Batting, LineScore, Pitching } from './BoxScore';

export function GameReport({ l, g }: { l: League; g: Game }) {
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const box = bbBox(g.box!);
  return (
    <div className="flex flex-col gap-4">
      <Card pad={false}>
        <LineScore box={box} home={home} away={away} score={g.score!} />
      </Card>
      {g.decisions && g.decisions.length > 0 && <Decisions decisions={g.decisions.map(bbDecision)} />}
      <div className="grid gap-4 lg:grid-cols-2">
        {([1, 0] as const).map((side) => (
          <Card key={side} title={teamName(side === 0 ? home : away)} pad={false}>
            <Batting box={box} side={side} title="Batting" />
            <Pitching box={box} side={side} title="Pitching" />
          </Card>
        ))}
      </div>
      <Card title="Scoring" pad={false}>
        {box.scoring.length ? (
          <ul>
            {box.scoring.map((s, i) => (
              <li key={i} className="border-b border-line px-4 py-1.5 text-[13px] text-muted last:border-b-0">
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-[13px] text-muted">No runs scored.</p>
        )}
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
      {g.log && g.log.length > 0 && (
        <Card title="Play-by-play" pad={false}>
          <ol className="max-h-[60vh] overflow-y-auto">
            {g.log.map((line, i) => (
              <li
                key={i}
                className={cx('border-b border-line px-4 py-1.5 text-[13px] last:border-b-0', /homers|scores|walk-off/i.test(line) ? 'font-medium text-fg' : 'text-muted')}
              >
                {line}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}

function Decisions({ decisions }: { decisions: DecisionRecord[] }) {
  const followed = decisions.filter((d) => d.followedStaff).length;
  return (
    <Card title="Your managing decisions" subtitle={`${decisions.length} calls · went with the bench coach on ${followed}`} pad={false}>
      <table className="tbl">
        <thead>
          <tr>
            <th className="w-24">When</th>
            <th>Situation</th>
            <th className="w-40">Your call</th>
            <th className="w-40">Bench coach</th>
          </tr>
        </thead>
        <tbody>
          {decisions.map((d, i) => (
            <tr key={i}>
              <td className="text-muted">{d.when}</td>
              <td className="text-muted">{d.situation}</td>
              <td className="text-fg">{d.choice}</td>
              <td className={d.followedStaff ? 'text-faint' : 'text-muted'}>{d.staff}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
