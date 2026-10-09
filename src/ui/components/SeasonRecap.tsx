import { Trophy } from 'lucide-react';
import { useState } from 'react';
import { draftClass, finalStandings } from '../../engine/season/recap';
import type { League, SeasonHistory } from '../../engine/types';
import { archetypeEst, ovrEst, pname } from '../view';
import { Grade, TeamChip, TeamSwatch } from './bits';
import { CompareCheck, CompareHeader } from './Compare';
import { Card, cx, Empty, Segmented } from './ui';
import type { PlayerId, TeamId } from '../../engine/ids';

const DIVS = ['North', 'South', 'East', 'West'];
const ROUNDS = ['Wild Card', 'Divisional', 'Conference'];

/** Row handlers are optional: the franchise picker has no player card or team pages to open yet. */
interface Nav {
  onTeam?: (teamId: TeamId) => void;
  onPlayer?: (playerId: PlayerId) => void;
}

export function FinalStandings({ l, season, onTeam, highlight }: { l: League; season: number; highlight?: number } & Nav) {
  const table = finalStandings(l, season);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {[0, 1].map((conf) => (
        <Card key={conf} title={`${conf === 0 ? 'East' : 'West'} Conference`} pad={false}>
          <table className="tbl table-fixed">
            <colgroup>
              <col />
              <col className="w-[76px]" />
              <col className="w-[52px]" />
              <col className="w-[52px]" />
              <col className="w-[132px]" />
            </colgroup>
            {table[conf]!.map((rows, div) => (
              <tbody key={div}>
                <tr>
                  <th className={cx(div > 0 && 'border-t border-line')}>{DIVS[div]}</th>
                  <th className={cx('num', div > 0 && 'border-t border-line')}>W-L-T</th>
                  <th className={cx('num', div > 0 && 'border-t border-line')}>PF</th>
                  <th className={cx('num', div > 0 && 'border-t border-line')}>PA</th>
                  <th className={cx(div > 0 && 'border-t border-line')}>Finish</th>
                </tr>
                {rows.map((r) => (
                  <tr key={r.team.id} className={cx(onTeam && 'row-click', r.team.id === highlight && 'row-selected')} onClick={onTeam ? () => onTeam(r.team.id) : undefined}>
                    <td className="truncate">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3 text-xs text-accent">{r.seed ?? ''}</span>
                        <TeamChip t={r.team} full />
                      </span>
                    </td>
                    <td className="num">
                      {r.w}-{r.l}-{r.t}
                    </td>
                    <td className="num text-muted">{r.pf ?? '—'}</td>
                    <td className="num text-muted">{r.pa ?? '—'}</td>
                    <td className={cx('truncate', r.result === 'Champion' ? 'font-medium text-warn' : r.result === 'Missed playoffs' ? 'text-faint' : 'text-muted')}>{r.result}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </Card>
      ))}
    </div>
  );
}

export function PlayoffResults({ l, h, onTeam }: { l: League; h: SeasonHistory } & Nav) {
  const games = h.playoffs ?? [];
  const champ = l.teams[h.champion]!;
  const runner = l.teams[h.runnerUp]!;
  const final = games.find((g) => g.round === 4);
  const awards: [string, number | undefined][] = [
    ['MVP', h.mvp],
    ['Offensive Player of the Year', h.opoy],
    ['Defensive Player of the Year', h.dpoy],
    ['Offensive Rookie of the Year', h.oroy],
    ['Defensive Rookie of the Year', h.droy],
  ];
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Trophy size={18} className="text-warn" />
          <div className="text-[15px] font-semibold text-fg">
            {champ.city} {champ.name}
          </div>
          <div className="text-[13px] text-muted">
            won the {h.season} {l.champName}
            {final && (
              <>
                {' '}
                over the {runner.city} {runner.name}, {Math.max(...final.score)}-{Math.min(...final.score)}
                {final.ot ? ' (OT)' : ''}
              </>
            )}
          </div>
        </div>
      </Card>
      {games.length === 0 ? (
        <Empty>No playoff results were recorded for this season.</Empty>
      ) : (
        <Card title="Playoffs">
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((r) => (
              <div key={r}>
                <div className="mb-2 text-xs font-medium text-faint">{ROUNDS[r - 1]}</div>
                {games
                  .filter((g) => g.round === r)
                  .map((g, i) => (
                    <div key={i} className="mb-2 rounded-md border border-line px-3 py-2 text-[13px]">
                      {([g.away, g.home] as const).map((t, side) => {
                        const sc = g.score[side === 0 ? 1 : 0];
                        const won = sc > g.score[side === 0 ? 0 : 1];
                        return (
                          <button
                            key={t}
                            disabled={!onTeam}
                            onClick={() => onTeam?.(t)}
                            className={cx('flex w-full justify-between text-left enabled:hover:underline', won ? 'font-semibold text-fg' : 'text-muted')}
                          >
                            <span className="inline-flex items-center gap-2">
                              <TeamSwatch t={l.teams[t]!} />
                              {l.teams[t]!.abbrev}
                            </span>
                            <span className="tabular">{sc}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card title="Awards" pad={false}>
        <table className="tbl">
          <tbody>
            {awards.map(([label, id]) => {
              const p = id !== undefined ? l.players[id] : undefined;
              if (!p) return null;
              const team = l.teams[p.stats[h.season]?.teamId ?? -1];
              return (
                <tr key={label}>
                  <td className="w-64 text-muted">{label}</td>
                  <td className="font-medium text-fg">
                    {p.pos} {pname(p)}
                  </td>
                  <td className="w-40 text-right">{team && <TeamChip t={team} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

type RoundFilter = 'all' | '1' | '2' | '3' | '4' | '5' | '6' | '7';

/** One draft, pick by pick. Grades are the viewer's read (the media's before a franchise is picked). */
/** `compare` off where there's no compare tray (the franchise picker). */
export function DraftResults({ l, season, onTeam, onPlayer, compare = true }: { l: League; season: number; compare?: boolean } & Nav) {
  const [round, setRound] = useState<RoundFilter>('1');
  const picks = draftClass(l, season).filter((p) => round === 'all' || p.draft!.round === Number(round));
  return (
    <Card
      title={`${season} draft`}
      subtitle="Where each pick is now: still with the team that drafted him, moved on, or cut."
      pad={false}
      action={
        <Segmented
          value={round}
          onChange={setRound}
          options={[{ value: 'all' as const, label: 'All' }, ...(['1', '2', '3', '4', '5', '6', '7'] as const).map((r) => ({ value: r, label: `R${r}` }))]}
        />
      }
    >
      {picks.length === 0 ? (
        <Empty>No draft on record for {season}.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                {onPlayer && compare && <CompareHeader />}
                <th className="num w-14">Pick</th>
                <th className="w-40">Team</th>
                <th className="w-14">Pos</th>
                <th>Name</th>
                <th className="w-48">College</th>
                <th className="w-44">Overall</th>
                <th className="w-32">Now</th>
              </tr>
            </thead>
            <tbody>
              {picks.map((p) => {
                const d = p.draft!;
                const now = p.status === 'retired' ? 'Retired' : p.teamId === null ? 'Unsigned' : p.teamId === d.teamId ? 'On roster' : l.teams[p.teamId]!.abbrev;
                return (
                  <tr key={p.id} className={cx(onPlayer && 'row-click')} onClick={onPlayer ? () => onPlayer(p.id) : undefined}>
                    {onPlayer && compare && <CompareCheck id={p.id} />}
                    <td className="num text-muted">{d.pick}</td>
                    <td
                      onClick={
                        onTeam
                          ? (e) => {
                              e.stopPropagation();
                              onTeam(d.teamId);
                            }
                          : undefined
                      }
                      className={cx(onTeam && 'cursor-pointer hover:underline')}
                    >
                      <TeamChip t={l.teams[d.teamId]!} />
                    </td>
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      <span className="ml-2 text-xs font-normal text-faint">{archetypeEst(l, p).name}</span>
                    </td>
                    <td className="truncate text-muted">{p.college}</td>
                    <td>
                      <Grade e={ovrEst(l, p)} />
                    </td>
                    <td className={now === 'On roster' ? 'text-muted' : 'text-fg'}>{now}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
