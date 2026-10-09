# CLAUDE.md

This is a browser-based American football franchise management sim. It's local-first: there's no backend, and the whole thing is TypeScript, React, Vite, Tailwind, Dexie, and a Web Worker. **PLAN.md is the source of truth** for architecture, the data model, and build order. Read the relevant PLAN.md section before starting any feature, and tick its checkbox when the feature lands. The "MVP status" section at the top of PLAN.md lists what's built and where the code deliberately deviates from the plan. If an implementation needs to deviate from the plan, update PLAN.md in the same change and say why.

## Multi-sport rewrite
The rewrite lives on branch `multi-sport-engine` (worktree `../football-multisport`). It turns the engine into a sport-agnostic franchise engine. Football is the first sport plugin, followed by baseball, basketball and soccer. **PLAN.md §16 is the source of truth for this work.** Read §16 before touching engine structure, and tick its R-phase checkboxes as items land. Football feature work happens on `main`. R0–R1 (golden master, fixtures, speedups, config cleanup) are merged there.
- **Golden master.** `test/golden/*.test.ts` digests seeded coach, owner and career runs against `test/golden.json`. On the rewrite branch, R4 (schema v2, unified value tables, cap indexing) re-baselined it; from R5 on, refactors must leave it identical (R5: identical for AI games), and a change meant to alter behavior has to belong to a phase that allows it. `--parts` lists every part a change moved, run-wide. On `main`, a deliberate behavior change (tuning, a new feature) re-baselines with `npm run golden -- --write` in the same commit, saying why. When golden fails unexpectedly, the failure names the run, the phase and the parts that diverged.
- **Dependency direction.** Core (`src/engine`, PLAN §16.6 R2 kept the name) imports only itself. `src/sports/<sport>` imports core; its `ui/` folder may also import `src/ui`. `src/ui` and `src/store` import core and the sport UI registry (`src/ui/sport-ui.ts`), never a sport: `test/neutrality.test.ts` fails on a sport import or a position, stat key, staff role or vocabulary literal there. Core contains no sport identifiers (`'QB'`, `touchdown`, `'PG'`, …): a sport fact goes on the `Sport` interface or in that sport's `balance.ts`. Never write `if (sport === …)` in core.
- **One copy of everything.** One positional value table per sport, one need function, one release path, one formatting helper. Before adding a table or helper, search for an existing one.
- **No save archaeology.** From R4 on there are no "absent in older saves" optionals, backfills, or RNG forks added only to avoid reshuffling old seeds. The schema is v2, and v1 saves stay on `main`.
- **Budgets** (PLAN §16.7): the engine is ≤ 12k lines with `src/core` ≤ 6.5k, a regular season takes ≤ 0.6 s, and `npm test` takes ≤ 45 s. Run `npx tsx tools/bench.ts` (from R0) on perf-sensitive changes and record the results in §16.7.
- Hard rule 9 covers every sport. See §16.8 for the real leagues, events and clubs that must never appear.

## Commands
Node 26 and npm.
- `npm run dev`: Vite dev server
- `npm test`: Vitest (engine, worker, and UI projects, plus a small calibration smoke test)
- `npm run test:fast`: the same suite with fixtures keyed on `test/golden.json` instead of the engine source, so behavior-preserving refactors don't regenerate every fixture (see `test/fixtures.ts`). Run plain `npm test` before committing.
- `npm run calibrate -- --games 4000 [--seed x]`: calibration report against real-league bands
- `npx tsx tools/profile-phases.ts`: time spent per season phase
- `npx tsx tools/bench.ts [--runs 3]`: best-of-N timings for generation, a week, the regular season and each offseason phase (PLAN §16.7)
- `npx tsx tools/golden.ts [--write] [--years N] [--parts]`: golden-master check against `test/golden.json` (PLAN §16.5); `--write` re-baselines, which is allowed only in a phase that changes behavior; `--parts` lists every differing part at any checkpoint
- `npm run longevity`: 30-season headless drift check
- `npm run lint` / `npm run typecheck` / `npm run format`

