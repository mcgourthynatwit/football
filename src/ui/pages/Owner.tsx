// Owner mode (§14): the business pages. Finances (books, debt, value), Game day (prices and
// suppliers) and Stadium & deals (projects, facilities, marketing, sponsors, the city).
import { Minus, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CONFIG } from '../../engine/config/balance';
import { FACILITY_IDS } from '../../engine/club/facilities';
import { MARKET_TIER_LABEL, marketTier } from '../../engine/club/market';
import {
  acceptSponsor,
  borrow,
  BUDGET_KEYS,
  budgetCost,
  COST_LABELS,
  creditLimit,
  FACILITIES,
  facilityBlocked,
  facilityUpgradeCost,
  facilityUpkeep,
  forecastGate,
  franchiseValue,
  maintenanceCost,
  mediaIncome,
  ownerOf,
  PROJECTS,
  projectBlocked,
  projectCost,
  refParking,
  refTicket,
  relocateBlocked,
  relocateChance,
  relocationSubsidy,
  repay,
  scaleBackFacility,
  REV_LABELS,
  setBudget,
  setParkingPrice,
  setPriceLevel,
  setSupplier,
  setTicketPrice,
  sponsorIncome,
  sponsorKindLabel,
  startProject,
  suiteIncome,
  sumLines,
  threatenRelocation,
  upgradeFacility,
  type OwnerResult,
} from '../../engine/owner/owner';
import { nextUserGame } from '../../engine/season/flow';
import type { BudgetKey, CostLine, FacilityId, League, OwnerState, PriceLevel, ProjectId, RevLine } from '../../engine/types';
import { useLeague, useStore } from '../../store/store';
import { TeamChip } from '../components/bits';
import { Badge, Button, Card, cx, Empty, IconButton, KV, PageHeader, Segmented, TextInput } from '../components/ui';
import { Icon } from '../icons';
import { money } from '../view';
import { capIndex, indexed } from '../../engine/sport';
import { coachOf } from '../../engine/modes/mode';

const O = CONFIG.ownerMode;

/** Run an owner action; show its error, if any. */
function useOwnerAct() {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  return (fn: (l: League) => OwnerResult, ok?: string) => {
    const err = act(fn);
    if (err) notify(err);
    else if (err === null && ok) notify(ok);
  };
}

function useOwner(): { l: League; o: OwnerState } {
  const l = useLeague();
  const o = ownerOf(l);
  if (!o) throw new Error('Not in owner mode');
  return { l, o };
}

