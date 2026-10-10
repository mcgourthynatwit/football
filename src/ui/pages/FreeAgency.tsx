import { useState } from 'react';
import { fixDepth } from '../../engine/ai/depth';
import { CONFIG } from '../../engine/config/balance';
import { askingAav, askingYears, offerUtility, reservation, signPlayer, willingToResign } from '../../engine/offseason/market';
import { tagValue } from '../../engine/ratings';
import type { Player, Pos } from '../../engine/types';
import { useLeague, useStore, useDerived } from '../../store/store';
import { Grade } from '../components/bits';
import { CompareCheck, CompareHeader } from '../components/Compare';
import { NeedsBar } from '../components/Needs';
import { applyMinorDeal, minorDealProblem } from '../../engine/club/farm';
import { Badge, Button, Card, Empty, KV, Modal, PageHeader, Segmented, Select, SortTh, TextInput, useSort } from '../components/ui';
import { etaText, money, ovrEst, pname, posOptions, posOrder, potEst } from '../view';
import { rulesOf } from '../../engine/sport';
import { teamPlayers } from '../../engine/roster';
import { capModel, capSpace } from '../../engine/cap';

function priorities(p: Player): string {
  const { money: m, winning, role } = p.prefs;
  if (m >= winning && m >= role) return 'Top dollar';
  if (winning >= role) return 'Wants to win';
  return 'Wants to start';
}

export function FreeAgency() {
  const l = useLeague();
  if (l.phase === 'resign') return <Resign />;
  return <Market />;
}

