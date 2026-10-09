// Owner mode (§14): you own the franchise and still run it as GM. On top of the coach-mode game sits
// a business: the league's media money, the gate, concessions, parking, merch and sponsors coming in;
// payroll, staff, game-day crews, cost of goods, budgets and the stadium going out. Every dollar is on
// the books: the choices are about where to spend it.
import { CONFIG } from '../config/balance';
import { hashUniform, clamp, Rng } from '../core/rng';
import { computeStandings } from '../season/standings';
import { staffPayroll } from '../staff/staff';
import type { BudgetKey, CostLine, FacilityId, FoodSupplier, Game, League, MerchSupplier, OwnerState, PriceLevel, ProjectId, RevLine, Sponsor, Staffing } from '../types';
import { budgetLevel, ownerOf } from './hooks';
import { addNews } from '../news';
import { fmtMoney } from '../format';
import { FACILITY_IDS, facilityBaseline } from '../club/facilities';
import { marketOf, marketT } from '../club/market';
import { payroll } from '../cap';
import { rulesOf } from '../sport';
import type { TeamId } from '../ids';

export { budgetLevel, isOwnerMode, ownerOf } from './hooks';

const O = CONFIG.ownerMode;

export const BUDGET_KEYS: BudgetKey[] = ['marketing'];
const OFFSEASON: ReadonlySet<League['phase']> = new Set(['resign', 'freeAgency', 'draft', 'preseason']);

/** League revenue growth: prices, deals and costs index to the cap. */
export const inflation = (l: League) => l.cap / rulesOf(l).cap;
const k = (l: League, x: number) => Math.round(x * inflation(l));

const lerp = ([a, b]: readonly [number, number], t: number) => a + (b - a) * clamp(t, 0, 1);

// ---------- ledger ----------

export function earn(o: OwnerState, line: RevLine, x: number) {
  const v = Math.round(x);
  if (!v) return;
  o.rev[line] = (o.rev[line] ?? 0) + v;
  o.cash += v;
}

export function spend(o: OwnerState, line: CostLine, x: number) {
  const v = Math.round(x);
  if (!v) return;
  o.cost[line] = (o.cost[line] ?? 0) + v;
  o.cash -= v;
}

export const sumLines = (r: Partial<Record<string, number>>) => Object.values(r).reduce<number>((s, v) => s + (v ?? 0), 0);

export function ownerLog(l: League, text: string, icon: string, tone?: 'good' | 'bad') {
  const o = l.owner;
  if (!o) return;
  o.log.unshift({ season: l.season, week: l.week, text, icon, ...(tone ? { tone } : {}) });
  if (o.log.length > O.logMax) o.log.length = O.logMax;
}

const news = (l: League, text: string, icon: string) => addNews(l, text, 'career', icon);

export function adjustFans(l: League, d: number) {
  if (d) l.coach.fans = clamp(l.coach.fans + d, 0, 100);
}

// ---------- setup ----------

const SPONSOR_NAMES: Record<Sponsor['kind'], string[]> = {
  naming: ['Harborline Bank', 'Northwind Air', 'Crestwater Energy', 'Brightpath Insurance', 'Keystone Mutual', 'Ironbridge Financial', 'Solace Health'],
  patch: ['Vantage Motors', 'Pinnacle Wireless', 'Arcadia Logistics', 'Tidewell Foods', 'Copperline Tech', 'Meridian Freight'],
  pouring: ['Summit Cola', 'Glacier Springs', 'Old Mill Brewing', 'Redline Energy', 'Orchard Row Cider'],
};

/** Owner events that went with the old off-book schemes; dropped from older saves. */
const RETIRED_EVENTS: ReadonlySet<string> = new Set(['ow_probe', 'ow_whistle', 'ow_kickback_offer', 'ow_syndicate']);

