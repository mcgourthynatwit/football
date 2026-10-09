import { Download, LogOut, Save } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { perceivedStrength } from '../../engine/ai/depth';
import { CONFIG } from '../../engine/config/balance';
import { MEDIA } from '../../engine/perception';
import { powerRankings } from '../../engine/season/power';
import { computeStandings, divisionOrder, recordStr } from '../../engine/season/standings';
import type { Game, Player, StatLine } from '../../engine/types';
import { useLeague, useStore, useDerived } from '../../store/store';
import { PlayerLink, Pos, TeamChip, TeamSwatch } from '../components/bits';
import { DraftResults, FinalStandings, PlayoffResults } from '../components/SeasonRecap';
import { Badge, Button, Card, cx, Empty, KV, PageHeader, Segmented, Select, SortTh, Switch, useSort } from '../components/ui';
import { useGo } from '../crumbs';
import { getThemePref, setThemePref, type ThemePref } from '../theme';
import { money, pname, POS_ORDER, teamName } from '../view';
import { teamPlayers } from '../../engine/roster';
import { applyCapBonus, capHit, capSpace, payroll } from '../../engine/cap';
import { jobOffers } from '../../engine/modes/coach';
import { coachOf, stayOnJob, takeJob } from '../../engine/modes/mode';
import { indexed } from '../../engine/sport';
import type { TeamId } from '../../engine/ids';

const weekLabel = (w: number) => (w <= 18 ? `Week ${w}` : (['Wild Card', 'Divisional', 'Conference', 'Final'][w - 19] ?? `Week ${w}`));

/** Current media power rank by team id, computed once per page rather than per row. */
export function usePowerRanks(): Map<number, number> {
  const l = useLeague();
  return useDerived(() => new Map(powerRankings(l).map((r) => [r.teamId, r.rank])), []);
}