function Resign() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const open = useStore((s) => s.openPlayer);
  const team = l.teams[l.userTeamId]!;
  const expiring = teamPlayers(l, team.id).filter((p) => p.contract && p.contract.yearsLeft <= 0);
  const tagUsed = teamPlayers(l, team.id).some((x) => x.contract?.tagged && x.contract.signedSeason === l.season);
  const { sorted, sort, onSort } = useSort<Player, 'pos' | 'name' | 'age' | 'ovr' | 'ask' | 'stance'>(
    expiring,
    {
      pos: (p) => posOrder(l)[p.pos],
      name: (p) => `${p.last} ${p.first}`,
      age: (p) => p.age,
      ovr: (p) => ovrEst(l, p).mean,
      ask: (p) => askingAav(l, p),
      stance: (p) => (willingToResign(l, p) ? 1 : 0),
    },
    { key: 'ovr', dir: 'desc' },
    ['pos', 'name', 'age'],
  );
  const th = { sort, onSort };
  return (
    <div>
      <PageHeader
        title="Re-sign period"
        description={`${capModel(l).roomLabel} ${money(capSpace(l, team))}. Unsigned players become free agents when free agency opens. You can franchise-tag one player.`}
      />
      <Card pad={false}>
        {expiring.length === 0 ? (
          <Empty>No expiring contracts.</Empty>
        ) : (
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
                <SortTh k="ovr" {...th} className="w-44">
                  Our grade
                </SortTh>
                <SortTh k="ask" {...th} num className="w-32">
                  Asking
                </SortTh>
                <SortTh k="stance" {...th} className="w-44">
                  Stance
                </SortTh>
                <th className="w-64" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => {
                const ask = askingAav(l, p);
                const yrs = askingYears(p);
                const willing = willingToResign(l, p);
                return (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">{pname(p)}</td>
                    <td className="num">{p.age}</td>
                    <td>
                      <Grade e={ovrEst(l, p)} />
                    </td>
                    <td className="num">
                      {money(ask)} × {yrs}
                    </td>
                    <td>{willing ? <Badge tone="good">Open to returning</Badge> : <Badge tone="warn">Testing the market</Badge>}</td>
                    <td className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!willing}
                          onClick={() => {
                            if (capSpace(l, team) < ask) return notify('Not enough cap space.');
                            act((lg) => signPlayer(lg, lg.players[p.id]!, lg.userTeamId, ask, yrs));
                            notify(`${p.last} re-signed.`);
                          }}
                        >
                          Re-sign
                        </Button>
                        {!tagUsed && (
                          <Button
                            size="sm"
                            onClick={() => {
                              const v = tagValue(l, p.pos);
                              if (capSpace(l, team) < v) return notify('Not enough cap space for the tag.');
                              act((lg) => signPlayer(lg, lg.players[p.id]!, lg.userTeamId, v, 1, { tag: true }));
                              notify(`${p.last} franchise-tagged at ${money(v)}.`);
                            }}
                          >
                            Tag · {money(tagValue(l, p.pos))}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function Market() {
  const l = useLeague();
  const open = useStore((s) => s.openPlayer);
  const team = l.teams[l.userTeamId]!;
  const [pos, setPos] = useState<Pos | 'ALL'>('ALL');
  const [offerFor, setOfferFor] = useState<Player | null>(null);
  const fas = useDerived(
    () =>
      Object.values(l.players)
        .filter((p) => p.status === 'fa' && (pos === 'ALL' || p.pos === pos))
        .map((p) => ({ p, e: ovrEst(l, p) })),
    [pos],
  );
  type Row = (typeof fas)[number];
  const { sorted, sort, onSort } = useSort<Row, 'pos' | 'name' | 'age' | 'ovr' | 'pot' | 'ask' | 'prio' | 'eta' | 'suitors'>(
    fas,
    {
      pos: (r) => posOrder(l)[r.p.pos] * 1000 - r.e.mean,
      name: (r) => `${r.p.last} ${r.p.first}`,
      age: (r) => r.p.age,
      ovr: (r) => r.e.mean,
      pot: (r) => (r.p.age <= 26 ? potEst(l, r.p).mean : -1),
      ask: (r) => askingAav(l, r.p),
      prio: (r) => priorities(r.p),
      eta: (r) => {
        const t = etaText(l, r.p);
        return t === 'Ready' ? 0 : t === '—' ? 9999 : Number(t.slice(0, 4));
      },
      suitors: (r) => l.faOffers.filter((o) => o.playerId === r.p.id).length,
    },
    { key: 'ovr', dir: 'desc' },
    ['pos', 'name', 'age', 'prio', 'eta'],
  );
  const th = { sort, onSort };
  const inFa = l.phase === 'freeAgency';
  const space = capSpace(l, team);
  const committed = l.faOffers.filter((o) => o.teamId === l.userTeamId).reduce((s, o) => s + o.aav, 0);
  const rosterMax = l.phase === 'regular' || l.phase === 'playoffs' ? rulesOf(l).rosterMax : rulesOf(l).offseasonRosterMax;
  const rosterN = teamPlayers(l, team.id).length;
  const farm = rulesOf(l).farm;
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);

  return (
    <div>
      <PageHeader
        title="Free agency"
        description={
          inFa
            ? `Day ${l.faDay} of ${CONFIG.fa.days}. Offers are answered when you advance the day; asking prices soften over time.`
            : 'Unsigned free agents sign immediately if your offer is good enough.'
        }
        actions={<Select value={pos} onChange={setPos} options={posOptions(l)} />}
      />
      <div className="mb-4 flex flex-wrap gap-6 text-[13px] text-muted">
        <span>
          {capModel(l).roomLabel} <span className="font-medium text-fg tabular">{money(space)}</span>
        </span>
        {inFa && (
          <span>
            In open offers <span className="font-medium text-fg tabular">{money(committed)}</span>
          </span>
        )}
        <span>
          Roster{' '}
          <span className="font-medium text-fg tabular">
            {rosterN} / {rosterMax}
          </span>
        </span>
      </div>
      <NeedsBar l={l} active={pos} onPick={(p) => setPos(pos === p ? 'ALL' : p)} />
      <Card pad={false}>
        <div className="overflow-x-auto">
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
                <SortTh k="ovr" {...th} className="w-44">
                  Our grade
                </SortTh>
                <SortTh k="pot" {...th} className="w-32">
                  Potential
                </SortTh>
                <SortTh k="ask" {...th} num className="w-32">
                  Asking
                </SortTh>
                {farm && (
                  <SortTh k="eta" {...th} className="w-24">
                    ETA
                  </SortTh>
                )}
                <SortTh k="prio" {...th} className="w-36">
                  Priority
                </SortTh>
                {inFa && (
                  <SortTh k="suitors" {...th} num className="w-24">
                    Suitors
                  </SortTh>
                )}
                <th className={farm ? 'w-72' : 'w-36'} />
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, 200).map(({ p, e }) => {
                const mine = l.faOffers.find((o) => o.playerId === p.id && o.teamId === l.userTeamId);
                const suitors = l.faOffers.filter((o) => o.playerId === p.id).length;
                return (
                  <tr key={p.id} className="row-click" onClick={() => open(p.id)}>
                    <CompareCheck id={p.id} />
                    <td className="text-muted">{p.pos}</td>
                    <td className="font-medium text-fg">
                      {pname(p)}
                      {p.experience === 0 && <span className="ml-2 text-xs text-faint">Undrafted</span>}
                    </td>
                    <td className="num">{p.age}</td>
                    <td>
                      <Grade e={e} />
                    </td>
                    <td>{p.age <= 26 ? <Grade e={potEst(l, p)} compact /> : <span className="text-faint">—</span>}</td>
                    <td className="num">
                      {money(askingAav(l, p))} × {askingYears(p)}
                    </td>
                    {farm && <td className="tabular text-muted">{p.age <= CONFIG.farm.prospectMaxAge ? etaText(l, p) : ''}</td>}
                    <td className="text-muted">{priorities(p)}</td>
                    {inFa && <td className="num text-muted">{suitors}</td>}
                    <td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                      {farm && !minorDealProblem(l, team.id, p) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mr-1"
                          title="Sign him at the minimum to your farm: no roster spot, no payroll"
                          onClick={() => {
                            const why = act((lg) => applyMinorDeal(lg, lg.userTeamId, lg.players[p.id]!));
                            if (why !== undefined) notify(why ?? `${p.last} signs a minor-league deal and joins your farm.`);
                          }}
                        >
                          Minor-league deal
                        </Button>
                      )}
                      <Button size="sm" variant={mine ? 'secondary' : 'primary'} onClick={() => setOfferFor(p)}>
                        {mine ? `Offered ${money(mine.aav)}` : inFa ? 'Make offer' : 'Sign'}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {offerFor && <OfferModal p={offerFor} onClose={() => setOfferFor(null)} space={space - (inFa ? committed : 0)} rosterFull={rosterN >= rosterMax} />}
    </div>
  );
}

function OfferModal({ p, onClose, space, rosterFull }: { p: Player; onClose: () => void; space: number; rosterFull: boolean }) {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const inFa = l.phase === 'freeAgency';
  const ask = askingAav(l, p);
  const existing = l.faOffers.find((o) => o.playerId === p.id && o.teamId === l.userTeamId);
  const [amount, setAmount] = useState(((existing?.aav ?? ask) / 1000).toFixed(1));
  const [yrs, setYrs] = useState(String(existing?.years ?? askingYears(p)));
  const aav = Math.round(Number(amount) * 1000);
  const years = Number(yrs);
  const valid = Number.isFinite(aav) && aav > 0;
  const util = valid ? offerUtility(l, p, { playerId: p.id, teamId: l.userTeamId, aav, years }) : 0;
  const res = reservation(inFa ? l.faDay : CONFIG.fa.days);
  const interest = util >= res + 0.05 ? ['Strong', 'good'] : util >= res - 0.03 ? ['Possible', 'warn'] : ['Unlikely', 'bad'];

  const submit = () => {
    if (!valid) return;
    if (aav > space) return notify('Not enough cap space for that offer.');
    if (rosterFull && !existing) return notify('Your roster is full.');
    if (inFa) {
      act((lg) => {
        lg.faOffers = lg.faOffers.filter((o) => !(o.playerId === p.id && o.teamId === lg.userTeamId));
        lg.faOffers.push({ playerId: p.id, teamId: lg.userTeamId, aav, years });
      });
      notify(`Offer sent to ${p.last}. He'll decide as the days go by.`);
    } else {
      if (util < res) return notify(`${p.last} declines. He wants more.`);
      act((lg) => {
        signPlayer(lg, lg.players[p.id]!, lg.userTeamId, aav, years);
        fixDepth(lg, lg.teams[lg.userTeamId]!);
      });
      notify(`${p.last} signs.`);
    }
    onClose();
  };

  return (
    <Modal onClose={onClose} title={`${inFa ? 'Offer' : 'Sign'} · ${p.pos} ${pname(p)}`}>
      <div className="flex flex-col gap-4">
        <KV
          items={[
            ['Asking', `${money(ask)} × ${askingYears(p)} yrs`],
            ['Priority', priorities(p)],
            ['Your cap room', money(space)],
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-[13px]">
            <span className="mb-1 block text-muted">Per year ($M)</span>
            <TextInput type="number" step={0.1} min={0.8} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full" autoFocus />
          </label>
          <div className="text-[13px]">
            <span className="mb-1 block text-muted">Years</span>
            <Segmented value={yrs} onChange={setYrs} full options={[1, 2, 3, 4, 5].map((y) => ({ value: String(y), label: String(y) }))} />
          </div>
        </div>
        <div className="flex items-center justify-between rounded-md border border-line bg-elevated px-3 py-2 text-[13px]">
          <span className="text-muted">Interest at this offer</span>
          <Badge tone={interest[1] as 'good' | 'warn' | 'bad'}>{interest[0]}</Badge>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!valid} onClick={submit}>
            {inFa ? (existing ? 'Update offer' : 'Send offer') : 'Sign'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