Before you call a task done, run `npm run typecheck && npm run lint && npm test`. Any change that touches a sport's match engine (`sports/football/match`) or either `balance.ts` must also run `npm run calibrate` (and `npm run longevity` for dev/market/draft changes).

## Layout
```
src/engine/            core: sport-neutral game logic (no DOM/React/Dexie, no Math.random, no sport identifiers)
  sport.ts             the Sport interface, SportKeys augmentation (Pos/Attr/StaffRole/Side), defineSport, registry, sportOf, capIndex/indexed (money quoted at the starting cap)
  core/rng.ts          seeded sfc32 + hash-derived forks, hashNormal for stable perception noise
  config/balance.ts    every sport-neutral tunable
  types.ts             League/Player/Team/Game/etc. (sport shapes come in through the SportKeys augmentation)
  ids.ts               branded ids (PlayerId, TeamId, GameId, PickId, StaffId, ScoutId) and Money ($K)
  intel.ts             the user's knowledge of players (League.user.intel): looks, workouts, medicals, revealed traits, tags
  schema.ts            SAVE_VERSION (2) and saveProblem: the start screen refuses v1 and unknown saves
  perception.ts        what a team believes about a player (ranges, confidence, trait signals)
  ratings.ts           position overalls, market value, rookie scale, letter grades (tables from the sport; money indexed to the cap)
  cap.ts               contract accounting and the CapModel (football: hardCap): room, dead money, trades, rollover, restructure
  roster.ts            roster index, release, transfer and retirement (the only code that moves a player off a roster); trade blocks (Team.block)
  club/                market size and tiers (§16.10), club facilities
  gen/                 names, teams, initial league (players and draft classes come from sport.gen)
  season/              standings/tiebreakers; flow.ts (phase table + core tick handlers), ticks.ts (ordered tick runner)
  modes/               coach, owner and career as plugins (mode.ts: the questions core asks, the registry)
  offseason/           progression/retirement, market (re-sign, FA, AI roster moves), draft
  trade/trade.ts       AI valuation + acceptance, counters
  events/events.ts     BitLife-style random events (trait-driven; many reveal hidden traits): the engine and the common pack; sports add theirs (sport.events)
  ai/depth.ts          depth charts, team strength
  career/              player career scaffolding (PLAN §13): state, activities, player-side events
  owner/               owner mode (PLAN §14): the books, gate model, suppliers, stadium, sponsors; hooks.ts; owner events
  staff/               coaching staffs (PLAN §15): model.ts (StaffSpec shape), staff.ts (effects, budget, hire/fire), carousel.ts
src/sports/            one folder per sport; index.ts registers them (imported by main.tsx, test/setup.ts and every tool)
  football/index.ts    `football = defineSport({...})`: wires everything below
  football/balance.ts  football's tunables (FB): league rules, sim, moments, drills, position changes, coaching effects, created careers
  football/rules.ts    roster shape, age curves and VALUE (the one positional value table); FB.sim.line.impact is the fitted on-field table
  football/events.ts   football's event pack
  football/types.ts    football's shapes: stat line, box score, game plan, drills, decisions and moments
  football/keys.ts     positions, attributes, staff roles, sides (and the SportKeys augmentation)
  football/match/      the match engine in four layers: resolve.ts (GameFlow: state, clock, scoring) → plays.ts (PlaySim: play
                       resolution; background games) → coach.ts (CoachSim: the user's decisions, calls, odds) → moments.ts
                       (GameSim: career moments); index.ts builds each; build.ts, calls, line, wp, coaching.ts
  football/            gen, rules, ratings tables, archetypes, schedule, postseason, awards, staff-defs, scouting, career, calibration
src/store/             Zustand store (league + rev counter, autosave); saves.ts = save API (SQLite via /api/saves, IndexedDB cache)
server/                Node-only: SQLite save store + the Vite plugin that serves /api/saves (data/football.sqlite)
src/ui/                React pages/components; view.ts = perception-only display helpers; sport-ui.ts = the sport widget
                       registry (each sport's src/sports/<sport>/ui registers; src/sports/ui.ts loads them for the app)
tools/                 calibrate.ts, longevity.ts, profile-phases.ts, golden.ts, bench.ts (run with tsx)
test/                  vitest suites (sim, calibration smoke, trade exploits, cap, perception, schedule, season loop, golden, neutrality, purity)
```