/** Saves from before the schemes were removed: fold off-book money into "other", drop heat and scheme state. */
export function upgradeOwnerSave(l: League): void {
  const o = l.owner as (OwnerState & Record<string, unknown>) | undefined;
  if (!o) return;
  for (const f of ['heat', 'schemes', 'unlocked', 'take', 'sideYear', 'banned', 'strikes']) delete o[f];
  // Before facilities: the medical, facilities and scouting budgets and the one-off training complex.
  if (!o.facilities) {
    const old = o.budgets as Record<string, number | undefined>;
    const complex = (o.stadium as { complex?: boolean }).complex ? 1 : 0;
    const f = facilitiesAt(l, o.teamId);
    const nudge = (b: number | undefined) => (b ?? 1) - 1;
    o.facilities = {
      training: clamp(f.training + complex, 0, CONFIG.facilities.maxLevel),
      medical: clamp(f.medical + nudge(old.medical) + complex, 0, CONFIG.facilities.maxLevel),
      players: clamp(f.players + nudge(old.facilities), 0, CONFIG.facilities.maxLevel),
      scouting: clamp(f.scouting + nudge(old.scouting), 0, CONFIG.facilities.maxLevel),
    };
    o.projects = o.projects.map((p) => ((p.id as string) === 'complex' ? { ...p, id: 'training' } : p));
  }
  delete (o.stadium as { complex?: boolean }).complex;
  o.budgets = { marketing: o.budgets.marketing ?? 1 };
  if ((o.suppliers.merch as string) === 'sweatshop') o.suppliers.merch = 'discount';
  if ((o.forced as string | undefined) === 'banned') o.forced = 'insolvent';
  for (const s of [...o.sponsors, ...o.offers]) delete (s as Sponsor & { shady?: boolean }).shady;
  const fold = (lines: Record<string, number | undefined>, from: string[]) => {
    for (const k of from) {
      if (lines[k] === undefined) continue;
      lines.other = (lines.other ?? 0) + lines[k]!;
      delete lines[k];
    }
  };
  for (const row of [o, ...o.history]) {
    fold(row.rev as Record<string, number | undefined>, ['dark']);
    fold(row.cost as Record<string, number | undefined>, ['fines', 'offbook']);
    delete (row as { heat?: number }).heat;
  }
  o.recent = o.recent?.filter((id) => !RETIRED_EVENTS.has(id));
  o.pending = o.pending?.filter((id) => !RETIRED_EVENTS.has(id));
  l.events = l.events.filter((e) => !RETIRED_EVENTS.has(e.defId));
}

/** Turn a coach-mode league into owner mode for the user's team. */
export function startOwner(l: League, teamId = l.userTeamId): void {
  l.mode = 'owner';
  l.owner = newOwner(l, teamId);
  ownerLog(l, `You now own the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}. The books are yours.`, 'briefcase', 'good');
}

export function newOwner(l: League, teamId: TeamId): OwnerState {
  const market = marketOf(l, teamId);
  const t = marketT(market);
  const S = O.stadium;
  const cond = Math.round(lerp(S.condition, hashUniform(l.seed, 'stadium', teamId)));
  const o: OwnerState = {
    teamId,
    cash: k(l, O.startCash),
    debt: 0,
    market,
    stadium: { capacity: Math.round(lerp(S.capacity, t) / 100) * 100, suites: Math.round(lerp(S.suites, t)), condition: cond, amenities: 1 },
    facilities: facilitiesAt(l, teamId),
    prices: { ticket: refTicket(l, market), parking: refParking(l, market), concessions: 'standard', merch: 'standard' },
    suppliers: { food: 'contract', merch: 'overseas', staffing: 'standard' },
    budgets: { marketing: 1 },
    sponsors: [],
    offers: [],
    nextSponsorId: 1,
    projects: [],
    rev: {},
    cost: {},
    gates: [],
    history: [],
    log: [],
  };
  // The previous owner's deals: every slot filled, with a year or few left.
  const rng = new Rng(l.seed).fork('owner-start', teamId);
  for (const kind of ['naming', 'patch', 'pouring'] as const) {
    const s = sponsorOffer(l, o, kind, rng.fork(kind));
    s.yearsLeft = rng.int(O.sponsors.takeoverYears[0], O.sponsors.takeoverYears[1]);
    o.sponsors.push(s);
  }
  return o;
}

/** The facilities a club has when you buy it: whatever the last owner built. */
function facilitiesAt(l: League, teamId: TeamId): Record<FacilityId, number> {
  return Object.fromEntries(FACILITY_IDS.map((id) => [id, facilityBaseline(l, teamId, id)])) as Record<FacilityId, number>;
}

export const refTicket = (l: League, market: number) => Math.round(O.gate.refTicket * market * inflation(l));
export const refParking = (l: League, market: number) => Math.round(O.gate.parking * market * inflation(l));

// ---------- demand ----------

function userGameThisWeek(l: League, teamId: TeamId): Game | undefined {
  return l.games.find((g) => g.week === l.week && (g.home === teamId || g.away === teamId));
}

/** Win% to date, shrunk toward .500 early in the season. */
export function formWinPct(l: League, teamId: TeamId): number {
  const s = computeStandings(l)[teamId];
  if (!s) return 0.5;
  const gp = s.w + s.l + s.t;
  return (s.w + 0.5 * s.t + 0.5 * O.gate.winPrior) / (gp + O.gate.winPrior);
}