function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'good' | 'bad'; sub?: ReactNode }) {
  return (
    <Card>
      <div className="text-xs text-faint">{label}</div>
      <div className={cx('mt-1 text-xl font-semibold tabular', tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-fg')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </Card>
  );
}

function ForcedBanner({ o }: { o: OwnerState }) {
  if (!o.forced) return null;
  return <div className="mb-4 rounded-lg border border-line bg-bad-soft px-4 py-3 text-[13px] text-bad">The club is insolvent. The league is forcing a sale.</div>;
}

// ---------- Finances ----------

const REV_ORDER: RevLine[] = ['media', 'tickets', 'suites', 'concessions', 'parking', 'merch', 'sponsors', 'sharing', 'league', 'other'];
const COST_ORDER: CostLine[] = ['players', 'tax', 'staff', 'gameday', 'goods', 'levy', 'budgets', 'facilities', 'stadium', 'interest', 'capex', 'other'];

export function OwnerFinances() {
  const { l, o } = useOwner();
  const run = useOwnerAct();
  const last = o.history.at(-1);
  const ytd = sumLines(o.rev) - sumLines(o.cost);
  const value = franchiseValue(l, o);
  const room = creditLimit(l, o) - o.debt;
  const step = indexed(l, O.borrowStep);
  const lines = <T extends string>(order: T[], cur: Partial<Record<T, number>>, prev: Partial<Record<T, number>> | undefined) => order.filter((k) => cur[k] || prev?.[k]);
  const revRows = lines(REV_ORDER, o.rev, last?.rev);
  const costRows = lines(COST_ORDER, o.cost, last?.cost);
  return (
    <div>
      <PageHeader
        title="Finances"
        description={`${l.teams[o.teamId]!.city} ${l.teams[o.teamId]!.name} · League year ${l.season}. Money in and out, the loan, and what the club is worth.`}
      />
      <ForcedBanner o={o} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat
          label="Cash"
          value={money(o.cash)}
          tone={o.cash < 0 ? 'bad' : undefined}
          sub={o.cash < 0 ? `Overdraft at ${Math.round(O.overdraftRate * 100)}% a year` : 'Operating account'}
        />
        <Stat label="Debt" value={money(o.debt)} sub={`${Math.round(O.debtRate * 100)}% a year · ${money(Math.max(0, room))} more available`} />
        <Stat label={`Profit, ${l.season} so far`} value={money(ytd)} tone={ytd >= 0 ? 'good' : 'bad'} sub={last ? `${last.season}: ${money(last.profit)}` : undefined} />
        <Stat
          label="Franchise value"
          value={money(value)}
          sub={last ? `${last.season} close: ${money(last.value)}` : `${MARKET_TIER_LABEL[marketTier(o.market)]} ×${o.market.toFixed(2)}`}
        />
        <Card>
          <div className="text-xs text-faint">The bank</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" disabled={room <= 0} onClick={() => run((lg) => borrow(lg, step))}>
              Borrow {money(step)}
            </Button>
            <Button size="sm" disabled={o.debt <= 0 || o.cash <= 0} onClick={() => run((lg) => repay(lg, step))}>
              {o.debt > 0 ? `Repay ${money(Math.min(step, o.debt))}` : 'Repay'}
            </Button>
          </div>
          <div className="mt-1.5 text-xs text-faint">Credit line: {Math.round(O.creditLtv * 100)}% of franchise value.</div>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card title="Profit and loss" subtitle={`${l.season} to date${last ? `, next to the ${last.season} full season` : ''}`} pad={false}>
          <table className="tbl table-fixed">
            <colgroup>
              <col />
              <col className="w-32" />
              {last && <col className="w-32" />}
            </colgroup>
            <thead>
              <tr>
                <th>Revenue</th>
                <th className="num">{l.season}</th>
                {last && <th className="num">{last.season}</th>}
              </tr>
            </thead>
            <tbody>
              {revRows.map((k) => (
                <tr key={k}>
                  <td className="text-fg">{REV_LABELS[k]}</td>
                  <td className="num">{money(o.rev[k] ?? 0)}</td>
                  {last && <td className="num text-muted">{money(last.rev[k] ?? 0)}</td>}
                </tr>
              ))}
              <tr>
                <td className="font-medium text-fg">Total revenue</td>
                <td className="num font-medium">{money(sumLines(o.rev))}</td>
                {last && <td className="num font-medium text-muted">{money(sumLines(last.rev))}</td>}
              </tr>
            </tbody>
          </table>
          <table className="tbl table-fixed">
            <colgroup>
              <col />
              <col className="w-32" />
              {last && <col className="w-32" />}
            </colgroup>
            <thead>
              <tr>
                <th>Costs</th>
                <th className="num" />
                {last && <th className="num" />}
              </tr>
            </thead>
            <tbody>
              {costRows.map((k) => (
                <tr key={k}>
                  <td className="text-fg">{COST_LABELS[k]}</td>
                  <td className="num">{money(o.cost[k] ?? 0)}</td>
                  {last && <td className="num text-muted">{money(last.cost[k] ?? 0)}</td>}
                </tr>
              ))}
              <tr>
                <td className="font-medium text-fg">Total costs</td>
                <td className="num font-medium">{money(sumLines(o.cost))}</td>
                {last && <td className="num font-medium text-muted">{money(sumLines(last.cost))}</td>}
              </tr>
              <tr>
                <td className="font-semibold text-fg">Profit</td>
                <td className={cx('num font-semibold', ytd >= 0 ? 'text-good' : 'text-bad')}>{money(ytd)}</td>
                {last && <td className={cx('num font-semibold', last.profit >= 0 ? 'text-good' : 'text-bad')}>{money(last.profit)}</td>}
              </tr>
            </tbody>
          </table>
        </Card>
        <div className="flex flex-col gap-4">
          <Card title="A season at a glance" subtitle="Annual run rates at today's settings">
            <KV
              items={[
                ['League media share', money(mediaIncome(l))],
                ['Luxury suites', money(suiteIncome(l, o))],
                ['Sponsorships', money(sponsorIncome(l, o))],
                ['Marketing', money(budgetCost(l, o))],
                ['Facility upkeep', money(facilityUpkeep(l, o))],
                ['Stadium upkeep', money(maintenanceCost(l, o))],
                ['Salary floor', `${money(Math.round(l.cap * O.salaryFloor))} to players (any shortfall is paid out at season's end)`],
              ]}
            />
          </Card>
          <OwnerLog o={o} />
        </div>
      </div>
      <Card title="History" className="mt-4" pad={false}>
        {o.history.length === 0 ? (
          <Empty>Your first books close at the end of the season.</Empty>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Season</th>
                <th className="num">Revenue</th>
                <th className="num">Costs</th>
                <th className="num">Profit</th>
                <th className="num">Avg. attendance</th>
                <th className="num">Fans</th>
                <th className="num">Value</th>
              </tr>
            </thead>
            <tbody>
              {[...o.history].reverse().map((h) => (
                <tr key={h.season}>
                  <td className="text-fg">{h.season}</td>
                  <td className="num">{money(sumLines(h.rev))}</td>
                  <td className="num">{money(sumLines(h.cost))}</td>
                  <td className={cx('num', h.profit >= 0 ? 'text-good' : 'text-bad')}>{money(h.profit)}</td>
                  <td className="num">{h.attendance.toLocaleString()}</td>
                  <td className="num">{h.fans}</td>
                  <td className="num">{money(h.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function OwnerLog({ o }: { o: OwnerState }) {
  return (
    <Card title="Owner's log" pad={false}>
      {o.log.length === 0 ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <ul className="max-h-80 overflow-y-auto">
          {o.log.slice(0, 60).map((n, i) => (
            <li key={i} className="flex items-start gap-3 border-b border-line px-4 py-2 text-[13px] last:border-b-0">
              <Icon name={n.icon} className="mt-0.5 shrink-0 text-faint" />
              <span className="w-16 shrink-0 text-xs text-faint tabular">
                {n.season}
                {n.week ? ` · W${n.week}` : ''}
              </span>
              <span className={cx(n.tone === 'good' ? 'text-good' : n.tone === 'bad' ? 'text-bad' : 'text-fg')}>{n.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- Game day ----------

const LEVELS: { value: PriceLevel; label: string }[] = [
  { value: 'value', label: 'Value' },
  { value: 'standard', label: 'Standard' },
  { value: 'premium', label: 'Premium' },
  { value: 'gouge', label: 'Gouge' },
];

function levelNote(level: PriceLevel, what: 'concessions' | 'merch') {
  const P = O.priceLevels[level];
  const fans = P.fans > 0 ? 'fans appreciate it' : P.fans < 0 ? (level === 'gouge' ? 'fans resent it, every week' : 'fans notice') : 'no fan effect';
  return `Prices ×${P.mult}. ${what === 'merch' ? 'Fewer shirts sell as prices rise' : 'Fans buy less as prices rise'}; ${fans}.`;
}

function PriceStepper({ value, onChange, step, prefix = '$' }: { value: number; onChange: (v: number) => void; step: number; prefix?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-1">
      <IconButton label="Lower" onClick={() => onChange(value - step)}>
        <Minus size={14} />
      </IconButton>
      <div className="relative">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-faint">{prefix}</span>
        <TextInput
          className="w-24 pl-5 text-right tabular"
          inputMode="numeric"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => {
            if (draft) onChange(Number(draft));
            setDraft(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </div>
      <IconButton label="Raise" onClick={() => onChange(value + step)}>
        <Plus size={14} />
      </IconButton>
    </div>
  );
}

export function OwnerGameDay() {
  const { l, o } = useOwner();
  const run = useOwnerAct();
  const next = nextUserGame(l);
  const home = next && next.home === o.teamId && !next.neutral ? next : undefined;
  const opp = home ? home.away : undefined;
  const ref = refTicket(l, o.market);
  const f = forecastGate(l, o, { opp, playoff: !!home?.playoffRound });
  const curve = [0.75, 0.9, 1, 1.1, 1.2, 1.35, 1.5].map((m) => ({ price: Math.round(ref * m), f: forecastGate(l, o, { opp, ticket: Math.round(ref * m) }) }));
  const bestNet = Math.max(...curve.map((c) => c.f.net));
  const priceFans = ((ref - o.prices.ticket) / ref / 0.1) * O.gate.priceFansK;
  const S = O.suppliers;
  return (
    <div>
      <PageHeader title="Game day" description="Prices and suppliers. Every home game is a trade-off between today's gate and tomorrow's fans." />
      <ForcedBanner o={o} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Tickets"
          subtitle={
            home ? (
              <>
                Next home game: week {home.week} vs {l.teams[home.away]!.city} {l.teams[home.away]!.name}
              </>
            ) : (
              'No home game coming up this season'
            )
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-faint">Average ticket</div>
              <PriceStepper value={o.prices.ticket} step={5} onChange={(v) => run((lg) => setTicketPrice(lg, v))} />
            </div>
            <div className="text-right text-xs text-muted">
              <div>
                Fair price in this market: <span className="text-fg tabular">${ref}</span>
              </div>
              <div className={cx(priceFans < -0.2 ? 'text-bad' : priceFans > 0.2 ? 'text-good' : 'text-muted')}>
                Fans {priceFans >= 0 ? '+' : ''}
                {Math.max(-O.gate.priceFansCap, Math.min(O.gate.priceFansCap, priceFans)).toFixed(1)} a home game from price
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-[13px]">
            <KV
              items={[
                ['Want a seat', f.demand.toLocaleString()],
                ['Attendance', `${f.attendance.toLocaleString()} / ${o.stadium.capacity.toLocaleString()}`],
              ]}
            />
            <KV
              items={[
                ['Tickets', money(f.tickets)],
                ['Concessions', money(f.concessions)],
              ]}
            />
            <KV
              items={[
                ['Parking', money(f.parking)],
                ['Net gate', <span className={f.net >= 0 ? 'text-good' : 'text-bad'}>{money(f.net)}</span>],
              ]}
            />
          </div>
          <table className="tbl mt-4 table-fixed">
            <thead>
              <tr>
                <th>Price</th>
                <th className="num">Attendance</th>
                <th className="num">Net gate</th>
                <th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {curve.map((c) => (
                <tr key={c.price} className="row-click" onClick={() => run((lg) => setTicketPrice(lg, c.price))}>
                  <td className={cx('tabular', c.price === o.prices.ticket ? 'font-semibold text-fg' : 'text-muted')}>${c.price}</td>
                  <td className="num">{Math.round((c.f.attendance / o.stadium.capacity) * 100)}%</td>
                  <td className={cx('num', c.f.net === bestNet && 'font-semibold text-good')}>{money(c.f.net)}</td>
                  <td className="text-right text-xs text-faint">Set</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-faint">
            Net gate is today's money only. Prices above the fair price cost fans every home game, and fewer fans means less demand and merch later.
          </p>
        </Card>
        <div className="flex flex-col gap-4">
          <Card title="Concessions, parking and merch">
            <div className="flex flex-col gap-4 text-[13px]">
              <div>
                <div className="mb-1 text-muted">Concession prices</div>
                <Segmented<PriceLevel> full value={o.prices.concessions} options={LEVELS} onChange={(v) => run((lg) => setPriceLevel(lg, 'concessions', v))} />
                <div className="mt-1 text-xs text-faint">{levelNote(o.prices.concessions, 'concessions')}</div>
              </div>
              <div>
                <div className="mb-1 text-muted">Merch prices</div>
                <Segmented<PriceLevel> full value={o.prices.merch} options={LEVELS} onChange={(v) => run((lg) => setPriceLevel(lg, 'merch', v))} />
                <div className="mt-1 text-xs text-faint">{levelNote(o.prices.merch, 'merch')}</div>
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-muted">Parking</div>
                  <div className="text-xs text-faint">Reference ${refParking(l, o.market)}</div>
                </div>
                <PriceStepper value={o.prices.parking} step={5} onChange={(v) => run((lg) => setParkingPrice(lg, v))} />
              </div>
            </div>
          </Card>
          <Card title="Suppliers and crews">
            <div className="flex flex-col gap-4 text-[13px]">
              <div>
                <div className="mb-1 text-muted">Concessions supplier</div>
                <Segmented
                  full
                  value={o.suppliers.food}
                  options={(['local', 'contract', 'budget'] as const).map((v) => ({ value: v, label: S.food[v].label }))}
                  onChange={(v) => run((lg) => setSupplier(lg, 'food', v))}
                />
                <div className="mt-1 text-xs text-faint">
                  Cost of goods {Math.round(S.food[o.suppliers.food].cogs * 100)}% of sales.{' '}
                  {o.suppliers.food === 'local' ? 'Fans love it.' : o.suppliers.food === 'budget' ? 'Fans notice, and the food is a gamble.' : 'Nobody complains.'}
                </div>
              </div>
              <div>
                <div className="mb-1 text-muted">Merch manufacturing</div>
                <Segmented
                  full
                  value={o.suppliers.merch}
                  options={(['domestic', 'overseas', 'discount'] as const).map((v) => ({ value: v, label: S.merch[v].label }))}
                  onChange={(v) => run((lg) => setSupplier(lg, 'merch', v))}
                />
                <div className="mt-1 text-xs text-faint">
                  Cost of goods {Math.round(S.merch[o.suppliers.merch].cogs * 100)}% of sales.{' '}
                  {o.suppliers.merch === 'discount' ? 'Cheap gear that fans notice, every week.' : o.suppliers.merch === 'domestic' ? 'Fans like the quality.' : ''}
                </div>
              </div>
              <div>
                <div className="mb-1 text-muted">Stadium crews</div>
                <Segmented
                  full
                  value={o.suppliers.staffing}
                  options={(['full', 'standard', 'lean'] as const).map((v) => ({ value: v, label: S.staffing[v].label }))}
                  onChange={(v) => run((lg) => setSupplier(lg, 'staffing', v))}
                />
                <div className="mt-1 text-xs text-faint">
                  Game-day crew cost ×{S.staffing[o.suppliers.staffing].cost}.{' '}
                  {o.suppliers.staffing === 'lean' ? 'Long lines, more incidents, a restless union.' : o.suppliers.staffing === 'full' ? 'Short lines, fewer incidents.' : ''}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
      <Card title={`Home games, ${l.season}`} className="mt-4" pad={false}>
        {o.gates.length === 0 ? (
          <Empty>No home games played yet this season.</Empty>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-16">Week</th>
                <th>Opponent</th>
                <th className="num">Price</th>
                <th className="num">Wanted in</th>
                <th className="num">Attendance</th>
                <th className="num">Revenue</th>
                <th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {[...o.gates].reverse().map((g) => (
                <tr key={g.gameId}>
                  <td className="tabular text-muted">{g.week}</td>
                  <td>
                    <TeamChip t={l.teams[g.opp]!} full />
                  </td>
                  <td className="num">${g.ticket}</td>
                  <td className="num">{g.demand.toLocaleString()}</td>
                  <td className={cx('num', g.attendance >= g.capacity ? 'text-good' : g.attendance < g.capacity * 0.85 ? 'text-bad' : '')}>{g.attendance.toLocaleString()}</td>
                  <td className="num">{money(g.revenue)}</td>
                  <td className="num text-muted">{money(g.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// ---------- Stadium & deals ----------

const BUDGET_INFO: Record<BudgetKey, { label: string; effect: (lvl: number) => string }> = {
  marketing: {
    label: 'Marketing',
    effect: (v) => `Demand ${fmtSigned(O.budgets.marketing.demand[v]! * 100)}% · fans ${fmtSigned(O.budgets.marketing.fans[v]!, 2)} a week`,
  },
};

const FC = CONFIG.facilities;
const SD = CONFIG.staff.dev;

/** What a facility does at a level, in plain terms (level 2 is the league average). */
const FACILITY_EFFECT: Record<FacilityId, (lvl: number) => string> = {
  training: (v) => {
    const e = FC.training.dev[v]!;
    if (!e) return 'League-average development';
    const pct = Math.round(((FC.training.growth[v]! + SD.growthK * e) * 100) / CONFIG.dev.growthRate);
    return `Young players close in on their ceiling ${Math.abs(pct)}% ${pct > 0 ? 'faster' : 'slower'} · veterans ${fmtSigned(SD.vetK * e, 1)} overall a year`;
  },
  medical: (v) => {
    const h = FC.medical.heal[v]!;
    if (!h) return 'League-average recovery';
    return h > 0 ? `${Math.round(h * 100)}% a week an injured player is back a week early` : `${Math.round(-h * 100)}% a week an injured player is out a week longer`;
  },
  players: (v) => {
    const m = FC.players.morale[v]!;
    if (!m) return 'League-average morale and free-agent pull';
    return `Player morale ${fmtSigned(m, 1)} · free agents ${m > 0 ? 'lean your way' : 'look elsewhere'}`;
  },
  scouting: (v) => {
    const pts = FC.scouting.points[v]!;
    return pts ? `${fmtSigned(pts)} scouting points a week` : 'League-average scouting';
  },
};

function LevelBar({ level, pending }: { level: number; pending: boolean }) {
  return (
    <div className="flex items-center gap-1" aria-label={`Level ${level} of ${FC.maxLevel}`}>
      {Array.from({ length: FC.maxLevel }, (_, i) => (
        <span key={i} className={cx('h-1.5 w-6 rounded-full', i < level ? 'bg-accent' : pending && i === level ? 'bg-accent/40' : 'bg-line-strong')} />
      ))}
    </div>
  );
}

function FacilitiesCard() {
  const { l, o } = useOwner();
  const run = useOwnerAct();
  const infl = capIndex(l);
  return (
    <Card
      title="Facilities"
      subtitle={`${money(facilityUpkeep(l, o))} a season in upkeep. Level ${FC.neutral} is what a typical club has. Upgrades are paid up front and open with the preseason.`}
      className="mt-4"
    >
      <div className="grid gap-4 md:grid-cols-2">
        {FACILITY_IDS.map((id) => {
          const lvl = o.facilities[id];
          const building = o.projects.find((p) => p.id === id);
          const why = facilityBlocked(l, o, id);
          const maxed = lvl >= FC.maxLevel;
          return (
            <div key={id} className="rounded-md border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium text-fg">{FACILITIES[id].label}</div>
                {building ? (
                  <Badge tone="accent">
                    Level {lvl + 1} opens {building.ready}
                  </Badge>
                ) : (
                  <span className="text-xs text-muted tabular">Level {lvl}</span>
                )}
              </div>
              <div className="mt-2">
                <LevelBar level={lvl} pending={!!building} />
              </div>
              <p className="mt-2 text-xs text-muted">{FACILITIES[id].blurb}</p>
              <div className="mt-2 flex flex-col gap-0.5 text-xs">
                <span className={cx(lvl > FC.neutral ? 'text-good' : lvl < FC.neutral ? 'text-bad' : 'text-fg')}>Now: {FACILITY_EFFECT[id](lvl)}</span>
                {!maxed && (
                  <span className="text-faint">
                    Level {lvl + 1}: {FACILITY_EFFECT[id](lvl + 1)}
                  </span>
                )}
                <span className="text-faint">
                  Upkeep {money(Math.round(FC[id].upkeep[lvl]! * infl))} a season
                  {!maxed && `, ${money(Math.round(FC[id].upkeep[lvl + 1]! * infl))} at level ${lvl + 1}`}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {!maxed && (
                  <Button size="sm" variant="primary" disabled={!!why || !!o.forced} title={why ?? undefined} onClick={() => run((lg) => upgradeFacility(lg, id))}>
                    {building ? 'Under construction' : `Upgrade · ${money(facilityUpgradeCost(l, o, id))}`}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={lvl <= 0 || !!building || !!o.forced}
                  title="Close a level now to save its upkeep. Nothing comes back for what was built."
                  onClick={() => run((lg) => scaleBackFacility(lg, id))}
                >
                  Scale back
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function fmtSigned(x: number, digits = 0) {
  return `${x > 0 ? '+' : ''}${x.toFixed(digits)}`;
}

export function OwnerStadium() {
  const { l, o } = useOwner();
  const run = useOwnerAct();
  const infl = capIndex(l);
  return (
    <div>
      <PageHeader title="Stadium & deals" description="Build, invest and sign. Work started before training camp opens this season; anything later opens next season." />
      <ForcedBanner o={o} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Card title="The stadium">
          <KV
            items={[
              ['Seats', o.stadium.capacity.toLocaleString()],
              ['Luxury suites', o.stadium.suites],
              ['Condition', <span className={o.stadium.condition < 50 ? 'text-bad' : o.stadium.condition < 70 ? 'text-warn' : 'text-fg'}>{o.stadium.condition} / 100</span>],
              ['Amenities', `${o.stadium.amenities} / ${O.stadium.maxAmenities}`],
              ['Upkeep', `${money(maintenanceCost(l, o))} a season`],
            ]}
          />
          <p className="mt-3 text-xs text-faint">Condition drops {O.stadium.decay} points a season. Demand rises with condition and amenities.</p>
        </Card>
        <Card title="Projects" pad={false}>
          <table className="tbl">
            <tbody>
              {(Object.keys(PROJECTS) as ProjectId[]).map((id) => {
                const building = o.projects.find((p) => p.id === id);
                const why = projectBlocked(l, o, id);
                return (
                  <tr key={id}>
                    <td>
                      <div className="font-medium text-fg">{PROJECTS[id].label}</div>
                      <div className="text-xs text-muted">{PROJECTS[id].blurb}</div>
                    </td>
                    <td className="num w-24">{money(projectCost(l, id))}</td>
                    <td className="w-40 text-right">
                      {building ? (
                        <Badge tone="accent">Opens {building.ready}</Badge>
                      ) : (
                        <Button size="sm" disabled={!!why} title={why ?? undefined} onClick={() => run((lg) => startProject(lg, id))}>
                          {why && why.startsWith('Not enough') ? 'Need cash' : why ? '—' : 'Build'}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>
      <FacilitiesCard />
      <Card title="Marketing" subtitle={`${money(budgetCost(l, o))} a season. Standard is what every club spends.`} className="mt-4" pad={false}>
        <table className="tbl">
          <tbody>
            {BUDGET_KEYS.map((key) => (
              <tr key={key}>
                <td className="w-56 font-medium text-fg">{BUDGET_INFO[key].label}</td>
                <td className="w-80">
                  <Segmented<string>
                    full
                    value={String(o.budgets[key])}
                    options={['0', '1', '2', '3'].map((v) => ({ value: v, label: ['Cut', 'Standard', 'Strong', 'Elite'][Number(v)]! }))}
                    onChange={(v) => run((lg) => setBudget(lg, key, Number(v)))}
                  />
                </td>
                <td className="num w-24">{money(Math.round(O.budgets[key].cost[o.budgets[key]]! * infl))}</td>
                <td className="text-xs text-muted">{BUDGET_INFO[key].effect(o.budgets[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Sponsors" subtitle={`${money(sponsorIncome(l, o))} a season including local deals`} pad={false}>
          {o.sponsors.length === 0 ? (
            <Empty>No major partners.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {o.sponsors.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="font-medium text-fg">{s.name}</div>
                      <div className="text-xs text-muted">{sponsorKindLabel(s.kind)}</div>
                    </td>
                    <td className="num">{money(s.annual)} / yr</td>
                    <td className="num w-24 text-muted">{s.yearsLeft} yr left</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Offers" subtitle="New offers arrive each offseason for any open slot" pad={false}>
          {o.offers.length === 0 ? (
            <Empty>No open offers.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {o.offers.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="font-medium text-fg">{s.name}</div>
                      <div className="text-xs text-muted">
                        {sponsorKindLabel(s.kind)} · {s.yearsLeft} years
                      </div>
                    </td>
                    <td className="num">{money(s.annual)} / yr</td>
                    <td className="w-24 text-right">
                      <Button size="sm" onClick={() => run((lg) => acceptSponsor(lg, s.id))}>
                        Sign
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <RelocationCard />
    </div>
  );
}

function RelocationCard() {
  const { l, o } = useOwner();
  const notify = useStore((s) => s.notify);
  const act = useStore((s) => s.act);
  const relocWhy = relocateBlocked(l, o);
  const R = O.relocate;
  return (
    <Card title="Threaten to move the team" className="mt-4">
      <p className="text-[13px] text-fg">
        Let it slip that another city has a stadium plan, and dare the council to keep you. Big cities and happy fan bases have more to lose, so their councils cave more often.
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted">
          About {Math.round(relocateChance(l, o) * 100)}% the city pays {money(relocationSubsidy(l, o))} · fans {R.fans}, {R.fans + R.failFans} if they call your bluff · once every{' '}
          {R.cooldown} seasons
        </div>
        <Button
          variant="danger"
          disabled={!!relocWhy || !!o.forced}
          title={relocWhy ?? undefined}
          onClick={() => {
            const r = act((lg) => threatenRelocation(lg));
            if (r) notify(r.text);
          }}
        >
          Make the threat
        </Button>
      </div>
      {relocWhy && <div className="mt-1 text-xs text-faint">{relocWhy}</div>}
    </Card>
  );
}

/** Dashboard card in owner mode, in place of the GM card's owner goal. */
export function OwnerSummary({ l }: { l: League }) {
  const o = ownerOf(l);
  if (!o) return null;
  const ytd = sumLines(o.rev) - sumLines(o.cost);
  return (
    <div className="rounded-md border border-line bg-elevated px-3 py-2.5">
      <div className="grid grid-cols-3 gap-2 text-[13px]">
        <div>
          <div className="text-xs text-faint">Cash</div>
          <div className={cx('font-medium tabular', o.cash < 0 ? 'text-bad' : 'text-fg')}>{money(o.cash)}</div>
        </div>
        <div>
          <div className="text-xs text-faint">Profit, {l.season}</div>
          <div className={cx('font-medium tabular', ytd >= 0 ? 'text-good' : 'text-bad')}>{money(ytd)}</div>
        </div>
        <div>
          <div className="text-xs text-faint">Value</div>
          <div className="font-medium tabular text-fg">{money(franchiseValue(l, o))}</div>
        </div>
      </div>
      <div className="mt-2 text-xs text-faint">Fans expect: {coachOf(l).goal.text.toLowerCase()}</div>
    </div>
  );
}