## Hard rules
1. **Engine purity.** `src/engine/**` never imports React, Dexie, `src/worker`, `src/ui`, or DOM APIs, and never uses `Math.random`, `Date`, or `performance.now`. ESLint isn't set up yet; until it is, `test/purity.test.ts` enforces this for `src/engine` (and `src/core`/`src/sports` once they exist). The engine has to run unchanged in Node.
2. **All randomness goes through `Rng`.** Get randomness from the `ctx.rng` you were handed. Fork named substreams for independent processes: `rng.fork('game', gameId)` or `rng.fork('dev', season, playerId)`. A result must never depend on the order in which other independent things were simulated.
3. **Config and RNG.** For the MVP, engine modules import `CONFIG` from `config/balance.ts` directly (see PLAN.md, MVP deviations). RNG is never global: create streams with `new Rng(league.seed).fork(...)` or receive one as a parameter.
4. **Every tunable lives in `src/engine/config/balance.ts`** (sport-neutral) **or `src/sports/<sport>/balance.ts`** (that sport's sim, drills, coaching effects). That covers game-balance constants, league rules, probabilities, and curve parameters. Magic numbers in engine logic are bugs. Group constants by system and add a one-line comment giving each one's meaning and units.
5. **Hidden truth is never displayed.** In the MVP the UI holds the whole League object, so this rule is enforced by convention: UI code reads ratings, potential, traits, and prefs ONLY through `src/ui/view.ts` / `engine/perception.ts` (ranges, grades, confidence, trait signals). Never render `p.ratings`, `p.potential`, `p.traits`, or `p.illusion` directly.
6. **Never display a true rating as an exact number.** Measurables (once measured), stats, contracts, and injuries are the only exact facts the UI shows.
7. **Money is integer thousands of dollars (`Money`, $K).** Don't use floating-point dollars. Round only at defined points (proration) and test that rounding keeps totals exact.
8. **IDs are branded integers** (`PlayerId`, `TeamId`, …). Don't mix them up or use string IDs.
9. **Everything is fictional.** No real players, teams, cities-as-team-names, leagues, logos, or trademarks. Never use "NFL", "Super Bowl", "Pro Bowl", "Combine" as a brand, or real team nicknames in UI strings or generated content. Generic terms like "combine", "pro day", and "franchise tag" are fine as lowercase generic nouns. Name pools must keep their real-team-nickname blocklist.

## Code conventions
- TypeScript is `strict` with `noUncheckedIndexedAccess`. Don't use `any`. Use `unknown` plus narrowing at trust boundaries, and zod only for import and migrations.
- Prefer plain data (interfaces and discriminated unions) and functions over classes. Classes are fine for small stateful utilities like `Rng`.
- Engine functions may mutate the `LeagueState` they're given (for performance). Name mutators `apply*`, `advance*`, or `set*`. Pure queries return new values.
- In sim hot paths, avoid per-play allocation and string building. Emit compact structured events and render text lazily in the UI.
- Files and folders use kebab-case. Types are PascalCase. Functions and variables are camelCase. Constants in `balance.ts` are camelCase inside nested objects (`cfg.sim.pass.baseCompletion`).
- Put tests next to the code they test (`foo.ts` → `foo.test.ts`). Harness-style tests live in `test/`.
- Tests get leagues from `testLeague(seed, coachName?, opts?)` in `test/fixtures.ts`, not `generateLeague`. It takes the same arguments and returns the same league, cached on disk in `.cache/leagues` and keyed by a hash of the engine source, so a load costs about 20 ms instead of about 2.5 s. Call `generateLeague` directly only when the test is about generation itself.
- Keep comments sparse. Explain *why* and name the model or rule being implemented (for example, "post-June-1 split per §6.4"), not what the next line does.

## State & reactivity (one shared state)
- The running game is ONE mutable `League` object in the Zustand store (`src/store/store.ts`). Every write goes through `act(fn)` or `runAsync(...)`. They call `commit()`, which (1) runs `invalidateCaches()`, (2) bumps `rev` so subscribers re-render, and (3) schedules an autosave. Pending saves also flush on `pagehide` or when the tab is hidden.
- Never mutate the league outside `act`, and never cache league-derived data with `useMemo(..., [league])`. The object's identity never changes, so it goes stale. Use `useDerived(fn, deps)`, which keys on `rev`. `test/state.test.ts` fails on any `useMemo` in `src/ui` (except StartScreen's local preview).
- Any new engine-level cache must call `registerCache(name, clear)` from `engine/core/cache.ts`, and it must be added to the registry test.