/** Fans wanting a seat per seat of capacity, at the reference price. */
export function demandIndex(l: League, o: OwnerState, opp?: TeamId): number {
  const G = O.gate;
  const S = O.stadium;
  const team = l.teams[o.teamId]!;
  const rival = opp !== undefined && l.teams[opp]!.conf === team.conf && l.teams[opp]!.div === team.div ? G.rivalK : 0;
  const x =
    G.base +
    G.fansK * (l.coach.fans - 50) +
    G.winK * (formWinPct(l, o.teamId) - 0.5) +
    rival +
    O.budgets.marketing.demand[budgetLevel(o, 'marketing')]! +
    S.conditionK * (o.stadium.condition - 70) +
    S.amenityK * o.stadium.amenities;
  return Math.max(G.minInterest, x);
}

export interface GateForecast {
  demand: number;
  attendance: number;
  tickets: number; // $K
  concessions: number;
  parking: number;
  goods: number;
  crews: number;
  levy: number;
  net: number;
}

/** What a home game at these prices would bring in. Pure (the Game day page previews with it). */
export function forecastGate(l: League, o: OwnerState, opts: { opp?: TeamId; playoff?: boolean; ticket?: number } = {}): GateForecast {
  const G = O.gate;
  const cap = o.stadium.capacity;
  const pm = opts.playoff ? G.playoffPrice : 1;
  const price = (opts.ticket ?? o.prices.ticket) * pm;
  const ref = refTicket(l, o.market) * pm;
  const interest = demandIndex(l, o, opts.opp) * (opts.playoff ? G.playoffInterest : 1);
  const demand = Math.round(cap * interest * Math.pow(price / ref, -G.elasticity));
  const attendance = Math.min(cap, demand);
  const conc = concessionsFor(l, o, attendance);
  const parking = parkingFor(l, o, attendance);
  const tickets = (attendance * price) / 1000;
  const levy = tickets * G.levy;
  const crews = gamedayCost(l, o);
  const r = (x: number) => Math.round(x);
  return {
    demand,
    attendance,
    tickets: r(tickets),
    concessions: r(conc.revenue),
    parking: r(parking),
    goods: r(conc.goods),
    crews: r(crews),
    levy: r(levy),
    net: r(tickets + conc.revenue + parking - conc.goods - crews - levy),
  };
}

function concessionsFor(l: League, o: OwnerState, fans: number) {
  const G = O.gate;
  const mult = O.priceLevels[o.prices.concessions].mult;
  const volume = fans * G.perCap * inflation(l) * Math.pow(mult, -G.concElasticity); // $ at standard prices
  return { revenue: (volume * mult) / 1000, goods: (volume * O.suppliers.food[o.suppliers.food].cogs) / 1000 };
}

function parkingFor(l: League, o: OwnerState, fans: number) {
  const G = O.gate;
  const cars = fans * G.carsPerFan * Math.pow(o.prices.parking / refParking(l, o.market), -G.parkingElasticity);
  return (cars * o.prices.parking) / 1000;
}

const gamedayCost = (l: League, o: OwnerState) => O.gate.gamedayCost * inflation(l) * (o.stadium.capacity / O.stadium.quoteSeats) * O.suppliers.staffing[o.suppliers.staffing].cost;

// ---------- the week ----------

/** Annual costs of the budgets at their set levels. */
export function budgetCost(l: League, o: OwnerState): number {
  let s = 0;
  for (const key of BUDGET_KEYS) s += O.budgets[key].cost[o.budgets[key]]!;
  return k(l, s);
}

/** Annual upkeep of the facilities at their current levels. */
export function facilityUpkeep(l: League, o: OwnerState): number {
  let s = 0;
  for (const id of FACILITY_IDS) s += CONFIG.facilities[id].upkeep[o.facilities[id]]!;
  return k(l, s);
}

export function maintenanceCost(l: League, o: OwnerState): number {
  return Math.round(O.stadium.maintenance * inflation(l) * (o.stadium.capacity / O.stadium.quoteSeats));
}

export function sponsorIncome(l: League, o: OwnerState): number {
  const local = O.sponsors.local * inflation(l) * o.market * Math.pow(Math.max(1, l.coach.fans) / 50, O.sponsors.localFansExp);
  return Math.round(local + o.sponsors.reduce((s, x) => s + x.annual, 0));
}

export function suiteIncome(l: League, o: OwnerState): number {
  const S = O.stadium;
  const fill = 1 - S.suiteFill + S.suiteFill * Math.min(1, demandIndex(l, o));
  return Math.round(o.stadium.suites * S.suiteLease * inflation(l) * o.market * fill);
}

export function mediaIncome(l: League): number {
  return Math.round(l.cap * O.mediaShare);
}

