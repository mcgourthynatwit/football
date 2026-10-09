import { ArrowLeftRight, Check, ChevronDown, Info, MessageSquare, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { blockedPlayers } from '../../engine/ai/tradeBlock';
import { CONFIG } from '../../engine/config/balance';
import { currentDraftSeason, pickUsed } from '../../engine/offseason/draft';
import {
  BLOCK_DISCOUNT,
  evaluateTrade,
  executeTrade,
  incomingValue,
  outgoingValue,
  retainedSalary,
  tradeCapImpact,
  tradeWindowOpen,
  whatWouldItTake,
  type Asset,
  type CapImpact,
} from '../../engine/trade/trade';
import type { League, Player, Pos, TradedAsset, TradeRecord } from '../../engine/types';
import { useLeague, useStore, useDerived } from '../../store/store';
import { Grade, PlayerLink, TeamChip } from '../components/bits';
import { CompareCheck, CompareHeader } from '../components/Compare';
import { NeedsBar } from '../components/Needs';
import { Badge, Button, Card, cx, Empty, PageHeader, Segmented, Select, SortTh, Tabs, useSort } from '../components/ui';
import { money, ovrEst, pname, posOptions, posOrder, potEst, teamName } from '../view';
import { MoveHint } from '../components/PositionMove';
import { addNews } from '../../engine/news';
import { blockReason, onBlock, setBlock, teamPlayers } from '../../engine/roster';
import { capHit, capSpace } from '../../engine/cap';
import { rulesOf } from '../../engine/sport';
import { asPlayerId, asTeamId, type PlayerId, type TeamId } from '../../engine/ids';

const key = (a: Asset) => `${a.kind}:${a.id}`;

export function TradeCenter() {
  const l = useLeague();
  const others = l.teams.filter((t) => t.id !== l.userTeamId);
  const [tab, setTab] = useState<'block' | 'build' | 'history'>('block');
  const [aiTeam, setAiTeam] = useState(others[0]!.id);
  const [give, setGive] = useState<Asset[]>([]);
  const [get, setGet] = useState<Asset[]>([]);
  const [pos, setPos] = useState<Pos | 'ALL'>('ALL');
  const open = tradeWindowOpen(l);
  // Deep link from a player's "Trade interest" tab: /trade?team=&give=&retain=
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const team = asTeamId(Number(params.get('team')));
    const pid = asPlayerId(Number(params.get('give')));
    if (!params.has('team') || !l.teams[team] || team === l.userTeamId || l.players[pid]?.teamId !== l.userTeamId) return;
    const retain = Number(params.get('retain'));
    setAiTeam(team);
    setGive([{ kind: 'player', id: pid, ...(retain > 0 ? { retain } : {}) }]);
    setGet([]);
    setTab('build');
    setParams({}, { replace: true });
  }, [params, setParams, l]);
  const startOffer = (teamId: TeamId, playerId: PlayerId) => {
    setAiTeam(teamId);
    setGive([]);
    setGet([{ kind: 'player', id: playerId }]);
    setTab('build');
  };
  return (
    <div>
      <PageHeader
        title="Trades"
        description="Teams value players through their own scouting, protect their cap and roster, and won't take a lopsided deal. Players on a team's block come a little cheaper."
        actions={
          <Badge tone={open ? 'good' : 'bad'}>
            {open ? (l.phase === 'regular' ? `Deadline after week ${rulesOf(l).tradeDeadlineWeek}` : 'Trade window open') : 'Trade window closed'}
          </Badge>
        }
      />
      <NeedsBar
        l={l}
        active={tab === 'block' ? pos : undefined}
        onPick={(p) => {
          setPos(tab === 'block' && pos === p ? 'ALL' : p);
          setTab('block');
        }}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'block', label: 'Trade block', count: blockedPlayers(l).length },
          { value: 'build', label: 'Build a trade' },
          { value: 'history', label: 'History', count: l.trades.length },
        ]}
      />
      <div className="mt-4">
        {tab === 'block' ? (
          <BlockBoard l={l} pos={pos} setPos={setPos} onOffer={startOffer} />
        ) : tab === 'history' ? (
          <TradeHistory l={l} />
        ) : (
          <Builder l={l} aiTeam={aiTeam} setAiTeam={setAiTeam} give={give} setGive={setGive} get={get} setGet={setGet} />
        )}
      </div>
    </div>
  );
}