## UI conventions
- Minimal Linear/Notion style. Use only semantic tokens (`bg-surface`, `bg-elevated`, `text-fg`, `text-muted`, `text-faint`, `border-line`, `bg-accent`, `text-good/bad/warn`), which are defined in `src/index.css` for both dark and light themes. Don't use raw Tailwind palette colors (`slate-*`, `emerald-*`, …).
- **No emoji anywhere**, in the UI or in engine strings. Use `lucide-react` icons. News and events store an icon *key* (`icon: 'siren'`) that `src/ui/icons.tsx` maps to a component.
- Use the primitives in `src/ui/components/ui.tsx` (`Button`, `Select`, `Tabs`, `Segmented`, `Switch`, `Card`, `Modal`, `Badge`, `KV`, `PageHeader`). Never use native `<select>`.
- Data tables use `.tbl`. Any row representing a player is fully clickable (`className="row-click"` + `onClick={() => openPlayer(id)}`). Buttons inside rows call `stopPropagation`. Numeric columns use `num`, and stacked tables share a `table-fixed` `<colgroup>` so their columns align.
- Player tables start with a `<CompareHeader />` / `<CompareCheck id />` column so players can be added to the compare tray (max 4, store state `compare`). The player card has a `CompareButton`.
- List tables are sortable. Use `useSort(rows, accessors, initial, ascFirst)` with `<SortTh>` headers from `ui.tsx`: text, age, and rank columns sort ascending first, everything else descending. Sort the full list first, then slice for display.

## Testing expectations
- **Sim engine:** add unit tests for resolution functions with fixed seeds, add directional tests (a better matchup should give a better expected outcome over N trials), and keep calibration bands green.
- **Cap math:** unit tests plus fast-check property tests. Examples: total cash equals total cap charges plus dead money, and a restructure never changes total cash.
- **AI valuation:** the exploit suite in PLAN.md §6.6 has to pass. Any new trade or FA rule needs an exploit test.
- **Determinism:** the same seed and the same inputs must give identical output, including for a game replay with recorded coach decisions.
- For a statistical assertion, use enough trials and bands wide enough to be non-flaky with a fixed seed. Never loosen a band just to make a test pass. Retune `balance.ts` instead, or raise the band with a justification in PLAN.md.

## Workflow
- Work phase by phase as laid out in PLAN.md §9. Don't start the next phase's features early, except for type stubs and seams the plan calls for.
- When calibration numbers change meaningfully, paste the before/after metrics table into the change summary.
- Don't add dependencies beyond those listed in PLAN.md §0 without saying why.