export function merchWeek(l: League, o: OwnerState, playoffWeek = false): { revenue: number; goods: number } {
  const M = O.merch;
  const lvl = O.priceLevels[o.prices.merch].mult;
  const title = o.titleSeason === l.season - 1 ? M.titleBoost : 1;
  const volume =
    M.base *
    inflation(l) *
    o.market *
    Math.pow(Math.max(1, l.coach.fans) / 50, M.fansExp) *
    Math.max(0.3, 1 + M.winK * (formWinPct(l, o.teamId) - 0.5)) *
    title *
    (playoffWeek ? M.playoffWeek : 1) *
    Math.pow(lvl, -M.elasticity);
  return { revenue: volume * lvl, goods: volume * O.suppliers.merch[o.suppliers.merch].cogs };
}

/** Called from the season flow at the end of every regular-season and playoff week (before the week advances). */
export function applyOwnerWeek(l: League): void {
  const o = ownerOf(l);
  if (!o) return;
  const regular = l.phase === 'regular';
  const W = rulesOf(l).regularWeeks;
  const g = userGameThisWeek(l, o.teamId);
  if (!regular && !g) return; // eliminated: the playoff weeks are someone else's money
  const rng = new Rng(l.seed).fork('owner', l.season, l.week);
  const team = l.teams[o.teamId]!;

  if (regular) {
    earn(o, 'media', mediaIncome(l) / W);
    earn(o, 'suites', suiteIncome(l, o) / W);
    earn(o, 'sponsors', sponsorIncome(l, o) / W);
    spend(o, 'players', (payroll(l, o.teamId) + team.deadCap) / W);
    spend(o, 'staff', staffPayroll(l, o.teamId) / W);
    spend(o, 'budgets', budgetCost(l, o) / W);
    spend(o, 'facilities', facilityUpkeep(l, o) / W);
    spend(o, 'stadium', maintenanceCost(l, o) / W);
    spend(o, 'interest', (o.debt * O.debtRate + Math.max(0, -o.cash) * O.overdraftRate) / W);
    adjustFans(l, O.budgets.marketing.fans[budgetLevel(o, 'marketing')]!);
    adjustFans(l, (50 - l.coach.fans) * O.fanRevert);
  } else {
    earn(o, 'league', O.playoffPayout * inflation(l));
  }

  const m = merchWeek(l, o, !regular);
  earn(o, 'merch', m.revenue);
  spend(o, 'goods', m.goods);
  adjustFans(l, O.priceLevels[o.prices.merch].fans + O.suppliers.merch[o.suppliers.merch].fans);

  if (g && g.home === o.teamId && !g.neutral && g.played) applyGate(l, o, g, rng.fork('gate'));
}

function applyGate(l: League, o: OwnerState, g: Game, rng: Rng) {
  const G = O.gate;
  const playoff = !!g.playoffRound;
  const opp = g.away;
  const f = forecastGate(l, o, { opp, playoff });
  const price = o.prices.ticket * (playoff ? G.playoffPrice : 1);
  const cap = o.stadium.capacity;
  const attendance = f.attendance;
  const tickets = (attendance * price) / 1000;
  const levy = tickets * G.levy;
  const conc = concessionsFor(l, o, attendance);
  const parking = parkingFor(l, o, attendance);
  const crews = gamedayCost(l, o);
  earn(o, 'tickets', tickets);
  earn(o, 'concessions', conc.revenue);
  earn(o, 'parking', parking);
  spend(o, 'goods', conc.goods);
  spend(o, 'gameday', crews);
  spend(o, 'levy', levy);
  o.gates.push({
    gameId: g.id,
    week: g.week,
    opp,
    attendance,
    capacity: cap,
    demand: f.demand,
    ticket: price,
    revenue: Math.round(tickets + conc.revenue + parking),
    cost: Math.round(conc.goods + crews + levy),
  });

  // How the day felt to the people in the seats.
  const ref = refTicket(l, o.market) * (playoff ? G.playoffPrice : 1);
  const priceFans = clamp(((ref - price) / ref / G.priceStep) * G.priceFansK, -G.priceFansCap, G.priceFansCap);
  const fill = attendance / cap;
  adjustFans(
    l,
    priceFans +
      (fill >= G.soldOutFill ? G.soldOutFans : fill < G.emptyFill ? G.emptyFans : 0) +
      O.priceLevels[o.prices.concessions].fans +
      O.suppliers.food[o.suppliers.food].fans +
      O.suppliers.staffing[o.suppliers.staffing].fans,
  );
  // Incidents: bad food, thin crews, a run-down stadium.
  const food = O.suppliers.food[o.suppliers.food].incident;
  const crewsRisk = O.suppliers.staffing[o.suppliers.staffing].incident + Math.max(0, 50 - o.stadium.condition) * 0.001;
  if (rng.chance(food)) queueOwnerEvent(l, 'ow_poison');
  else if (rng.chance(crewsRisk)) queueOwnerEvent(l, 'ow_incident');
}

// ---------- events (queued here, built in owner/events.ts) ----------