export function Schedule() {
  const l = useLeague();
  const ranks = usePowerRanks();
  const [week, setWeek] = useState(Math.max(1, Math.min(l.week || 1, 22)));
  const me = l.career ? (l.players[l.career.playerId]?.teamId ?? -1) : l.userTeamId; // a career player's team (§13)
  const mine = l.games.filter((g) => g.home === me || g.away === me).sort((a, b) => a.week - b.week);
  const weekGames = l.games.filter((g) => g.week === week);
  const weeks = [...new Set(l.games.map((g) => g.week))].sort((a, b) => a - b);
  return (
    <div>
      <PageHeader title="Schedule" description={`${l.season} season`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Your games" pad={false}>
          {mine.length === 0 ? (
            <Empty>No schedule yet.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {mine.map((g) => (
                  <GameRow key={g.id} g={g} perspective={me} ranks={ranks} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card
          title="Scoreboard"
          pad={false}
          action={weeks.length > 0 && <Select value={week} onChange={setWeek} width="w-36" options={weeks.map((w) => ({ value: w, label: weekLabel(w) }))} />}
        >
          {weekGames.length === 0 ? (
            <Empty>No games this week.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {weekGames.map((g) => (
                  <GameRow key={g.id} g={g} ranks={ranks} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function PowerRank({ rank }: { rank: number | undefined }) {
  return rank === undefined ? null : <span className="num w-7 text-right text-xs text-faint">#{rank}</span>;
}

export function GameRow({ g, perspective, ranks }: { g: Game; perspective?: number; ranks?: Map<number, number> }) {
  const l = useLeague();
  const go = useGo();
  const h = l.teams[g.home]!;
  const a = l.teams[g.away]!;
  let res: 'W' | 'L' | 'T' | null = null;
  let scoreTxt = '';
  if (g.played) {
    if (perspective !== undefined) {
      const my = g.home === perspective ? g.score![0] : g.score![1];
      const th = g.home === perspective ? g.score![1] : g.score![0];
      res = my > th ? 'W' : my < th ? 'L' : 'T';
      scoreTxt = `${my}–${th}`;
    } else scoreTxt = `${g.score![1]}–${g.score![0]}`;
  }
  return (
    <tr className={g.played ? 'row-click' : ''} onClick={() => g.played && go(`/game/${g.id}`)}>
      <td className="w-24 text-faint">{g.week <= 18 ? `Wk ${g.week}` : ['WC', 'DIV', 'CONF', 'FINAL'][g.week - 19]}</td>
      <td>
        {perspective !== undefined ? (
          <span className="inline-flex items-center gap-2">
            <span className="w-4 text-muted">{g.home === perspective ? 'vs' : 'at'}</span>
            <PowerRank rank={ranks?.get(g.home === perspective ? g.away : g.home)} />
            <TeamChip t={g.home === perspective ? a : h} full />
          </span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <PowerRank rank={ranks?.get(g.away)} />
            <TeamChip t={a} /> <span className="text-faint">at</span> <PowerRank rank={ranks?.get(g.home)} />
            <TeamChip t={h} />
          </span>
        )}
      </td>
      <td className="num w-28">
        {g.played ? (
          <span className="inline-flex items-center gap-2">
            {res && <Badge tone={res === 'W' ? 'good' : res === 'L' ? 'bad' : 'neutral'}>{res}</Badge>}
            <span className="font-medium">{scoreTxt}</span>
            {g.ot && <span className="text-xs text-faint">OT</span>}
          </span>
        ) : (
          <span className="text-faint">—</span>
        )}
      </td>
    </tr>
  );
}

export function Standings() {
  const l = useLeague();
  const go = useGo();
  const st = computeStandings(l);
  const seedOf = (id: TeamId) => {
    for (const s of l.playoffSeeds ?? []) {
      const i = s.indexOf(id);
      if (i >= 0) return i + 1;
    }
    return null;
  };
  const playoffGames = l.games.filter((g) => g.playoffRound);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Standings" description="Tiebreakers: win %, head-to-head, division record, conference record, point differential." />
      {playoffGames.length > 0 && (
        <Card title="Playoff bracket">
          <div className="grid gap-4 md:grid-cols-4">
            {[1, 2, 3, 4].map((r) => (
              <div key={r}>
                <div className="mb-2 text-xs font-medium text-faint">{['Wild Card', 'Divisional', 'Conference', l.champName][r - 1]}</div>
                {r === 1 &&
                  (l.playoffSeeds ?? []).map((s, c) => (
                    <div key={c} className="mb-2 flex items-center justify-between rounded-md border border-dashed border-line-strong px-3 py-2 text-[13px] text-muted">
                      <span>
                        <span className="mr-2 text-xs text-faint">1</span>
                        {l.teams[s[0]!]!.abbrev}
                      </span>
                      <span className="text-xs">Bye</span>
                    </div>
                  ))}
                {playoffGames
                  .filter((g) => g.playoffRound === r)
                  .map((g) => (
                    <button
                      key={g.id}
                      disabled={!g.played}
                      onClick={() => go(`/game/${g.id}`)}
                      className="mb-2 block w-full rounded-md border border-line px-3 py-2 text-left text-[13px] enabled:hover:bg-hover"
                    >
                      {[g.away, g.home].map((t, i) => {
                        const sc = g.played ? g.score![i === 0 ? 1 : 0] : null;
                        const won = g.played && sc! > g.score![i === 0 ? 0 : 1];
                        return (
                          <div key={t} className={cx('flex justify-between', won ? 'font-semibold text-fg' : 'text-muted')}>
                            <span className="inline-flex items-center gap-2">
                              <span className="w-3 text-xs text-faint">{seedOf(t)}</span>
                              <TeamSwatch t={l.teams[t]!} />
                              {l.teams[t]!.abbrev}
                            </span>
                            <span className="tabular">{sc ?? ''}</span>
                          </div>
                        );
                      })}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </Card>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {[0, 1].map((conf) => (
          <Card key={conf} title={`${conf === 0 ? 'East' : 'West'} Conference`} pad={false}>
            <table className="tbl table-fixed">
              <colgroup>
                <col />
                <col className="w-[76px]" />
                <col className="w-[52px]" />
                <col className="w-[52px]" />
                <col className="w-[56px]" />
                <col className="w-[52px]" />
              </colgroup>
              {[0, 1, 2, 3].map((div) => (
                <tbody key={div}>
                  <tr>
                    <th className={cx(div > 0 && 'border-t border-line')}>{['North', 'South', 'East', 'West'][div]}</th>
                    <th className={cx('num', div > 0 && 'border-t border-line')}>W-L-T</th>
                    <th className={cx('num', div > 0 && 'border-t border-line')}>PF</th>
                    <th className={cx('num', div > 0 && 'border-t border-line')}>PA</th>
                    <th className={cx('num', div > 0 && 'border-t border-line')}>Div</th>
                    <th className={cx('num', div > 0 && 'border-t border-line')}>Strk</th>
                  </tr>
                  {divisionOrder(l, conf, div, st).map((id) => {
                    const s = st[id]!;
                    const seed = seedOf(id);
                    return (
                      <tr key={id} className={cx('row-click', id === l.userTeamId && 'row-selected')} onClick={() => go(`/team/${id}`)}>
                        <td className="truncate">
                          <span className="inline-flex items-center gap-2">
                            <span className="w-3 text-xs text-accent">{seed ?? ''}</span>
                            <TeamChip t={l.teams[id]!} full />
                          </span>
                        </td>
                        <td className="num">{recordStr(s)}</td>
                        <td className="num text-muted">{s.pf}</td>
                        <td className="num text-muted">{s.pa}</td>
                        <td className="num text-muted">
                          {s.divW}-{s.divL}
                        </td>
                        <td className="num text-muted">{s.streak || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </Card>
        ))}
      </div>
    </div>
  );
}

const CATS: [string, keyof StatLine][] = [
  ['Passing yards', 'py'],
  ['Passing TDs', 'ptd'],
  ['Rushing yards', 'ry'],
  ['Rushing TDs', 'rtd'],
  ['Receiving yards', 'recy'],
  ['Receptions', 'rec'],
  ['Receiving TDs', 'rectd'],
  ['Sacks', 'sacks'],
  ['Interceptions', 'dint'],
  ['Tackles', 'tkl'],
];

export function Leaders() {
  const l = useLeague();
  const seasons = useDerived(() => [...new Set(Object.values(l.players).flatMap((p) => Object.keys(p.stats).map(Number)))].sort((a, b) => b - a), []);
  const [season, setSeason] = useState(seasons[0] ?? l.season);
  const players = useDerived(() => Object.values(l.players).filter((p) => p.stats[season]), [season]);
  return (
    <div>
      <PageHeader
        title="League leaders"
        actions={seasons.length > 0 && <Select value={season} onChange={setSeason} width="w-28" options={seasons.map((s) => ({ value: s, label: String(s) }))} />}
      />
      {players.length === 0 ? (
        <Card>
          <Empty>No games played yet.</Empty>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {CATS.map(([label, key]) => {
            const top = players
              .filter((p) => (p.stats[season]![key] as number) > 0)
              .sort((a, b) => (b.stats[season]![key] as number) - (a.stats[season]![key] as number))
              .slice(0, 8);
            if (!top.length) return null;
            return (
              <Card key={key} title={label} pad={false}>
                <table className="tbl">
                  <tbody>
                    {top.map((p, i) => (
                      <tr key={p.id} className={p.stats[season]!.teamId === l.userTeamId ? 'row-selected' : ''}>
                        <td className="w-8 text-faint tabular">{i + 1}</td>
                        <td>
                          <Pos>{p.pos}</Pos>
                          <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                        </td>
                        <td className="w-14 text-muted">{l.teams[p.stats[season]!.teamId]?.abbrev}</td>
                        <td className="num w-16 font-medium">{p.stats[season]![key] as number}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function History() {
  const l = useLeague();
  const c = coachOf(l);
  const team = l.teams[l.userTeamId]; // none in a player career (§13)
  return (
    <div>
      <PageHeader title="History" />
      <div className={cx('grid gap-4', team && 'lg:grid-cols-2')}>
        {team && (
          <div className="flex flex-col gap-4">
            <Card title={`Coach ${c.name}`}>
              <KV
                items={[
                  ['Record', `${c.careerW}-${c.careerL}${c.careerT ? `-${c.careerT}` : ''}`],
                  ['Seasons', c.seasons],
                  ['Playoff appearances', c.playoffApps],
                  ['Championships', c.titles],
                  ['Teams coached', c.teamsCoached.map((id) => l.teams[id]!.name).join(', ')],
                ]}
              />
            </Card>
            <Card title={`${teamName(team)} by season`} pad={false}>
              {team.history.length === 0 ? (
                <Empty>No completed seasons.</Empty>
              ) : (
                <table className="tbl">
                  <tbody>
                    {[...team.history].reverse().map((h) => (
                      <tr key={h.season}>
                        <td className="w-16">{h.season}</td>
                        <td className="tabular">
                          {h.w}-{h.l}
                          {h.t ? `-${h.t}` : ''}
                        </td>
                        <td className={h.result === 'Champion' ? 'font-medium text-warn' : 'text-muted'}>{h.result}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        )}
        <Card title="League champions" pad={false}>
          {l.history.length === 0 ? (
            <Empty>History is yet to be written.</Empty>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Season</th>
                  <th>Champion</th>
                  <th>MVP</th>
                  {team && <th>You</th>}
                </tr>
              </thead>
              <tbody>
                {[...l.history].reverse().map((h) => (
                  <tr key={h.season}>
                    <td>{h.season}</td>
                    <td>
                      <TeamChip t={l.teams[h.champion]!} full />
                    </td>
                    <td>{h.mvp !== undefined && l.players[h.mvp] ? <PlayerLink id={h.mvp}>{pname(l.players[h.mvp]!)}</PlayerLink> : '—'}</td>
                    {team && <td className="text-muted">{h.userRecord ? `${h.userRecord} · ${h.userResult}` : 'Before your arrival'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <SeasonRecap />
    </div>
  );
}

type RecapTab = 'standings' | 'playoffs' | 'draft';

/** Any finished season: final table, bracket and awards, and the draft that followed it. */
function SeasonRecap() {
  const l = useLeague();
  const go = useGo();
  const open = useStore((s) => s.openPlayer);
  const [season, setSeason] = useState<number | null>(null);
  const [tab, setTab] = useState<RecapTab>('standings');
  const h = l.history.find((x) => x.season === season) ?? l.history.at(-1);
  if (!h) return null;
  const draftSeason = h.season + 1;
  const hasDraft = l.season > draftSeason || (l.season === draftSeason && l.phase !== 'resign' && l.phase !== 'freeAgency' && l.phase !== 'draft');
  return (
    <div className="mt-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-fg">Season recap</h2>
        <div className="flex items-center gap-2">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'standings' as const, label: 'Standings' },
              { value: 'playoffs' as const, label: 'Playoffs & awards' },
              ...(hasDraft ? [{ value: 'draft' as const, label: `${draftSeason} draft` }] : []),
            ]}
          />
          <Select value={h.season} onChange={setSeason} width="w-28" options={[...l.history].reverse().map((x) => ({ value: x.season, label: String(x.season) }))} />
        </div>
      </div>
      {tab === 'standings' && <FinalStandings l={l} season={h.season} highlight={l.userTeamId} onTeam={(id) => go(`/team/${id}`)} />}
      {tab === 'playoffs' && <PlayoffResults l={l} h={h} onTeam={(id) => go(`/team/${id}`)} />}
      {tab === 'draft' && hasDraft && <DraftResults l={l} season={draftSeason} onTeam={(id) => go(`/team/${id}`)} onPlayer={open} />}
    </div>
  );
}

export function CapPage() {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const team = l.teams[l.userTeamId]!;
  const years = [0, 1, 2, 3];
  const yearHit = (p: Player, y: number) => {
    const c = p.contract;
    if (!c || y >= c.yearsLeft) return 0;
    return y === 0 ? capHit(c) : c.salary + c.proration;
  };
  const {
    sorted: roster,
    sort,
    onSort,
  } = useSort<Player, 'name' | 'pos' | 'age' | 'y0' | 'y1' | 'y2' | 'y3' | 'dead'>(
    teamPlayers(l, team.id),
    {
      name: (p) => `${p.last} ${p.first}`,
      pos: (p) => POS_ORDER[p.pos],
      age: (p) => p.age,
      y0: (p) => yearHit(p, 0),
      y1: (p) => yearHit(p, 1),
      y2: (p) => yearHit(p, 2),
      y3: (p) => yearHit(p, 3),
      dead: (p) => (p.contract ? p.contract.proration * p.contract.yearsLeft : 0),
    },
    { key: 'y0', dir: 'desc' },
    ['name', 'pos', 'age'],
  );
  const th = { sort, onSort };
  return (
    <div>
      <PageHeader title="Salary cap" />
      <div className={cx('mb-4 grid gap-4', team.capBonus ? 'sm:grid-cols-5' : 'sm:grid-cols-4')}>
        {(
          [
            ['Salary cap', money(l.cap)],
            ['Payroll', money(payroll(l, team.id))],
            ['Dead money', money(team.deadCap)],
            ...(team.capBonus ? ([['Cap bonus', money(team.capBonus)]] as const) : []),
            ['Cap space', money(capSpace(l, team))],
          ] as const
        ).map(([k, v]) => (
          <Card key={k}>
            <div className="text-xs text-faint">{k}</div>
            <div className="mt-1 text-xl font-semibold text-fg tabular">{v}</div>
          </Card>
        ))}
      </div>
      <Card title="Contracts by league year" pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortTh k="name" {...th}>
                  Player
                </SortTh>
                <SortTh k="pos" {...th} className="w-16">
                  Pos
                </SortTh>
                <SortTh k="age" {...th} num className="w-16">
                  Age
                </SortTh>
                {years.map((y) => (
                  <SortTh key={y} k={`y${y}` as 'y0'} {...th} num className="w-28">
                    {l.season + y}
                  </SortTh>
                ))}
                <SortTh k="dead" {...th} num className="w-32">
                  Dead if cut
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {roster.map((p) => {
                const c = p.contract;
                return (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      {c?.rookie && <span className="ml-2 text-xs text-faint">Rookie</span>}
                      {c?.tagged && <span className="ml-2 text-xs text-warn">Tag</span>}
                    </td>
                    <td className="text-muted">{p.pos}</td>
                    <td className="num">{p.age}</td>
                    {years.map((y) => (
                      <td key={y} className={cx('num', !(c && y < c.yearsLeft) && 'text-faint')}>
                        {c && y < c.yearsLeft ? money(yearHit(p, y)) : '—'}
                      </td>
                    ))}
                    <td className="num text-muted">{c ? money(c.proration * c.yearsLeft) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const l = useLeague();
  const setLeague = useStore((s) => s.setLeague);
  const saveNow = useStore((s) => s.saveNow);
  const notify = useStore((s) => s.notify);
  const act = useStore((s) => s.act);
  const [theme, setTheme] = useState<ThemePref>(getThemePref());
  const exportSave = () => {
    const blob = new Blob([JSON.stringify(l)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `front-office-${coachOf(l).name.replace(/\W+/g, '_')}-${l.season}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-4">
        <Card title="Save">
          <p className="mb-3 text-[13px] text-muted">Your career autosaves to this browser after every action. Export a file to back it up or move it to another machine.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon={<Save size={14} />}
              onClick={async () => {
                await saveNow();
                notify('Saved.');
              }}
            >
              Save now
            </Button>
            <Button icon={<Download size={14} />} onClick={exportSave}>
              Export save file
            </Button>
            <Button
              variant="ghost"
              icon={<LogOut size={14} />}
              onClick={async () => {
                await saveNow();
                setLeague(null, null);
              }}
            >
              Main menu
            </Button>
          </div>
        </Card>
        <Card title="Preferences">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-fg">Theme</span>
              <Segmented
                value={theme}
                onChange={(v) => {
                  setTheme(v);
                  setThemePref(v);
                }}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </div>
            <Switch
              checked={l.settings.coachMoments}
              onChange={(v) => act((lg) => (lg.settings.coachMoments = v), { inGame: true })}
              label="Coach moments"
              description="Pause for 4th downs, two-point tries and halftime when coaching a game."
            />
            <Switch
              checked={l.settings.playCalls}
              onChange={(v) => act((lg) => (lg.settings.playCalls = v), { inGame: true })}
              label="Call plays on key downs"
              description="3rd and 4th downs, red zone and the two-minute drill, when coaching a game."
            />
          </div>
        </Card>
        <Card title="Cheats">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] text-fg">Add cap space</div>
              <div className="text-xs text-muted">
                Adds {money(indexed(l, CONFIG.cheats.capBoost))} to the {teamName(l.teams[l.userTeamId]!)}' cap for this league year. Current space:{' '}
                {money(capSpace(l, l.teams[l.userTeamId]!))}.
              </div>
            </div>
            <Button
              onClick={() => {
                act((lg) => applyCapBonus(lg.teams[lg.userTeamId]!, indexed(l, CONFIG.cheats.capBoost)));
                notify(`Added ${money(indexed(l, CONFIG.cheats.capBoost))} in cap space.`);
              }}
            >
              Add {money(indexed(l, CONFIG.cheats.capBoost))}
            </Button>
          </div>
        </Card>
        <Card title="About this league">
          <p className="text-[13px] text-muted">
            {l.name} · seed <code className="rounded bg-elevated px-1">{l.seed}</code>. Everything here is fictional and procedurally generated. Player ratings you see are your
            organization's estimates, never the truth.
          </p>
        </Card>
      </div>
    </div>
  );
}

export function FiredPage() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const setLeague = useStore((s) => s.setLeague);
  const nav = useNavigate();
  const c = coachOf(l);
  if (l.phase !== 'fired')
    return (
      <Card title="You're employed">
        <Button onClick={() => nav('/')}>Back to work</Button>
      </Card>
    );
  const offers = jobOffers(l);
  const ranks = [...l.teams].sort((a, b) => perceivedStrength(l, b, MEDIA) - perceivedStrength(l, a, MEDIA)).map((t) => t.id);
  const owner = l.mode === 'owner' ? l.owner : undefined;
  return (
    <div className="mx-auto max-w-3xl">
      {owner ? (
        <PageHeader
          title="Forced sale"
          description={`The ${l.teams[l.userTeamId]!.name} are insolvent: ${money(owner.cash)} in the hole with the credit line maxed out. Your creditors are forcing a sale. A few struggling clubs are for sale cheap, or you can put your own money in.`}
        />
      ) : (
        <PageHeader
          title="You've been fired"
          description={`The ${l.teams[l.userTeamId]!.name} have relieved you of your duties. Career: ${c.careerW}-${c.careerL} over ${c.seasons} seasons, ${c.titles} title(s). A few teams with openings have called.`}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {offers.map((id) => {
          const t = l.teams[id]!;
          const h = t.history.at(-1);
          return (
            <Card key={id}>
              <TeamChip t={t} className="text-xs text-muted" />
              <div className="mt-1 text-[15px] font-semibold text-fg">{teamName(t)}</div>
              <div className="mb-4 mt-1 text-xs text-muted">
                Last season {h ? `${h.w}-${h.l}` : '—'} · roster rank #{ranks.indexOf(id) + 1}
              </div>
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  act((lg) => takeJob(lg, id));
                  nav('/');
                }}
              >
                {owner ? 'Buy the club' : 'Take the job'}
              </Button>
            </Card>
          );
        })}
      </div>
      <div className="mt-6 flex justify-center gap-2">
        <Button
          onClick={() => {
            act((lg) => stayOnJob(lg));
            nav('/');
          }}
        >
          {owner
            ? `Bail out the ${l.teams[l.userTeamId]!.name} (${money(indexed(l, CONFIG.ownerMode.bailout))} of your own)`
            : `Go back to the ${l.teams[l.userTeamId]!.name}`}
        </Button>
        <Button variant="ghost" onClick={() => setLeague(null, null)}>
          {owner ? 'Walk away' : 'Retire from coaching'}
        </Button>
      </div>
    </div>
  );
}
