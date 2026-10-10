// Baseball's tunables (PLAN §16.4, §16.6 R7): league rules, player generation, the plate-appearance model and the
// staff tables. Sport-neutral numbers stay in engine/config/balance.ts. Money is $K.
import type { BaseballPos } from './keys';

export const BB = {
  // League rules (sport.rules). No salary cap: `cap` is the luxury-tax threshold (engine/cap.ts luxuryTax).
  rules: {
    cap: 237_000, // $K luxury-tax threshold in the first league year
    capGrowth: 0.03, // per league year
    rosterMax: 26, // active roster from opening day
    offseasonRosterMax: 40, // the reserve list, until the final cuts
    rosterMin: 24, // fewest players a club may carry
    irWeeks: 2, // a player out at least this long goes on the injured list and off the active roster's count
    minSalary: 740, // $K league minimum
    minSalaryPerExp: 0, // the minimum doesn't rise with service time...
    minSalaryCap: 740, // ...so it stays here
    tradeDeadlineWeek: 17, // trades allowed through this week
    regularWeeks: 27, // 27 weeks of two three-game series: 162 games
    vetBonusShare: 0.05, // share of a free-agent deal's AAV paid as prorated signing bonus
    maxProrationYears: 5,
    draftRounds: 10,
    seasonEndingWeeks: 20, // an injury at least this long reads "out for the season"
    topSalary: 32_000, // $K a 99 overall commands at a value-1 position (sport.value)
    rookieTop: 2_600, // $K a year for the first pick (signing bonus spread over his pre-arbitration years)
    rookieYears: 3, // pre-arbitration years on a first contract
    faPoolSize: 80, // unsigned veterans at generation
    initialSlotMax: 300, // latest draft slot a generated young player's first deal is priced at
    goalWins: { high: 78, low: 66 }, // of 162
    proven: { years: 4, floor: 0.2 }, // an undrafted or minor-league free agent gets close to the minimum
    // The farm: drafted and optioned players off the 26. Levels are where the club's read places him, not rosters the
    // user manages.
    farm: {
      max: 24,
      optionAge: 26,
      ready: 68,
      levels: [
        { name: 'Rookie', gap: 99 },
        { name: 'A', gap: 18 },
        { name: 'AA', gap: 10 },
        { name: 'AAA', gap: 4 },
      ],
      priorityMax: 6,
      share: { normal: 0.7, priority: 1 },
      rushGap: 8,
      rushGrowth: 0.1,
      rushPotential: 4,
    },
    control: { years: 6, arbFrom: 3, arbShare: [0.4, 0.6, 0.8] }, // six years of control, arbitration from year three
    // 81 home games in smaller parks at lower prices; each game moves the fans about a tenth as much as a football Sunday.
    venue: {
      capacity: [35_000, 45_000],
      suites: [50, 80],
      quoteSeats: 40_000,
      homeGames: 81,
      ticket: 38,
      parking: 25,
      demand: 0.8, // most nights the park isn't full
      perCap: 15,
      gamedayCost: 220,
      merchWeek: 750,
      playoffPayout: 1_200,
      winPrior: 20,
      gameFans: 0.12,
    },
    // Small-market levers (§16.10): payroll already carries the market, so facilities don't scale with it.
    market: { revenueShare: 0.75, balancePicks: 8, scoutingEdge: 8, facilityMarketK: 0 },
  },

  // A full season's work for development's playing-time bonus (sport.stats.playingShare): hitters by plate
  // appearances, starters and relievers by outs.
  fullSeason: { pa: 450, spOuts: 450, rpOuts: 180 },

  // The farm's season model (farm.ts): no games, a season of plate appearances against the typical player at his
  // level, through the same chances as the game engine (match/pa.ts).
  farmSim: {
    levelDrop: [30, 22, 15, 9] as readonly number[], // rating points the typical player at each level sits below the majors' (Rookie, A, AA, AAA)
    pa: 520, // plate appearances in a full minor-league season
    games: 130,
    spOuts: 420, // outs a full-time starter gets (about 140 innings) over...
    spGames: 26, // ...this many starts
    rpOuts: 180,
    rpGames: 50,
    // Runs from a line (linear weights): per single, double, triple, homer, walk or HBP.
    weights: { single: 0.47, double: 0.78, triple: 1.09, homer: 1.4, walk: 0.33 },
    runScale: 0.7, // those weights overcount without the outs that strand runners: scaled to the league's runs per game
    runShare: 0.52, // of the runs a hitter produces, those he scores...
    rbiShare: 0.5, // ...and drives in, plus...
    rbiPerHomer: 0.5, // ...this per homer
    earned: 0.92, // share of runs allowed that are earned
    decisions: 0.62, // decisions per start
    pythag: 1.83, // exponent of the win-share estimate from runs allowed against the level's typical runs
    levelRuns: 4.6, // typical runs per nine innings in the minors
  },

  gen: {
    draftClassSize: 360, // prospects in a class (ten rounds of thirty picks, plus the undrafted)
    attrNoise: 6, // sd of a key attribute around the target overall
    offNoise: 8, // sd of an off-position attribute around its base
    // Typical off-position values: what a pitcher hits like, what a slugger's glove is.
    hitterBase: { vel: 30, stf: 25, mov: 30, ctl: 30, sta: 30, hld: 30, frm: 35, blk: 35 },
    pitcherBase: { con: 22, pow: 20, eye: 22, avk: 22, spd: 40, bsr: 35, fld: 50, rng: 45, arm: 60, frm: 30, blk: 30, hld: 50 },
    // Height (in) and weight (lb): mean, sd, mean, sd.
    body: {
      C: [72, 1.6, 215, 12],
      '1B': [74.5, 1.8, 225, 14],
      '2B': [71, 1.6, 190, 10],
      '3B': [73, 1.6, 210, 12],
      SS: [72, 1.6, 190, 10],
      LF: [73, 1.8, 205, 12],
      CF: [72.5, 1.6, 195, 10],
      RF: [74, 1.8, 210, 12],
      DH: [74, 1.8, 228, 14],
      SP: [75, 1.8, 215, 14],
      RP: [74.5, 2, 215, 16],
    } as Record<BaseballPos, readonly [number, number, number, number]>,
    lefty: { bat: 0.22, batIfThrowsL: 0.8, throw: 0.27, switch: 0.08 }, // share batting left (right-handed throwers; left-handed ones), throwing left, switch-hitting
    // Prospect classes: relative counts by position, quality curve and age.
    classMix: { C: 22, '1B': 14, '2B': 18, '3B': 18, SS: 30, LF: 14, CF: 26, RF: 18, DH: 4, SP: 110, RP: 60 } as Record<string, number>,
    classTop: 86, // the first prospect's target ceiling...
    classSpan: 50, // ...falling this far by the last...
    classCurve: 0.85, // ...along this curve
    classNoise: 4,
    classAges: [18, 19, 20, 21, 22] as readonly number[],
    classAgeWeights: [3, 1, 2, 5, 3] as readonly number[],
    classGap: 16, // mean gap between a prospect's ceiling and his overall now, plus...
    classGapPerYear: 2, // ...this per year younger than 21
  },

  // The plate appearance (match/game.ts). League rates are per PA (or per ball in play); ratings move them in logit
  // units per 10 rating points above the league's typical player (`center`).
  sim: {
    center: { bat: 74, pitch: 71, field: 75 }, // the typical hitter, pitcher and fielder per PA (rating points; measured on fresh leagues)
    hbp: 0.011, // hit by pitch, per PA
    walk: 0.08, // walk, per PA
    strikeout: 0.249, // strikeout, per PA that isn't a walk or HBP
    homer: 0.039, // home run, per contact (PA that's none of the above)
    babip: 0.273, // hit, per ball in play
    double: 0.235, // share of non-homer hits that are doubles...
    triple: 0.022, // ...and triples
    k: { eye: 0.11, ctl: 0.102, frame: 0.038 }, // walk logit per 10: batter eye (+), pitcher control (−), catcher framing (−)
    so: { avk: 0.102, con: 0.038, stf: 0.11, vel: 0.046, frame: 0.032 }, // strikeout logit per 10: batter (−), pitcher (+)
    hr: { pow: 0.151, mov: 0.065, stf: 0.027, wind: 0.12 }, // home-run logit per 10: power (+), pitcher (−); wind out/in
    bip: { con: 0.058, mov: 0.046, stf: 0.013, def: 0.052, spd: 0.019 }, // hit-on-ball-in-play logit per 10
    platoonSwap: 3, // a bench bat with the platoon edge starts if his bat is within this many points
    platoon: 0.1, // logit edge to a batter facing an opposite-handed pitcher (switch hitters always have it)
    xbh: { pow: 0.18, spd: 0.25 }, // double / triple share shift per 10 of power / speed
    groundShare: 0.45, // share of balls-in-play outs on the ground (sinkerballers more)
    groundMov: 0.05, // ...plus this per 10 of movement
    dp: 0.2, // double play, per ground-ball out with a runner on first and fewer than two out
    groundScore: 0.36, // a runner on third scores on a ground-ball out (fewer than two out)
    sacFly: 0.47, // a fly-ball out scores a runner from third (fewer than two out)...
    tagUp: 0.25, // ...and moves a runner from second to third
    error: 0.03, // reach on error, per ball in play...
    errorFld: 0.25, // ...logit per 10 of the defense's hands (−)
    // Runners on a hit: chance to take the extra base (first to third on a single, scoring from second on a single,
    // scoring from first on a double), plus speed per 10.
    extraBase: { firstToThird: 0.22, secondHome: 0.42, firstHomeOnDouble: 0.34, spd: 0.08 },
    steal: { attempt: 0.15, attemptSpd: 0.035, success: 0.77, spd: 0.07, arm: 0.04, hold: 0.03 }, // per PA with a runner on first only
    stealPresets: [0.2, 0.5, 0.85] as readonly number[], // the game plan's steal settings: station to station, pick spots, run
    leashStep: 10, // pitches a short or long leash moves the starter's hook
    stealPlan: { base: 0.35, tactics: 0.3 }, // an AI manager's steal setting: base plus this × his tactics / 100
    stealAggression: 2, // attempt rate multiplier per point of the plan's steal setting (0.5 is the default)
    stealMaxTry: 0.5, // cap on the attempt chance per PA
    stealSafe: [0.4, 0.95] as readonly [number, number], // success chance bounds
    stealBreakEven: 0.72, // the bench recommends sending the runner at or above this success chance
    groundRange: [0.2, 0.75] as readonly [number, number], // ground-ball share bounds
    platoonK: 0.5, // share of the platoon edge that also lowers strikeouts
    pitchSd: 0.8, // noise on pitches per PA...
    pitchesExtra: { walk: 1.6, strikeout: 0.9, contact: -0.4 }, // ...and the shift for walks, strikeouts and balls in play
    pitchesPerPa: 3.65, // mean, plus a little noise, more on walks and strikeouts
    hook: 79, // pitch count where a typical starter comes out...
    hookSta: 0.6, // ...plus this per stamina point above the typical pitcher's
    hookEarly: 5, // ...and he goes early if he's given up this many runs (from the third inning)
    hookEarlyInning: 3,
    hookTilt: 8, // pitches earlier (quick bullpen) or later (long) the starter comes out
    relieverHook: 0.6, // a reliever comes out past this share of his usual outing
    tiredPerPitch: 0.004, // logit drag per pitch past tiredFrom (on his whole line)
    tiredFrom: 75,
    tiredUnrested: 0.15, // logit drag for a pitcher who isn't fully rested
    relieverPitches: 22, // a reliever's usual outing
    restPitches: 30, // a reliever who threw this many yesterday sits today
    restBackToBack: 2, // ...as does one who pitched each of the last this many days
    closerLead: 3, // the closer gets the ninth with a lead of at most this many
    ghostRunner: true, // extra innings start with a runner on second
    injury: { perGame: 0.012, pitcher: 1.6, weeks: [0, 1, 1, 2, 2, 3, 4, 6, 10, 20] as readonly number[] }, // chance per game per team, pitcher multiplier, weeks drawn
    homeEdge: 0.05, // logit edge to the home team's batters
    weather: { windOut: 0.15, windIn: 0.15 }, // share of games with the wind blowing out / in
    // Team build (match/build.ts): how ratings combine into a side's defense, staff edges and AI batting order.
    tacticsCenter: 70, // a staffer's tactics that add no edge
    coordShare: 0.75, // the coordinator's share of a side's tactics edge (the manager has the rest)
    fieldWeight: { SS: 1.4, CF: 1.3, '2B': 1.2, '3B': 1, LF: 0.8, RF: 0.8, '1B': 0.5, C: 0.6 } as Partial<Record<string, number>>, // weight in team defense
    fielding: { fld: 0.45, rng: 0.4, arm: 0.15 }, // a fielder's defense from hands, range and arm
    defaults: { defense: 60, frame: 50, arm: 50 }, // with no fielders or no catcher
    batValue: { con: 0.35, pow: 0.3, eye: 0.2, avk: 0.15 }, // a hitter's value for lineup and platoon calls
    leadoff: { eye: 0.4, con: 0.35, spd: 0.25 }, // the table setter
    cleanup: { pow: 0.6, con: 0.4 }, // the fourth hitter
  },

  // Coaching (PLAN §15): what a staff's hitting and pitching edges are worth, and the archetype tables.
  staff: {
    // Archetype effects: bat helps the lineup, pitch the staff (both logit units on their PAs); dev adds development
    // edge where the archetype teaches; morale is target points.
    effects: {
      'hitting-savant': { bat: 0.03, dev: 0.35 },
      'pitching-savant': { pitch: 0.03, dev: 0.35 },
      'clubhouse-legend': { dev: 0.5, morale: 4 },
      'pitching-whisperer': { pitch: 0.01, dev: 0.9 },
      'launch-guru': { bat: 0.02, dev: 0.3 },
      tactician: { bat: 0.012, pitch: 0.012 },
      'player-developer': { dev: 0.45 },
      'players-manager': { morale: 3 },
      'old-school': { morale: -1 },
      analytics: { bat: 0.006, pitch: 0.006 },
      teacher: { dev: 0.2 },
      journeyman: {},
    } as Record<string, { bat?: number; pitch?: number; dev?: number; morale?: number }>,
    salary: { mgr: 4_000, hit: 900, pit: 1_000, bench: 500, pen: 450 }, // $K at the pivot reputation
    poolTarget: { mgr: 8, hit: 8, pit: 8, bench: 6, pen: 6 }, // free-agent coaches kept in the pool
    chairWeights: { mgr: 0.35, hit: 0.2, pit: 0.25, bench: 0.1, pen: 0.1 }, // each chair's share of a staff's overall
    tactics: 0.015, // a staff's batting (pitching) logit edge per 10 points of its hitting (pitching) coach's tactics above 70
    fitPoints: 1.5, // rating points on the day for a player who fits his club's philosophy (minus for a misfit)
  },
} as const;