/** Queue an owner event for owner/events.ts to build at the end of the week. */
export function queueOwnerEvent(l: League, id: string) {
  const o = l.owner;
  if (!o) return;
  o.pending ??= [];
  if (!o.pending.includes(id)) o.pending.push(id);
}

// ---------- valuation and credit ----------

/** A season's revenue before any history: a full house at the reference price. */
export function baselineRevenue(l: League, o: OwnerState): number {
  const G = O.gate;
  const fans = o.stadium.capacity;
  const gate = (fans * refTicket(l, o.market)) / 1000 + (fans * G.perCap * inflation(l)) / 1000 + (fans * G.carsPerFan * refParking(l, o.market)) / 1000;
  return Math.round(mediaIncome(l) + suiteIncome(l, o) + sponsorIncome(l, o) + gate * O.stadium.projectedHomeGames + O.merch.base * inflation(l) * o.market * rulesOf(l).regularWeeks);
}

/** Any club's revenue for a league year: the user's books when he owns it, otherwise the takeover baseline (§16.10). */
export function clubRevenue(l: League, teamId: TeamId): number {
  const o = ownerOf(l);
  return o && o.teamId === teamId ? trailingRevenue(l, o) : baselineRevenue(l, newOwner(l, teamId));
}

export function trailingRevenue(l: League, o: OwnerState): number {
  const last = o.history.at(-1);
  return last ? sumLines(last.rev) : baselineRevenue(l, o);
}

export function stadiumValue(o: OwnerState): number {
  return Math.round(o.stadium.capacity * O.seatValue + o.stadium.suites * O.suiteValue + o.stadium.condition * O.conditionValue);
}

export function franchiseValue(l: League, o: OwnerState): number {
  const [lo, hi] = O.valueFans;
  const premium = lo + ((hi - lo) * l.coach.fans) / 100;
  return Math.max(0, Math.round(trailingRevenue(l, o) * O.valueMultiple * premium + stadiumValue(o) - o.debt));
}

export function creditLimit(l: League, o: OwnerState): number {
  return Math.round((franchiseValue(l, o) + o.debt) * O.creditLtv);
}

// ---------- season boundaries ----------

/** endSeason, owner mode: close the books, then a forced sale if you're broke. Returns true if the league forces a sale. */
export function closeOwnerSeason(l: League, champion: boolean): boolean {
  const o = ownerOf(l);
  if (!o) return false;
  if (champion) o.titleSeason = l.season;
  const floor = Math.round(l.cap * O.salaryFloor) - (o.cost.players ?? 0);
  if (floor > 0) {
    spend(o, 'players', floor);
    ownerLog(l, `Player spending came in under the league's salary floor. The ${fmtMoney(floor)} shortfall was paid out to the players.`, 'receipt', 'bad');
  }
  // An overdraft rolls onto the credit line if the bank will take it.
  if (o.cash < 0) {
    const room = creditLimit(l, o) - o.debt;
    const draw = Math.min(-o.cash, Math.max(0, room));
    if (draw > 0) {
      o.cash += draw;
      o.debt += draw;
      ownerLog(l, `The bank rolled ${fmtMoney(draw)} of overdraft into your loan.`, 'receipt', 'bad');
    }
  }
  const gates = o.gates.filter((g) => g.week <= rulesOf(l).regularWeeks);
  const profit = sumLines(o.rev) - sumLines(o.cost);
  o.history.push({
    season: l.season,
    rev: { ...o.rev },
    cost: { ...o.cost },
    profit,
    value: 0,
    attendance: gates.length ? Math.round(gates.reduce((s, g) => s + g.attendance, 0) / gates.length) : 0,
    fans: Math.round(l.coach.fans),
  });
  o.history.at(-1)!.value = franchiseValue(l, o);
  ownerLog(
    l,
    `${l.season} books closed: ${profit >= 0 ? 'profit' : 'loss'} of ${fmtMoney(Math.abs(profit))}. Franchise value ${fmtMoney(o.history.at(-1)!.value)}.`,
    'receipt',
    profit >= 0 ? 'good' : 'bad',
  );
  if (o.cash < -O.insolventGrace) o.forced = 'insolvent';
  if (o.forced) {
    news(l, 'Creditors force the sale of the franchise.', 'fired');
    return true;
  }
  return false;
}

