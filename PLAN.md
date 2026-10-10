# PLAN.md: Football Franchise Sim

A browser-based, local-first American football franchise sim. The user is the GM and head coach. Everything is fictional and procedurally generated. There are no on-field controls. Control comes from roster building, information gathering, and preparation.

This document covers the architecture, data model, sim engine design, perception model, AI, calibration strategy, and phased build order.

> **Rewrite in progress (2026-10-08):** on branch `multi-sport-engine`, the engine is being turned into a sport-agnostic franchise engine with football as the first sport plugin, followed by baseball, basketball and soccer. §16 is the source of truth for that work: the audit, target architecture, slimming rules, golden-master migration and phases R0–R8. Sections 1–15 still describe the football game as built on `main`.

## MVP status (2026-09-25)

A playable MVP is built. It covers the full loop across phases 0–6, with the simplifications listed below. It also adds BitLife-style life events, meters for owner trust, fans, and locker-room chemistry, and a career where you can be fired and hired elsewhere.

**MVP deviations from this plan (deliberate, revisit later):**
- **No Web Worker yet.** The engine is still pure TS and has no DOM dependencies, but it runs on the main thread. Multi-week sims are chunked with `setTimeout` yields. A full season sims in about 1 s. Moving to a worker is Phase 7.
- **Saves are one League object per row**, not a normalized DB per save. The durable copy is a local SQLite file (`data/football.sqlite`, Node's built-in `node:sqlite`, so no new dependency). A Vite plugin (`server/saves-plugin.ts`) serves it at `/api/saves` under `npm run dev` and `vite preview`. The browser's Dexie/IndexedDB is a write-through cache and the fallback when that server isn't running. Reads and lists take the newer copy, and browser-only changes sync up. Why: IndexedDB is per-origin, so saves seemed to vanish when the dev server came up on another port or the browser data was cleared. Export and import use plain JSON.
- **The engine imports `CONFIG` directly** instead of receiving it through `ctx`. Only the RNG is passed explicitly.
- **Perception uses a stateless model** instead of stored per-team Kalman arrays. Noise is a stable hash per (team, player, attribute), scaled by an *information level* that comes from scouting points, tenure with the team, and NFL experience. The shared per-prospect "tape illusion" (§4.2) is implemented and fades with NFL experience. A known leak is that estimates track true development instantly (there's no lag). The fix is stored beliefs.
- **Scouting (user side) is points spent through named scouts, with staff auto-scouting**, instead of §4.5's per-prospect allocation levels (Glance / Full / Cross-check). Scouts, workouts, medicals and track records are built (§4.5a). The Scouting page shows the user's projected picks: the order comes from live standings (or the preseason media read before week 1, then playoff depth), and each pick gets a plausible slot range (teams within `k·√games-left` wins can still swap), its rookie-scale cap hit and swing, and the class's total against next season's committed cap room. Auto-scouting (`engine/scouting.ts`, on by default, settings in `league.settings.autoScout`) spends points above a reserve each regular-season week and before the draft if the user skips it (auto-draft or "Let staff pick"). Its focus is *my picks*, *team needs*, or *top of board*, with targets boosted and optional interviews. It's greedy and deterministic, with diminishing returns per prospect.
- **Player mood is driver-based** (`engine/morale.ts`, `CONFIG.morale`) instead of §6's single opaque number. Each week, morale drifts toward a target built from role (depth-chart slot vs. media-perceived overall), pay (asking AAV vs. cap hit), contract year or tag, winning, locker-room chemistry, tenure, and long injuries. It also carries a fading memory of event outcomes, which are logged per player with the event and choice. The UI shows a hover breakdown and derived tags ("Wants to start", "Wants a raise", "Tired of losing", "Holding a grudge", "Wants out", …), each with a why and a fix. Magnitudes appear only as 1–3 pips. The grievances are what a player and agent would say out loud, so they hint at prefs without exposing them as numbers. Morale still feeds re-sign willingness, asking price, and AI trade requests. It doesn't affect on-field play yet.
- **A generated prior season.** `generateLeague` builds rosters one year before `startSeason` and plays a full AI-only season, playoffs, awards, re-signings, free agency and draft (`userTeamId = NO_USER`, with user-only steps like events, scouting and owner reviews skipped). It then applies camp cuts, so every team opens `startSeason` with real standings, a bracket (`SeasonHistory.playoffs`), a draft class and offseason moves behind it. This takes about 1.3 s. Picking a franchise opens a team preview (roster with how each player was acquired, cap, contract years, the offseason's draft/signings/re-signings/departures, owner goal) before you take the job. `engine/season/recap.ts` holds the read-only summaries, which are also shown on the History page for any past season. Pass `{ priorSeason: false }` for a raw generated league: calibration uses one, because the bands were tuned on fresh rosters. A played-in league runs about 1.5–2.5 starter QB overall points hotter, which puts red-zone TD% at about 0.64, the band edge. Retune if it drifts further.
- **AI moves** (`engine/ai/moves.ts`, `CONFIG.aiMoves`). *AI-AI trades* run each regular-season week through the deadline and once in each of the re-sign, free-agency and preseason steps (not during the draft, and not at league generation). A buyer calls about a block player who'd beat its weakest healthy starter by `minUpgrade`; the seller names its price with `whatWouldItTake` from the buyer's non-starters and picks (a full roster sends its best spare backup first); the deal goes through only if the buyer also accepts under its own `evaluateTrade`. So both sides clear the normal margin in their own view, and deals come from differing reads and modes, mostly rebuilders selling veterans for picks. Nobody is traded twice in a season. That's about 8–12 trades a season, all in `league.trades` and the news. *In-season injury signings*: when a starter (by the team's full-strength read) is out `injuryOutWeeks`+, the team signs the best free agent it sees there if he beats the healthy fill-in by `signUpgrade`, on a one-year deal at `signDiscount` of his ask, releasing a spare backup if the active roster is full. The search runs inside `withRosterSnapshot` (a scoped per-team index for `teamPlayers`), which keeps the whole feature to about 0.1 s per simulated season. The roster-limit trade rule now counts in-season rosters the way the league does, IR excluded (`rosterSize`, `onIr`, `CONFIG.league.irWeeks`), and only blocks a deal that adds bodies to a team at the limit. Before, a team carrying IR players couldn't make any in-season trade.
- **Combine drills.** Besides height, weight, 40, bench and vertical, every player has `drills` (arm, hand, 10-yard split, broad jump, 3-cone, shuttle), generated from ratings and weight on a `rng.fork('drills', id)` substream so existing leagues didn't reshuffle. Coefficients in `CONFIG.gen.drills` are fit to real position means. It's a flat optional field (absent in older saves) rather than the §4 `measurables` object with per-drill `measured` sources: everything is still measured at once when the draft opens. `engine/combine.ts` gives per-position percentiles and a 0–10 athletic score from measured values only. The Scouting page has a Combine view, and the franchise picker's draft, roster and move lists open a read-only card (`PreviewPlayerModal`) showing the media's read, or the team's own read from its preview.
- **New-league settings.** The start screen sets team parity, league talent, star frequency, roster age, cap room, draft strength and whether to play the prior season. They map to `GenerateOptions.tuning` (`GenTuning`), whose levels live in `CONFIG.gen.options`; "Normal" keeps the `CONFIG.gen` defaults, so a default league is byte-identical to before. Draft strength is the exception that persists: it's stored as `settings.draftStrength` (overall points added to every prospect) and `generateDraftClass` applies it to every class, including the one drafted in the generated prior season. Each 3 points moves league starter overall about 2 points over 8 seasons, so Strong/Loaded leagues drift above the talent level the calibration bands were tuned on. The other settings only shape the starting rosters and FA pool and aren't stored, so the seed alone doesn't reproduce a tuned league.
- **Archetypes are derived, not stored.** `engine/archetypes.ts` defines 2–4 styles per position (Gunslinger, Power Back, Slot, Press Man, …) plus Well-Rounded, each a tilt on the position's key attributes. Generation draws one per player (from its own `fork('arch', id)` substream, so adding it didn't reshuffle existing seeds) and tilts the ratings, then re-centres the overall. There's no `archetype` field (§2.3): the style is classified from a rating profile, the viewer's *perceived* attributes in the UI, so a thinly scouted prospect's style can be misread. Tilts nudged completion % up and yards/carry down slightly; `sim.compBase` (-0.05) and `sim.runMean` (+0.15) offset that.
- **Prospect projection tiers and notes** (`engine/prospect-report.ts`, `CONFIG.prospects`). Generational / All-Pro / Elite / Quality starter / Starter / Rotational / Backup / Long shot, set on the projection score (0.65 ceiling + 0.35 now, the same blend the draft board ranks on). Thresholds are set by rarity on the media read: about one generational talent every four classes and ~2 All-Pro per class. The consensus tier is the media's read and "our staff" is the user's; both include the shared tape illusion. A tail of badly misread prospects (`gen.illusionTailChance`, doubled for small schools) supplies the busts and late-round gems. Scouting notes (strengths, weaknesses, frame, age, rawness, small school, staff vs. consensus, thin file) are built only from perception.
- **Position changes** (`engine/position-change.ts`, `CONFIG.positionChange`) are the §2.1 payoff of one attribute vector. Only realistic moves are allowed (CB↔S, LB→EDGE/S, OT↔IOL, EDGE↔DT, WR↔RB/TE, K↔P, …). A move re-weights the same skills. The player also adds or sheds weight toward the new spot's norm (strength for speed), takes a one-time awareness cost to learn the spot (free if he's played it: `Player.learned`), and has contact skills docked while he's still undersized there (`Player.posPenalty`, restored if he moves off). Previews are the viewer's perceived ratings plus those known deltas, and they match the move exactly. The roster flags a move when the projected gain is ≥4, or ≥2 and he'd start there (about 4 players per team). Hints appear on the roster, player card and trade page. Only the user moves players; AI teams don't convert yet.
- **Player career mode (§13).** A second way to play: one QB or RB, with a BitLife-style week (energy, training, team and life activities, lifestyle purchases, player-side events) and in-game player moments (QB audible, pocket and read; RB hole and contact) graded against the truth. Every front office is AI-run (`userTeamId = NO_USER`). The engine refactor that makes a snap pausable mid-play is byte-identical for coach and AI games (checked by diffing 400 AI games and 60 coached games, logs included, against the pre-refactor code), so calibration is unchanged.
- **Owner mode (§14).** A third way to play: everything coach mode has, plus the club's books. You set ticket, parking, concession and merch prices; pick suppliers and crews; set a marketing budget; build stadium projects and upgrade four club facilities (§14.3a); sign sponsors; and borrow against the club. Every dollar is on the books (the original dark schemes and heat were removed, see §14.4). Nobody can fire you, but the bank can force a sale if the club goes insolvent. Player costs are booked as cap hits paid weekly over the regular season, not as signing-bonus cash at signing (see §14.6). AI clubs keep no books.
- **Coaching staffs (§15).** Every team has a head coach, two coordinators and five position coaches with hidden skills, rarity-tiered archetypes (Offensive/Defensive Savant at the top) and offensive/defensive schemes that player archetypes fit or don't. Coaching moves games (a single legendary coach is worth about one overall point of team strength), player development (career training too), morale, free agency, AI game plans and the point spread. A yearly carousel fires, poaches and hires; the user hires and fires on a staff budget paid by the owner, not the cap. In coach mode the user *is* the head coach (and GM): a staff member built from skill points, with an archetype and the schemes he installs (§15.8). In owner mode the head coach is a hire.
- **Draft-room pick trades (user-initiated only).** `engine/trade/draft-trade.ts`, `CONFIG.draftTrade`. *Trade up*: each AI-owned pick from the one on the clock up to the user's next pick (at most `upLookahead`) is priced with `whatWouldItTake` over the user's picks only, this draft and future years, no players. *Trade down*: the user picks one of their picks in this draft and a slot range to move down to (default the next `downSpan` slots, at most `downMaxSpan`). Each other team's pick in the range gets a row: that pick's owner sends it, then adds its most valuable remaining picks (up to `maxPackage`) while it still clears its own `evaluateTrade` margin. A slot too close to the user's gets no deal. Both go through `evaluateTrade`/`executeTrade`, so they're recorded in `league.trades` and a round trip always loses the margin twice. "Sim 1 pick" makes the current pick with the on-the-clock team's board. Picks already spent in the draft under way (`pickUsed`) are now excluded from `teamAssets` and rejected by `evaluateTrade`. Before, a used pick still counted at full slot value during the draft. AI teams don't yet start draft-day trades (§6.7) or offer players.
- **Player grades, makeup and development curves.** Player overall and potential use their own scale (`CONFIG.grades.player`, `ratings.playerGrade`): **A++ (superstar, 95+)**, A+ 92, A 89, A- 86, B+ 82, B 78, B- 74, C+ 70, C 66, C- 62, D+ 58, D 53, F. Each grade also has a word label (Superstar, Star, Elite, …). Tuned on a played league, about 1% of starters (8–10 players) read A++ and A-range grades cover about 10% of starters, where before 60% of starters clumped between B- and A-. Staff skills and game grades keep `letterGrade`. Five hidden makeup traits come from their own substream (`fork('makeup', id)`), so existing seeds didn't reshuffle. *Leadership* adds a locker-room mood driver and mentors young players at the leader's position (up to +0.03 growth rate; mentors are read before anyone ages, so the order players are visited doesn't matter). *Ego* amplifies role and pay grievances and lowers re-sign willingness. *Loyalty* amplifies tenure mood and raises re-sign willingness. *Toughness* scales multi-week injury lengths (±30%). *Competitiveness* amplifies winning/losing mood and slows the plateau and decline. The §2.2 development curve (`fork('devcurve', id)`) moves each player's peak age (±3 years, which also moves retirement by half as much), multiplies his pre-peak growth, and multiplies his decline. All of it is zero-mean: with it neutralized, a 12-season longevity run gives the same starter overall and cap trajectory. Older saves get both backfilled on load (`makeup.ensureMakeup`). The UI reads all of it only through perception: trait signals for the new traits; a *Development* read (quick study / slow to develop / late or early bloomer / built to last / may not age well) and a *peak years* window, shown once the viewer's information level reaches `makeup.devRevealInfo`; and up to three personas (Mentor, Captain material, Diva, Team-first, Gym rat, Ironman, Fragile, Big-game player, Streaky, Loyal soldier, Mercenary, Loose cannon, Consummate pro) from perceived-trait thresholds in `makeup.personas`. Interviews now also reveal leadership, ego and competitiveness.
- **Once-in-a-lifetime prospects.** A tier above Generational (`prospects.tiers[0]`). About one draft class in 33 (`gen.phenomChance`, its own substream) is topped by a phenom: 21 years old, a true overall of 91–95 on draft day, a 99 ceiling, and a freak athlete (+12 speed, strength and agility). The media's read saturates near the top of the scale, and a badly misread prospect can read as high as a phenom, so the tier is a Generational read (score ≥ 95) that the combine backs up: score + `lifetimeAthK` (2) × (measured athletic score − `lifetimeAthletic` (9.0)) ≥ 97. Tape can be misread; the combine can't. Before the combine he reads Generational. Generational's floor is the A++ grade floor (95), so a player whose overall and potential both read A++ never projects as All-Pro (a phenom on seed `phenom-1383` did, from an unlucky media read of his ceiling). Over 1,500 simulated classes (40 phenoms, all prospects measured), the old rule (score ≥ 97 and athletic ≥ 8) gave the media's lifetime label to 23 of 40 phenoms, and only 23 of its 40 labels were real. The current rule gives it to 27 of 40, and 27 of its 33 labels are real, about one label every 45 classes. The phenoms it misses are the ones the tape badly undersells (a media score under 95). Generational at 95 shows about once every 3.5 classes, back in line with the one-every-four target.
- **Not built yet:** AI clubs' scouts (they keep the hashed model plus their scouting facility), practice squad, waiver priority, post-June-1 cuts, 5th-year options, AI-initiated draft-day trades, full tiebreakers (common games, SOV, SOS), fatigue and rotations, situational-package editor, the game-plan dominance search, and the exploit bot (the random-search exploit test covers part of it).

**Tuning results:**
- `npm run calibrate`: all 25 bands pass across several seeds, at about 0.65 ms per game.
- `npm run longevity`: starter overall stays around 75, cap use is 72–84%, and the FA pool stays at about 180–230 over 6+ seasons.
- **Cap-use drift (found 2026-09-26, fixed in R4 on the `multi-sport-engine` branch):** cap use fell from ~84% to ~18% over 30 seasons because the cap grows 5.5% a year while market value, minimum salaries and the rookie scale were fixed dollar amounts. On the branch every player-market amount indexes to the cap (PLAN §16.6 R4); `main` still drifts. The count of 90+ players rises over the first few seasons (from the generated league) and then settles near where it started; that hump is not a drift.


---

## 0. Decisions & pushback on the proposed stack

I'm keeping the stack as proposed, with a few additions and one structural change.

| Area | Decision | Notes |
|---|---|---|
| Language | TypeScript, `strict` + `noUncheckedIndexedAccess` | The second flag catches a lot of `array[i]` bugs in sim code. |
| UI | React 19 + Vite + Tailwind v4 | As proposed. |
| Routing | React Router (hash router) | Hash routing works on any static host with no server rewrites. |
| UI primitives | Radix (via shadcn/ui copy-in components) | Accessible dialogs, menus, and tooltips without a heavy component library. |
| Tables | TanStack Table + TanStack Virtual | Draft classes (~450 rows), FA pools, and league-wide stat tables need sorting and virtualization. |
| Persistence | Dexie (IndexedDB), **one database per save** plus a small `meta` DB listing saves | Isolating each save makes delete, export, and import trivial and keeps any corruption contained to one save. |
| Worker RPC | Comlink | Type-safe RPC to the worker with no hand-written message plumbing. |
| Validation | Zod, **only at trust boundaries** (JSON import, save migration) | Not used inside the engine hot path. |
| Tests | Vitest (engine and worker run in Node, UI in happy-dom) + fast-check for property tests | Property tests fit cap math and trade AI well. |
| Lint | ESLint (typescript-eslint) + Prettier | Used mainly for `no-restricted-imports` and `no-restricted-properties` to **enforce engine purity**, as described below. |
| Package manager | npm | Node 26 / npm 11 are already installed, so there's no reason to add pnpm. |

**Structural pushback: the worker should own the whole league, not just the game sim.**
The prompt says to run the sim in a worker. I'd go further and put *all* game logic, the in-memory league state, and Dexie access inside the worker. The UI becomes a thin view layer that sends actions and requests view models. This is the architecture that Basketball GM / ZenGM proved out, and it has three concrete benefits here:
1. **It enforces hidden truth architecturally.** True ratings never leave the worker. The UI can only receive DTOs built by the `views/` layer, and those contain only the user team's *perceived* values. A test asserts that no view payload contains truth fields. This is much stronger than hoping components don't render the wrong field.
2. Offseason processing (FA bidding, AI trades, draft) is as heavy as game simulation, so it also needs to run off the main thread.
3. There is one source of truth with no main-thread/worker state sync bugs.

**Other notes:**
- **Seeded RNG:** I'll use a hand-rolled `sfc32` (fast, 32-bit, `Math.imul`-based) with **hash-derived named streams**: `rng.fork("game", gameId)`. This way the result of game 147 depends only on its own seed and inputs, not on the order in which other games were simulated. Without it, "reproduce this game from a seed" breaks the first time anything is reordered or parallelized.
- **Determinism caveat:** results are bit-reproducible within one JS engine. `Math.exp`/`Math.log` are not guaranteed identical across engines, so a seed might replay slightly differently in Chrome vs. Firefox. That's acceptable. We'll document it rather than write our own transcendental functions.
- **Play-by-play storage:** don't persist full PBP for every game forever. See §2.5.
- **Multi-tab safety:** use the Web Locks API so a given save can only be opened in one tab at a time.

---

## 1. Architecture

```
┌──────────────────────── Main thread ────────────────────────┐
│  React UI  (pages, components)                               │
│    │  useView(viewName, params)  ← refetches on invalidation │
│    │  dispatch(action)                                       │
│    ▼                                                         │
│  workerClient (Comlink proxy)                                │
└────┼─────────────────────────────────────────────────────────┘
     │ postMessage (structured clone): actions ↓  view DTOs ↑  events ↑
┌────▼──────────────────────── Worker ────────────────────────┐
│  api/        action handlers, phase runner, progress events  │
│  runtime/    in-memory LeagueState, dirty tracking, autosave │
│  views/      truth → perceived DTO builders (only UI export) │
│  db/         Dexie schema, per-save DBs, migrations, export  │
│      │                                                       │
│      ▼  calls pure functions                                 │
│  engine/  (pure TS: no DOM, React, Dexie, Date, Math.random) │
│    core  gen  ratings  perception  scouting  sim  season     │
│    dev   contracts  market  trade  draft  ai  config         │
└──────────────────────────────────────────────────────────────┘
       ▲
       │ same engine imported directly in Node
┌──────┴──────────── tools/ (Node via tsx) ───────────────────┐
│  calibrate.ts   longevity.ts   exploit-bot.ts  pickvalue.ts  │
└──────────────────────────────────────────────────────────────┘
```

### 1.1 Layers and rules
- **`src/engine/`** is pure TypeScript. It has no imports from React, Dexie, `window`, or `document`, and never calls `Math.random` or `Date.now`. ESLint enforces this. Engine functions receive an explicit context:
  ```ts
  interface Ctx { cfg: Config; rng: Rng }   // no globals anywhere in the engine
  ```
  Engine functions may mutate the `LeagueState` passed to them (for performance), but they never perform I/O. Every source of randomness is a forked `Rng`.
- **`src/worker/`** orchestrates. It loads and saves state, runs phases, calls engine functions, builds views, and emits events (`progress`, `invalidate:[topics]`, `coachMoment`, `playStream`).
- **`src/shared/`** contains only DTO and view-model types and the action union. The UI imports only from `shared/` and `ui/`.
- **`src/ui/`** is React. Its data flow is `useView()` for reads, `dispatch()` for writes, and Zustand for UI-only state (selected tab, table sorts, watch speed).
- **`tools/`** holds Node CLIs that import the engine directly for calibration, long-run stability checks, exploit search, and fitting the pick value table.

### 1.2 Worker API (sketch)
```ts
interface WorkerApi {
  listSaves(): SaveSummary[];
  createLeague(opts: NewLeagueOptions): LeagueId;
  loadLeague(id: LeagueId): void;
  deleteLeague(id: LeagueId): void;
  exportLeague(id: LeagueId): Blob;                   // gzip JSON (CompressionStream)
  importLeague(file: Blob): LeagueId;                 // zod-validated, then migrated

  getView<V extends ViewName>(name: V, params: ViewParams[V]): ViewResult[V];
  dispatch(action: Action): ActionResult;             // roster moves, trades, offers, game plans...

  advance(target: AdvanceTarget): void;               // "nextWeek" | "endOfRegularSeason" | "nextPhase" ...
  playGame(gameId: GameId, opts: { coachMoments: boolean; stream: boolean }): void;
  answerCoachMoment(momentId: string, choice: CoachChoice): void;
  cancel(): void;

  subscribe(cb: (e: WorkerEvent) => void): void;      // Comlink.proxy callback
}
```

### 1.3 Persistence
> **As built (MVP):** see the MVP deviations at the top. Saves live in a local SQLite file served by the dev server, with IndexedDB as a cache. The per-save normalized design below is still the target.

- `meta` DB: `saves` table (`id, name, userTeam, season, phase, updatedAt`).
- `league-<id>` DB (one per save), with tables: `league` (singleton: settings, phase, seed, schemaVersion), `teams`, `players`, `contracts`, `draftPicks`, `staff`, `games`, `boxScores`, `playLogs`, `playerGameStats`, `playerSeasonStats`, `teamSeasons`, `transactions`, `awards`, `perception` (chunked typed-array blobs per team), `userBoard` (big board ranks, notes, tags), `tradeOffers`, `faState`, `news`.
- The runtime keeps the working set in memory and tracks dirty entities. It writes back in a single Dexie transaction at checkpoints: after each simmed week, after each phase, and after every user action that commits (trade, signing, cut). A crash loses at most one week of simulation.
- **Export** is gzip-compressed JSON (`{ schemaVersion, league, tables… }`). **Import** runs zod validation, then the migration chain `vN → vN+1`, then writes to a fresh DB. Exports contain truth by necessity, so a user who unzips one can cheat. That's acceptable for a single-player game.

---

## 2. Data model

### 2.1 Conventions
- **IDs** are integers per entity type, branded (`PlayerId = number & {__brand}`). Integer IDs let perception be stored as dense typed arrays indexed by player.
- **Money** is integer **thousands of dollars ($K)**. There are no floats in cap math. `Money` is a branded number.
- **Ratings** are floats from 0 to 100 internally and are never shown raw.
- **Time** is `(season, phase, week, day)`. There are no real dates.

### 2.2 Positions and attributes
Positions: `QB RB FB WR TE OT OG C EDGE DT LB CB S K P`. Scheme variants such as 3-4 OLB vs. 4-3 DE are handled by depth-chart slots and position overall formulas, not by separate positions.

**Every player has one universal attribute vector.** Each position defines which attributes it *displays* and a weight vector for computing its **position overall**. This makes position changes (CB→S, OT→OG) trivial, and "a WR has a pass-block rating" simply means that rating is low and irrelevant.

| Group | Attributes |
|---|---|
| Physical | speed, acceleration, agility, strength, jumping, stamina, toughness |
| Passing | throwPower, accShort, accMid, accDeep, throwOnRun, decisionMaking, pocketPresence, playActionFake |
| Ball carrying | vision, elusiveness, breakTackle, ballSecurity |
| Receiving | routeRunning, release, hands, contestedCatch |
| Blocking | passBlock, runBlock, leadBlock |
| Front 7 | passRushPower, passRushFinesse, blockShedding, runStop |
| Coverage / tackling | manCoverage, zoneCoverage, press, ballSkills, tackling, pursuit, playRecognition |
| Special teams | kickPower, kickAccuracy, puntPower, puntAccuracy, returning |

**Hidden traits** (true values 0–100): `workEthic, injuryProneness, consistency, bigGame, coachability, character`, plus the makeup traits `leadership, ego, loyalty, toughness, competitiveness` (built; see MVP status).
**Hidden development parameters:** `potential` (expected peak position overall), `peakAgeOffset`, `growthRate`, `declineRate` (built as `Player.dev = { peak, growth, decline }`).
**Hidden FA preferences:** weights on `money, contender, role, loyalty, climate`.

### 2.3 Core entities (abridged)
```ts
interface Player {
  id: PlayerId; first: string; last: string; birthSeason: number;
  pos: Position; archetype: ArchetypeId; college: string; smallSchool: boolean;
  measurables: Measurables;            // TRUE: height, weight, arm, hand, 40, 10-split, vert, broad, 3cone, shuttle, bench
  measured: Partial<Record<MeasurableKey, 'combine' | 'proDay'>>;   // publicly known once measured
  listed: { height: number; weight: number };  // pre-combine college listing (can be inflated)
  truth: {
    ratings: Ratings; potential: number; traits: HiddenTraits;
    dev: DevParams; prefs: FaPrefs;
    tapeIllusion: Partial<Record<InfoGroup, number>>;   // league-wide shared misread (see §4)
  };
  status: 'prospect' | 'active' | 'freeAgent' | 'retired';
  teamId: TeamId | null; roster: 'active' | 'practice' | 'ir' | null;
  contractId: ContractId | null; injury: Injury | null;
  draft: { season: number; round: number; pick: number; teamId: TeamId } | null;
  experience: number;                  // accrued seasons
}

interface Team {
  id: TeamId; city: string; name: string; abbrev: string; colors: [string, string, string];
  conference: 0 | 1; division: 0..3;  stadium: { roof: 'open' | 'dome' | 'retractable'; climate: Climate };
  market: 'small' | 'mid' | 'large';
  staff: { oc: StaffId; dc: StaffId; devCoach: StaffId; scouts: StaffId[] };
  gm: AiGmPersonality;                 // AI teams: BPA vs need, risk tolerance, trade frequency, biases
  mode: 'contend' | 'retool' | 'rebuild';  // recomputed each offseason and at the deadline
  depthChart: DepthChart; gamePlan: GamePlan; scoutingBudget: number;
}

interface Contract {
  id: ContractId; playerId: PlayerId; teamId: TeamId; signedSeason: number;
  years: ContractYear[];               // one per season
  signingBonus: Money;                 // prorated across ≤5 years
  kind: 'rookie' | 'veteran' | 'tag' | 'minimum';
  fifthYearOption?: { exercised: boolean; salary: Money };
}
interface ContractYear { season: number; base: Money; guaranteedBase: Money; rosterBonus: Money; proration: Money; }

interface DraftPick { id: PickId; season: number; round: 1..7; originalTeamId: TeamId; ownerTeamId: TeamId; overall?: number; }

interface Staff { id: StaffId; role: 'oc' | 'dc' | 'dev' | 'scout'; name: string; skill: number;
  specialty?: PositionGroup[]; bias?: ScoutBias; scheme?: SchemePref; salary: Money; teamId: TeamId | null; }

interface Game { id: GameId; season: number; week: number; homeId: TeamId; awayId: TeamId;
  playoffRound?: 1..4; neutral: boolean; seed: number; weather?: Weather;
  result?: { home: number; away: number; ot: boolean }; decisions: CoachDecision[] }
```

### 2.4 Perception storage
Per `(teamId, playerId)`, the model tracks:
- `mean[k]` for each tracked quantity: the ~12–16 attributes relevant to the player's position, plus potential and the 6 traits. Stored quantized as `Uint8`.
- `var[g]` for each of **6 information groups** (`physical, technical, mental, potential, character, durability`), stored as `Float32`. Variance is tracked per group rather than per attribute because information sources inform groups, not individual attributes.

This comes to roughly 32 teams × ~3,500 tracked players × ~46 bytes ≈ **5 MB** in memory, stored in IndexedDB as one blob per team. Retired players are dropped from the tracked set. It's affordable, and it gives AI teams a genuine independent view of every player.

### 2.5 Games, stats, and logs
- **Box score + drive summaries:** stored for every game, permanently.
- **Play log:** plays are stored as compact structured events (about 12 numbers each, around 6 KB per game). Text is rendered lazily in the UI, so no strings are built during sims. All play logs are kept for the current season. For older seasons, only the user's games and playoff games are kept. The retention limit is configurable.
  - *MVP:* play logs are text lines and are recorded **only for the user's games**. Other games (playoffs included) keep the box score, drives and scoring summary, which is all their game pages show, so the sim skips building log strings for them.
- **Player game stats:** kept for the last N seasons (configurable). **Season and career aggregates** are kept forever.
- **Replays:** a game's seed plus recorded coach decisions plus a snapshot hash of its inputs is enough to reproduce it. That's useful for debugging even though the UI doesn't depend on it.

---

## 3. Procedural generation

- **Names:** first- and last-name frequency tables (census-style common names) drawn with a seeded weighted choice. Real players can't be reproduced intentionally, and incidental matches with common names are unavoidable and fine.
- **Cities and teams:** fictional city names built from morpheme grammars (`Port ___`, `___ Falls`, `New ___`, `___ton`, and so on), nickname pools (animals, occupations, weather, and so on) filtered against a blocklist of real pro team nicknames, and color palettes generated in OKLCH with a minimum contrast check. The league and championship names are also generated. No "NFL", "Super Bowl", or real marks appear anywhere.
- **Players:** each position has **archetypes**, each with attribute means and a covariance structure. Examples: QB = Pocket Passer / Field General / Dual-Threat / Gunslinger, WR = Deep Threat / Possession / Slot. Generation order:
  1. Latent athletic factor → true measurables. Weight and height are drawn per position, and 40 time is correlated with speed.
  2. Measurables and archetype → attributes.
  3. Potential, traits, and dev params are drawn separately so they can be *uncorrelated* with current ratings. This is where sleepers come from.
- **Draft classes (yearly, ~450 prospects, 224 drafted):** each year draws a **position depth multiplier** (lognormal) per position group and a Poisson count of blue-chip talents, which produces deep and shallow years naturally. Each prospect also gets age (21–23, early entrant flag), small-school flag (higher uncertainty and larger shared misread), injury history, and a public **consensus rank** (see §4.5).
- **Initial league:** players are generated directly (one season before `startSeason`, then played through a full AI season and offseason; see MVP status) across ages 21–35 with ratings consistent with the age curves, plus contracts and cap situations consistent with value. The **longevity harness** (§7.3) then checks that this initial state is close to the steady state the offseason loop converges to. If it isn't, we fix either generation or progression.

---

## 4. Hidden truth vs. perceived truth (the core system)

### 4.1 Model
Every team holds a Gaussian belief about every tracked player: `N(mean, var)` per quantity. Beliefs update from **observations**, each of which has a source-specific noise level and bias:

```
observation = truth
            + sharedBias(source, player)   // "tape illusion": the whole league sees it (college sources only)
            + scoutBias(scout, attrGroup)  // this scout overrates athleticism, small-school guys, etc.
            + N(0, σ_source² / skill)      // random error; better scouts → smaller
```
Updates are conjugate (Kalman) updates: `mean ← (mean/var + obs/σ²) / (1/var + 1/σ²)`. Each offseason, a **predict step** inflates variance because players change, and the truth drifts with development. As a result, estimates of a player who just made a big jump lag behind reality.

### 4.2 Why busts and sleepers emerge naturally
If every team's error were independent, the *league consensus* would be close to the truth, and top picks would rarely bust. The **shared "tape illusion"** term fixes this. Each prospect has a hidden per-group offset that affects every college-based observation (scouting, college film, and partially pro days) for every team. It does *not* affect NFL game film or in-house practice. So:
- A prospect whose tape flatters him is overrated by the whole league and goes too high. He becomes a **bust**, and that gets revealed over his first 1–3 seasons as NFL film accumulates.
- A small-school player with a negative illusion is a **sleeper**.
- Development randomness (work ethic, coaching, snaps) is a second, independent source of busts and booms.
- Teams that invest in cross-checking with multiple scouts, interviews, and pro days can partly cut through their own scouts' biases. The shared illusion, by contrast, only yields to direct observation after the draft.

### 4.3 Information sources

| Source | Who | Informs | Noise | Notes |
|---|---|---|---|---|
| Consensus prior | all teams, free | all groups (weak) | high | Public draft rankings/"hype." Sets the starting belief. |
| College scouting | teams that allocate scouting | physical, technical, mental, potential | med; scout skill and specialty | Budget-limited. Subject to shared illusion and scout bias. |
| Combine | all teams | measurables (**exact, public**), physical (strong) | low | Some prospects skip or skip drills. |
| Pro day | all teams | missing measurables, technical (weak) | med | |
| Interviews | limited slots per team | character, work ethic, coachability | med | The main way to learn character traits pre-draft. |
| Game film (NFL) | all teams, automatic | per-play grades → all on-field groups | ∝ 1/√snaps | See §5.8. Luck makes film noisy. |
| Pro scouting | allocated | same as film, better | med | For trade and FA targets. |
| Practice / time on team | own team only | everything incl. traits, durability | low, accumulates weekly | This is why a 5-year vet is well known and a rookie still isn't. |
| Medical | on trade/sign | durability / injury proneness | med | Physicals before signing and trades. |

### 4.4 Display rules
- **No true numbers are ever displayed.** Each attribute is shown as an **80% range** (`mean ± 1.28σ`, clipped), plus a letter grade for the midpoint and a **5-dot confidence** indicator driven by σ.
- Overall and potential are shown as letter grade ranges (for example "B- to A-"). Position overall is computed from the estimated attributes, with σ propagated through the weights.
- A hidden trait is shown as **text signals** once its σ drops below a threshold ("Scouts rave about his work ethic", "Durability concerns"). Signals can be wrong, since they come from the posterior mean, and they firm up as confidence rises.
- Measurables are displayed exactly once measured. Unmeasured ones show the (possibly inflated) college listing, marked "listed".
- Stats are the truth about what happened. They're visible to everyone, and they're a legitimate way to draw your own conclusions.
- Truth is only visible in a **dev-only "god mode"** that is stripped from production builds, unless you want it as a user-facing option (see Open Questions).

### 4.5 Scouting system
- **Scouts** are staff with `skill`, a `specialty` (position groups, which reduce noise), and an optional **bias** such as `overvaluesAthleticism`, `bigSchoolBias`, or `undervaluesSize`. Biases are hidden, but the user can infer them over time by comparing scouts' reports to how players turn out. A "scout track record" screen supports this.
- **Budget:** each team has scouting points per season, split between college and pro scouting. Scouting runs **year-round**. The draft class is generated right after the previous draft, and points are allocated weekly during the season.
- **Allocation levels per prospect:** Glance (1 pt) / Full Evaluation (3 pts) / Cross-check with a second scout (3 pts). The user chooses who and at what level, and optionally which scout.
- **Pre-draft phase:** combine (public), pro days (public), and **interview slots** (limited, e.g., 20 per team), plus top-30-style visits.
- **Big board:** user rankings, tiers, notes, tags, and filters. There's also a "compare with consensus" view.
- **AI teams** allocate scouting heuristically, concentrating on their draft range, positional needs, and a personality-driven number of "sleeper hunts."

### 4.5a What's built (stateless version)
Scouts sit on top of the hash-based perception model (MVP deviation §0). There are no Kalman updates, so each piece is a term in `infoLevel` / `perceivedAttr`.
- **Scouts** (`engine/scouts.ts`, `League.scouts`, user club only). Each has hidden `skill`, an optional `specialty` (QB / skill / OL / DL / LB / DB) and an optional hidden `bias` (overrates athletes, overrates polish, overrates upside, loves small-school players, or harsh on everyone). You employ up to 4 and start with 3 inherited from the previous regime. Salaries count against the coaching-staff budget, which in owner mode is also the staff cost line. Each league year a new group of 10 comes onto the market, and deals run down (you can extend a scout, or let him go). Departed scouts stay in the list under `SCOUT_GONE`, because their past looks still shape our reads.
- **Looks.** Every point is a look by one scout (`Player.looks`, by scout id). Auto-scouting and the Best-fit option pick a specialist for the prospect's group, otherwise whoever has looked least, so it cross-checks. A look's info is `perPoint × quality`, where quality runs 0.55–1.45 with skill and ×1.5 for a specialist.
- **Bias.** Our combined read carries each scout's bias, weighted by his share of the looks (`userBiasShift`). More looks from the same man don't shrink it, but a second scout's looks dilute it. Each scout's own report (`scoutRead`) is shown on the player card with his full bias and his own noise draw, so disagreements are visible.
- **Workouts** (10 per class, 3 pts): +14 info, and our read sees past 35% of the shared tape illusion (the one pre-draft crack in §4.2). **Medicals** (15 per class, 1 pt): reveal durability and toughness. **Interviews** are unchanged.
- **Track record.** When the draft ends, each scout's read on every drafted player he looked at at least twice is logged (`League.scoutRecords`). The Scouts view lists them next to our read today, and once 3+ of his players have 2+ seasons it shows his lean: how far his reads ran high or low compared with the rest of the staff. Comparing against the staff cancels out normal development.
- **Pro scouting** (2 pts on another club's player) also goes through a scout, and his quality counts.
- **UI:** a Scouts view on the Scouting page (staff, reputation letter grade, track record, market), plus a scout picker, workout and medical buttons, and a Scout reports table on the player card.
- Not built: AI clubs' scouts, the Glance / Full / Cross-check levels, and interview slot limits.

---

## 5. Game simulation engine

### 5.1 Goals
- Every play is simulated internally. Outcomes are driven by player **matchups**, game plan, fatigue, weather, home field, and randomness.
- Target is **< 3 ms per game headless** (no log strings), so 10,000 calibration games run in under a minute.
- The engine is a **generator** (`function* simGame(input, ctx)`) that yields at coach-moment decision points. The worker driver answers with the user's choice, or with the AI default when coach moments are off. The engine stays pure and pausable, and with the same decisions the sim is deterministic.

### 5.2 Inputs
```ts
interface GameSimInput {
  home: TeamGameContext; away: TeamGameContext;
  weather: Weather; neutral: boolean; playoff: boolean; seed: number;
}
interface TeamGameContext {
  players: SimPlayer[];      // flattened TRUE effective ratings (truth × injury modifiers), typed arrays
  depthChart: DepthChart; gamePlan: GamePlan; staff: { ocSkill; dcSkill; scheme };
}
```
The sim uses **truth**. Perception only affects *decisions*, such as who you start and what plan you pick.

### 5.3 Game state machine
`KICKOFF → (PLAY)* → score/turnover/punt → KICKOFF …`, with quarters, the 2-minute warning, halftime, and overtime under modern regular-season and playoff rules. The clock model handles run-off distributions per play type, stoppages (incompletion, out of bounds, scores, penalties), timeouts, spikes, kneel-downs, and hurry-up tempo.

### 5.4 Play calling (AI coordinators executing the user's game plan)
1. **Offense:** situation (down, distance, field zone, score, time, active situational package) plus game plan weights produce a softmax over **play concepts**: `insideRun, outsideRun, power, draw, qbRun, quickPass, intermediate, deepShot, screen, playAction, rpo`. Personnel and formation are chosen per concept.
2. **Defense:** the DC plan produces a **front** (base or nickel or dime), a **coverage shell** (`C0, C1, C2, C3, C4, C6, 2-man`), a blitz yes/no, and the opponent-focus modifiers.
3. A config-driven **concept × coverage interaction matrix** encodes rock-paper-scissors. Deep shots beat single-high/C0 and struggle vs. C2/C4. Screens punish blitzes. Play action punishes run-keyed defenses. This matrix is the main lever that makes game plans *matter* without letting any one plan dominate.

### 5.5 Play resolution
**Pass play:**
1. **Protection:** time-to-pressure ~ lognormal, parameterized by the pass-block composite of OL/TE/RB versus the pass-rush composite (individual OT-vs-EDGE matchups plus interior, plus extra blitzers minus chips). This is compared to the concept's required time (quick 2.2s … deep 3.3s, +0.4s for play action).
2. **Pressure branch:** sack probability comes from pocketPresence, speed, and strength. Otherwise the QB throws it away, throws hurried (accuracy penalty), or scrambles.
3. **Separation:** each eligible target's openness = f(route/release/speed vs. assigned defender's man or zone skill, coverage matrix, double teams, safety help).
4. **Target selection:** a softmax over openness × route depth value, with **temperature decreasing with decisionMaking**. Poor decision makers throw into coverage more often.
   - **Focal points:** the plan can feature up to 2 skill players (`GamePlan.featured`). A featured receiver's base target share is multiplied, and the QB's aversion to throwing them the ball when covered is damped, so they draw more targets at a lower catch rate and a higher INT risk. A featured RB takes a larger share of carries (and so more injury exposure). Once a featured player passes a touch threshold in a game, the defense rolls coverage toward them, which lowers their openness and, at a reduced scale, their run edge. All knobs are in `cfg.sim.featured`. AI plans feature nobody for now.
5. **Throw:** `P(complete) = logistic(base[depth] + acc[depth] + openness + hands − pressurePenalty − defender ballSkills + weather)`. INT probability rises with tight windows, poor decisions, and inaccuracy. Drops are possible.
6. **YAC:** heavy-tailed, from elusiveness/speed/breakTackle vs. tackling/pursuit, with a small breakaway chance.

**Run play:**
1. **Box count** from the defensive front and the "key on run" setting.
2. **Line yards:** blocking at the point of attack (OL/TE/FB runBlock vs. DL/LB runStop/blockShedding) produces a stuff / normal / good outcome.
3. **Second level:** RB vision, elusiveness, and breakTackle vs. LB/S tackling and pursuit. A **mixture model** covers stuffs (≤0), normal gains, and an explosive lognormal tail gated by speed vs. safety pursuit.
4. Fumbles come from ballSecurity vs. the defenders' strip ability.

**Special teams:** FG and XP success by distance, kicker power and accuracy, wind, and pressure. Punts cover distance and hang, return, and touchback. Kickoffs follow modern touchback rules. Returns use returning and speed vs. coverage. Blocked kicks are rare.

**Also modeled:**
- **Penalties:** base rates by type (false start, holding, DPI, offside, and so on), modified by discipline (a derivative of character and coaching) and crowd noise for road false starts.
- **Injuries:** per-play exposure by involvement × position × `injuryProneness` × fatigue. Severity is drawn from a distribution ranging from plays out to season-ending, and severe injuries can permanently reduce some attributes.

**Common matchup primitive:** `edge = (A − B) / cfg.matchupScale`, converted to a logit shift. Every constant lives in `config/balance.ts`.

### 5.6 Per-game variance layers
- **Form:** each player gets a per-game performance multiplier. Its SD scales inversely with `consistency`. `bigGame` shifts it in playoffs and in close, late situations.
- **Fatigue:** energy drains per snap (more with up-tempo opponents) and recovers on the sidelines. DL and RB rotate at thresholds, and fatigue scales effective ratings.
- **Home field:** crowd noise raises road false starts and slightly degrades communication, adding up to about +1.5 to 2 points of expected margin (calibrated).
- **Weather:** generated from stadium climate and week. Wind hurts deep passing and kicking, rain and snow hurt ball security and footing, and domes are neutral.

### 5.7 Coach decisions and coach moments
- **AI and default decisions** (4th down, 2-point tries, timeouts, kneel-downs, onside kicks) use a **win-probability table** that the calibration harness fits from our own simulated games. It starts as a heuristic table in phase 2 and is refit in phase 6. The game plan's `fourthDownPhilosophy` and `aggressiveness` shift the decision thresholds.
- **Point spread and O/U** (`sim/line.ts`): the pregame line is linear in each position's starter strength (overall plus the scheme-fit rating bonus the sim applies) and the coaching index, with per-position coefficients fit by least squares on 24,000 simulated games (`tools/fit-line.ts` → `cfg.sim.line.posK/totalK`; `line.test.ts` checks that it is unbiased and has slope ≈ 1). Against each matchup's Monte Carlo expected margin it's off by about 3 points RMS (game-to-game noise is about 14); it replaced two offense/defense unit averages whose hand-set weights overrated coaching (8.6 → 5.3 points per unit) and the offensive line and underrated receivers and corners, and whose total ran about 1.8 points high. The Watch screen builds it from the user's *perceived* ratings, so it never leaks true strength, and sets `GameSim.linePrior`. In-game, the spread is `expectedMargin` = lead + EP of the possession + prior × time left. The scoreboard win prob and the coach-moment odds are both derived from it. Headless and AI games keep `linePrior = 0`.
- **Coach moments (optional):** at 4th downs in a configurable leverage band, 2-point decisions, halftime adjustments (swap plan emphasis, focus), and end-of-half timeout and clock choices, the generator yields `{ situation, options, aiRecommendation, wp }`, and the user picks one. They can be toggled per game, and the user can choose which moment types pause.
- A coach decision is recorded in `Game.decisions` so the game can be replayed.
- **Key-down play calls (added after the MVP; see §12).** When the user coaches a game with coach moments and play calls on, they call the play on their offense's 3rd/4th downs, red-zone snaps and two-minute drill (4th quarter only in a one-score game), and on the opponent's 3rd/4th downs and two-point tries. Offense calls: inside run, outside run, quick, intermediate, deep, screen, play action. Defense calls: blitz, man, two-deep zone, stack the box, spy. A config matrix (`sim.calls.matrix`) gives each offense x defense pair an edge on the completion logit or run edge. Every row has a counter and every column a weakness (tested). The AI picks its side from its game plan and the situation and leans toward counters to what the user keeps calling (`adaptK`). Each option shows Monte Carlo odds against that mix (a forked RNG on a scratch copy of the game, so estimating never changes the game). The play-by-play explains each called matchup afterwards.
- **Win probability** (`sim/wp.ts`) is an exact recursion over the drives left rather than the fitted table above. Each drive ends in a TD, a made FG, or nothing. Odds for the drive in progress come from field position, down and distance (`cfg.sim.wp.driveTd/driveFg`, fit by `tools/fit-wp.ts` on 6,000 AI games), and later drives use a typical start. Each half is its own chain of drives: at halftime possession resets to the second-half receiver (the team that kicked off the game), and a half's last future drive gets `lastDriveOdds` of a fresh drive's odds. Before these fixes the model ignored down and distance, so the offense's odds crept up about 0.5% a snap and fell about 2.2% on 4th down (a sawtooth). It also ran the whole game as one chain, which gave the opening receiver of an even game about 55%. Now it's 50%, snap-to-snap drift is under 0.03% on 1st–3rd down, and live log loss fell in every quarter (Q1 0.503 → 0.471, last five minutes 0.180 → 0.162). The end of the half scales them down, the scorer picks kick or two, and a trailing offense can refuse to settle for 3. The number of drives left comes from the clock, with a burn for a leading offense late. The spread tilts every drive's odds. All parameters were fit to simulated drives in `cfg.sim.wp`, and `tools/wp-check.ts` checks the reliability (predicted vs actual win rate by bucket). It replaced a normal model on the margin, which called late one-score leads 99%+ that the leading team only won about 98.6% of the time. Live odds display as "<1%" or ">99%" and never as 0% or 100% until the game is over.
- **Halftime** is two adjustments, one for offense and one for defense. The options come from first-half stats (sacks and pressure, blitz rate faced, yards per carry and per attempt, their top receiver, QB rushing), and each is a tradeoff applied as per-side modifiers for the second half. Live plan adjustments during a game edit that game's copy of the plan. The quarter breaks pause for a scouting report.
- **A coached game survives navigation and reloads.** The running `GameSim` is held in the store, outside React. `league.live` holds `GameSim.snapshot()`: the plain fields plus the RNG's exact state. It's refreshed on each save, throttled while playing, and written immediately at decisions, pauses and when leaving the page. On load, the snapshot is restored onto a freshly built sim for the same game, so the game continues exactly (tested through a JSON round-trip). A version mismatch discards it. While `league.live` is set, `act`/`runAsync` refuse changes (trades, signings, cuts, sims, plan edits) unless the caller passes `{ inGame: true }`. Only settings, event choices and finishing the game do. A live banner, a Dashboard nav indicator and a "Resume game" button replace the sim controls until then.
- Headless and AI-vs-AI games take none of these paths, so calibration output is unchanged. Recorded decisions (`Game.decisions`) are still not stored. Replays are deterministic given the same decisions, but nothing records them yet.

### 5.8 Outputs
- **Structured play events:** a compact record per play, used for PBP text, drive summaries, and watch mode.
- **Box score:** team totals plus a full player stat line (passing, rushing, receiving including targets and YAC, defense including pressures, TFL, and PD, kicking, punting, returns, and **OL pressures and sacks allowed**, snaps).
- **Per-play grades:** each involved player gets a performance residual per info group, which accumulates into **film observations** for perception (§4.3). This is noisy because outcomes are noisy, so a player can have a lucky season on film. This is intentional.
- **Watch mode:** the UI streams already-computed play events with a speed control, scoreboard, drive chart strip, and live WP. With coach moments on, the sim advances lazily between pauses, so the future isn't precomputed.

---

## 6. Season loop, player lifecycle, and front office

### 6.1 Phases
```
REGULAR_SEASON (weeks 1–18, trade deadline after week 9)
→ PLAYOFFS (7 per conference, 1-seed bye; WC, DIV, CONF, CHAMPIONSHIP)
→ AWARDS (MVP, OPOY, DPOY, OROY, DROY, Comeback, All-League 1st/2nd team)
→ RETIREMENTS
→ PROGRESSION (aging and development, annual; see §6.3)
→ RE_SIGN (extensions, franchise tag, 5th-year options)
→ FREE_AGENCY (day-by-day ticks, then a trickle)
→ PRE_DRAFT (combine → pro days → interviews/visits)
→ DRAFT (7 rounds, live draft room) → UDFA signing
→ TRAINING_CAMP (small dev tick, camp battles, big own-team info boost on rookies, cuts to 53, practice squad)
→ next REGULAR_SEASON (new draft class generated at the start of the season for year-round scouting)
```
Each phase is a module in `engine/season/phases/` with `enter`, `tick`, and `canAdvance` functions. The worker's phase runner drives these modules and reports progress.

### 6.2 Schedule, standings, and history
- **Schedule** follows the real formula: 6 division games, 4 vs. a rotating same-conference division, 4 vs. a rotating other-conference division, 2 same-place same-conference, and 1 same-place 17th game. Weeks are assigned across 18 weeks with byes in weeks 5–14. The week assignment is a constraint problem, which I'll solve with a randomized greedy approach plus backtracking and test heavily. This is flagged as a risk.
- **Tiebreakers:** the full division and wild-card procedures (head-to-head, division, common games (min 4), conference, SOV, SOS, … then a seeded coin flip), including the multi-team elimination rules. These get dedicated table-driven tests.
- **History:** champions, awards, season standings, the user's franchise timeline, a transaction log, career stats, and a Hall of Fame (formula-based).

### 6.3 Development, aging, injuries, and retirement
- **Annual change per attribute:** `Δ = growth(age − peakAge(pos) − offset) × (potential gap) × f(workEthic, coachability, devCoach, snaps) + noise`.
- **Age curves by attribute group:** physical attributes peak early and decline first, while mental attributes peak later and decline last. Peak ages are set per position in config (roughly RB 25, WR 26–27, QB 29–30).
- There's a small in-season growth tick for young players with snaps.
- Severe injuries can permanently reduce speed and agility.
- **Retirement:** probability from age, overall decline, contract status, injury history, and "no market" status for aging FAs.

### 6.4 Contracts and cap
- **Cap hit** = base + proration + roster bonus. **Proration** = signing bonus ÷ min(years, 5).
- **Cutting a player:** dead money = remaining proration + remaining guaranteed base. A **post-June-1 designation** splits it across two seasons.
- **Trading a player:** the remaining proration accelerates to the *trading* team's cap, matching the real rule. This also closes a class of exploits.
- **Salary retention in trades:** the trading team may keep a share (`CONFIG.trade.retainShares`: 25/50/75/100%) of the player's *current-season* base. Real teams do this by converting that base into a bonus they pay before the trade. It lands on the sender's cap as dead money this year, the receiver carries the rest (`baseCut`, which clears at rollover), and later seasons are unchanged. The receiving AI adds `retained × contractK` to the player's value, so cap room buys value at the same rate as any contract surplus. For now only the user can retain: the AI refuses to retain on players it sends. Morale reads annual pay (base + proration), not the cap hit, so neither a restructure nor retention looks like a pay cut.
- **Restructure:** convert base to signing bonus and reprorate over the remaining years (max 5). Void years are optional/later.
- **Franchise tag:** one year at max(top-5 average at the position, 120% of prior salary). Limited to once per team per year.
- **Rookie wage scale** by pick slot, 4 years, with a 5th-year option for 1st-rounders.
- **Minimums** by experience. The cap grows each year (config). Rollover of unused cap is on by default.
- The **hard cap** is checked on every transaction, and each team's cap sheet shows 5 years forward.
- All of this is **pure functions with exhaustive unit and property tests**. For example, the total cash paid always equals the sum of annual cap charges plus dead money over the contract's life.

### 6.5 Free agency
- **Market value** of a player is the average perceived value across teams: what "the league" thinks he's worth. Each agent's asking price derives from it, adjusted by age and position.
- **Player utility for an offer:** `money (AAV + guarantee weight by age/risk aversion) + contender × w + expectedRole × w + loyalty (own team) + climate`. The weights are hidden, but the agent gives coarse hints ("wants to win now", "chasing guaranteed money").
- **Process:** during FA days 1–10, each day AI teams bid based on need, perceived value, cap space, and mode. Players accept when the best offer's utility exceeds a reservation level that decays over time. After day 10, remaining FAs trickle through the rest of the offseason and the season.
- **Re-sign window:** before FA, the user can extend players or tag them. Willingness depends on mood (role, team success, how the negotiation went).
- **Waivers:** cut players go through a waiver wire with priority by standings.

### 6.6 Trades and AI valuation
The **value of an asset to team T** is computed from *T's own perception*:
```
V_player = Σ_years  disc(y, mode) × [ fieldValue(perceivedOVR_y, pos) × need(T, pos) − capCost_y × capTightness(T) ]  − replacementValue
V_pick   = pickValue(expectedSlot) × disc(years out)   // expected slot from T's perception of the original owner's strength
```
- **Field value** is convex in overall, so stars are worth far more than the sum of depth players (`(ovr − repl)^k`, k > 1).
- **Team mode** determines the time discount: contenders weight this season heavily, and rebuilders value youth, picks, and future cap space.
- **Uncertainty-aware:** an AI team values incoming players at a lower confidence bound (`mean − λσ`) and its own players at the mean. It knows its own guys better, so it's naturally wary of players it hasn't scouted. This is the defense against information-asymmetry and "lemon" dumping.
- **Acceptance:** `V_in − V_out ≥ max(minMargin, pct × V_out)`, plus hard constraints: cap compliance after the trade, roster min/max, positional minimums (e.g., at least 2 QBs), the deadline, and no trading picks beyond 3 years out.
- **Determinism:** the same offer on the same day always gets the same answer, so re-submitting can't reroll a "yes." A mild negotiation fatigue applies after many rejected offers.
- **Counter-offers:** a bounded greedy search over both rosters for the smallest change that makes the deal acceptable (ask for one more asset, or remove one of its own). "What would it take for X?" builds a package from your assets.
- **AI-initiated trades:** each week, AI teams scan for need-fits against the user's trade block and surplus, and AI-AI trades happen at a low rate. Win-win trades are possible because the teams' perceptions and needs differ. (Built: AI offers to the user are events; AI-AI trades are in `engine/ai/moves.ts`, see MVP deviations.)
- **Pick value model:** it starts as a smooth exponential curve in config. In phase 4, `tools/pickvalue.ts` fits the **expected career surplus value by slot** from long simulations and writes a generated table, so the chart matches *our* talent distribution rather than a borrowed one.

**Exploit test suite (required):**
1. **Quantity for quality:** several depth players for a star is rejected.
2. **Junk plus one decent asset for a star:** rejected.
3. **Cap dump:** a bad contract without compensation is rejected, and the price to attach it is sensible.
4. **Future picks when you're good:** the AI discounts by the expected slot and doesn't treat all future 1sts equally.
5. **Lemon dump:** a player the AI hasn't scouted is discounted.
6. **Resubmission:** the same offer repeated returns an identical result.
7. **Trade-then-cut cap abuse:** dead money lands correctly.
8. **Roster-breaking trades:** trading away the AI's last QB, or trades that go over the cap, are rejected.
8b. **Salary retention:** retaining raises the AI's value by at most `retained × contractK`. A bad contract with only 25% retained is still negative value. The AI never pays retention itself, and shares off the allowed steps are rejected.
9. **Exploit bot (`tools/exploit-bot.ts` plus a CI-sized test):** a hill-climbing agent searches for trades the AI accepts, maximizing the *AI's own* valuation of the bot's gain. Over a simulated season, the bot's gain is asserted to stay under a bound. The only allowed edge is legitimately better information, which is the point of the game.

### 6.7 AI GM behavior (per team, driven by personality)
- **Mode selection:** based on perceived roster strength, age curve, cap, and QB situation.
- **Depth chart:** best perceived players, with situational packages.
- **Game plan selection:** built to fit the team's own personnel, with opponent tweaks.
- **Draft board:** perceived value adjusted by positional value (QB > EDGE > OT > CB > WR … > K/P), with a need blend by personality (BPA vs. need) and risk tolerance (floor vs. ceiling).
- **Draft-day trades:** an AI team trades up when the gap between its top target and its next alternative exceeds the pick value cost. Teams trade down when their board is flat.
- **Other decisions:** re-sign, tag, cut, and restructure choices, plus FA bidding and trade behavior.

---

## 7. Calibration harness

### 7.1 Game-level (`npm run calibrate`)
This sims N games (default 10,000) between generated league teams using AI game plans and reports each metric against its target band. Two versions exist:
- `test/calibration.test.ts`: a smaller version (~1,000 games, wider bands) that runs in the main suite.
- `npm run test:calibration`: the full version with strict bands.

The CLI supports config overrides (`--set sim.pass.baseComp=0.61`) and parameter sweeps.

**Initial target bands** are approximate recent-era (≈2019–2024) league-wide averages, from memory. **These need to be verified against published season stats before being locked in.** They are per team-game unless noted.

| Metric | Target | Band |
|---|---|---|
| Points | ~22.5 | 20.5 – 24.5 |
| Offensive plays (incl. sacks) | ~63 | 60 – 66 |
| Total yards | ~335 | 310 – 360 |
| Yards / play | ~5.35 | 5.0 – 5.7 |
| Dropback share of plays | ~59% | 55 – 62% |
| Completion % | ~64.5% | 62 – 67% |
| Gross yards / attempt | ~7.0 | 6.6 – 7.4 |
| INT % of attempts | ~2.3% | 1.9 – 2.7% |
| Sacks | ~2.4 | 2.0 – 2.8 |
| Rush yards / carry | ~4.3 | 4.0 – 4.6 |
| Turnovers | ~1.3 | 1.1 – 1.6 |
| Accepted penalties | ~6 | 5 – 8 |
| 3rd-down conversion | ~39% | 36 – 42% |
| Red-zone TD % | ~56% | 50 – 62% |
| FG % / XP % | ~85% / ~95% | 81–89 / 92–97 |
| Punts | ~4 | 3.3 – 4.7 |
| 4th-down attempts / conversion | ~1.5 / ~52% | 1.0–2.2 / 45–60% |
| Home win % (per game) | ~55% | 52 – 58% |
| Overtime games | ~5.5% | 3.5 – 8% |
| One-score games (margin ≤ 8) | ~48% | 42 – 55% |
| Margin = 3 / = 7 | ~15% / ~9% | 11–18 / 6–12 |
| SD of margin around expected margin | ~13.5 | 12.5 – 14.5 |

**"Talent matters, but not deterministically":** each team gets a **pre-game power rating** from truth-based composites. The harness then checks:
- the win-probability vs. expected-margin curve (roughly: favored by 3 → 59%, 7 → 75%, 10 → 80%, 14 → 90%),
- that the better team by power rating wins about 65–70% of games,
- that the top quartile beats the bottom quartile about 80–85% of the time.

### 7.2 Season-level
- The SD of team win totals should be about 3.0–3.3.
- Most seasons should have 1–3 teams with 13 or more wins, and 0–17 or 17–0 teams should be vanishingly rare.
- League leader ranges: passing yards 4.5k–5.3k, rushing 1.5k–2.0k, receiving 1.6k–1.9k, sacks 15–20, INTs 6–9. League average passer rating is about 88–93.

### 7.3 Longevity (`npm run longevity`)
This sims 30 seasons headless with full offseasons, using AI for all teams. It asserts **no drift** in:
- the league-average overall by position,
- the age distribution,
- the number of 90+ players,
- cap utilization,
- roster sizes,
- the FA pool size,
- the retirement and rookie balance,
- the rate of draft busts (share of 1st-rounders who become multi-year starters: ~55–70%) and of late-round starters.

### 7.4 Game plan balance (phase 6)
A search over game plan space for equal-talent teams must not find a plan that beats the default AI plan by more than about 5 percentage points of win rate. There are also directional tests. For example, a higher blitz rate should lead to more sacks *and* more explosive plays allowed, and "double the WR1" should reduce WR1 yards and raise others' yards.

---

## 8. UI screens

The screens are dense and data-first, in the spirit of ZenGM/OOTP, with polish coming later.

| Screen | Contents |
|---|---|
| Saves | New league wizard (seed, team pick, options), load, delete, import/export |
| Dashboard | Record, next game, inbox/news (trade offers, injuries, contract demands), cap summary, phase-aware "Advance" control |
| Roster / Depth chart | Active, PS, and IR tabs. Drag-to-reorder depth by slot. Perceived grades with confidence. |
| Player card | Bio, measurables, attribute **ranges + confidence**, trait signals, stats, contract, injury history, scouting reports (by scout), trade value hint, "your room at this position" fit panel for players outside your team. Your own players get a **Trade interest** tab: the 5 teams that value him most (`tradeInterest`, same points as the builder), whether he'd start, cap fit or the retention needed to fit, a roster-full flag, and an Offer button that deep-links into the builder (`/trade?team=&give=&retain=`) |
| Scouting | Budget, scouts, allocation queue, prospect list, consensus vs. our board, scout track records |
| Big board / Draft room | Rank/tier/notes/tags, live draft ticker, on-the-clock UI, pick trade offers, pick value calculator |
| Trade center | Build a trade, AI response and counter, trade block, incoming offers, "what would it take", team-needs bar (filters the block), trade history (`league.trades`: every `executeTrade` snapshots both sides with contracts and ages at the time; traded picks are stamped with the player they became at the draft; filterable by team, and AI-AI trades will appear once they exist) |
| Free agency | Market list, offer builder (years, base, guarantees, bonus), day ticker, cap impact preview, team-needs bar (filters the market) |
| Cap / Contracts | 5-year cap sheet, cut/restructure/tag with dead-money previews |
| Game plan | Sliders and weights, opponent scouting report (their tendencies), focus choices, situational packages, coach-moment settings |
| Game center | Box score, drive summaries, PBP log, **watch mode** with speed control and WP chart, coach-moment dialogs, key-down play calls with odds, live adjustments, live scouting report |
| Standings / Schedule | Division and conference standings with tiebreak explanations, schedule, playoff bracket |
| Power rankings | Media consensus ranking by week with movement, record, schedule-adjusted margin (capped SRS), SOS, and the media roster rank. The preseason roster read (`perceivedStrength` from `MEDIA`) is shrunk toward results as games are played (`engine/season/power.ts`, knobs in `cfg.powerRankings`). It's recomputed on demand, not stored, so past weeks are re-ranked with current rosters. |
| Team stats | User team vs. opponents with league ranks, game log, per-player stat tables. Built from the current season's box scores (`engine/season/team-stats.ts`), so traded players' lines split by team. Past seasons aren't shown because box scores aren't kept. |
| League | Leaders, stats tables, awards, transactions, history, franchise history, Hall of Fame |

---

## 9. Build phases

Each phase ends in a runnable state with tests passing. Checkboxes get updated as work lands.

I've refined your suggested order in three ways:
- A thin Phase 0 scaffolding pass comes first.
- Perception *types and storage* land in Phase 1, even though the scouting gameplay waits until Phase 4, so the data model doesn't have to be retrofitted.
- Your Phase 5 is split in two because it's the largest.

**Multi-sport rewrite:** phases R0–R8 are in §16.6. On the rewrite branch they take priority over the football phases below.

### Phase 0: Scaffolding
- [ ] Vite + React + TS strict + Tailwind v4, ESLint (engine purity rules), Prettier, Vitest projects (engine/node, worker/node+fake-indexeddb, ui/happy-dom)
- [ ] `engine/core`: seeded `Rng` (sfc32, named forks, normal/weighted/pick helpers), branded ids, Money helpers
- [ ] `engine/config/balance.ts` skeleton plus a `Config` type and per-league overrides
- [ ] Worker + Comlink skeleton, `useView`/`dispatch` plumbing, invalidation events
- [ ] `tools/` runner (tsx)

**Exit:** `npm run dev`, `npm test`, and `npm run lint` all pass. The RNG determinism tests are green.

### Phase 1: Data model and generation
- [ ] Model types (§2), including perception storage types
- [x] Positions, attribute vector, archetypes, position overall formulas (archetypes as rating tilts without covariance, derived rather than stored; see MVP status)
- [ ] Generators: names, cities/teams/colors, league structure (2 conferences × 4 divisions), players, initial contracts, staff
- [ ] Dexie schema, per-save DBs, save list, create/load/delete
- [ ] UI: new league wizard, team list, roster table (dev god-mode shows truth for now)

**Tests:** generation distributions (ratings by position/age, measurables realism, roster composition), determinism given a seed, overall formula monotonicity.

### Phase 2: Game sim and calibration harness
- [ ] Game state machine, clock, play calling from a default `GamePlan`, pass/run/special teams resolution, penalties, fatigue, form, weather, home field, basic injuries
- [ ] Generator-based engine with an AI decision hook (the coach moment seam exists now)
- [ ] Box score, player stats, drive summaries, compact play events, text log renderer
- [ ] Per-play grades emitted (consumed in phase 4)
- [ ] `tools/calibrate.ts` + calibration tests + WP table fitting (first pass)
- [ ] UI: exhibition game → box score and PBP log

**Exit:** all §7.1 bands pass in strict mode, and a game takes under 3 ms headless.

### Phase 3: Season loop
- [ ] Schedule generation, week sim with progress, standings, full tiebreakers, playoffs, championship
- [ ] Stats aggregation (season and career), leaders, awards, history, transaction log
- [ ] Stubbed offseason: retirement, progression/aging, a simple draft (random order of truth-ranked rookies) so multi-season play works
- [ ] `tools/longevity.ts` (development and aging drift checks)
- [ ] UI: dashboard, schedule/standings, playoff bracket, league leaders, history, game center list
- [x] UI: power rankings (media consensus by week, see §8)

**Tests:** schedule validity (every formula constraint, byes, no double-booking), tiebreak scenarios, playoff seeding, §7.2 season-level bands, 30-season drift.

### Phase 4: Perception, scouting, and draft
- [ ] Knowledge model (§4): priors, observations, Kalman updates, predict step, shared tape illusion, scout bias
- [ ] Info sources: consensus, college scouting, combine, pro days, interviews, NFL film (from per-play grades), practice, medical
- [ ] Scouts as staff, scouting budget, allocation, AI scouting heuristics
- [ ] **Views layer switch:** all player views now render perceived ranges, and god mode becomes dev-only
- [ ] Draft class generation with depth variance and consensus rank. Draft engine: AI boards, need, positional value. Draft-day pick-for-pick trades. UDFA.
- [ ] `tools/pickvalue.ts` fits the pick value table
- [ ] UI: player card v2 (ranges, confidence, signals), scouting screen, big board, draft room

**Tests:**
- estimates converge with information,
- own-team knowledge beats other teams' knowledge after N seasons,
- bust and sleeper rates land in band (§7.3),
- AI boards differ from truth and from each other,
- **a no-truth-leak test serializes every view DTO and asserts that no truth fields appear**.

### Phase 5a: Contracts, cap, and free agency
- [ ] Contract structures, cap hits, dead money, post-June-1 cuts, restructures, tag, rookie scale, 5th-year option, minimums, cap growth and rollover
- [ ] Re-sign window with player mood, FA market (preferences, AI bidding, daily ticks), waivers, practice squad, IR rules, cuts to 53
- [ ] UI: cap sheet, contract actions with previews, re-sign screen, FA screen

**Tests:** exhaustive cap math unit and property tests, a FA market sanity check (top FAs sign early and good players don't go unsigned), and longevity cap-utilization bands.

### Phase 5b: Trades and AI GM
- [ ] Trade valuation (§6.6), acceptance, counters, "what would it take", trade block, AI proposals to the user, AI-AI trades, deadline
- [ ] AI GM: team mode, depth charts, roster management, draft-day trade logic upgraded to include players and future picks
- [ ] `tools/exploit-bot.ts`
- [ ] UI: trade center, inbox offers, draft room trades with players and future picks

**Tests:** the full exploit suite (§6.6), valuation monotonicity (a better player or cheaper contract should never lower value), and mode behavior (rebuilders sell vets at the deadline).

### Phase 6: Game plans and coach moments
- [ ] Full `GamePlan` editor: balance, aggressiveness, tempo, 4th-down philosophy, blitz rate, coverage mix, concept weights, opponent focus, situational packages, focal points (featured skill players)
- [ ] Opponent scouting report (tendencies computed from their play events)
- [x] Coach moments (4th down, 2-pt, halftime adjustments), with toggles, plus key-down play calls with odds, live adjustments and quarter-break scouting (end-of-half clock choices still pending)
- [ ] Watch mode: streamed log, speed control, live WP chart, drive strip
- [ ] WP table refit, plus the AI OC/DC plan-selection upgrade

**Tests:** §7.4 directional and no-dominant-strategy tests, determinism of replays including coach decisions.

### Phase 7: Polish, saves, and performance
- [ ] Save management UX, export/import with gzip, schema migrations with tests, Web Locks multi-tab guard
- [ ] Performance pass: typed arrays in hot paths, profiling of week and offseason advance, virtualization everywhere
- [ ] Visual polish, team color theming, charts, keyboard navigation, accessibility pass
- [ ] Settings: difficulty levers (AI trade margin, AI scouting quality, user scouting budget), sim speed, coach-moment defaults
- [ ] Optional PWA/offline install

### Phase 9: Owner mode
See §14.7 for the checklist. The first slice (the books, game day, stadium, sponsors and forced sales) is in. The dark schemes and heat were cut after the fact (§14.4).

### Phase 10: Coaching staffs
See §15.9 for the checklist. The first slice (staffs, archetypes, schemes, the carousel, the Staff page and career hooks) is in.

### Phase 8: Player career mode
See §13.5 for the checklist. The first slice (QB/RB, the BitLife week, moments) is in.

### Performance budgets
| Operation | Budget |
|---|---|
| New league | < 2 s |
| Sim one week (16 games + AI daily tasks) | < 1 s |
| Full regular season | < 15 s |
| Each offseason phase | < 5 s |
| Main-thread tasks | never > 50 ms |

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Calibration takes many iterations | Build the harness *first* in phase 2 and keep every constant in one config with CLI overrides and sweeps. |
| Schedule week-assignment problem | Randomized greedy with backtracking, a retry with a new sub-seed, and heavy property tests. |
| Truth leaking to UI | Worker-only truth, a views layer, and a no-leak test. |
| Economy drift over decades | Longevity harness in CI (reduced size) from phase 3 onward. |
| Trade AI exploits | Uncertainty discount, convex values, hard constraints, exploit bot. |
| Scope creep | Phases have explicit exits. Nice-to-haves go in §12. |
| IndexedDB size growth | Retention policies for play logs and game stats, plus a storage usage display. |

---

## 11. Open questions for you

1. **Staff and job security:** should the user hire and fire coordinators and scouts, and should there be an owner with expectations who can fire the user? *Default: hire/fire staff yes (offseason), no owner or firing in v1.*
2. **God mode:** dev-only, or a user-facing "commissioner mode" that reveals truth and allows edits (and marks the save)? *Default: dev-only.*
3. **Rule fidelity:** is the default set (post-June-1 cuts, 5th-year options, waivers, practice squad, rollover) right? *Default: include those, and skip compensatory picks and void years in v1.*
4. **Preseason games:** skip them, or sim them for evaluating depth players as an info source? *Default: 3 simmed preseason games that only feed perception.*
5. **Difficulty settings:** do you want them exposed at league creation? *Default: yes, as a few levers (Phase 7).*
6. **Hosting:** only `npm run dev` locally, or deploy as a static site? *Default: static build that can be hosted anywhere. No deployment until you ask.*
7. **Number of user teams:** one user-controlled team, or allow controlling multiple teams in one league? *Default: one.*

## 12. Explicitly out of scope for v1
Multiplayer, real-world data of any kind, on-field graphics beyond a simple drive chart, snap-by-snap play calling (key-down calls are in, §5.7; player moments are in, §13), mobile-first layout (it should still be usable on a tablet), a college game mode, and custom rosters and editors (except via god mode).

## 13. Player career mode (added after the MVP)

A second way to play: you *are* one player, a QB or RB for now, instead of the GM and head coach. The AI front offices run every team, yours included (`userTeamId = NO_USER`, the path the generated prior season already uses). You control your player's week, off the field and on it. The tone is BitLife: short choices, meters, random life events and consequences, running across a whole career.

**Why QB and RB first.** Their decisions map onto dice rolls that already exist in `passPlay`/`runPlay`: pressure, then sack/scramble/throw-away/hurried; target selection; the run's stuff roll; the second level. Linemen don't have clean decision points. WR and the back seven are next and reuse the same staging (§13.3).

### 13.1 State
- `League.mode?: 'coach' | 'player'` (absent means coach) and `League.career?: Career` (`engine/career/career.ts`). `Career` holds the player id, meters, personal cash ($K, integer), weekly energy, this week's film study, lifestyle purchases, a career log and per-game read grades.
- **Meters (0–100).** *Coach trust* moves the depth chart: `autoDepth` adds `(trust − 50) · career.depthTrustK` to your depth score, so a trusted backup can win the job and a distrusted starter can lose it. *Locker room* (teammates), *fame* (media and endorsements) and *health* (wear; it feeds game form and recovery) are the others. Happiness is the player's existing `morale` (the §6 mood model), moved through `rememberMorale` so it fades like any other mood event.
- **Form.** `buildSimTeam` adds `careerForm(l, p)` to your SimPlayer's ratings for every game, played or simmed. It comes from health, happiness and film study (`CONFIG.career.form`). This is a flat constant, so it consumes no RNG.
- **Hidden truth still holds.** You never see your own true ratings. The UI shows your coaches' read (`viewer(l)` is your team in player mode), your media grade, and trend arrows on the attributes you've trained. Training changes truth; the stateless perception model follows it (with the §4 lag caveat).

### 13.2 The week (BitLife loop)
- **Energy.** Each regular-season and playoff week gives `career.energyPerWeek` actions (plus 1 with a personal trainer). Each offseason step gives `career.energyOffseason`: the re-sign period, the draft, and training camp. Unused energy recovers health.
- **Activities** (`engine/career/activities.ts`, all effects in `CONFIG.career`). Each is a data row: energy cost, cash cost, requirements, and an `apply(l, rng)` that returns the log line. Randomness forks `rng.fork('career', season, week, activity, n)`.
  - *Training:* position drills, weight room, speed work, film study on the next opponent (sharper reads in that game), extra time with the coaches (trust), recovery (health, and a chance to come back from injury a week early). A training gain is `rate · room^1.5` on the targeted attributes, where room is the distance to a soft ceiling at potential + `trainCeiling`. It has a per-attribute seasonal cap, so training can't outrun potential, and it slows decline after peak age instead of adding growth.
  - *Team:* host a team dinner, mentor a rookie (veterans only).
  - *Off the field:* media interview, endorsement shoot (needs fame), charity event, night out, family time. Several of these roll against hidden traits (character, for example), so like coach-mode events they reveal something about the player you control.
  - *Lifestyle purchases:* one-time buys with weekly upkeep: personal chef (health recovery), home gym (training ×), personal trainer (+1 energy/week), sports car, house (happiness, fame).
- **Ceiling (true potential) can move** (`adjustCeiling`, `CONFIG.career.ceiling`), but only before peak age, since from a year out progression resets potential to the overall. It goes up with a breakout season (season-average game grade ≥ 72 over 8+ graded games, which is about the top 15% of starting QBs and top 10% of RBs; ≥ 80 counts more), an elite offseason program (2 energy, $200K, once per offseason) or a veteran's mentorship. It goes down with off-field incidents and with making an injury worse by playing through it. Gains share a lifetime cap. It stays hidden: you see it through your coaches' ceiling grade and the log ("Scouts are rethinking how high your ceiling goes").
- **Money.** Each regular-season week pays `(salary + proration) / regularWeeks × career.takeHome` into cash, less upkeep. Cash can't go negative: a purchase or activity you can't afford is disabled.
- **Career events** (`engine/career/events.ts`) are player-perspective BitLife events that reuse `League.events` and the `EventModal`. `resolveEvent` routes `pc_*` ids there. Examples: agent calls, a teammate's party, a trash-talk bait, playing through pain, a coach asking you to take a pay cut, contract talks, a trade rumor, a young fan, a gambling friend. About one a week (`career.eventChance`), plus contract talks at the re-sign period.
- **Contracts.** The AI re-sign loop skips the career player. At the re-sign period, a contract-talks event carries the team's offer if it wants you (the same rule as AI re-signs). You can accept, hold out for more (the team may walk), or test free agency. In free agency, `resolveOffers` skips you, and the Home page lists your offers to accept. After free agency, "Call your agent" looks for a minimum deal with a team that has a need. Releases and trades by the AI happen to you as they would to anyone.
- **Retirement** is your call. The auto-retirement roll skips the career player, except at age 40.

### 13.3 In-game player moments (`engine/sim/moments.ts` + `GameSim`)
`GameSim.focus = { playerId, read, level }` turns them on (only the Play page sets it; headless and AI games never do, so calibration is untouched). `read` (0–1) is the player's read quality: awareness, plus film study on this opponent, plus experience. A moment is a `Decision` with a moment kind, an optional `timer` (seconds) and a `timeoutChoice`. The engine pauses mid-snap: the snap's state is kept in plain fields (`mid`, `stage`) so `snapshot()`/`restore()` still round-trip.

**Which snaps.** Every *key snap* where your player has the ball: 3rd/4th down, the red zone, and the two-minute drill in a close game (the `sim.calls` thresholds). The `level` setting adds a share of other snaps ("More": `moments.moreChance`) or all of them ("Every snap").

**QB**
1. *Pre-snap read / audible* (key snaps, and only when the look seems wrong for the call, or `audibleChance` of the time otherwise, so a key game is ~25–35 decisions rather than ~50). The OC's call (`pickOffCall`) and the defense's actual call (`pickDefCall`) are drawn first. You see the defense's *look*: the true call with probability `lookBase + lookRead·read − disguise`, where disguise comes from the defense's safety and linebacker awareness; otherwise a wrong look. The confidence label comes from your read quality, not from whether the look is right. Options: keep the call, or audible to quick, deep, play action, screen or inside run. Each is tagged by its `sim.calls.matrix` edge against the *look* you see. The snap then runs with the called-play matrix, like §5.7.
2. *Pocket* (when pressure comes). Step up and throw (lower sack chance, then a hurried throw and a read), scramble (sack risk falls with speed, and there may be no lane: `laneBase/Spd/Agi`), throw it away (intentional grounding `groundingChance` of the time from the pocket), or take the sack (short loss, small strip chance). The odds shown are the QB's feel from his own ratings against the rush.
3. *The read.* The top 3 targets for the concept, plus the checkdown. On a focus read the coverage also rolls per route (`readSpread`, centred slightly tight at `readRollMean`), because the engine's `openK` alone makes openness matter too little for reads to matter. Each target shows *perceived* openness (true openness + noise that shrinks with read quality and grows when hurried), depth, and a perceived completion % from the same logit. You can also throw it away or tuck and run (`tuckPenalty`, more inside the 10, small coverage-sack chance). The throw resolves on the target's *true* openness.

**RB**
1. *The hole* (key carries). Three lanes: the called hole, bounce outside, and the cutback. Each has a hidden lane quality `q = k·edge_lane − base + 0.8·L_shared + 0.6·L_own` (logistic draws), and it's stuffed when `q < 0`. The shared term correlates the lanes (a beaten line clogs everything), so picking the best of three isn't a free order-statistic bonus. The called hole keeps about the normal stuff chance. Bounce adds speed and a bigger loss when it fails. Cutback adds awareness (vision). You see each lane as Stacked / Muddy / Crease / Open, read with noise.
2. *Contact* (some carries that reach the second level). Lower the shoulder (strength and break-tackle vs. tackling; a few more yards or stood up for −1, slightly more fumble risk), juke (elusiveness and agility; a chance at extra yards, or lose 1–3), or secure the ball and go down early (−1). Every option costs something, so the moment isn't free yardage. Late in a half, you also choose to stay in bounds or get out.

**Timer.** Optional, on by default. Your read quality sets the seconds (`moments.timer`). A calm veteran gets more time than a rookie. When the clock expires, the `timeoutChoice` happens: you hold the ball too long (sack), or you go down.

**Grading.** Each moment records what you saw next to what the film shows (`MomentRecord`). It gets a *read grade*: good if your choice was within `moments.goodTol` of the best option's expected value **by the truth**, bad if a clearly better option existed. The grade is kept separate from the result, so a good read that ends in a drop still counts as good. The game's read grade and box-score line set that week's coach-trust change.

**Balance tests** (`sim/moments.test.ts`). No option type is the best answer more than 90% of the time for any moment kind. A sharper reader grades out better and throws fewer picks. The recommended read beats random choices. Snapshots taken mid-snap resume exactly. With `focus` unset, a game is byte-identical to before (the pass/run refactor keeps RNG order).

**Measured at the default level (key snaps, 300 games, one focus player).** QB always taking the recommended read: ~25 points a game at read 0.1 and ~26 at read 0.9, against 22.2 with no focus; INTs 0.76 → 0.59 a game. Random choices: ~15 points. RB recommended: 4.9 yds/carry against 4.5; random 4.4. "Every snap" is opt-in and stronger (QB ~27.5 points, RB ~6 yds/carry).

### 13.4 UI
- The start screen chooses **Coach & GM** or **Player career**. The player path generates the same league, then either *creates a rookie* (name, QB/RB, style, draft stock: once-in-a-lifetime, generational, first round, day two, day three or undrafted; the team comes from need, the contract from the rookie scale) or *takes over* an existing QB or RB. The two top stocks mirror the draft's top tiers: *once-in-a-lifetime* goes first overall as the phenom prospect (91–95 overall, 99 ceiling, +12 speed/strength/agility, starting fame 70), and *generational* goes in the top three (84–89 overall, 97–99 ceiling, +6 athletic, fame 55) (`career.stock`, `career.rookieStartFame`).
- Player mode has its own shell (`CareerLayout`): **Home** (this week: activities, energy, meters, next game, offers, log), **Play** (the game from your player's view, with moment cards, look, odds, timer, and a post-game film review), **My player** (your coaches' read, trends, stats, awards, lifestyle, retire), your team's roster, standings, leaders and history. League pages read `viewer(l)`, so they work unchanged.

### 13.5 Checklist (Phase 8)
- [x] Career state, player-mode flow (AI runs every team), rookie creation and takeover
- [x] Weekly energy, activities, training gains, money, lifestyle purchases
- [x] Coach trust → depth chart; health/happiness/film → form
- [x] Player-perspective career events, contract talks, free agency choice, retirement
- [x] QB moments: audible, pocket, read; RB moments: hole, contact; timer; read grades and film review
- [ ] WR moments (option route, contested catch, scramble drill), then CB/S/LB
- [ ] Extensions mid-contract, holdouts and trade requests, agent tiers
- [ ] Pause the decision clock while the tab is hidden; a coach-mode handoff after retirement
- [ ] Relationships with named teammates (QB–WR chemistry), family, post-career (coach or media) handoff to coach mode

## 14. Owner mode (added after the MVP)

You own the club and still run it as GM and head coach: every coach-mode page works unchanged, and the owner-voiced coach events (`owner_meddle`, `ultimatum`) are switched off. On top of that sits a business. The aim is to build a winner that also makes money. Every dollar is on the books: the decisions are about where to spend it.

### 14.1 State
- `League.mode = 'owner'` and `League.owner: OwnerState` (`engine/owner/owner.ts`). Money is integer $K. Ticket, parking and per-cap prices are whole dollars, and they convert to $K (rounded) at the ledger. Every ledger entry is rounded once, so cash always equals the sum of rounded revenue minus rounded costs (tested).
- A *market* multiplier (0.78–1.3, a stable hash of seed and team) sets the stadium's size and suites, the fair ticket price, merch, and sponsor values. Condition starts at 55–90.
- `rev` and `cost` are this league year's lines. They reset at the new league year, and `history` keeps one row per season (P&L, franchise value, average attendance, fans).
- Every price, deal and cost indexes to the cap (`inflation = cap / startingCap`), and set ticket and parking prices rise by `capGrowth` each league year, so the economy doesn't drift as the cap grows.
- The *fan meter* is the coach-mode `coach.fans`. In owner mode it drives ticket demand, merch, local sponsors and franchise value, and it closes `fanRevert` of the gap to 50 each week, so a long losing run hurts without turning into a permanent death spiral.

### 14.2 The week (`applyOwnerWeek`, called from `endWeek` before the week advances)
- **Every regular-season week:** 1/18 of the league media share (`mediaShare` × cap), suites (leased, partly demand-sensitive), sponsors (local deals scale with market and fans), payroll (cap hits plus dead money), coaching staff, budgets, upkeep and interest (on debt, plus a higher rate on overdraft). Merch sells every week you're alive, including playoffs.
- **Home games (`applyGate`):** demand = capacity × interest × (price / fair)^−1.4. Interest comes from fans, win% (shrunk toward .500 early), a division rival, marketing, condition and amenities. Attendance is capped at capacity, and concessions and parking scale with attendance. Game-day crews, cost of goods (set by the supplier) and a 12% revenue-sharing levy come out. Pricing above the fair price costs fans each home game, pricing below earns them, and sellouts and empty seats move fans too. So the revenue-maximizing price for today is not the best price for next year. Playoff home games price at 1.6× and the league pays a flat amount per playoff game.
- **Levers:** concession and merch price levels (value / standard / premium / gouge), food supplier (local / contractor / budget wholesaler, which risks food poisoning), merch factory (domestic / overseas / a discount factory that costs a little fan goodwill every week), crews (full / standard / skeleton, which cause incidents and union trouble), and a marketing budget at levels 0–3 (level 1 is standard) that adds demand and fans. Medical, training, player comforts and scouting are facilities you build (§14.3a), not budgets.
- **Salary floor:** if player spending over the league year comes in under `salaryFloor` × cap, the shortfall is paid to the players at season's end. Without it, the richest owner strategy is to field nobody.

### 14.3 Stadium, sponsors, debt, value
- Projects are paid up front: seats, suites, video board (amenities) and renovation (condition). Work started during re-signing, free agency or the draft opens this preseason; anything later opens the next one. Condition drops 3 points a season.
- Sponsor slots are naming rights, jersey patch and pouring rights. Offers arrive each new league year for open slots. They're worth more in big markets and with happy fans.
- Franchise value = trailing revenue × 7 × fan premium (0.85–1.15) + stadium (seats, suites, condition) − debt. The bank lends up to 12% of it. At season's end, an overdraft rolls onto the loan if there's room. Otherwise the club is *insolvent* and the league forces a sale (phase `fired`): buy one of three struggling clubs, bail out with your own fortune, or walk away.

### 14.3a Facilities (every club; the owner builds)
Four facilities, levels 0–5, with level 2 as the league average (no effect). Effects are indexed by level in `CONFIG.facilities`, and the read side lives in `owner/hooks.ts` (`facilityLevel`), so morale, perception, staff and the season flow can use it without an import cycle.
- **Training center:** extra growth rate for players short of their peak (passed with the mentor bonus into `progressPlayer`), plus development edge added to the staff's edge in `devCoaching` (veterans' plateau and decline, career-mode training). Measured on the same young players and the same luck: level 5 is about +2.9 overall over three seasons against level 2, and level 0 is about −2.5. For veterans the figures are about +2.6 and −1.4.
- **Sports medicine:** a weekly chance per injured player of coming back a week early (or late, below average), applied to every club in `endWeek` (`applyFacilityMedical`).
- **Player facilities:** a morale driver, plus free-agent offer utility in `faAppeal`.
- **Scouting department:** extra weekly scouting points for the user's club, and extra info in an AI club's read on prospects (`aiScoutInfo`).
- **Levels.** Without an owner building them, a club's levels are a stable hash of seed, team and facility (sd 1.1 around 2, plus 3.5 levels per market point above 1), and they don't change. This covers AI clubs and the user's club in coach and player modes. Other clubs' levels aren't shown anywhere: they're a flat, hidden edge. A new owner inherits the club's levels.
- **Owner mode:** upgrading one level at a time is paid up front and opens with the preseason (same timing as projects). Upkeep is charged weekly as its own cost line. Scaling back drops a level at once to save upkeep, with nothing refunded. Old saves are converted from the medical, facilities and scouting budgets and the one-off training complex (`upgradeOwnerSave`).

### 14.4 The city
- **Relocation threat** (offseason only, once every 3 seasons, legal but ugly): big markets and happy fans cave more often. It pays a public subsidy and costs fans either way.
- *Removed:* the original build had a "back office" of illegal schemes (skimming, cooked books, kickbacks, side letters, selling injury intel) with a heat meter, league probes, fines, a lost first-round pick and a lifetime ban. It didn't fit the game: an owner's interesting choices are about where to invest, not crime. Old saves are cleaned on load by `upgradeOwnerSave` (off-book revenue, fines and payments fold into "other", and heat, scheme state, shady-sponsor flags and the legal budget are dropped).

### 14.5 Owner events (`engine/owner/events.ts`, ids `ow_*`)
These go through `League.events` and the `EventModal` like coach events. `resolveEvent` routes `ow_*` ids here, and the last choice is the passive one for auto-resolve. Triggered: food poisoning and stadium incident (queued at the gate in `OwnerState.pending`; incidents go worse in a run-down stadium). Random pool (`eventChance` a week, with a memory of the last 5): fan boycott (only when prices run high and fans are low), a star's family suite, a viral shirt, a union walkout (likelier with skeleton crews), a bridge loan (likelier when broke), and a charity gala (likelier when fans are low).

### 14.6 Deviations and known gaps
- Player cash is booked as cap hits spread over the regular season, not as signing bonuses paid at signing. That keeps the cap page and the P&L telling the same story. Real cash timing (front-loaded bonuses straining cash while the cap looks fine) is a later refinement.
- AI clubs have no books. The market, stadium and franchise value of other clubs are only computed for previews (`newOwner` is pure).
- Owner mode doesn't touch `engine/sim` or calibration. Facilities (§14.3a) reach the field only through development, injury recovery, morale, free agency and scouting, and they apply to every club. Level 2 is neutral and the hash centres on it, so the league as a whole doesn't drift (checked with `npm run longevity`, which also prints win% and titles by facility tier). In a 10-season run, the 2 clubs averaging above level 2.5 went .666 with 3 titles and the 3 below 1.5 went .425 with none. AI levels are fixed forever, so a well-equipped big-market club is a long-lived power. If that turns into permanent dynasties, let the hash re-roll by era.

### 14.7 Checklist (Phase 9)
- [x] Owner state, start screen and franchise picker (market, stadium, value), forced sale, bailout and buying another club
- [x] Weekly books, gate model, suppliers, price levels, budgets, salary floor, debt and valuation
- [x] Stadium projects, sponsors, relocation threats
- [x] ~~Dark schemes, heat, probes, exposure penalties~~ (removed; see §14.4)
- [x] Owner events, and Finances / Game day / Stadium & deals pages
- [x] Facilities (training, medicine, player facilities, scouting) for every club, built by the owner (§14.3a)
- [ ] Hire a GM and delegate roster moves (the owner sets a payroll budget and an expectation instead)
- [ ] Real cash timing for signing bonuses; AI owners with their own books and a league-wide franchise-value table
- [ ] TV and flex scheduling, naming-rights renegotiation, minority-stake sales, and a new-stadium vote with public financing

---

## 15. Coaching staffs (added after the MVP)

Code: `engine/staff/defs.ts` (roles, archetypes, schemes, fit tables), `engine/staff/staff.ts` (lookups, reputation, budget, effects, hire/fire/extend), `engine/staff/carousel.ts` (generation, backfill, the yearly carousel). Tunables: `CONFIG.staff`. UI: `ui/pages/Staff.tsx`, `ui/components/Staff.tsx`.

### 15.1 Model
- `League.staff: Record<id, Staffer>` holds every coach, employed or not; `Team.staff: Partial<Record<StaffRole, id>>` (a missing role is a vacancy); `Team.staffDead` is this league year's buyouts. Roles: `hc`, `oc`, `dc`, and position coaches `qb`, `skill` (RB/WR/TE), `ol`, `dl` (front seven: EDGE/DT/LB), `db`. Kickers and punters answer to the head coach.
- **Hidden skills** (0–100): *tactics* (game planning and play calling), *develop* (teaching), *lead* (leadership and discipline). A role overall weights them (`staff.weights`). Every skill-driven effect is `(skill − pivot) / span`, zero for a typical coach.
- **Reputation, not truth.** The UI shows letter grades from `reputation` = truth + a stable per-coach misread whose sd shrinks with seasons coached (`repSd`), with 1–5 confidence dots. Salaries are set from reputation too, so contracts don't leak skill. Archetypes and schemes are public.
- **Archetypes** (HC/OC/DC only), drawn by tier (`tierWeights`): *legendary* Offensive Savant, Defensive Savant, Program Builder (~3.5%); *elite* QB Whisperer, Play Designer, Run Game Architect, Pressure Specialist, Coverage Guru, Culture Builder, Master Tactician, Talent Developer (~20%); *pro* Disciplinarian, Player's Coach, Teacher, Film Grinder, Journeyman. An archetype tilts the skills at generation and adds flavored effects (`staff.effects`): pass/run/protection edges, coverage/run-defense/rush edges, development where it teaches (a side or a position list), morale and discipline. A coordinator whose tactics reach `savantMin` can earn the savant label in the offseason.
- **Schemes.** The OC runs West Coast, Air Raid, Power Run, Spread Option or Wide Zone; the DC runs 4-3 Attack, 3-4 Two-Gap, Tampa 2, Cover 1 Press or Multiple. Each lists player archetypes (§3, `engine/archetypes.ts`) that fit or misfit at each position; Well-Rounded is always neutral. Fit is read from true ratings in the engine and from the viewer's *perceived* archetype in the UI (a misread style is a misread fit).
- Deviation from §2.3's `Staff`: no `devCoach`/scout roles yet (scouts stay points-only, §4.5), and schemes live on coordinators rather than as a team `SchemePref`.

### 15.2 On the field
- `simCoaching` feeds `SimTeam.coaching`; `GameSim` adds it to the per-side `mods` at kickoff (its offense's completion logit, run edge and pressure against the opponent's coverage, run defense and rush), and the head coach's leadership scales penalty rates (`disc`).
- A starter who fits the scheme gets `game.fit` rating points in that game's form; a misfit loses `game.misfit`.
- **League-relative.** Both are measured against the league (`leagueNorms`, a registered cache): the mean staff and the mean fit at each position add nothing. The scoring environment doesn't depend on which coaches were drawn or how they age, and calibration bands hold; only the gap to the rest of the league matters.
- AI plans take a scheme tilt (`staff.offPlan`/`defPlan`, each column neutral on average across schemes) and the head coach's 4th-down philosophy (`Staffer.fourth`).
- Point spread: `coachingIndex` (the sum of a staff's league-relative logit edges) times `sim.line.staffK` (8.6 points per unit, fit by regression on simulated games). The user-facing line reads coaches by reputation; `trueLine` by truth.
- Measured effect vs. a typical staff (same rosters, 3000 games): poor staff (45) −3.0 points a game; all-elite (82) +1.7; one Offensive Savant head coach +2.7; an elite Play Designer OC +1.8; the (very rare) three-savant staff +7.8. For scale, one point of team strength is worth ~2.9 points of margin, so talent still dominates.

### 15.3 Development
- `progressPlayer` takes `DevCoaching { edge, fit }`: growth rate `+ dev.growthK · edge ± dev.fit`, and on plateau/decline `+ dev.vetK · edge + dev.fitVet · fit`. The edge weights the head coach, the side's coordinator and the position coach (`dev.hc/coord/pos`), plus archetype development bonuses where they teach. An empty chair counts as `dev.vacant`.
- Career mode (§13): `applyTraining` multiplies session gains by `trainingMult` (the same edge and fit). The My Player page shows your head coach, coordinator and position coach, a teaching read (from reputation) and your scheme fit; free-agent offers show your fit in each team's scheme; the career log notes new coaches and whether their scheme suits you.

### 15.4 Morale, free agency, events
- Mood drivers `coach` (head coach leadership and style, all teams) and `scheme` (fit/misfit, with a *Miscast* tag when it bites).
- Free agents weigh scheme fit and the head coach's reputation in `offerUtility` (`staff.fa`).
- The losing-streak event's "Fire an assistant coach" now fires your least-regarded position coach.

### 15.5 Budget, hiring, the carousel
- A staff budget (`staff.budget`, scaled with the cap) paid by the owner, not the cap. Owner mode books it as the *staff* expense. Firing charges up to one season of salary (`buyout`) to this league year's budget; hiring into a filled chair fires the incumbent. Extensions add `extendYears` at the current ask.
- **Carousel** (`advanceStaffYear`, at seasonEnd → re-sign, after development so last season's coaches did the teaching): aging and growth (young coaches improve, old ones fade), retirements, AI firings by win% and tenure (`fireHc`, coordinators sometimes go too), expiring deals (AI keeps the good ones; the user's walk unless extended), head-coach searches (worst teams first) that can **poach coordinators** from winning teams, the user's included, then coordinator and assistant hires (coordinators partly by how well the roster fits their scheme), and a pool topped up to `poolTarget` with young, mostly pro-tier coaches. Legendary coaches almost never reach the pool; they appear through growth.
- User vacancies still open at week 1 are filled with the best affordable free agent (`fillUserVacancies`).
- Older saves are staffed on load (`ensureStaff`, from the league seed).

### 15.6 UI
- Every coach shows a public **overall** (his reputation, rounded, with a letter grade and confidence dots; never true skill). A staff's overall weights its chairs (HC 30%, coordinators 20% each, position coaches 6% each; an empty chair counts as 40), and `staffRankings` ranks all 32.
- **Choose your franchise:** a *Staff* rank column on the job board, a *Coaches* tab (the rankings), and each team preview shows its staff (overall and rank in Expectations, the staff table and its scheme fit). The same rankings are the **Coach rankings** page (League nav): whole staffs, or head coaches, coordinators and position coaches individually.
- **Coaching staff** page (Team nav): the eight chairs with archetype, scheme, grade, skill grades, salary and years, with extend and fire; a scheme-fit card (starters by our read, fits and poor fits); and the free-agent pool by role (sortable; coordinators show how many of our starters would fit or misfit their scheme).
- Other teams: a *Coaching staff* tab on team pages. The roster and player card carry a scheme-fit badge (a free agent or prospect is read against our schemes). The game plan's scouting report lists the opponent's HC/OC/DC and schemes. The dashboard card lists the head coach and coordinators and flags vacancies and expiring deals.

### 15.7 Calibration notes
Before/after (4000 games; before = the same league with staffs stripped):

| Metric | calib before → after | s2 before → after |
|---|---|---|
| Completion % | 0.643 → 0.644 | 0.638 → 0.633 |
| INT % | 0.023 → 0.025 | 0.024 → 0.026 |
| Turnovers | 1.169 → 1.222 | 1.233 → 1.277 |
| 3rd-down % | 0.417 → 0.422 | 0.409 → 0.411 |
| Penalties | 5.92 → 5.85 | 5.90 → 5.90 |
| Margin SD | 13.8 → 14.3 | 13.8 → 14.5 |

- Scheme fits favor low-INT passers (pocket and field-general QBs fit more schemes), which pulled turnovers toward the low band edge; `sim.intGivenInc` was scaled ×1.06, which also moves INT% toward its 2.3% target.
- Margin SD rises a little because coaching adds real spread between teams.
- `npm run longevity`: starter overall stays ~75 (74.7 in year 10 vs 73.7 with staffs stripped); the cap-use drift toward ~50% by year 10 predates staffs (it shows with them stripped too).

### 15.8 The user as head coach (coach mode)
Code: `engine/staff/user-coach.ts`, `CONFIG.staff.userCoach`; UI `ui/components/CoachBuilder.tsx`, `ui/pages/CoachCreate.tsx`, the Staff page.
- After picking a franchise in coach mode, the user builds a head coach: every skill starts at `base` (50), there are `points` (75) to spend, and no skill can go past `max` (95). Any archetype can be picked, including coordinator-only ones like Play Designer, and its tier costs points from the same pool (`archCost`: legendary 45, elite 20, pro free). The legendary cost is roughly what its effects are worth: an Offensive Savant's edges are about the same size as +45 points of HC tactics spread across both units. An all-pro build averages 75 per skill, a bit above a typical head coach.
- He's a `Staffer` in the `hc` chair flagged `user`. The incumbent goes to the pool and the team pays no buyout. The user's salary is a typical head coach's (`salary.base.hc`, scaled with the cap) and comes out of the same staff budget. He can't be fired, extended, poached or replaced. The carousel ages him and adds experience, but skips skill drift, retirement and contract expiry. His reputation has no noise, since the user chose the skills. On a new job (`takeJob`) he moves with the user, and the old chair is filled by the carousel.
- **Schemes.** He installs an offense and a defense (`Staffer.schemes`). `teamSchemes` prefers them over the coordinators' schemes, which covers sim fit, development, morale, FA appeal and AI plan tilts. Coordinators on his staff "run yours," so the pool drops the scheme and roster-fit columns and the AI fill for his vacancies ignores coordinator schemes. Systems can change only in the offseason (not regular season or playoffs), which stops week-by-week fit swapping.
- Coach-mode saves from before this change keep their hired head coach until the user takes over from the Staff page. AI teams are untouched, so calibration doesn't change.
- Not built yet: earning skill points over a career (for now the build is fixed and doesn't grow or fade with age), and custom schemes.

### 15.9 Checklist (Phase 10)
- [x] Staff model, generation, reputation grades, archetypes by tier, schemes and fit tables
- [x] Sim edges, discipline, scheme-fit form, league-relative norms, AI plan tilts, point-spread term
- [x] Development and career training, morale drivers, FA appeal, the scapegoat event
- [x] Budget, hire/fire/extend, the carousel (firings, poaching, hiring, pool), save backfill
- [x] Staff page, team staff tab, fit badges, scouting report, dashboard, career coaches card and offer fits
- [x] The user as head coach in coach mode: skill-point build, archetype, installed schemes (§15.8)
- [ ] Interviews and coach interest (a top coach may turn down a rebuilding team); coordinators calling their own plan for the user's team
- [x] Scouts as staff (§4.5a)
- [ ] A strength coach (injuries)
- [ ] AI teams valuing scheme fit in the draft and trades; AI position changes toward the scheme


---

## 16. Multi-sport engine rewrite (branch `multi-sport-engine`)

Started 2026-10-08. This section is the source of truth for the rewrite. The football game on `main` keeps working throughout. The rewrite happens on the `multi-sport-engine` branch, checked out as a separate worktree at `../football-multisport`, so feature sessions on `main` don't land on it.

### 16.1 Goal

Turn the football sim into a **franchise engine** with sports as plugins: football first, then baseball, basketball and soccer. At the franchise layer they're the same game: a league of teams, rosters, contracts, scouting with hidden truth, development and aging, morale, free agency, trades, a draft or academy, a schedule, standings, a postseason, staff, owner mode and career mode. A sport supplies its data (positions, attributes, rules, tunables) and the few pieces that really are different code: the match engine, the lineup model, the schedule format and the cap model.

The second goal is to make the engine smaller and faster. It grew feature by feature, and it carries save-compat backfills, duplicated tables, magic numbers and an O(players) roster scan on every call.

**Non-goals:** no new football features on this branch, no i18n, no backend, no worker move (still Phase 7), and no multiplayer.

### 16.2 What the audit found (2026-10-08)

**Size.** The engine is 16.0k lines (687 KB) across 54 files, the UI is 14.3k lines, and tests are 3.9k. The biggest files are `sim/game.ts` (2.9k), `config/balance.ts` (1.15k), `events/events.ts` (0.9k), `owner/owner.ts` (0.8k) and `season/flow.ts` (0.8k).

**How football-specific each part is.**

| Tier | What | Files |
|---|---|---|
| 1. Already sport-agnostic | RNG and caches, perception machinery (info level, shared illusion, trait signals, ranges), makeup and dev curves, the morale driver system, events engine, owner books, staff framework and carousel, career scaffolding (energy, activities, life events), trade valuation shape, AI-AI trades, FA bidding shape, power rankings, recap | `core/*`, `perception`, `makeup`, `morale`, `events`, `owner/*`, `staff/staff` + `carousel`, `career/state` + `activities` + `events`, `trade/trade`, `ai/moves`, `season/power` + `recap` |
| 2. Same shape, sport rules | Cap and contracts (hard cap with proration), roster limits, draft (7 rounds, rookie scale), schedule formula, standings and tiebreakers, playoff bracket, awards formulas, position needs, positional value, team strength | `contracts`, `offseason/*`, `season/schedule` + `standings` + `awards` + `flow`, `ai/depth` + `outlook` + `tradeBlock`, `ratings` |
| 3. Sport code | Game sim, win probability, point spread, play calls, player moments, calibration bands, lineup/depth chart and game plan, archetypes, schemes, position changes, combine drills, generation tables | `sim/*`, `archetypes`, `staff/defs`, `position-change`, `combine`, `gen/players`, most of `balance.ts` |

Football leaks into Tier 1 and 2 code through hard-coded positions (`'QB'` backup rule, `K`/`P` special cases in 9 places), league shape (32 teams, 2×4 divisions, 7 rounds, week 19 = playoffs, 7 seeds), and `CONFIG.starters[pos]` / `team.depth[pos]` used as the definition of "starter" everywhere.

**Bloat inventory.**
- About 50 sites of save compatibility: "absent in older saves" optional fields, `ensureMakeup`, `ensureStaff`, `ensureScouts`, `upgradeOwnerSave`, and default-on-read helpers.
- Generation draws from extra `fork(...)` substreams only so that adding a feature didn't reshuffle old seeds (archetype, drills, makeup, dev curve, phenom).
- The positional-value idea exists as 6 different hand-set tables: `trade.posValue`, `POS_DRAFT_VALUE` (in `draft.ts`, not config), `trueStrength` and `perceivedStrength` weights (two identical copies), `biggestNeeds` weights, and `line.posK`. "Need" exists twice with different magic (`market.positionNeed`, `draft.needBonus`). The replacement-level overall (48) exists 3 times.
- 4 copies of `news()`, 3 of `fmtM`. Roster cuts are re-implemented inline in `aiTrimRoster` and `aiCapCleanup` instead of calling `releasePlayer`.
- Roughly 200 magic numbers in engine logic (rule 4 violations), for example `flow.ts` (8000 cap cushion, FA retirement 0.45/0.1/52/58), `market.ts`, `draft.ts`, `trade.ts` age multipliers, `progression.ts`, `perception.ts` clamps, and `ratings.letterGrade`.
- `GameSim` is one 2.9k-line class mixing play resolution with three interactive layers: coach decisions and halftime, key-down play calls with Monte Carlo odds, and career-mode player moments.
- IDs are plain `number`, despite the branded-ID rule.
- User-only knowledge lives on `Player`: `userScout`, `looks`, `workout`, `medical`, `userRevealed`, `interviewed`, `tag`. So does AI-team state: `onBlock`, `blockReason`.

**Performance.** One regular season (272 games) takes 1.5 s unloaded and about 3 s in `profile-phases`. The match sim is about 0.2 s of that. CPU profile: `teamPlayers` (a full scan of every player, on every call) is 21% of the season, perception hashing (`hashNormal` + `hashString` + string cache keys) about 15%, and `toSim` 3%. A league with a prior season takes 2.5 s to generate. This matters more for other sports: baseball plays about 9× the games, and today's per-tick overhead would scale with them.

**Tests.** `npm test` takes 190 s wall clock (730 s CPU), mostly `generateLeague` with a prior season in `beforeEach`. One known timeout is in `test/trade.test.ts` under load.

### 16.3 Target architecture

```
src/
  core/                 sport-agnostic franchise engine. Never imports src/sports or src/ui.
    rng.ts cache.ts ids.ts money.ts
    model.ts            League, Team, Player, Contract, Pick, Staffer, Game… (generic over the sport's keys)
    sport.ts            the Sport interface (below) + registry: sportOf(league)
    roster.ts           roster index, sign/release/transfer (the only code that moves players)
    perception/         info level, estimates, illusion, trait signals, scouts, scouting, prospect tiers
    people/             makeup, dev curves, progression, retirement, morale drivers
    contracts/          CapModel strategies: hardCap (football), softCap (basketball), luxuryTax (baseball), wageBudget (soccer)
    market/             asking price, re-sign, free agency, AI roster fill/trim/cap cleanup, needs
    acquisition/        draft (N rounds, rookie scale), academy/transfer (soccer)
    trade/              valuation, acceptance, counters, what-would-it-take, AI-AI, trade blocks
    season/             calendar + phase runner, standings engine, tiebreak engine, postseason engine, awards engine, power, recap
    staff/              roles/skills/reputation/budget/carousel, parameterized by the sport's roles and schemes
    modes/              coach.ts owner/ career/ — mode plugins (hooks), not if-checks in core
    events/             event engine + the common event pack
    config.ts           core tunables (perception, morale, makeup, market, trade, staff, owner, career)
  sports/
    football/           index.ts exports `football: Sport`
      positions.ts attrs.ts archetypes.ts gen.ts lineup.ts schemes.ts rules.ts schedule.ts stats.ts awards.ts
      match/            resolve.ts (play engine) coach.ts (decisions, calls, halftime, odds) moments.ts wp.ts line.ts
      calibration.ts balance.ts events.ts
      ui/               BoxScore, LiveGame/Watch, DepthChart, GamePlan, Combine, player attribute card
    baseball/ basketball/ soccer/   (R7+)
  ui/                   generic shell and pages; sport widgets come from the registry
  store/                unchanged API (act/runAsync/useDerived)
```

**Dependency rule:** `core` → nothing but itself; `sports/x` → `core`; `ui` → `core` + the sport registry. A test fails if `src/core` imports `src/sports`, or contains a football identifier (`'QB'`, `'EDGE'`, `touchdown`, …).

**The `Sport` interface (sketch):**
```ts
interface Sport<P extends string, A extends string, S extends string> {
  id: SportId;
  terms: Terms;                                   // "game"/"match", period names, championship noun generator, "week"/"matchday"
  positions: readonly P[];
  attrs: readonly A[];
  physical: readonly A[];                          // measurable, decline-first group
  overall: Record<P, Partial<Record<A, number>>>;  // position overall weights (one universal attribute vector, §2.2)
  value: Record<P, number>;                        // THE positional value table: trade, draft, needs, team strength, market
  ages: Record<P, { peak: number; retire: number }>;
  archetypes: Record<P, Archetype<A>[]>;
  positionMoves?: Partial<Record<P, Partial<Record<P, number>>>>;
  gen: GenModel<P, A>;                             // roster template, body, base attrs, class mix, measurables(), names pool
  lineup: LineupModel<P>;                          // build from a rating fn, starter test, min-at-position, specialists, injured-list rules
  rules: LeagueRules;                              // structure (teams, groups), roster limits, cap: CapModelConfig, acquisition, deadline
  season: SeasonFormat;                            // calendar, schedule(), result points (W/L/T or 3/1/0), tiebreaks, postseason (bracket/series/none)
  stats: StatModel<S>;                             // stat keys, aggregation, award scorers, leader categories, box columns
  coaching: CoachingModel<P>;                      // staff roles, position → coach, schemes + archetype fits, sim edge keys
  match: MatchEngine;                              // buildSide(league, team) + createMatch(input): MatchSim
  calibration: { bands: Band[]; measure(results: MatchResult[]): Record<string, number> };
  career?: CareerModel<P>;                         // playable positions, moments, game grade
  events: EventDef[];                              // sport-specific events, merged with the core pack
  balance: SportBalance;                           // that sport's tunables (sim, market curve, rookie scale…)
}

interface MatchSim {                               // what GameSim already is, minus football
  step(): boolean; pending: Decision | null; decide(choice: string, record?: boolean): void;
  simToEnd(): void; isOver(): boolean;
  snapshot(): LiveMatch; restore(s: LiveMatch): boolean;
  result(): MatchResult;                           // score, ot, team box, player stat lines, injuries, log, decisions
}
```

**Phase runner and hooks.** `season/flow.ts` is a switch today, and every case calls a dozen systems directly. It becomes a calendar from `SeasonFormat`: an ordered list of phases, each with `enter`, `tick` and `canAdvance`, as §6.1 always intended. Systems register handlers on ticks (`matchday`, `week`, `phaseEnter:<id>`, `seasonEnd`, `newYear`) with an explicit order. The **management tick is decoupled from the match tick.** Morale, AI depth, trade blocks, AI trades, injury signings and scouting points run once per *week* even when a sport plays daily, which is what keeps baseball affordable.

**Modes are plugins.** Coach (owner trust, fans, goal, firing), owner (the books) and career (one player) each register hooks and extension points. Core asks generic questions: `controlledPlayerId(l)` replaces the `isCareerPlayer` checks in FA, retirement and re-signing, `depthBonus(p)` replaces `careerDepthBonus`, and `blocksAction(l, a)` covers the rest. The `isOwnerMode`/`OWNER_VOICE_EVENTS` branches move into the owner plugin.

**Data model v2.**
- `League.sport: SportId`. `Player.ratings`, `stats` and `measurables` are keyed by the sport's attribute, stat and measurable keys. `Team.groups` (conference/division path or a single table) replaces `conf`/`div`. `Team.lineup` and `Team.plan` are sport-shaped (football: depth chart and `GamePlan`).
- `Team.roster: PlayerId[]` kept sorted by id, maintained only by `core/roster.ts`. This replaces the `teamPlayers` scan and the `withRosterSnapshot` hack.
- User knowledge moves to `League.user.intel[playerId]` (looks, workout, medical, revealed traits, interviewed, board tag). Trade blocks move to `Team.block`. The coach meters (`League.coach`) move into the coach mode's state.
- Branded IDs (`PlayerId`, `TeamId`, `GameId`, `PickId`, `StaffId`) and branded `Money`, as CLAUDE.md always said.
- Every field is required. There are no "absent in older saves" optionals. The schema version is `2`, and v1 saves are rejected with a message (they stay playable on `main`).

**Contracts as a strategy.** `CapModel` has `capHit(contract, season)`, `room(team)`, `canAbsorb(team, delta)`, `release(player)` (returns dead money), `onTrade(asset)`, `rollover(team)` and `minSalary(exp)`. Football's flat proration model is `hardCap`. Basketball's `softCap` adds a tax line and Bird rights, which allow re-signing over the cap. Baseball's `luxuryTax` has no cap and taxes over a threshold. Soccer's `wageBudget` takes an owner-set budget, and transfer fees become a trade asset (`{ kind: 'cash' }`).

**UI.** The UI keeps one shell and generic pages: roster, player card, trade, free agency, scouting, standings, leaders, history, staff and owner. Sport widgets come from `sport.ui`: box score, live game/watch, lineup editor, game plan, measurables view and attribute groups. Column sets and labels come from `sport.stats` and `sport.terms`. Hard rules 5 and 6 (hidden truth) are unchanged.

### 16.4 Slimming rules

1. **One copy.** There is one positional value table per sport, one need function, one replacement level, one `news`/`fmtMoney` helper, and one release path (`roster.release`).
2. **No save archaeology.** Drop every backfill, every optional-for-old-saves field and every reshuffle-avoiding RNG fork at R4. Generation draws in one clean, documented order.
3. **No magic numbers in logic.** Move them into `core/config.ts` or the sport's `balance.ts`, with the existing comment convention. Specialist and backup special cases (`K`/`P`, two QBs) become lineup-model flags (`specialist`, `minOnRoster`).
4. **Split by concern, not by feature history.** The football match engine is three files: `resolve`, `coach` (decisions, calls, halftime, odds) and `moments`, each under about 1.2k lines. `balance.ts` splits into core config and sport balance.
5. **Hot paths are numeric.** Perception keys its caches on `(viewer, playerId)` integers, with per-league typed-array memos, instead of string concatenation. Per-player hash seeds are derived once.
6. **Tests share fixtures.** Leagues are generated once per test worker and cloned per test. Unit tests use a small league (8 teams) that the sport can generate.

### 16.5 Migration strategy: golden master, then strangle

Every step before R4 must be **behavior-identical** for football. A golden-master tool (`tools/golden.ts`) generates leagues for a fixed set of seeds and plays coach, owner and career runs (2 seasons each, AI decisions). It then writes a digest of every game score, standings, every transaction, awards, and a hash of every player's ratings, contract and status per season. A test compares the digest to the committed baseline. Refactors that move code must keep it identical. Steps that intentionally change behavior (R4) re-baseline it in the same commit, with `npm run calibrate` and `npm run longevity` before/after tables pasted into the change summary.

**Coordination with `main`:** R0 and R1 are behavior-preserving, so they merge back to `main` early. That makes R2's large file move happen once, against a quiet `main`. Before R2 starts, football feature work on `main` should pause, or be limited to small changes ported by hand.

### 16.6 Work phases

**R0: Safety net and baselines**
- [x] `tools/golden.ts` (`npm run golden`) + `test/golden/{coach,owner,career}.test.ts`, baseline in `test/golden.json`. Three runs, each a generated league plus one full league year to the next preseason. *Coach:* the user coaches every third week and all playoff games (coach moments and key-down play calls, always the staff's recommendation); other games sim headless; staff cuts at camp; a firing takes the first job offer. *Owner:* headless games. *Career:* a QB rookie doing every activity each week, with moments on and the recommended read. Event choices rotate with the event id, so every kind of answer gets exercised. The digest is a per-part hash (games, boxes, logs, history, players, stats, intel, blocks, teams, picks, draft, market, trades, news, events, staff, coach, owner, career, scouts, misc) at every phase change, of a sorted-key outcome projection rather than the raw save. A mismatch names the run, the checkpoint and the parts. Checked: two fresh runs are identical, and moving `trade.margin` from 0.08 to 0.0801 is caught (owner run, 2028 re-sign phase: picks, trades and news).
- [x] `tools/bench.ts` (`npm run bench`): best-of-N for generation, one week, the regular season and each offseason phase (coach mode, headless)
- [x] Disk-cached test leagues: `testLeague()` in `test/fixtures.ts` (v8-serialized under `.cache/leagues`, about 20 ms to load against about 2.5 s to generate), used by every test except `gen/league.test.ts`, whose subject is generation. Keyed by the engine source hash; `npm run test:fast` keys on `test/golden.json` instead, so behavior-preserving refactors keep a warm cache. `test/fixtures.test.ts` checks a cached league against a fresh one (as JSON; V8's bytes differ between two fresh generations too). Stale keys are pruned. Hook timeout 60 s, test timeout 300 s (the suite is CPU-bound on a shared machine). The `trade.test.ts` timeout is gone with the cache.
- [x] `test/purity.test.ts`: no `Math.random`, `Date`, `performance.now`, DOM APIs, UI/storage imports or imports from ui/store/worker/server in `src/engine`, `src/core` or `src/sports` (checked against a planted violation)

*Exit:* golden baseline committed ✓, bench numbers recorded below ✓, and `npm test` ≤ 60 s: **not yet shown on a quiet machine.** Every measurement on 2026-10-08 ran with other load on the 8-core machine (Steam updates, then a game). Measured: warm cache 41 s wall at load ~2, *before* the three golden files (about 10 s CPU each) were added. With them, 146–157 s at load 4–11 and 374 s CPU, against 730 s CPU at baseline; the same golden script ran 3× slower in that window than earlier. Cold cache: 432 s wall, 1,096 s CPU, generating 128 distinct leagues. Re-measure on a quiet machine. If it still misses 60 s, the slowest files are `test/calls.test.ts`, `test/golden/coach.test.ts` and `test/sim.test.ts` (coached-game Monte Carlo odds and multi-hundred-game sims).

**R1: Behavior-preserving cleanup (golden identical)**
- [x] Roster index behind `teamPlayers`; `withRosterSnapshot` deleted. *Deviation:* the index is a derived cache (`contracts.ts`), not a saved `Team.roster` field. It's built from one scan (ascending id, the scan's own order), dropped by `rosterChanged()` at each of the 11 sites that change a player's team or status (and by `invalidateCaches()`), and checked against full scans with `ROSTER_CHECK=1` / `golden --check-rosters`. A saved field would have changed the save shape on `main`; R3 makes it part of the model.
- [x] Numeric perception caches: league → viewer → player entries instead of string keys; per-(viewer, player, attribute) noise draws memoized (pure, so not a registered cache); the overall's attribute loop computes the illusion factor once. Also: play-by-play strings only when a log, decisions or moments read them; morale's per-team win rate and leaders computed once per pass; precomputed `keyAttrs`, archetype tilts and stat keys; spread-copied sim ratings.
- [x] Magic numbers → config, values unchanged, in the generic logic: `flow`, `market`, `draft`, `trade`, `progression` (+ new `retire`), `perception`, `ratings` (`grades.letter`, market aging), `tradeBlock`, `career`, `owner`, `staff`, `carousel`, `scouts`, `scouting`, `makeup`, `morale`. New groups: `offseason`, `resign`, `needs` (FA and draft versions; unification is R4), `aiRoster`, `tradeBlock`, `draft`, `retire`. `career.retireForcedAge` folded into `retire.forcedAge`; the trade block's "wants out" cutoff reads `morale.thresholds.wantsOut`; trade pick projections read `league.teams.length` instead of 32. *Deviation:* position-keyed football tables (`BASE`, `BODY`, `CLASS_MIX`, `POS_DRAFT_VALUE`, strength and need weights, the sim's `NEED`) and football structure (playoff seeds, `homeGames = 8.5`, the 68k-seat base stadium, conference/division layout) move once, straight into `src/sports/football` in R2, rather than into `balance.ts` and then out again. The match engine's internals (`sim/game.ts`, `wp.ts`, `moments.ts`, `calls.ts`) wait for R5's split, which also keeps R1 off the files feature sessions tune on `main`. Event outcomes (morale ±, fan ±) stay with their event text as content.
- [x] `engine/news.ts` `addNews()` (cap in `league.newsMax`) replaces 4 helper copies and every direct `news.unshift`, the UI's included; `engine/format.ts` (`fmtM`, `fmtMoney`) replaces 4 formatter copies; 11 unused exports, 7 re-exports, `void d`/`void season` and `generateDraftClass`'s unused `season` parameter removed. The single release path is **moved to R4**: AI cuts release inline and leave the trade-block flag set, so switching them to `releasePlayer` is golden-visible.

*Exit:* golden identical ✓ (also with `--check-rosters`), regular season ≥ 2× faster ✓ (bench below), merged to `main`: **waiting on the user**.

**R2: Extract football behind `Sport` (golden identical)**
- [x] `src/sports/football` layout; `Sport` interface (`engine/sport.ts`) and registry (`registerSport`, `sportOf`); `League.sport`. `SportKeys` module augmentation makes `Pos`, `Attr`, `StaffRole` and `Side` the registered sports' unions, so core types stay checked without naming football. *Deviation:* core stays at `src/engine` rather than moving to `src/core`. The rename would touch every import in the UI and every file feature sessions edit on `main`, and buys nothing the neutrality test doesn't already enforce; the test covers both paths, so a later rename is free.
- [x] Core reads positions, attributes, overall weights, value tables, age curves, body norms, archetypes, gen, schedule, postseason, awards, the match engine, stats, game plans, scout groups, the staff spec (roles, sides, archetypes, schemes, effects, role tables), league vocabulary and career training targets from the sport. Football-only tunables (`sim`, `moments`, `positionChange`, drills, scheme plan tilts, archetype effects, staff role tables, career grades and created-rookie stock) moved to `src/sports/football/balance.ts` (`FB`); `balance.ts` is down to 1,002 lines from 1,388. Staff `RoleGroup` `'hc'` is now `'head'`; the owner's 68k quote stadium and 8.5 projected home games are config.
- [x] Football leaks become sport data: 32 teams and the conference/division layout (`structure`), K/P (`specialists`), QB/K/P protection (`protectedStarters`, `minOnRoster`), the 7-seed bracket, round names and week numbering (`season.*`), scout groups. `draftRounds`, `regularWeeks` and the rest of `CONFIG.league` stay core config until R3's calendar replaces them.
- [x] Sport-neutrality test (`test/neutrality.test.ts`) on `src/engine` and `src/core`: no sport imports, no football position, attribute or staff-role literals or keys, no football vocabulary in strings. *Pending allowlist*, each with the phase that clears it: `types.ts` (R3: StatLine, BoxScore, GamePlan, Weather and decision shapes move to the sport), `events/events.ts` and `owner/events.ts` (R4: football event text moves to a sport event pack, which changes the weighted draw order).

*Exit:* golden identical ✓ after every slice, full suite green (235 tests), calibrate 0 out of band ✓, no football identifiers in core outside the pending list ✓. Size: core 10,684 lines + football 6,184 (R1: 16,282 in `src/engine`), so the split itself is close to line-neutral; the cuts come in R3–R5.

**R3: Generic model, phase runner and mode plugins (outcomes identical)**
- [x] Calendar + hook registry replaces the `flow.ts` switch; management tick decoupled from match tick. `season/flow.ts` is a phase table (one step per phase) plus core's ordered tick handlers (`CORE_TICKS`), run by `season/ticks.ts`. The ticks are `matchday`, `week`, `regularWeek`, `newYear`, `preseason` and `seasonEnd`. A week plays as matchdays (`Game.day`; absent means one matchday), each followed by the `matchday` tick. Morale, AI depth, trade blocks and the rest run once per week in `week`/`regularWeek`. *Deviations:* handlers are static ordered tables, not a runtime registry, so where a mode's work lands is a number, not an import order. The offseason phase order (re-sign, FA, draft, camp) is still core's: soccer's windows (R8) are the first that need a sport calendar.
- [x] Coach, owner and career become mode plugins (`engine/modes/`: `mode.ts` interface and registry, `coach.ts`, `owner.ts` which extends coach, `career.ts`). Modes register with the sports (`src/sports/index.ts`). Core asks `controlledPlayerId`/`isControlled`, `depthBonus`, `gameForm`, `allowsEvent` and `ownedFacility`. Modes add tick handlers by order (owner: the books at `week` 30, the year at `newYear` 55, projects at `preseason` 55; coach: the owner's goal at `preseason` 50). Modes also book the user's game, review the season, write the week-1 line, take or keep a job, and wrap the season step (career). `career/hooks.ts` is gone, and so is `advanceCareer`: `advance` runs the mode's wrapper. Career mode's flow moved from the football plugin into core; football grades his games through `sport.career.grade/summary/played`. `test/neutrality.test.ts` now also fails on a mode check outside `modes/`, `owner/` and `career/`.
- [x] `CapModel` interface with `hardCap` (`engine/cap.ts`: room, draft-year room, dead money on a release, the split of a traded deal, the league-year rollover, restructures). `contracts.ts` split into `cap.ts` and `roster.ts`, which is the only code that moves a player off a roster. `MatchSim.result(): MatchResult`, and `applyGame` books a `MatchResult`. Stats keyed by the sport: `StatLine = Record<StatKey, number>` through the `SportKeys` augmentation, along with the box score, game plan, decision and moment records, weather, awards, and the sport's own player and coach fields. Football's shapes live in `sports/football/types.ts`, so `types.ts` is off the neutrality pending list. The league rules R2 left in `CONFIG.league` (calendar, roster limits, cap numbers, minimum salary, draft rounds) moved to `sport.rules` (`FB.rules`). *Deviation:* `capHit` stays contract accounting rather than a model method, since a deal's charge is the same in every model.
- [x] `League.user.intel` and branded IDs (`engine/ids.ts`: `PlayerId`, `TeamId`, `GameId`, `PickId`, `StaffId`, `ScoutId`, minted with `as*` at creation; `MEDIA`, `NO_USER` and `NO_TEAM` are typed `TeamId`; `ids.test.ts` checks at compile time that the brands keep the kinds apart). Intel has a one-phase save loader (`upgradeIntel`) that R4 deletes. *Deviations:* `Team.block` moves to **R4** with the release-path fix: today a cut player's block flag follows him into free agency, and a per-team block can't represent that without changing outcomes. `Money` is an unbranded alias, because TypeScript's arithmetic drops brands and every sum would need a cast; the cap property tests hold integer totals. `League.players` stays keyed by number so `for...in` loops index it without casts; the ID fields and parameters carry the brands. The coach meters stay on `League.coach` until schema v2 (R4).
- [x] Market model moves into core (`engine/club/market.ts`: `marketOf`, tiers small/mid/large at 0.95 and 1.08 for about 30/40/30 of clubs, `marketT`; `club/facilities.ts`). `clubRevenue(l, teamId)` gives any club's revenue: the user's books, or the takeover baseline. The tier shows on the franchise picker and the owner page. AI payroll budgets wait for their first consumer, baseball's CapModel (R7).

*Exit:* golden identical after every slice ✓. It is byte-identical, not just outcome-identical, because the projection reads moved fields from their new homes. A 10-season `npm run longevity` gives identical output on R2 (`main`) and R3 ✓; `npm run calibrate -- --games 4000` gives the same lines as R2 ✓; the suite has 244 tests, all green. Found along the way: in `source` mode the fixture cache key hashed nothing (a dangling `else`), so fixtures never regenerated after an engine change. It's fixed and guarded by a test. Size: core 11,290 lines + football 6,257.

**R4: Schema v2 and intentional behavior changes (re-baseline)**
- [x] Drop save compat and backfills; required fields; reject v1 saves cleanly. Gone: `ensureMakeup`, `ensureStaff`, `ensureScouts` (now `openScouting`, run when the user takes a club), `upgradeOwnerSave`, `upgradeIntel`, `autoScoutSettings`, the Staff page's take-over card for coach saves without a user coach, and every "absent in older saves" optional (`moodLog`/`moodMemory`, `capBonus`, `Team.staff`/`staffDead`, history `pf`/`pa`, `playoffs`, `playCalls`/`autoScout`/`draftStrength`, `League.sport`/`staff`/`trades`/`mode`/`scouts`/`scoutRecords`, `Contract.baseCut`, the career's `recent`/`ceilingGain`/`level`/`timer`, the owner's `recent`/`pending`, football's `featured`/`drills`/`learned`). `League.mode` is the `ModeId` (`'career'`, not `'player'`). `engine/schema.ts` has `SAVE_VERSION = 2` and `saveProblem`, which the start screen runs on load and import; a v1 save gets a message saying it opens in the football-only version. Outcomes unchanged: every golden checkpoint keeps its games, boxes, logs, history, stats, trades, news, events, picks, draft and staff digests; only the parts that now carry the required fields (players, teams, clock, misc, owner, career, scouts) were re-baselined.
- [x] Clean generation draw order (no reshuffle-avoidance forks). Football's `createPlayer` draws from one stream in a documented order (archetype, ratings, name, college, measurables, drills, prefs, potential, core traits, makeup, development curve, morale) instead of forking `arch`, `drills`, `makeup` and `devcurve` by player id. The draft class's phenom draws after the class from the class stream (no `phenom`/`measurables`/`drills` forks), and so does the created rookie's re-roll. The created rookie's landing spot uses `positionNeed` (the third copy of need, with its own bar and empty slot, is gone; `career.needK`). Calibration 0 out of band on the regenerated leagues. `wp.test.ts`'s late-game reliability band goes from 0.6 to 0.8 points, with this justification: on 1,500 games per league the model runs 0.1–0.5 points overconfident on both R3 (−0.52, −0.28) and R4 (−0.42, −0.11), and 300 games add about ±0.4 points of league noise (five leagues on R3: −0.20, +0.16, −0.11, +0.08, −0.92), so the old band failed on some R3 leagues too. 0.8 still catches the 1.2-point miss the test was written for.
- [x] Unify the positional value tables and need functions per sport; refit `line.posK` with `tools/fit-line.ts`. Football's `TRADE_VALUE`, `DRAFT_VALUE`, `NEED_WEIGHT` and `MAX_SALARY` are one `sport.value` table (WR = 1; set from the old trade values and top salaries, which agreed within about 10%). Trade value multiplies by it, the market's top is `rules.topSalary` × value, draft boards add `draft.valuePts` × ln(value) (which reproduces the old board table to within a point, specialists included), and `biggestNeeds` weighs by it. Free agency and the draft share one `positionNeed` (`ai/outlook.ts`, `CONFIG.need`). The replacement levels are `CONFIG.replacement`: `slot` 48 (team strength, the outlook, the line: three copies before) and `value` 58 (trade value, AI cap cleanup and cap-relief blocks: three copies, one of them 60). *Deviation:* team strength does **not** use `value`. Weighing starters by price made it a worse predictor of results (calibrate, 4000 games: stronger team wins 0.694 → 0.671, margin SD vs expected 14.34 → 15.08) because a quarterback moves the margin about 3.5× a receiver while costing 1.6×. Strength instead uses `sport.impact`, margin points per rating point of one starter, which is `line.posK` refit per starter by `tools/fit-line.ts` (60,000 games; floor 0.005 for the punter, whose coefficient is noise). One fitted table now serves both the point spread and team strength (0.704, 14.06). So football has two position tables with two meanings, price and on-field effect, and neither is hand-set twice. `test/sim.test.ts` "talent matters" now picks two evenly matched clubs, since the regenerated league made its fixed pair lopsided (299/300).
- [x] AI cuts (`aiTrimRoster`, `aiCapCleanup`) go through `releasePlayer`, and so do expiring deals at free agency; retirement goes through `retirePlayer`. `roster.ts` is now the only code that takes a player off a roster (release, trade, retirement).
- [x] `Team.block` (player id → reason, `''` when the user listed him) replaces `Player.onBlock`/`blockReason`, read through `roster.ts` (`blockReason`, `onBlock`, `setBlock`). Leaving a club (release, trade, retirement) drops the entry, so a cut or expired player no longer carries a block flag into free agency. The coach meters are coach-mode state: `League.coach` exists in coach and owner modes only (career mode deletes it) and core reads it through `coachOf(l)`, which throws elsewhere. `upgradeIntel` went with the rest of save compat. Golden: games, trades and every other outcome part identical over the one-year runs; players (retirees' `yearsWithTeam` now resets), blocks and the career run's coach re-baselined.
- [x] Event packs (from R2's neutrality allowlist): `Sport.events` is the sport's pack, drawn together with core's common pack (`events/events.ts` exports `EventDef` and the pack helpers). Football's `media_qb`, `diva` (receivers and tight ends) and `film_tendency` (pre-snap alignment) live in `sports/football/events.ts`. The owner incident no longer says "touchdown". The AI trade call skips your protected starters (`sport.protectedStarters`) instead of reading `depth.QB`, and `fixDepth` prunes football's focal players through `sport.plans.keepOnly` instead of touching `plan.featured`. The neutrality test has no pending list any more. Golden: the coach and owner runs change (the merged list changes the weighted draw order); the career run, which has its own pack, is identical.
- [x] Re-run calibration and longevity, then retune `balance.ts`; investigate the cap-use drift (MVP status open issue) while the economy is open. **Cause:** the cap grows 5.5% a year, but market value, minimum salaries and the rookie scale were fixed dollar amounts, so every new deal shrank against the cap (1.055^27 ≈ 4.25, which is 83% → 18%). **Fix:** `capIndex(l)` and `indexed(l, $K)` in `sport.ts`. `marketValue`, `minSalary`, `rookieSalary` and `tagValue` take the league and index to the cap, and so does every player-market threshold quoted in $K (FA reserve and minimum budget, re-sign cushion, AI cap cleanup, trim dead money, trade-block cap relief, in-season signing reserve, trade value per $K of surplus, the cap-boost cheat). Owner mode's `inflation`/`k`, the staff's `capScale` and the inline copies in scouts, the user coach and the Owner page are the same function now (five copies before). No `balance.ts` retune was needed: calibration is 25/25 (it plays fresh rosters, so the economy doesn't reach it), and 30-season longevity holds steady (table below). `test/cap.test.ts` checks that tripling the cap triples every price.

  30-season `npm run longevity -- --seasons 30` (seed `longevity`), every fifth season:

  | | R3 cap use | R4 cap use | R3 starter ovr | R4 starter ovr | R3 90+ | R4 90+ | R3 FA pool | R4 FA pool |
  |---|---|---|---|---|---|---|---|---|
  | 2028 | 74.8% | 78.0% | 75.3 | 75.6 | 30 | 37 | 189 | 199 |
  | 2033 | 76.2% | 84.2% | 76.0 | 75.7 | 42 | 50 | 193 | 296 |
  | 2038 | 50.0% | 88.5% | 75.2 | 75.0 | 21 | 24 | 195 | 311 |
  | 2043 | 41.7% | 88.9% | 74.5 | 74.5 | 23 | 21 | 188 | 264 |
  | 2048 | 30.4% | 86.1% | 74.5 | 74.9 | 22 | 25 | 211 | 281 |
  | 2053 | 22.2% | 88.4% | 74.5 | 74.8 | 13 | 24 | 190 | 277 |
  | 2057 | 18.4% | 86.6% | 74.9 | 75.0 | 16 | 15 | 190 | 261 |

  The free-agent pool runs larger (246–354 from season 5 on, against 165–213) because AI budgets now feel the cap every year instead of floating on growing room. The unsigned veterans' retirement keeps it bounded. Longevity bands from here on (first set here, with headroom over this run): cap use 75–90% every season, starter overall 74–77, FA pool ≤ 400.

*Exit:* all bands green, longevity in band, before/after tables recorded here, and a new golden baseline.

*Exit evidence (2026-10-09):* calibrate 25/25 bands (4000 games); 30-season longevity in the bands above; before/after tables above; `test/golden.json` re-baselined in each behavior-changing slice, with each commit naming the parts it moved (`npx tsx tools/golden.ts --parts` lists them). The suite has 240 tests, all green, in 40 s on a warm fixture cache. Bench R3 vs R4 back to back (below): no slower, and the offseason is a little faster. Size: core 11,128 lines (R3: 11,290) + football 6,356 (R3: 6,257; it gained the event pack and the plan hook). The budget cuts are still ahead in R5 (the match engine split) and R6.

**R5: Football match engine split**
- [x] `match/resolve.ts` (plays, clock, scoring, box), `match/coach.ts` (4th down/2-pt/halftime decisions, key-down calls, Monte Carlo odds), `match/moments.ts`; `wp.ts` and `line.ts` stay. The 2,909-line `GameSim` class is a chain of four layers, each a file under 1.2k lines: `resolve.ts` `GameFlow` (state, clock, drives, kickoffs, scoring, penalties, win probability, injuries; 1,040), `plays.ts` `PlaySim` (passes, runs, kicks, tries, composites; 796), `coach.ts` `CoachSim` (the user's decisions, key-down calls, Monte Carlo odds on a throwaway `CoachSim`, halftime, tendencies; 752) and `moments.ts` `GameSim` (career moments, after the pure helpers; 622). A layer steps in through protected hooks (`waiting`, `atHalftime`, `afterStep`, `onFinish`, `snapCalls`, `resumePaused`, `holdSnap`, `afterSnap`, `endSnap`, `fourthDownChoice`, `patChoice`, `twoPtCalls`, `afterTwoPt`, `focusCarry`, `passPlay`). A hook's default draws nothing from the RNG. *Deviation:* four files, not three; play resolution alone kept the flow file over budget.
- [x] Headless/AI games never construct the interactive layers. `sport.match.create` (the season's background games) builds a `PlaySim` and takes only `{ recordLog }`; `createSim` (a watched coach game) builds a `CoachSim`; `createMomentSim` (a career game) builds a `GameSim`, and the store resumes a career game's snapshot onto one. `test/sim.test.ts` checks the class of a background game and that the same game, watched with decisions off, gives an identical result.

*Exit:* golden identical for AI games, and the coached-game and moment snapshot tests green. **Met (2026-10-09):** golden identical for all three runs, coached and career games included (`golden --parts`: identical); `test/calls.test.ts` and `moments.test.ts` green; 241 tests. Bench R4 vs R5 back to back (load ~5): generate 3,122–3,153 vs 3,246–3,380 ms, regular season 1,927–2,039 vs 1,959–2,110, free agency 340–345 vs 329–343, the same within noise.

**R6: UI on the sport registry**
- [x] `sport.ui` widgets and `sport.terms`/`sport.stats` column sets; football UI moves under `src/sports/football/ui`. *Deviation:* the widgets register in a UI-side registry, `src/ui/sport-ui.ts` (`registerSportUi`, `sportUi(l)`), not on the core `Sport`, so the engine never imports React; `src/sports/ui.ts` loads every sport's widgets for the app and UI tests, and the engine and tools never import it. Widgets: the `Watch`, `GamePlan`, `TeamStats` and `Lineup` pages (routed through `SportPage`), `GameReport` (a played game under its header), `CareerStart`, `CareerGame`, and an optional `positionChange` pair (`Hint`, `Options`). Football's: `Watch`, `GamePlan`, `TeamStats`, `GameReport` (with `BoxScore`, `DecisionLog`, `FilmReview`), `PlayGame`, `PlayerStart` and `PositionChange` under `src/sports/football/ui`; its lineup is the generic per-position depth chart. Core `Sport` gained the data the generic pages read: `stats.columns(pos)`, `stats.leaders`, `stats.line(pos, s)`, `terms` (week, game), `posNames`, `positionGroups`, `measurables` (tests, value, percentile, format), `career.blurb` and `career.readQuality`; the staff spec gained `effectLabels` and `notes`. `Sport.match.live(l, g)` returns a `LiveMatch` (snapshot, restore, score, `clockLabel`), so the store keeps the user's game in progress without knowing the sport. The Staff pages, coach builder, scouts, combine and draft board, compare tray, player card, leaders and career pages read all of this from `sportOf(l)` (staff by role group and side, not `'hc'`/`'oc'`/`'off'`).
- [x] Generic pages contain no position or stat literals. `test/neutrality.test.ts` fails on a sport import, a football position, stat key, staff role or side literal, a football-only stat access or football vocabulary anywhere in `src/ui` or `src/store`. `test/purity.test.ts` lets a sport's `ui` folder use React and fails if the sport's data or engine code imports it.

*Exit:* a UI test renders every route with football and fails on unregistered widgets. **Met (2026-10-09):** `test/ui-routes.test.tsx` reads the route tables (`CoachRoutes`, `CareerRoutes`), so every routed page is rendered (coach, owner and career leagues a week into the season, through `react-dom/server`); registering a sport UI without a widget throws, and so does rendering a league whose sport has no UI. It found a real bug from R4: History called `coachOf` in career mode. A browser smoke test of the dev server (generate, take a job, every coach-mode page, quick sim, a live game with decisions to the final, its box score) ran with no page errors; it found the franchise picker's preview reaching for the store (`ArchBadge`, needs and outlook tables now take the league). Golden identical; 246 tests.

**R7: Baseball MVP (the hardest Tier-2 case first)**

*Progress:* (1) Two sports in one program. Core's key types (`Pos`, `Attr`, `StatLine`, `GamePlan`, the box score, decision records, player and coach fields) are unions over every sport in `SportKeys`, so a second sport makes each sport's own tables and shapes stop matching them. `SportSpec<K>` and `StaffSpec<K>` are generic over one sport's keys, so each sport is checked against its own positions, attributes and chairs; `defineSport`/`defineStaff` erase them to the `Sport`/`StaffSpec` core reads. Football narrows core's union shapes where it reads its own (`fbPlayer`, `fbPlan`, `fbBox`, `fbPos`, … in `sports/football/types.ts`); core reads box-score lines through `boxLines`. Baseball's keys and shapes (`sports/baseball/keys.ts`, `types.ts`) are registered. Golden identical.
(2) Baseball plays. `sports/baseball/` has generation (handedness, archetypes, prospects), ratings and value tables, staff chairs, the plate-appearance engine (`match/game.ts`: walk, strikeout, homer and ball-in-play logits centered on the typical player, platoon and park wind, baserunning, steals, double plays, errors, starter hooks by pitch count and stamina, bullpen rest across days, the ghost runner, and steal/pitching-change decisions on the `Decision` contract), the AI lineup and rotation (`plan.ts`), the 162-game schedule (54 rounds of 3-game series, two per week; division ×5 series, league ×2, 14 of 15 interleague ×1), awards, and a 12-club postseason in best-of-3/5/7/7 series. The series engine is in core (`season/series.ts`: `Game.series`, games past the clincher dropped), ready for basketball. `teamIdentities` takes each sport's real-nickname blocklist. `npm run calibrate -- --sport baseball` plays whole seasons on fresh leagues: 15/15 bands at 9,600 games and on three seeds (runs 4.59, AVG .243, OBP .312, SLG .394, K 21.9%, BB 8.3%, HR 1.07, SB 0.50, errors 0.55, starter IP 5.49, pitches 144, home .542, extra innings 9.2%, one-run 28.2%, SD of wins 11.5–12.9). The `luxuryTax` CapModel (`cap.ts`: market-scaled AI payroll budgets, tax bills with rates rising for repeat payors) is in; booking the bills into owner books is not. Still to come: 4-game series, off days and the UI. Engine cost is 0.29 ms per game counted over a whole season with its weekly ticks (budget 0.25 ms headless), about 0.7 s for a regular season (budget 2 s). Football golden identical.
(3) The organization. A club's farm is a core player status (`'farm'`: on the club, off the active roster and its payroll, contract frozen so control counts seasons on the active roster), gated by `rules.farmMax` (0 in football). Draftees start there; the cut-down options young players down (`rules.farmAgeMax` stands in for option years) and releases the rest; spring training promotes farm players who outplay the weakest active player at their spot; in-season fills call up from the farm before signing a free agent, and returns from the injured list send someone down. A trim that can't reach the limit with a backup at every spot keeps only starters (baseball's eleven spots). Club control is `rules.control`: an expiring player under six seasons of service is renewed for a year (minimum before year three, then 40/60/80% of his asking price in arbitration) or non-tendered. The §16.10 levers are `rules.market` (football all off, facility market factor 3.5 moved there from core config): revenue sharing closes 75% of a small market's payroll-budget gap to the median, the eight smallest markets get a competitive-balance pick after rounds 1 and 2 (never tradeable, exploit-tested), small markets get a scouting-department edge, and baseball facilities don't scale with market. Draft classes were too thin to replace retiring regulars (starters fell 75 → 70.6 in ten seasons); class ceilings now run 86 down by 50 on a 0.85 curve. `npm run longevity -- --sport baseball --user none` (every club AI-run) over ten seasons: starter overall 75.4 → 76.9, average age 27, payroll 51–59% of the tax line, FA pool 100 → 435 (young farm cuts; those below replacement leave the game). Market balance on three seeds, ten seasons each: win% gap large − small .019/.039/.012 (mean .023, target ≤ .030); titles small/mid/large 9/9/12 of 30 against club shares of 30/40/30% (within ±50%). Football golden: outcomes identical; news and the career log re-baselined for the season-opener icon key (`'football'` → `'ball'`, a sport name in core).
(4) Playable. The start screen has a sport picker (`Sport.name`; a player career is offered only where `career.available`). Baseball's widgets (`sports/baseball/ui`): the live game (line score, bases and outs, the matchup, the bench coach's steal and bullpen calls), the box score report (line score with the X, batting and pitching lines, W/L/S, scoring plays, the user's calls), the game plan (batting order for the depth chart's nine, kept through game-day platoon swaps; steals, starter's leash, bullpen), team stats from box scores, the generic depth chart (rotation and bullpen are its SP and RP lists), and placeholder career widgets. Owner mode books every home game in a week (81 a season), with venue economics per sport in `rules.venue` (parks of 35–45k at a $38 reference ticket, 80% base demand, concessions $15 a head, fan-meter effects per game weighted 0.12); last year's luxury-tax bill and revenue-sharing receipts are book lines. A season owning a mid-market baseball club: about 87% full, revenue $434M against $317M of costs. Sport words reach the generic UI through `terms.coach`/`terms.semifinal`, the owner's win goals through `rules.goalWins`, and the cap model names its room ("Payroll room"). Calibration targets were checked against published 2025 league figures (runs 4.38, AVG .245, HR 1.12, SB 0.75, K about 8.3 and BB about 3.2 per team-game; several were mid-season figures): runs moved to 4.4 [4.1, 4.7], HR to 1.12, SB to 0.75 [0.55, 0.95]. 15/15 at 9,600 games on three seeds: runs 4.49–4.57, AVG .242, OBP .311, SLG .398, K 21.9%, BB 8.2%, HR 1.13, SB 0.76, errors 0.55, starter IP 5.52, pitches 144, home .543, extra innings 9.9%, one-run 28.6%, SD of wins 10.7–13.1. Browser smoke (generate a baseball league, take a job, game plan, depth chart, start the season, manage a game to the box score, team stats): no console errors. Football golden: re-baselined once, for the owner's gate incident draw now forked per game (verified: with the old fork key the run matches the previous baseline exactly).
Baseball goes second because it stresses the most seams at once: a daily calendar, a pitching staff that carries fatigue across games, no salary cap, market-driven payrolls, a farm system, and series in the postseason. If the core survives baseball, basketball becomes mostly data.
- [x] **Players.** Positions are C, 1B, 2B, 3B, SS, LF, CF, RF, DH, SP and RP. The universal attribute vector (§2.2) covers batting (contact, power, eye, avoid-K, gap, speed and baserunning), fielding (range, arm, hands, and for catchers framing and blocking) and pitching (velocity, stuff, movement, control, stamina, holding runners). Handedness (bats L/R/S, throws L/R) is a public bio fact with platoon splits. Archetypes include power pitcher, finesse, groundballer, slugger, contact hitter and glove-first.
- [x] **Lineup model.** A batting order, a defensive alignment, a 5-man rotation with rest days, and bullpen roles (closer, setup, middle, long). Pitch counts and bullpen fatigue carry across days. The AI builds lineups that platoon against the opposing starter's hand.
- [x] **Match engine.** A plate-appearance model: batter vs. pitcher rates combined by odds ratio, adjusted for park and handedness. Then the ball-in-play outcome, a baserunning advancement table, steals, errors from fielding, and pitching changes by pitch count, fatigue and leverage. Coach decisions (pinch hitter, bullpen call, intentional walk, steal) reuse the `Decision` contract. Budget: ≤ 0.25 ms per headless game.
- [x] **Calendar and schedule.** 162 games over about 26 weeks of daily slates, with off days and 3- and 4-game series. 30 teams in 2 leagues × 3 divisions. The postseason has best-of-3/5/7 series; the series engine lives in core and basketball reuses it. Management ticks stay weekly (§16.3).
- [x] **Rosters.** 26 active and 40 on the reserve roster, injured lists (short and long), and one farm tier with call-ups and options. Young players develop in the farm.
- [x] **Contracts.** No cap. A `luxuryTax` CapModel with escalating rates for repeat payors. Service time drives pre-arbitration years (near minimum), then arbitration years (salary from production), then free agency. The draft is about 10 rounds with a signing-bonus pool by slot.
- [x] **Markets and competitive balance** (§16.10) get their first real use here.
  *Deviations (Rosters, Contracts, Markets):* one injured list (out `irWeeks` = 2+ weeks), not short and long. The 40-man reserve is the offseason roster limit plus the farm, and option years are an age limit (`farmAgeMax`). Arbitration pays a share of the player's asking price (the market read of his rating and age), not his production. The signing-bonus pool is the slot salary scale (`rookieSalary` by overall pick), with no separate pool to spend. Luxury-tax bills and revenue sharing reach AI payroll budgets but not yet the owner's books or the UI labels; both come with baseball owner mode.
- [x] **Calibration bands** (per team-game unless noted; recent-era values from memory that must be checked against published season stats before they're locked, the same caveat as §7.1): runs ~4.5, AVG ~.245, OBP ~.315, SLG ~.405, K% ~22.5%, BB% ~8.5%, HR ~1.15, SB ~0.6, errors ~0.55, starter IP per start ~5.2, home win % ~.535, extra-inning games ~8%, one-run games ~28%. Per season: SD of team wins ~11–12, and league-leader ranges.
- [x] Coach mode end to end. Owner mode with 81 home games (the gate model is per game, with smaller stadiums at about 35–45k seats). Career mode deferred.

*Exit:* 10-season longevity in band, including the market-balance targets (§16.10), with the same core code paths as football (no `if (sport === …)` in core).

*Farm system (2026-10-09, after the user's design call):* the minors are abstracted. The club never sets minor-league lineups and no minor-league games are scheduled, but the levels, development and stats are real. `rules.farm` (null in football) holds the farm's size, option age, the ready bar (68), the levels (Rookie / A / AA / AAA by how far a prospect sits below ready on his club's read), the priority cap and shares, and the cost of rushing. Core `club/farm.ts` handles levels, rankings (the consensus top 100, and farm systems ranked on their best fifteen prospects), the ETA (the season a viewer's read projects him to ready, at the growth it reads; a two-season window when knowledge is thin), priorities, user call-ups and send-downs, and rushing. At season's end each farm player gets a minor-league season from the sport's `farmSeason`: baseball's runs plate appearances against the typical player at his level through the game engine's own chances (`match/pa.ts`, now the one copy of the PA formulas). A season played every day (a priority, up to six) develops a prospect faster than sharing time. Development uses `sport.stats.playingShare` instead of football's 12-game constant (baseball: plate appearances or outs). A young big-leaguer more than 8 points short of ready is rushed: he grows slower and may lose ceiling. AI clubs promote only through AAA, or on a read well past ready. A new league starts every club with a farm of prospects one to three years into their development, and there are no camp signings. UI: a Farm system page (level, our grades, ETA, top-100 rank, last season's line, Priority, Call up); a league Prospects page (top 100, farm systems); the player card shows the farm level, ETA, prospect rank and minor-league lines, plus Call up / Play every day / Send down. Minor-league lines per level: AVG .23–.25, ERA 4.0–4.2. Calibration 15/15. Ten-season longevity: starter overall 76.5 → 78.5, holding from year five. A season costs about 13% more than before the farm (1,640 players against 1,220, back to back under the same load).

*Playtest notes (2026-10-09):* the farm is a tab on the Roster page instead of its own sidebar entry. Free agency shows prospects' ETA and offers a minor-league deal for anyone your staff reads short of ready and who isn't asking much more than the minimum: the minimum, straight into the farm. AI clubs fill open farm spots that way at the cut-down. Asking prices pay for a track record (`rules.proven`): a player with no big-league seasons asks `floor` of what his rating is worth above the minimum, rising to all of it after `years` (baseball 0.2 over 4 seasons, football 0.6 over 2). Football golden was re-baselined for this, the players part only, and football longevity holds its bands (starter overall 74.5–75.3, FA pool ≤ 264, cap use 79–91%, the same 91% peak as before the change). Coach mode now earns skill points on the job (`Coach.points`, `pointLog`; CONFIG.staff.userCoach.earn/develop): 2 a season, 3 for the owner's goal, playoffs 1 plus 1 a round won, a title 3, and 1 per young player who gained 4+ overall in the offseason (up to 3). They're spent on the coaching staff page, 1 point a skill point up to 80 and 2 beyond, capped at 95. The dashboard flags unspent points.

*Deviations (Players, Lineup, Match engine, Calendar):* there's no separate gap attribute (power and speed set the extra-base share), and "hands" is the fielding attribute. Park effects are the wind only (out, in, still), with no per-park factors. Coach decisions are steals and going to the bullpen; pinch hitting and the intentional walk are typed in `DecisionKind` but not offered yet. Every series is three games, two a week (days 1–3 and 4–6, the seventh an off day), with no four-game sets. A headless game costs 0.25 ms against a 0.25 ms budget: 0.05 ms simulating, 0.21 ms building the two sides (rosters, rested arms, staff edges), so the side build is where to look if it needs to get cheaper.

*Exit evidence (2026-10-09):* ten-season baseball longevity with every club AI-run holds starter overall at 75–77, average age 27 and payroll at 51–59% of the tax line. Market balance across three seeds × ten seasons: a large-minus-small win% gap of .023 (target ≤ .030), and titles within ±50% of each tier's share of clubs. Calibration is 15/15 on three seeds. Core has no `if (sport === …)`: the neutrality test covers football and baseball positions, attributes, chairs, vocabulary and sport-name literals in `src/engine`, and the generic UI. Football golden holds identical through R7, except two re-baselines, each verified to touch only the part it names: the season-opener icon key, and the owner gate draw. Not done: player careers in baseball (deferred by the item above), the FA pool settling at about 450 rather than under 400 (young farm cuts), and a 30-season market run (the §16.10 targets are stated for 30).

**R8: Basketball, then soccer.** Basketball reuses the series engine and the market model. It adds a `softCap` CapModel (tax line, Bird rights), positions PG/SG/SF/PF/C with flexible slots, a minutes/rotation lineup model, a possession-based match engine (bands: pace, eFG%, TOV%, ORB%, FT rate, points, home win %, margin SD), an 82-game schedule and a 2-round draft. Soccer brings 3/1/0 points with goal-difference tiebreaks, a single table with promotion/relegation across tiers, transfer windows with cash in trades, `wageBudget`, an academy instead of a draft, and multiple competitions (league plus cup) on one calendar. Each sport gets its own subsection here before it starts.

### 16.7 Budgets

| Measure | Now (2026-10-08) | Target |
|---|---|---|
| Engine lines (core + football) | 16.0k | ≤ 12k, with `src/core` ≤ 6.5k |
| `sim/game.ts` | 2.9k in one class | 3 files, each ≤ 1.2k |
| Regular season, coach mode (272 games) | 1.5 s (3.0 s in `profile-phases`) | ≤ 0.6 s |
| `generateLeague` with prior season | 2.5 s | ≤ 1.2 s |
| `npm test` wall clock | 190 s | ≤ 45 s |
| Calibration | 25/25 bands | 25/25 bands |
| Baseball regular season (2,430 games + 26 weekly ticks) | n/a | ≤ 2 s |

Bench results go here as each phase lands.

**R4 vs R3, back to back** (best of 3, seed `bench`, two rounds each, load 4–9 from other work): generate with prior season R3 1,097–1,119 ms, R4 1,054–1,064; regular season 617–630 vs 630–631; free agency 138–140 vs 120–121; draft 224–225 vs 204–206. Absolute numbers are above the quiet-machine R3 line below because of the load; the comparison is the point.

**R3** (best of 3, seed `bench`, a quiet machine at load ~3): generate with prior season 676 ms; one week 25 ms; whole regular season 381 ms; playoffs 11, seasonEnd 36, resign 44, freeAgency 86, draft 135, preseason 28 ms. Regular season and generation are inside their budgets (≤ 0.6 s, ≤ 1.2 s). These are the first numbers from an unloaded machine, so they aren't comparable to the loaded R0/R1 tables below; the R1 speedups were measured back to back. `npm test` on the same machine: 14–33 s wall (warm–cold fixtures), inside the 45 s budget.

**R0 baseline** (`npm run bench`, best of 3, seed `bench`, node 26.8, load ~6 on 8 cores): generate with prior season 2,454 ms; one regular-season week 95 ms; whole regular season 1,432 ms; playoffs 24, seasonEnd 95, resign 168, freeAgency 651, draft 648, preseason 87 ms.

**R1 vs R0, same conditions.** The machine ran about 3× slower in this window than for the R0 baseline above, so both commits were benched back to back (best of 3, load 5–10):

| | R0 (`4991ba9`) | R1 | Speedup |
|---|---|---|---|
| generate with prior season | 7,182 ms | 3,311 ms | 2.2× |
| regular season | 4,102 ms | 2,068 ms | 2.0× (1.98–2.06× across runs) |
| free agency | 1,620 ms | 412 ms | 3.9× |
| draft | 1,613 ms | 634 ms | 2.5× |
| re-sign | 417 ms | 224 ms | 1.9× |

`npm run calibrate -- --games 2000` gives the same output line for line on both commits. Full suite on a cold cache: 619 s CPU (R0 cold: 1,096 s). Engine size went *up* in R1, from 15,978 to 16,282 lines: config entries with comments, the roster index, the caches and two small modules. The cuts come in R2–R5 (duplicate tables, the sim split, save compat in R4).

### 16.8 Fictional-content rules for new sports

Hard rule 9 applies to every sport. Never use real league names (NBA, WNBA, MLB, MLS, NHL, Premier League, La Liga, Serie A, Bundesliga, UEFA, FIFA), real event brands (World Series, NBA Finals, Champions League, World Cup, All-Star Game as a brand) or real club names and nicknames. Each sport's name pool keeps a real-nickname blocklist, and soccer adds a real-club blocklist (including "FC <real city>" and "United/City" pairs with real cities). Generic nouns are fine: finals, playoffs, all-star, transfer window, relegation, draft lottery.

### 16.9 Decisions (defaults; the user can override)

1. **Saves break at R4.** v1 saves stay playable on `main`, and the branch rejects them with a message.
2. **Baseball is the second sport** (the user's call, 2026-10-08). It exercises the most new machinery at once: a daily calendar, pitching staffs, no cap with market-driven payrolls, a farm system and series. Basketball follows and should be mostly data on top of baseball's seams. Soccer is last.
5. **Market balance defaults to "balanced"** (§16.10). Small markets are compensated through information, coaching and cost-controlled youth, not by free rating points.
3. **Folders, not packages.** `src/core` and `src/sports/*` live in the one Vite package. Splitting into `packages/` waits until something outside this app consumes the engine.
4. **One sport per league.** `League.sport` is fixed at creation, and the start screen picks the sport.

### 16.10 Markets and competitive balance (core; baseball first)

Every club has a market size. Today it's `marketOf` in `owner/hooks.ts`: a stable hash between 0.78 and 1.3. It sets stadium size, ticket prices, merch and sponsors, and it raises facility levels (`facilities.marketK`, 3.5 levels per market point). Football's hard cap neutralizes the payroll side. Baseball has no cap, so market size becomes payroll size, and big markets would compound their advantage through both payroll and facilities. The rewrite makes markets a core system with balance levers. Each sport configures the levers, and each lever is measured in longevity.

**Model.**
- Market tiers (small / mid / large) are bucketed from the multiplier and shown on the franchise picker and team pages. The multiplier drives local revenue (gate, local media, merch, sponsors), and the owner books already model all of it.
- **AI payroll budget** (sports without a hard cap): revenue × the sport's payroll share × a team-mode factor (contenders spend up, rebuilders down), limited by tax aversion. In coach mode the owner sets the user's budget and it shows up in the owner goal. In owner mode the user sets it.
- Big-market facility advantages (`facilities.marketK`) become per-sport balance. Baseball starts with them neutralized, since payroll already carries the market effect.

**Levers for small markets.** Each lever is per-sport balance and defaults to on in baseball. The principle is that a small market wins through information, teaching and cost control. It never gets hidden rating points.
1. **Revenue sharing.** Luxury-tax proceeds plus a share of local revenue go to clubs below the median revenue. That's a line on the owner books, and it raises an AI club's budget.
2. **Competitive-balance draft picks.** The smallest-revenue clubs get extra picks after rounds 1 and 2, on top of reverse-record order.
3. **Scouting edge.** Small-market clubs start with a scouting department above neutral (inverse to market), so they get more info per scouting point and sharper reads on prospects and on other clubs' players. That makes them better at finding trade and free-agent bargains. It runs through the existing facility and perception hooks, so the edge is better information about the truth, never a change to the truth.
4. **Coaching and development.** Staff budgets get a floor that's equal across clubs, so any club can field a full staff. Coach interest (the unbuilt §15.9 item) weighs autonomy and a young roster, so good teachers take small-market jobs. Small-market clubs also get a development edge through the training-facility baseline.
5. **Cost-controlled youth.** Pre-arbitration and arbitration years keep drafted and developed players cheap for about six seasons. This is the structural reason scouting and development pay off most for clubs that can't buy free agents.

**Targets** come from a league setting, *Market balance*:
- *Balanced* (default): over a 30-season longevity run, the average win% gap between large and small tiers is ≤ .030, and each tier's share of titles is within ±50% of its share of clubs.
- *Realistic*: a gap of about .050–.070 is allowed.

`npm run longevity` prints win%, playoff rate, titles, payroll and revenue by market tier. The UI names each boost where it applies ("Competitive balance pick", "Revenue sharing: +$X", the scouting department's level).

**Football.** The same model applies, with the levers off by default. The hard cap already equalizes payroll, and §14.6 notes that well-equipped big-market clubs can become long-lived powers. Turning on lever 3 or 4 for football is a balance change for R4 or later.