function BlockBoard({ l, pos, setPos, onOffer }: { l: League; pos: Pos | 'ALL'; setPos: (p: Pos | 'ALL') => void; onOffer: (team: TeamId, pid: PlayerId) => void }) {
  const act = useStore((s) => s.act);
  const openPlayer = useStore((s) => s.openPlayer);
  const [team, setTeam] = useState<TeamId>(asTeamId(-1));
  const league = useDerived(
    () =>
      blockedPlayers(l)
        .filter((p) => (pos === 'ALL' || p.pos === pos) && (team < 0 || p.teamId === team))
        .map((p) => ({ p, e: ovrEst(l, p), pot: potEst(l, p), mine: p.teamId === l.userTeamId })),
    [pos, team],
  );
  type Row = (typeof league)[number];
  const { sorted, sort, onSort } = useSort<Row, 'pos' | 'name' | 'age' | 'team' | 'ovr' | 'pot' | 'cap' | 'value' | 'reason'>(
    league,
    {
      pos: (r) => posOrder(l)[r.p.pos] * 1000 - r.e.mean,
      name: (r) => `${r.p.last} ${r.p.first}`,
      age: (r) => r.p.age,
      team: (r) => l.teams[r.p.teamId!]!.abbrev,
      ovr: (r) => r.e.mean,
      pot: (r) => (r.p.age <= 26 ? r.pot.mean : -1),
      cap: (r) => capHit(r.p.contract),
      // Your own players have no single asking price — each partner values them differently.
      value: (r) => (r.mine ? -Infinity : outgoingValue(l, r.p.teamId!, { kind: 'player', id: r.p.id })),
      reason: (r) => (r.mine ? 'Listed by you' : (blockReason(l, r.p) ?? '')),
    },
    { key: 'ovr', dir: 'desc' },
    ['pos', 'name', 'age', 'team', 'reason'],
  );
  const th = { sort, onSort };
  const candidates = teamPlayers(l, l.userTeamId)
    .filter((p) => !onBlock(l, p))
    .sort((a, b) => posOrder(l)[a.pos] - posOrder(l)[b.pos] || ovrEst(l, b).mean - ovrEst(l, a).mean);
  const windowOpen = tradeWindowOpen(l);
  return (
    <Card
      title="Trade block"
      subtitle="Players teams are shopping, and why. Add your own and teams will call about them."
      pad={false}
      action={
        <>
          <Select value={pos} onChange={setPos} options={posOptions(l)} width="w-40" />
          <Select
            value={team}
            onChange={setTeam}
            width="w-48"
            options={[{ value: asTeamId(-1), label: 'All teams' }, ...l.teams.map((t) => ({ value: t.id, label: t.id === l.userTeamId ? `${teamName(t)} (you)` : teamName(t) }))]}
          />
          {candidates.length > 0 && (
            <Select<number>
              value={null}
              placeholder="List a player"
              width="w-48"
              onChange={(id) => act((lg) => setBlock(lg, lg.players[id]!, ''))}
              options={candidates.map((p) => ({ value: p.id, label: `${p.pos} ${pname(p)}` }))}
            />
          )}
        </>
      }
    >
      {league.length === 0 ? (
        <Empty>No players match.</Empty>
      ) : (
        <div className="max-h-[70vh] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <CompareHeader />
                <SortTh k="pos" {...th} className="w-16">
                  Pos
                </SortTh>
                <SortTh k="name" {...th}>
                  Name
                </SortTh>
                <SortTh k="age" {...th} num className="w-16">
                  Age
                </SortTh>
                <SortTh k="team" {...th} className="w-20">
                  Team
                </SortTh>
                <SortTh k="ovr" {...th} className="w-44">
                  Our grade
                </SortTh>
                <SortTh k="pot" {...th} className="w-32">
                  Potential
                </SortTh>
                <SortTh k="cap" {...th} num className="w-32">
                  Contract
                </SortTh>
                <SortTh k="value" {...th} num className="w-24">
                  Value
                </SortTh>
                <SortTh k="reason" {...th}>
                  Reason
                </SortTh>
                <th className="w-24" />
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ p, e, pot, mine }) => (
                <tr key={p.id} className="row-click" onClick={() => openPlayer(p.id)}>
                  <CompareCheck id={p.id} />
                  <td className="text-muted">{p.pos}</td>
                  <td className="font-medium text-fg">
                    {pname(p)}
                    {mine && (
                      <span className="ml-2">
                        <Badge tone="accent">Yours</Badge>
                      </span>
                    )}
                    <MoveHint l={l} p={p} className="ml-2" />
                  </td>
                  <td className="num">{p.age}</td>
                  <td>
                    <TeamChip t={l.teams[p.teamId!]!} />
                  </td>
                  <td>
                    <Grade e={e} />
                  </td>
                  <td>{p.age <= 26 ? <Grade e={pot} compact /> : <span className="text-faint">—</span>}</td>
                  <td className="num text-muted">
                    {money(capHit(p.contract))} · {p.contract?.yearsLeft ?? 0}y
                  </td>
                  {mine ? <td className="num w-20 text-faint">—</td> : <ValueCell v={outgoingValue(l, p.teamId!, { kind: 'player', id: p.id })} />}
                  <td className="text-muted">{mine ? 'Listed by you' : blockReason(l, p) || '—'}</td>
                  <td className="!py-1 text-right" onClick={(ev) => ev.stopPropagation()}>
                    {mine ? (
                      <Button size="sm" icon={<X size={13} />} onClick={() => act((lg) => setBlock(lg, lg.players[p.id]!, null))}>
                        Remove
                      </Button>
                    ) : (
                      <Button size="sm" disabled={!windowOpen} onClick={() => onOffer(p.teamId!, p.id)}>
                        Make offer
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type Ev = ReturnType<typeof evaluateTrade>;
const fmtValue = (v: number) => Math.round(v).toLocaleString();

function ValueCell({ v }: { v: number }) {
  return <td className={cx('num w-20 font-medium', v < 0 ? 'text-bad' : v < 5 ? 'text-faint' : 'text-fg')}>{fmtValue(v)}</td>;
}

const MODE: Record<string, { label: string; tone: 'good' | 'warn' | 'neutral'; hint: string }> = {
  contend: { label: 'Contending', tone: 'good', hint: 'Wants proven players who help now' },
  rebuild: { label: 'Rebuilding', tone: 'warn', hint: 'Prizes draft picks and young players' },
  balanced: { label: 'Balanced', tone: 'neutral', hint: 'Values current and future talent evenly' },
};

function Builder({
  l,
  aiTeam,
  setAiTeam,
  give,
  setGive,
  get,
  setGet,
}: {
  l: League;
  aiTeam: TeamId;
  setAiTeam: (n: TeamId) => void;
  give: Asset[];
  setGive: (a: Asset[]) => void;
  get: Asset[];
  setGet: (a: Asset[]) => void;
}) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const open = tradeWindowOpen(l);
  const partner = l.teams[aiTeam]!;
  const mode = MODE[partner.mode]!;
  const ev = evaluateTrade(l, aiTeam, l.userTeamId, give, get);
  const toggle = (list: Asset[], set: (a: Asset[]) => void, a: Asset) => {
    setResult(null);
    set(list.some((x) => key(x) === key(a)) ? list.filter((x) => key(x) !== key(a)) : [...list, a]);
  };
  const propose = () => {
    if (!ev.accept) return setResult({ ok: false, text: ev.reason });
    act((lg) => {
      const text = `Trade with the ${lg.teams[aiTeam]!.name}: sent ${describe(lg, give)}; received ${describe(lg, get)}.`; // before the contracts change
      executeTrade(lg, lg.userTeamId, aiTeam, give, get);
      addNews(lg, text, 'transaction', 'trade');
    });
    notify('Trade accepted.');
    setGive([]);
    setGet([]);
    setResult({ ok: true, text: 'Deal done.' });
  };
  const ask = () => {
    if (!get.length) return setResult({ ok: false, text: 'Select what you want from them first.' });
    const res = whatWouldItTake(l, aiTeam, l.userTeamId, get, give);
    if (!res.assets) return setResult({ ok: false, text: res.reason ?? "They can't find a package on your roster that works." });
    setGive(res.assets);
    setResult({ ok: true, text: "Here's what it would take. Your side has been filled in — review it and propose." });
  };
  const setRetain = (id: PlayerId, retain: number) => {
    setResult(null);
    setGive(give.map((a) => (a.kind === 'player' && a.id === id ? { kind: 'player', id, ...(retain > 0 ? { retain } : {}) } : a)));
  };
  return (
    <div className="flex flex-col gap-4">
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <span className="text-[13px] text-muted">Trade partner</span>
          <Select
            value={aiTeam}
            width="w-64"
            onChange={(v) => {
              setAiTeam(v);
              setGet([]);
              setResult(null);
            }}
            options={l.teams.filter((t) => t.id !== l.userTeamId).map((t) => ({ value: t.id, label: teamName(t), hint: MODE[t.mode]!.label }))}
          />
          <span className="flex items-center gap-2 text-xs text-muted" title={mode.hint}>
            <Badge tone={mode.tone}>{mode.label}</Badge>
            {mode.hint}
          </span>
          <span className="text-xs text-muted">
            Cap room <b className="font-medium text-fg tabular">{money(capSpace(l, partner))}</b> · Roster{' '}
            <b className="font-medium text-fg tabular">{teamPlayers(l, aiTeam).length}</b>
          </span>
          <div className="ml-auto flex gap-2">
            <Button icon={<MessageSquare size={14} />} disabled={!open} onClick={ask}>
              What would it take?
            </Button>
            <Button variant="primary" icon={<ArrowLeftRight size={14} />} disabled={!open || (!give.length && !get.length)} onClick={propose}>
              Propose trade
            </Button>
          </div>
        </div>
        <div className="border-t border-line px-4 py-4">
          <TradeMeter ev={ev} empty={!give.length && !get.length} partner={partner.name} />
        </div>
        <RetainPanel l={l} give={give} onChange={setRetain} />
        {(give.length > 0 || get.length > 0) && (
          <div className="grid gap-x-10 gap-y-4 border-t border-line px-4 py-3 md:grid-cols-2">
            <CapLine label="Your cap" impact={tradeCapImpact(l, l.userTeamId, give, get)} />
            <CapLine label={`${partner.abbrev} cap`} impact={tradeCapImpact(l, aiTeam, get, give)} />
          </div>
        )}
        {result && <div className={cx('border-t border-line px-4 py-2.5 text-[13px]', result.ok ? 'text-good' : 'text-bad')}>{result.text}</div>}
        <div className="border-t border-line px-4 py-2">
          <button className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-fg" onClick={() => setShowHelp(!showHelp)} aria-expanded={showHelp}>
            <Info size={13} />
            How trade value works
            <ChevronDown size={13} className={cx('transition-transform', showHelp && 'rotate-180')} />
          </button>
          {showHelp && <ValueHelp />}
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <AssetList
          l={l}
          teamId={l.userTeamId}
          selected={give}
          onToggle={(a) => toggle(give, setGive, a)}
          title="You send"
          valueOf={(a) => incomingValue(l, aiTeam, give.find((x) => key(x) === key(a)) ?? a)}
          valueLabel={`Value to ${partner.abbrev}`}
        />
        <AssetList
          l={l}
          teamId={aiTeam}
          selected={get}
          onToggle={(a) => toggle(get, setGet, a)}
          title={`${partner.name} send`}
          valueOf={(a) => outgoingValue(l, aiTeam, a)}
          valueLabel="Their asking value"
        />
      </div>
    </div>
  );
}

/** Pick how much of this season's salary you keep on each outgoing player, so a partner tight on cap can fit him. */
function RetainPanel({ l, give, onChange }: { l: League; give: Asset[]; onChange: (id: PlayerId, retain: number) => void }) {
  const rows = give.flatMap((a) => {
    if (a.kind !== 'player') return [];
    const p = l.players[a.id];
    const base = p?.contract && p.contract.yearsLeft > 0 ? p.contract.salary - p.contract.baseCut : 0;
    return p && base > 0 ? [{ a, p, base }] : [];
  });
  if (!rows.length) return null;
  const options = [{ value: '0', label: 'None' }, ...CONFIG.trade.retainShares.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))];
  return (
    <div className="border-t border-line px-4 py-3">
      <div className="mb-2 text-[13px]">
        <span className="font-medium text-fg">Retain salary</span>
        <span className="ml-2 text-xs text-muted">
          Pay part of this season's base yourself. It hits your cap now as dead money; they take on less salary and value him more. Later seasons are unchanged.
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {rows.map(({ a, p, base }) => {
          const kept = retainedSalary(l, a);
          return (
            <div key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
              <span className="w-56 truncate">
                <span className="mr-1.5 text-muted">{p.pos}</span>
                <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
                <span className="ml-1.5 text-xs text-faint tabular">{money(base)} base</span>
              </span>
              <Segmented value={String(a.kind === 'player' ? (a.retain ?? 0) : 0)} onChange={(v) => onChange(p.id, Number(v))} options={options} />
              {kept > 0 && (
                <span className="text-xs text-muted tabular">
                  You keep <b className="font-medium text-warn">{money(kept)}</b> · they take {money(base - kept)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const signedMoney = (k: number) => (k === 0 ? money(0) : `${k > 0 ? '+' : '−'}${money(Math.abs(k))}`);

const deltaTone = (k: number) => (k > 0 ? 'text-good' : k < 0 ? 'text-bad' : 'text-faint');

function CapLine({ label, impact }: { label: string; impact: CapImpact }) {
  const delta = impact.after - impact.before;
  const row = (k: string, v: number, hint: string, tone = 'text-fg') => (
    <div className="contents">
      <dt className="text-muted" title={hint}>
        {k}
      </dt>
      <dd className={cx('text-right tabular', tone)}>{signedMoney(v)}</dd>
    </div>
  );
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-medium text-fg">{label}</span>
        {impact.after < 0 && <Badge tone="bad">Over the cap</Badge>}
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-xs">
        <dt className="text-muted">Cap room now</dt>
        <dd className="text-right text-fg tabular">{money(impact.before)}</dd>
        {row('Cap hits sent away', impact.sent, "Outgoing players' full cap hits come off this year's books")}
        {impact.dead > 0 && row('Dead money', -impact.dead, 'Remaining signing bonus on outgoing players, all charged to this year', 'text-warn')}
        {impact.retained > 0 &&
          row('Salary retained', -impact.retained, "This season's salary you keep paying on outgoing players, charged to this year as dead money", 'text-warn')}
        {row('Salary taken on', -impact.taken, 'Incoming players count base salary only; their bonus stays with the old team')}
        <dt className="border-t border-line pt-1 font-medium text-fg">After trade</dt>
        <dd className={cx('border-t border-line pt-1 text-right font-semibold tabular', impact.after < 0 ? 'text-bad' : 'text-fg')}>
          {money(impact.after)} <span className={cx('font-normal', deltaTone(delta))}>({signedMoney(delta)})</span>
        </dd>
        <dt className="text-muted" title="Change in next season's committed salary. Dead money clears at the rollover.">
          Next season
        </dt>
        <dd className={cx('text-right font-medium tabular', deltaTone(impact.nextYear))}>{signedMoney(impact.nextYear)}</dd>
      </dl>
    </div>
  );
}

/** Madden-style meter: what you send vs. what they need, from the partner GM's perspective. */
function TradeMeter({ ev, empty, partner }: { ev: Ev; empty: boolean; partner: string }) {
  if (empty) return <p className="text-[13px] text-muted">Add players or picks to either side to see how the {partner} value the deal.</p>;
  const gap = ev.needed - ev.valueIn;
  const ratio = ev.needed > 0 ? ev.valueIn / ev.needed : ev.valueIn >= 0 ? 9 : 0;
  let tone: 'good' | 'warn' | 'bad';
  let status: string;
  if (ev.blockedBy === 'rule') {
    tone = 'bad';
    status = ev.reason;
  } else if (ev.accept) {
    tone = 'good';
    status =
      ev.needed <= 0
        ? 'They would gladly accept — you get nothing back.'
        : ratio > 1.3
          ? `They'd accept — but you're overpaying by about ${fmtValue(-gap)}. Ask for more or send less.`
          : "They'd accept this deal.";
  } else {
    tone = ratio >= 0.85 ? 'warn' : 'bad';
    const lead = ratio >= 0.9 ? 'Almost there' : ratio >= 0.6 ? 'Getting closer' : 'Not close';
    status = `${lead} — they need about ${fmtValue(gap)} more value.`;
  }
  const scale = Math.max(ev.needed, ev.valueIn, 1) * 1.12;
  const fill = Math.max(0, ev.valueIn) / scale;
  const tick = ev.needed / scale;
  const toneText = { good: 'text-good', warn: 'text-warn', bad: 'text-bad' }[tone];
  const toneBar = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad' }[tone];
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className={cx('text-[13px] font-medium', toneText)}>{status}</span>
        <span className="text-xs text-muted tabular">
          You send <b className="font-semibold text-fg">{fmtValue(ev.valueIn)}</b> · They need <b className="font-semibold text-fg">{fmtValue(ev.needed)}</b> · They give up{' '}
          <b className="font-semibold text-fg">{fmtValue(ev.valueOut)}</b>
        </span>
      </div>
      <div
        className="relative h-2.5 rounded-full bg-elevated"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={Math.round(ev.needed)}
        aria-valuenow={Math.round(ev.valueIn)}
        aria-label="Trade value"
      >
        <div className={cx('absolute inset-y-0 left-0 rounded-full transition-all duration-300', toneBar)} style={{ width: `${Math.min(100, fill * 100)}%` }} />
        {ev.needed > 0 && (
          <div className="absolute -top-1 bottom-[-4px] w-[2px] rounded bg-fg" style={{ left: `${Math.min(100, tick * 100)}%` }} title="What they need to accept" />
        )}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-faint">
        <span>0</span>
        {ev.needed > 0 && <span>Tick = their asking value</span>}
      </div>
    </div>
  );
}

function ValueHelp() {
  const T = CONFIG.trade;
  return (
    <ul className="mt-2 grid gap-x-8 gap-y-1.5 pb-2 text-xs text-muted md:grid-cols-2">
      <li>
        Values are the <b className="text-fg">partner GM's view</b>, through their own scouting — not the truth and not your grades.
      </li>
      <li>Player value climbs steeply with quality, so one star is worth far more than several average starters.</li>
      <li>
        Position matters (QB highest, then edge rushers, receivers and tackles; kickers least). Age, injuries and contract all count — an overpaid player can be worth less than
        nothing.
      </li>
      <li>
        They discount players they don't know well, and players who wouldn't start for them. Players on their trade block are about {Math.round((1 - BLOCK_DISCOUNT) * 100)}%
        cheaper.
      </li>
      <li>Rebuilding teams pay more for picks and youth; contenders pay more for players who help now.</li>
      <li>
        Picks: #1 overall is about {Math.round(T.pickTop + T.pickFloor).toLocaleString()} and value falls quickly by slot. Future picks are discounted about{' '}
        {Math.round((1 - T.futureDiscount) * 100)}% per year.
      </li>
      <li>
        To accept, they want about {Math.round(T.margin * 100)}% more than they give up (+{T.fixedMargin}), plus {T.rosterSpotCost} for each extra roster spot you hand them.
      </li>
      <li>
        You can <b className="text-fg">retain salary</b> on players you send: you pay part of this season's base as dead money, they carry less, and they value the player higher
        for the cap relief.
      </li>
      <li>Hard limits block any deal: salary cap, roster size, keeping two quarterbacks, and the trade deadline.</li>
      <li>
        Trading a player moves his base salary but leaves his remaining signing bonus behind as <b className="text-fg">dead money</b>, all charged to this year's cap. A long,
        bonus-heavy contract can cost cap room now and free it up from next season.
      </li>
    </ul>
  );
}

const PHASE_WHEN: Record<TradeRecord['phase'], string> = {
  regular: 'Regular season',
  playoffs: 'Playoffs',
  seasonEnd: 'Season review',
  fired: 'Offseason',
  resign: 'Re-sign period',
  freeAgency: 'Free agency',
  draft: 'Draft',
  preseason: 'Training camp',
};

function TradeHistory({ l }: { l: League }) {
  const [team, setTeam] = useState<TeamId>(asTeamId(-1));
  const trades = l.trades.filter((t) => team < 0 || t.teams.includes(team)).reverse();
  return (
    <Card
      title="Trade history"
      subtitle="Every completed trade, newest first. Contracts and ages as of the deal."
      pad={false}
      action={
        <Select
          value={team}
          onChange={setTeam}
          width="w-48"
          options={[{ value: asTeamId(-1), label: 'All teams' }, ...l.teams.map((t) => ({ value: t.id, label: t.id === l.userTeamId ? `${teamName(t)} (you)` : teamName(t) }))]}
        />
      }
    >
      {trades.length === 0 ? (
        <Empty>No trades yet.</Empty>
      ) : (
        <ul className="divide-y divide-line">
          {trades.map((t, i) => (
            <li key={trades.length - i} className="grid gap-x-6 gap-y-3 px-4 py-3 md:grid-cols-[9rem_1fr_1fr]">
              <div className="text-xs text-muted">
                <div className="font-medium text-fg tabular">{t.season}</div>
                {t.phase === 'regular' ? `Week ${t.week}` : PHASE_WHEN[t.phase]}
                {t.teams.includes(l.userTeamId) && (
                  <div className="mt-1">
                    <Badge tone="accent">Yours</Badge>
                  </div>
                )}
              </div>
              {([0, 1] as const).map((side) => (
                <div key={side} className="min-w-0">
                  <div className="mb-1 text-[13px]">
                    <TeamChip t={l.teams[t.teams[side]]!} full className="font-medium text-fg" />
                    <span className="ml-1.5 text-xs text-faint">receive</span>
                  </div>
                  {/* Each side receives what the other sent. */}
                  <ul className="flex flex-col gap-0.5 text-[13px]">
                    {t.sent[1 - side]!.length === 0 ? (
                      <li className="text-faint">Nothing</li>
                    ) : (
                      t.sent[1 - side]!.map((a) => <TradedAssetLine key={`${a.kind}:${a.id}`} l={l} a={a} />)
                    )}
                  </ul>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function TradedAssetLine({ l, a }: { l: League; a: TradedAsset }) {
  if (a.kind === 'player') {
    const name = l.players[a.id] ? <PlayerLink id={a.id}>{a.name}</PlayerLink> : <span className="text-fg">{a.name}</span>;
    return (
      <li className="truncate">
        <span className="mr-1.5 inline-block w-8 text-xs text-muted">{a.pos}</span>
        {name}
        <span className="ml-1.5 text-xs text-faint tabular">
          {a.age} · {money(a.capHit)} · {a.yearsLeft}y
        </span>
        {a.retained > 0 && <span className="ml-1.5 text-xs text-warn tabular">{money(a.retained)} retained</span>}
      </li>
    );
  }
  const drafted = a.playerId !== undefined ? l.players[a.playerId] : undefined;
  return (
    <li className="truncate">
      <span className="mr-1.5 inline-block w-8 text-xs text-faint">Pick</span>
      <span className="text-fg">
        {a.season} round {a.round}
      </span>
      {a.overall !== undefined && <span className="ml-1.5 text-faint tabular">#{a.overall}</span>}
      <span className="ml-1.5 text-xs text-faint">({l.teams[a.originalTeam]!.abbrev})</span>
      {drafted && (
        <span className="ml-1.5 text-xs text-muted">
          became {drafted.pos} <PlayerLink id={drafted.id}>{pname(drafted)}</PlayerLink>
        </span>
      )}
    </li>
  );
}

function describe(l: League, assets: Asset[]): string {
  if (!assets.length) return 'nothing';
  return assets
    .map((a) => {
      if (a.kind === 'player') {
        const p = l.players[a.id]!;
        const kept = retainedSalary(l, a);
        return `${p.pos} ${p.first} ${p.last}${kept > 0 ? ` (${money(kept)} of salary retained)` : ''}`;
      }
      const pk = l.picks.find((x) => x.id === a.id)!;
      return `${pk.season} R${pk.round} (${l.teams[pk.originalTeam]!.abbrev})`;
    })
    .join(', ');
}

function AssetList({
  l,
  teamId,
  selected,
  onToggle,
  title,
  valueOf,
  valueLabel,
}: {
  l: League;
  teamId: TeamId;
  selected: Asset[];
  onToggle: (a: Asset) => void;
  title: string;
  valueOf: (a: Asset) => number;
  valueLabel: string;
}) {
  const players = useDerived(() => teamPlayers(l, teamId).map((p) => ({ p, e: ovrEst(l, p) })), [teamId]);
  const pv = new Map(players.map(({ p }) => [p.id, valueOf({ kind: 'player', id: p.id })]));
  type Row = (typeof players)[number];
  const {
    sorted: orderedPlayers,
    sort,
    onSort,
  } = useSort<Row, 'pos' | 'name' | 'ovr' | 'cap' | 'value'>(
    players,
    {
      pos: (r) => posOrder(l)[r.p.pos] * 1000 - r.e.mean,
      name: (r) => `${r.p.last} ${r.p.first}`,
      ovr: (r) => r.e.mean,
      cap: (r) => capHit(r.p.contract),
      value: (r) => pv.get(r.p.id)!,
    },
    { key: 'pos', dir: 'asc' },
    ['pos', 'name'],
  );
  const th = { sort, onSort };
  const kv = new Map(
    l.picks.filter((pk) => pk.owner === teamId && pk.season >= currentDraftSeason(l) && !pickUsed(l, pk)).map((pk) => [pk.id, valueOf({ kind: 'pick', id: pk.id })] as const),
  );
  // Picks have no grade or contract, so they only follow the value column; otherwise chronological.
  const picks = l.picks
    .filter((pk) => kv.has(pk.id))
    .sort((a, b) => (sort.key === 'value' ? (kv.get(a.id)! - kv.get(b.id)!) * (sort.dir === 'asc' ? 1 : -1) : 0) || a.season - b.season || a.round - b.round);
  const isSel = (a: Asset) => selected.some((x) => key(x) === key(a));
  const selPlayers = orderedPlayers.filter(({ p }) => isSel({ kind: 'player', id: p.id }));
  const selPicks = picks.filter((pk) => isSel({ kind: 'pick', id: pk.id }));
  const restPlayers = orderedPlayers.filter(({ p }) => !isSel({ kind: 'player', id: p.id }));
  const restPicks = picks.filter((pk) => !isSel({ kind: 'pick', id: pk.id }));
  const selectedTotal = [...selPlayers.map(({ p }) => pv.get(p.id)!), ...selPicks.map((pk) => kv.get(pk.id)!)].reduce((s, v) => s + v, 0);
  const COLS = 7;
  const Box = ({ on }: { on: boolean }) => (
    <span className={cx('inline-flex h-4 w-4 items-center justify-center rounded border', on ? 'border-accent bg-accent text-on-accent' : 'border-line-strong')}>
      {on && <Check size={11} strokeWidth={3} />}
    </span>
  );
  const Group = ({ label, accent }: { label: string; accent?: boolean }) => (
    <tr>
      <td colSpan={COLS} className={cx('!py-1 text-xs font-medium', accent ? 'bg-accent-soft text-accent' : 'bg-elevated text-faint')}>
        {label}
      </td>
    </tr>
  );
  const playerRow = ({ p, e }: { p: Player; e: ReturnType<typeof ovrEst> }, sel: boolean) => (
    <tr key={`${sel ? 's' : ''}${p.id}`} className={cx('row-click', sel && 'row-selected')} onClick={() => onToggle({ kind: 'player', id: p.id })}>
      <td className="w-8">
        <Box on={sel} />
      </td>
      <td className="w-12 text-muted">{p.pos}</td>
      <td>
        <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
        <span className="ml-1.5 text-xs text-faint">{p.age}</span>
        {onBlock(l, p) && !sel && (
          <span className="ml-2">
            <Badge tone="accent">Block</Badge>
          </span>
        )}
        <MoveHint l={l} p={p} className="ml-2" />
      </td>
      <td className="w-16">
        <Grade e={e} compact />
      </td>
      <td className="num w-28 text-xs text-muted">
        {money(capHit(p.contract))} · {p.contract?.yearsLeft ?? 0}y
      </td>
      <ValueCell v={pv.get(p.id)!} />
      <CompareCheck id={p.id} />
    </tr>
  );
  const pickRow = (pk: (typeof picks)[number], sel: boolean) => (
    <tr key={`${sel ? 's' : ''}pk${pk.id}`} className={cx('row-click', sel && 'row-selected')} onClick={() => onToggle({ kind: 'pick', id: pk.id })}>
      <td className="w-8">
        <Box on={sel} />
      </td>
      <td className="w-12 text-xs text-faint">Pick</td>
      <td className="text-fg" colSpan={3}>
        {pk.season} round {pk.round}
        {pk.overall ? <span className="ml-1.5 text-faint">#{pk.overall}</span> : null}
        {pk.originalTeam !== teamId && <span className="ml-1.5 text-xs text-faint">via {l.teams[pk.originalTeam]!.abbrev}</span>}
      </td>
      <ValueCell v={kv.get(pk.id)!} />
      <td className="w-9" />
    </tr>
  );
  return (
    <Card title={title} subtitle={selected.length ? `${selected.length} selected · ${fmtValue(selectedTotal)} value` : 'Nothing selected'} pad={false}>
      <div className="max-h-[62vh] overflow-y-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-8" />
              <SortTh k="pos" {...th} className="w-12">
                Pos
              </SortTh>
              <SortTh k="name" {...th}>
                Asset
              </SortTh>
              <SortTh k="ovr" {...th} className="w-16">
                Grade
              </SortTh>
              <SortTh k="cap" {...th} num className="w-28">
                Contract
              </SortTh>
              <SortTh k="value" {...th} num className="w-20">
                <span title={valueLabel}>Value</span>
              </SortTh>
              <CompareHeader />
            </tr>
          </thead>
          <tbody>
            {selected.length > 0 && (
              <>
                <Group label="In this deal" accent />
                {selPlayers.map((r) => playerRow(r, true))}
                {selPicks.map((pk) => pickRow(pk, true))}
              </>
            )}
            <Group label="Players" />
            {restPlayers.map((r) => playerRow(r, false))}
            <Group label="Draft picks" />
            {restPicks.map((pk) => pickRow(pk, false))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