/** newLeagueYear, owner mode: fresh books, the stadium ages, deals roll over, the next offers come in. */
export function openOwnerYear(l: League): void {
  const o = ownerOf(l);
  if (!o) return;
  const rng = new Rng(l.seed).fork('owner-year', l.season);
  o.rev = {};
  o.cost = {};
  o.gates = [];
  o.stadium.condition = Math.max(0, o.stadium.condition - O.stadium.decay);
  // Prices index to league growth so a set price doesn't quietly fall behind.
  o.prices.ticket = Math.round(o.prices.ticket * (1 + rulesOf(l).capGrowth));
  o.prices.parking = Math.round(o.prices.parking * (1 + rulesOf(l).capGrowth));
  for (const s of o.sponsors) s.yearsLeft--;
  const expired = o.sponsors.filter((s) => s.yearsLeft <= 0);
  for (const s of expired) ownerLog(l, `The ${s.name} ${sponsorKindLabel(s.kind)} deal expired.`, 'receipt');
  o.sponsors = o.sponsors.filter((s) => s.yearsLeft > 0);
  o.offers = [];
  for (const kind of ['naming', 'patch', 'pouring'] as const) {
    if (o.sponsors.some((s) => s.kind === kind)) continue;
    o.offers.push(sponsorOffer(l, o, kind, rng.fork('offer', kind)));
  }
}

/** preparePreseason, owner mode: stadium projects and facility upgrades due this season open. */
export function openOwnerProjects(l: League): void {
  const o = ownerOf(l);
  if (!o) return;
  for (const p of o.projects.filter((x) => x.ready <= l.season)) {
    const P = O.projects;
    if (p.id === 'seats') o.stadium.capacity += P.seats.seats;
    if (p.id === 'suites') o.stadium.suites += P.suites.suites;
    if (p.id === 'board') o.stadium.amenities = Math.min(O.stadium.maxAmenities, o.stadium.amenities + 1);
    if (p.id === 'renovate') o.stadium.condition = Math.max(o.stadium.condition, P.renovate.condition);
    if (isFacility(p.id)) {
      o.facilities[p.id] = Math.min(CONFIG.facilities.maxLevel, o.facilities[p.id] + 1);
      ownerLog(l, `The ${FACILITIES[p.id].label.toLowerCase()} upgrade is done: level ${o.facilities[p.id]}.`, 'building', 'good');
      continue;
    }
    ownerLog(l, `${PROJECTS[p.id].label} is open.`, 'building', 'good');
  }
  o.projects = o.projects.filter((x) => x.ready > l.season);
}

export const sponsorKindLabel = (k: Sponsor['kind']) => ({ naming: 'naming rights', patch: 'jersey patch', pouring: 'pouring rights' })[k];

function sponsorOffer(l: League, o: OwnerState, kind: Sponsor['kind'], rng: Rng): Sponsor {
  const S = O.sponsors;
  const band = S[kind];
  const pull = clamp(S.marketPull * marketT(o.market) + (1 - S.marketPull) * (l.coach.fans / 100), 0, 1);
  const base = lerp(band, pull) * inflation(l) * rng.float(S.noise[0], S.noise[1]);
  const names = SPONSOR_NAMES[kind];
  return {
    id: o.nextSponsorId++,
    name: names[rng.int(0, names.length - 1)]!,
    kind,
    annual: Math.round(base),
    yearsLeft: rng.int(S.years[0], S.years[1]),
  };
}

// ---------- owner actions (the UI calls these inside act) ----------

export type OwnerResult = string | null; // an error message, or null on success

function guard(l: League): OwnerState | string {
  const o = ownerOf(l);
  if (!o) return 'Not in owner mode.';
  if (o.forced) return 'The league has ordered the sale of the club. Your decisions are frozen.';
  return o;
}

export function setTicketPrice(l: League, price: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  o.prices.ticket = Math.round(clamp(price, O.gate.ticketRange[0], O.gate.ticketRange[1]));
  return null;
}

export function setParkingPrice(l: League, price: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  o.prices.parking = Math.round(clamp(price, 0, 200));
  return null;
}

export function setPriceLevel(l: League, what: 'concessions' | 'merch', level: PriceLevel): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  o.prices[what] = level;
  return null;
}

export function setSupplier(l: League, what: 'food', id: FoodSupplier): OwnerResult;
export function setSupplier(l: League, what: 'merch', id: MerchSupplier): OwnerResult;
export function setSupplier(l: League, what: 'staffing', id: Staffing): OwnerResult;
export function setSupplier(l: League, what: 'food' | 'merch' | 'staffing', id: string): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  (o.suppliers as Record<string, string>)[what] = id;
  return null;
}

export function setBudget(l: League, key: BudgetKey, level: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  o.budgets[key] = clamp(Math.round(level), 0, 3);
  return null;
}

export function borrow(l: League, amount: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  const room = creditLimit(l, o) - o.debt;
  const x = Math.round(Math.min(amount, room));
  if (x <= 0) return 'The bank won’t lend you any more against the club.';
  o.debt += x;
  o.cash += x;
  ownerLog(l, `Borrowed ${fmtMoney(x)}.`, 'receipt');
  return null;
}

