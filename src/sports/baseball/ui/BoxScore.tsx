// Baseball box score pieces shared by the game report and the live game: the line score and each side's batting and
// pitching lines. Only facts the game produced (stats), never ratings.
import { TeamSwatch } from '../../../ui/components/bits';
import { cx } from '../../../ui/components/ui';
import { teamName } from '../../../ui/view';
import { useStore } from '../../../store/store';
import type { Team } from '../../../engine/types';
import type { BoxScore } from '../types';
import { era, ip } from '../display';

/** Runs by inning, then R/H/E. Visitors on top, as on a scoreboard. */
export function LineScore({ box, home, away, score, live }: { box: BoxScore; home: Team; away: Team; score: [number, number]; live?: { inning: number; half: 0 | 1 } }) {
  const n = Math.max(9, box.innings[0].length, box.innings[1].length);
  const final = !live;
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th>Team</th>
            {Array.from({ length: n }, (_, i) => (
              <th key={i} className="num w-8">
                {i + 1}
              </th>
            ))}
            <th className="num w-10">R</th>
            <th className="num w-10">H</th>
            <th className="num w-10">E</th>
          </tr>
        </thead>
        <tbody>
          {([1, 0] as const).map((side) => {
            const t = side === 0 ? home : away;
            const won = final && score[side] > score[side === 0 ? 1 : 0];
            const tb = box.teams[side];
            return (
              <tr key={side}>
                <td className={cx('whitespace-nowrap', won ? 'font-semibold text-fg' : 'text-muted')}>
                  <span className="inline-flex items-center gap-2">
                    <TeamSwatch t={t} size={10} />
                    {teamName(t)}
                  </span>
                </td>
                {Array.from({ length: n }, (_, i) => {
                  const runs = box.innings[side][i];
                  const now = live && live.inning === i + 1 && live.half === (side === 1 ? 0 : 1);
                  // The home half of a decided ninth (or later) isn't played: an X, as on a scoreboard.
                  const skipped = final && side === 0 && runs === undefined && i === n - 1 && box.innings[1].length === n;
                  return (
                    <td key={i} className={cx('num', now ? 'text-accent' : 'text-muted')}>
                      {runs ?? (skipped ? 'X' : '')}
                    </td>
                  );
                })}
                <td className={cx('num', won ? 'font-semibold text-fg' : 'text-fg')}>{score[side]}</td>
                <td className="num text-muted">{tb.h}</td>
                <td className="num text-muted">{tb.e}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const avg = (h: number, ab: number) => (ab ? (h / ab).toFixed(3).replace(/^0/, '') : '—');

export function Batting({ box, side, title }: { box: BoxScore; side: 0 | 1; title: string }) {
  const open = useStore((s) => s.openPlayer);
  const rows = box.order[side].map((id) => ({ id, s: box.players[id]! })).filter((x) => x.s.pa > 0);
  const tot = rows.reduce((t, { s }) => ({ ab: t.ab + s.ab, r: t.r + s.r, h: t.h + s.h, rbi: t.rbi + s.rbi, bb: t.bb + s.bb, so: t.so + s.so }), {
    ab: 0,
    r: 0,
    h: 0,
    rbi: 0,
    bb: 0,
    so: 0,
  });
  return (
    <table className="tbl table-fixed">
      <colgroup>
        <col />
        {Array.from({ length: 7 }, (_, i) => (
          <col key={i} className="w-12" />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th>{title}</th>
          {['AB', 'R', 'H', 'RBI', 'BB', 'SO', 'HR'].map((h) => (
            <th key={h} className="num">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, s }) => (
          <tr key={id} className="row-click" onClick={() => open(id)}>
            <td className="truncate text-fg">
              {s.name} <span className="text-faint">{s.pos}</span>
            </td>
            {[s.ab, s.r, s.h, s.rbi, s.bb, s.so, s.hr].map((c, i) => (
              <td key={i} className="num">
                {c}
              </td>
            ))}
          </tr>
        ))}
        <tr>
          <td className="text-muted">Totals</td>
          {[tot.ab, tot.r, tot.h, tot.rbi, tot.bb, tot.so, box.teams[side].hr].map((c, i) => (
            <td key={i} className="num text-muted">
              {c}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

export function Pitching({ box, side, title }: { box: BoxScore; side: 0 | 1; title: string }) {
  const open = useStore((s) => s.openPlayer);
  const d = box.decisions;
  const tag = (id: number) => (id === d.w ? 'W' : id === d.l ? 'L' : id === d.sv ? 'S' : '');
  return (
    <table className="tbl table-fixed">
      <colgroup>
        <col />
        {Array.from({ length: 8 }, (_, i) => (
          <col key={i} className="w-12" />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th>{title}</th>
          {['IP', 'H', 'R', 'ER', 'BB', 'SO', 'HR', 'P'].map((h) => (
            <th key={h} className="num">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {box.pitchers[side].map((id) => {
          const s = box.players[id]!;
          return (
            <tr key={id} className="row-click" onClick={() => open(id)}>
              <td className="truncate text-fg">
                {s.name}
                {tag(id) && <span className="ml-1.5 text-faint">({tag(id)})</span>}
              </td>
              {[ip(s.outs), s.ha, s.ra, s.er, s.bba, s.ka, s.hra, s.pit].map((c, i) => (
                <td key={i} className="num">
                  {c}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export { avg, era };
