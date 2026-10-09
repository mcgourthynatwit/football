import { useStore } from '../../../store/store';
import type { BoxScore, StatLine, TeamBox } from '../types';

// Box score tables shared by the game recap and the live watch page.
export function TeamStats({ a, h, aName, hName }: { a: TeamBox; h: TeamBox; aName: string; hName: string }) {
  const rows: [string, (t: TeamBox) => string | number][] = [
    ['First downs', (t) => t.firstDowns],
    ['Total yards', (t) => t.yards],
    ['Passing', (t) => `${t.passCmp}/${t.passAtt} · ${t.passYds}`],
    ['Rushing', (t) => `${t.rushAtt} · ${t.rushYds}`],
    ['Sacks allowed', (t) => t.sacked],
    ['3rd down', (t) => `${t.thirdConv}/${t.thirdAtt}`],
    ['4th down', (t) => `${t.fourthConv}/${t.fourthAtt}`],
    ['Red zone', (t) => `${t.rzTd}/${t.rzAtt}`],
    ['Turnovers', (t) => t.turnovers],
    ['Penalties', (t) => `${t.penalties}–${t.penYds}`],
    ['Field goals', (t) => `${t.fgm}/${t.fga}`],
    ['Possession', (t) => `${Math.floor(t.top / 60)}:${String(Math.round(t.top % 60)).padStart(2, '0')}`],
  ];
  return (
    <table className="tbl table-fixed">
      <thead>
        <tr>
          <th />
          <th className="num w-28">{aName}</th>
          <th className="num w-28">{hName}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, f]) => (
          <tr key={k}>
            <td className="text-muted">{k}</td>
            <td className="num">{f(a)}</td>
            <td className="num">{f(h)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Line = StatLine & { side: 0 | 1; name: string; pos: string };

export function PlayerStats({ box, side }: { box: BoxScore; side: 0 | 1 }) {
  const open = useStore((s) => s.openPlayer);
  const lines = Object.entries(box.players)
    .map(([id, s]) => ({ id: Number(id), s: s as Line }))
    .filter((x) => x.s.side === side);
  const groups: { title: string; head: string[]; rows: { id: number; name: string; cells: (string | number)[] }[] }[] = [
    {
      title: 'Passing',
      head: ['C/A', 'Yds', 'TD', 'Int', 'Sk'],
      rows: lines
        .filter((x) => x.s.pa > 0)
        .sort((a, b) => b.s.pa - a.s.pa)
        .map(({ id, s }) => ({ id, name: s.name, cells: [`${s.pc}/${s.pa}`, s.py, s.ptd, s.pint, s.sk] })),
    },
    {
      title: 'Rushing',
      head: ['Car', 'Yds', 'Avg', 'TD'],
      rows: lines
        .filter((x) => x.s.ra > 0)
        .sort((a, b) => b.s.ry - a.s.ry)
        .map(({ id, s }) => ({ id, name: s.name, cells: [s.ra, s.ry, (s.ry / s.ra).toFixed(1), s.rtd] })),
    },
    {
      title: 'Receiving',
      head: ['Rec/Tgt', 'Yds', 'TD'],
      rows: lines
        .filter((x) => x.s.tg > 0)
        .sort((a, b) => b.s.recy - a.s.recy)
        .map(({ id, s }) => ({ id, name: s.name, cells: [`${s.rec}/${s.tg}`, s.recy, s.rectd] })),
    },
    {
      title: 'Defense',
      head: ['Tkl', 'Sck', 'Int', 'PD', 'FF'],
      rows: lines
        .filter((x) => x.s.tkl + x.s.sacks + x.s.dint + x.s.pd > 0)
        .sort((a, b) => b.s.tkl + b.s.sacks * 3 + b.s.dint * 4 - (a.s.tkl + a.s.sacks * 3 + a.s.dint * 4))
        .slice(0, 10)
        .map(({ id, s }) => ({ id, name: `${s.name}`, cells: [s.tkl, s.sacks, s.dint, s.pd, s.ff] })),
    },
    {
      title: 'Kicking',
      head: ['FG', 'XP'],
      rows: lines.filter((x) => x.s.fga + x.s.xpa > 0).map(({ id, s }) => ({ id, name: s.name, cells: [`${s.fgm}/${s.fga}`, `${s.xpm}/${s.xpa}`] })),
    },
  ];
  return (
    <div className="overflow-x-auto">
      {groups
        .filter((g) => g.rows.length)
        .map((g) => (
          <table key={g.title} className="tbl table-fixed">
            <thead>
              <tr>
                <th>{g.title}</th>
                {g.head.map((h) => (
                  <th key={h} className="num w-16">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.id} className="row-click" onClick={() => open(r.id)}>
                  <td className="truncate text-fg">{r.name}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className="num">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </div>
  );
}