export function repay(l: League, amount: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  const x = Math.round(Math.min(amount, o.debt, o.cash));
  if (x <= 0) return o.debt <= 0 ? 'You have no debt.' : 'Not enough cash to pay anything down.';
  o.debt -= x;
  o.cash -= x;
  ownerLog(l, `Paid down ${fmtMoney(x)} of debt.`, 'receipt', 'good');
  return null;
}

export const PROJECTS: Record<ProjectId, { label: string; blurb: string }> = {
  seats: { label: 'Seat expansion', blurb: `+${O.projects.seats.seats.toLocaleString()} seats.` },
  suites: { label: 'Luxury suites', blurb: `+${O.projects.suites.suites} suites.` },
  board: { label: 'Video board and fan plaza', blurb: 'Amenities +1: more fans want in.' },
  renovate: { label: 'Stadium renovation', blurb: `Condition back to ${O.projects.renovate.condition}.` },
};

export function projectCost(l: League, id: ProjectId): number {
  return k(l, O.projects[id].cost);
}

export function projectBlocked(l: League, o: OwnerState, id: ProjectId): string | null {
  if (o.projects.some((p) => p.id === id)) return 'Already under construction.';
  if (id === 'board' && o.stadium.amenities >= O.stadium.maxAmenities) return 'Amenities are maxed out.';
  if (id === 'renovate' && o.stadium.condition >= O.projects.renovate.condition) return 'The stadium is already in top shape.';
  if (o.cash < projectCost(l, id)) return 'Not enough cash. Borrow first.';
  return null;
}

export function startProject(l: League, id: ProjectId): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  const why = projectBlocked(l, o, id);
  if (why) return why;
  spend(o, 'capex', projectCost(l, id));
  const ready = readySeason(l);
  o.projects.push({ id, ready });
  ownerLog(l, `Broke ground on the ${PROJECTS[id].label.toLowerCase()}. Opens for the ${ready} season.`, 'building');
  return null;
}

/** Work started before the preseason opens for this season; after that, for the next one. */
export const readySeason = (l: League) => (BUILD_THIS_SEASON.has(l.phase) ? l.season : l.season + 1);
const BUILD_THIS_SEASON: ReadonlySet<League['phase']> = new Set(['resign', 'freeAgency', 'draft']);

// ---------- facilities ----------

const isFacility = (id: string): id is FacilityId => (FACILITY_IDS as string[]).includes(id);

export const FACILITIES: Record<FacilityId, { label: string; blurb: string }> = {
  training: { label: 'Training center', blurb: 'Weight rooms, practice fields, film suites. Players develop faster and veterans hold on longer.' },
  medical: { label: 'Sports medicine', blurb: 'Doctors, trainers and rehab. Injured players get back sooner.' },
  players: { label: 'Player facilities', blurb: 'Locker room, lounge, nutrition, family areas. Players are happier, and free agents notice.' },
  scouting: { label: 'Scouting department', blurb: 'More scouts on the road. More scouting points every week of the season.' },
};

/** $K to take a facility up one level from where it is. */
export function facilityUpgradeCost(l: League, o: OwnerState, id: FacilityId): number {
  const next = o.facilities[id] + 1;
  return next > CONFIG.facilities.maxLevel ? 0 : k(l, CONFIG.facilities[id].build[next]!);
}

export function facilityBlocked(l: League, o: OwnerState, id: FacilityId): string | null {
  if (o.projects.some((p) => p.id === id)) return 'Already under construction.';
  if (o.facilities[id] >= CONFIG.facilities.maxLevel) return 'Already top of the league.';
  if (o.cash < facilityUpgradeCost(l, o, id)) return 'Not enough cash. Borrow first.';
  return null;
}

/** Pay up front for the next level; it opens with the preseason. */
export function upgradeFacility(l: League, id: FacilityId): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  const why = facilityBlocked(l, o, id);
  if (why) return why;
  spend(o, 'capex', facilityUpgradeCost(l, o, id));
  const ready = readySeason(l);
  o.projects.push({ id, ready });
  ownerLog(l, `Started the ${FACILITIES[id].label.toLowerCase()} upgrade to level ${o.facilities[id] + 1}. Ready for the ${ready} season.`, 'building');
  return null;
}

/** Close part of a facility right away to cut upkeep. Nothing comes back for what was built. */
export function scaleBackFacility(l: League, id: FacilityId): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  if (o.projects.some((p) => p.id === id)) return 'Not while an upgrade is under way.';
  if (o.facilities[id] <= 0) return 'There is nothing left to close.';
  o.facilities[id]--;
  ownerLog(l, `Scaled the ${FACILITIES[id].label.toLowerCase()} back to level ${o.facilities[id]}.`, 'building', 'bad');
  return null;
}

export function acceptSponsor(l: League, offerId: number): OwnerResult {
  const o = guard(l);
  if (typeof o === 'string') return o;
  const s = o.offers.find((x) => x.id === offerId);
  if (!s) return 'That offer is gone.';
  if (o.sponsors.some((x) => x.kind === s.kind)) return `You already have a ${sponsorKindLabel(s.kind)} partner.`;
  o.sponsors.push(s);
  o.offers = o.offers.filter((x) => x.kind !== s.kind);
  ownerLog(l, `Signed ${s.name} for ${sponsorKindLabel(s.kind)}: ${fmtMoney(s.annual)} a year for ${s.yearsLeft} years.`, 'handshake', 'good');
  return null;
}

export function relocateBlocked(l: League, o: OwnerState): string | null {
  if (!OFFSEASON.has(l.phase)) return 'Threats land best in the offseason, when the city is thinking about next year.';
  if (o.relocateSeason !== undefined && l.season - o.relocateSeason < O.relocate.cooldown)
    return `The city won’t believe you again until ${o.relocateSeason + O.relocate.cooldown}.`;
  return null;
}

export function relocateChance(l: League, o: OwnerState): number {
  const R = O.relocate;
  return clamp(R.baseChance + R.marketK * (o.market - 1) + R.fansK * (l.coach.fans - 50), 0.05, 0.9);
}

/** What the city would pay if it caves (bigger markets have more to lose). */
export function relocationSubsidy(l: League, o: OwnerState): number {
  return Math.round(lerp(O.relocate.subsidy, marketT(o.market)) * inflation(l));
}

/** Threaten to move the team unless the city pays for the stadium. Returns the outcome text, or an error. */
export function threatenRelocation(l: League): { ok: boolean; text: string } {
  const o = guard(l);
  if (typeof o === 'string') return { ok: false, text: o };
  const why = relocateBlocked(l, o);
  if (why) return { ok: false, text: why };
  const R = O.relocate;
  o.relocateSeason = l.season;
  adjustFans(l, R.fans);
  const rng = new Rng(l.seed).fork('owner-relocate', l.season);
  const city = l.teams[o.teamId]!.city;
  if (rng.chance(relocateChance(l, o))) {
    const x = relocationSubsidy(l, o);
    earn(o, 'other', x);
    o.stadium.condition = Math.min(100, o.stadium.condition + 10);
    const text = `${city} caved. The council approved ${fmtMoney(x)} in public money for "stadium improvements". The fans will remember this.`;
    ownerLog(l, text, 'building', 'good');
    news(l, `${city} approves a ${fmtMoney(x)} stadium subsidy after the owner hints at relocation.`, 'building');
    return { ok: true, text };
  }
  adjustFans(l, R.failFans);
  const text = `${city} called your bluff. The mayor went on TV to say the city "won’t be held hostage". You got nothing but angry fans.`;
  ownerLog(l, text, 'alert', 'bad');
  news(l, `${city}’s mayor rejects the owner’s relocation threat.`, 'alert');
  return { ok: true, text };
}

/** Coach-mode takeJob, owner mode: you buy another club after a forced sale. */
export function buyFranchise(l: League, teamId: TeamId) {
  l.owner = newOwner(l, teamId);
  ownerLog(l, `You bought the ${l.teams[teamId]!.city} ${l.teams[teamId]!.name}.`, 'handshake', 'good');
}

/** Stay after an insolvency sale by putting your own fortune back in. */
export function bailOut(l: League): OwnerResult {
  const o = l.owner;
  if (!o || o.forced !== 'insolvent') return 'The league won’t allow it.';
  o.cash = Math.max(0, o.cash) + k(l, O.bailout);
  o.forced = undefined;
  adjustFans(l, O.bailoutFans);
  ownerLog(l, `You wired ${fmtMoney(k(l, O.bailout))} of your own money in to keep the club.`, 'receipt');
  return null;
}

/** The P&L lines in display order, with labels. */
export const REV_LABELS: Record<RevLine, string> = {
  media: 'League media share',
  tickets: 'Tickets',
  suites: 'Luxury suites',
  concessions: 'Concessions',
  parking: 'Parking',
  merch: 'Merchandise',
  sponsors: 'Sponsorships',
  league: 'Playoff payouts',
  other: 'Other (subsidies)',
};
export const COST_LABELS: Record<CostLine, string> = {
  players: 'Player payroll',
  staff: 'Coaching staff',
  gameday: 'Game-day crews',
  goods: 'Cost of goods',
  levy: 'Revenue sharing',
  budgets: 'Marketing',
  stadium: 'Stadium upkeep',
  facilities: 'Facility upkeep',
  interest: 'Interest',
  capex: 'Construction',
  other: 'Other',
};
