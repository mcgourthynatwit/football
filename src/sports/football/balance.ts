// Football's tunables (PLAN §16.4): the play-by-play sim, player moments, drills, coaching effects, created
// careers. Sport-neutral numbers stay in engine/config/balance.ts.
import type { FootballPos } from './keys';

export const FB = {
  // League rules (sport.rules): the calendar, roster limits, the cap's numbers, the minimum salary and the draft.
  rules: {
    cap: 255_000, // $K salary cap in the first league year
    capGrowth: 0.055, // per league year
    rosterMax: 53, // active roster limit from the regular season on
    offseasonRosterMax: 75, // roster limit until the final cuts
    rosterMin: 46, // fewest players a club may carry
    irWeeks: 4, // players out at least this many weeks go on IR and don't count against the active roster
    minSalary: 795, // $K minimum salary for a rookie
    minSalaryPerExp: 60, // added per accrued season, capped below
    minSalaryCap: 1_300, // $K: the minimum stops rising here
    topSalary: 39_000, // $K a 99 overall commands at a value-1 position (sport.value)
    tradeDeadlineWeek: 9, // trades allowed through this week
    regularWeeks: 18, // regular-season weeks (17 games and a bye); the postseason rounds follow
    vetBonusShare: 0.3, // share of AAV paid as prorated signing bonus
    maxProrationYears: 5, // a signing bonus prorates over at most this many years
    draftRounds: 7, // rounds in the draft
    rookieTop: 10_500, // $K a year for the first pick's rookie deal
    rookieYears: 4, // length of a rookie deal
    faPoolSize: 90, // unsigned veterans at generation
    initialSlotMax: 256, // latest draft slot a generated young player's rookie deal is priced at
    goalWins: { high: 8, low: 5 }, // of 17
    proven: { years: 2, floor: 0.6 }, // most unproven players are on rookie deals anyway
    farm: null, // practice squads aren't modeled
    control: null, // rookie deals, then free agency
    venue: {
      capacity: [62_000, 74_000],
      suites: [90, 150],
      quoteSeats: 68_000,
      homeGames: 8.5,
      ticket: 115,
      parking: 40,
      demand: 1.02,
      perCap: 26,
      gamedayCost: 1_300,
      merchWeek: 1_100,
      playoffPayout: 3_500,
      winPrior: 4,
      gameFans: 1,
    },
    market: { revenueShare: 0, balancePicks: 0, scoutingEdge: 0, facilityMarketK: 3.5 }, // levers off: the hard cap equalizes payroll
    seasonEndingWeeks: 17, // an injury at least this long reads "out for the season"
  },
  sim: {
    homeBonus: 0.45, // rating points to home composites
    chemistryScale: 0.08, // rating points per chemistry point above 50
    formSdBase: 4.2,
    formSdConsistency: 3.0,
    clutchPlayoffScale: 0.08,
    edgeScale: 12.5, // rating diff per unit of edge

    // Pass game
    pressureBase: -0.9,
    pressureK: 0.42,
    blitzPressure: 0.55,
    sackGivenPressure: 0.2,
    scrambleGivenPressure: 0.2,
    hurryPenalty: 0.55,
    throwAwayGivenPressure: 0.12,
    compBase: { quick: 1.11, medium: 0.31, deep: -0.75, screen: 1.8, playAction: 0.05 }, // -0.05 each offsets archetype-tilted QBs/WRs
    airMean: { quick: 4, medium: 10, deep: 23, screen: -1.5, playAction: 13 },
    airSd: { quick: 2.2, medium: 3, deep: 5.5, screen: 1.2, playAction: 5 },
    yacMean: { quick: 3.3, medium: 2.4, deep: 2.8, screen: 4.6, playAction: 3.2 },
    accK: 0.3,
    openK: 0.36,
    catchK: 0.14,
    intGivenInc: { quick: 0.04, medium: 0.064, deep: 0.09, screen: 0.018, playAction: 0.072 }, // x1.06 with coaching staffs (scheme fits favor low-INT passers), toward the 2.3% target
    yacBreakP: 0.035,
    yacBreakMean: 18,
    dropRate: 0.035,

    // Game-plan focal points (featured skill players)
    featured: {
      maxPlayers: 2, // skill players a plan can feature
      targetMult: 2.2, // multiplier on a featured receiver's base target share
      forceSel: 0.5, // share of the QB's aversion to a covered featured target (<1 = forces it into coverage)
      rb2Share: 0.3, // RB2's share of RB carries with no RB featured
      rb2ShareRb1Featured: 0.12, // RB2's carry share when RB1 is featured
      rb2ShareRb2Featured: 0.55, // RB2's carry share when RB2 is featured
      keyFreeTouches: 10, // touches before the defense starts rolling coverage toward a featured player
      keyPerTouch: 0.04, // openness lost per touch beyond the free ones
      keyMax: 0.45, // cap on that openness penalty
      keyRunScale: 0.5, // fraction of the penalty applied to a featured carrier's run edge
    },

    // Run game
    runStuffBase: -1.55,
    runStuffK: 0.4,
    runMean: 4.9, // +0.15 offsets archetype-tilted backs trading tools for style
    runEdgeK: 0.85,
    runSd: 2.6,
    runBreakBase: 0.052,
    runBreakSpdK: 0.012,
    runBreakMean: 13,
    fumbleRate: 0.0125,
    fumbleLostShare: 0.55,
    scrambleMean: 5.5,

    // Special teams
    kickoffTouchback: 0.62,
    kickoffReturnMean: 27,
    kickoffReturnTd: 0.003,
    puntGross: 46,
    puntFairCatch: 0.4,
    puntReturnMean: 9,
    fgBase: 4.45,
    fgSlope: 0.105,
    fgKacK: 0.06,
    xpProb: 0.945,
    twoPtBase: -0.05,
    onsideSuccess: 0.1,

    // Penalties
    preSnapFoul: 0.045,
    holdingFoul: 0.042,
    dpiFoul: 0.013,
    defHoldFoul: 0.011,
    roughFoul: 0.004,
    roadFalseStartExtra: 0.008,

    // Clock (seconds)
    runoff: { slow: 37, normal: 31, hurry: 16 },
    runoffSd: 4,
    playTime: 6,

    // Injuries
    injuryCarrier: 0.0045,
    injuryOther: 0.0022,
    injuryLine: 0.0008,

    // Situational pass-rate adjustments
    sitPass: {
      thirdLong: 0.33,
      thirdShort: -0.22,
      secondLong: 0.1,
      firstDown: -0.06,
      trailBig: 0.18,
      trailLate: 0.3,
      leadLate: -0.28,
      goalLine: -0.18,
      twoMinute: 0.3,
    },
    fourthDown: { conservative: -1, normal: 0, aggressive: 1 },

    // User play calls on key downs (interactive games only; headless sims never use these).
    calls: {
      // Offense call x defense call edge in logit units, + favors the offense. Applied to the
      // completion logit for passes and the run edge for runs. Every row has a counter and every
      // column has a weakness so no call dominates.
      matrix: {
        insideRun: { blitz: 0.25, man: 0.1, twoDeep: 0.35, stackBox: -0.3, spy: 0.1 },
        outsideRun: { blitz: 0.35, man: 0.05, twoDeep: 0.15, stackBox: -0.1, spy: 0 },
        quick: { blitz: 0.3, man: -0.25, twoDeep: 0.2, stackBox: 0.1, spy: 0.05 },
        medium: { blitz: -0.2, man: -0.1, twoDeep: 0.05, stackBox: 0.15, spy: 0.1 },
        deep: { blitz: 0.1, man: 0.3, twoDeep: -0.65, stackBox: 0.35, spy: 0.2 },
        screen: { blitz: 0.2, man: -0.2, twoDeep: 0, stackBox: -0.15, spy: -0.1 },
        playAction: { blitz: -0.35, man: 0.1, twoDeep: -0.2, stackBox: 0.2, spy: 0.05 },
      },
      runScale: 1.5, // run edge = matrix value x this (runs need a bigger edge to move yards)
      twoPtScale: 1.2, // two-point logit = matrix value x this
      twoPtPass: 0.55, // AI pass share on two-point tries
      redZone: 80, // ballOn at/after which every user offensive down is a key down
      twoMinute: 120, // seconds left in a half inside which every user offensive down is a key down
      twoMinuteMaxMargin: 8, // ...in the 4th quarter only while the score is within this many points
      oddsTrials: 160, // Monte Carlo plays per option when estimating call odds
      bigPlay: 20, // yards that count as a big play in the odds
      noteEdge: 0.2, // |edge| at which the post-play note calls the matchup out
      adaptK: 2.2, // how hard the AI leans toward counters to the user's recent calls
      adaptPrior: 3, // pseudo-calls per option before the AI starts adapting
      ai: {
        coverShare: 0.8, // share of non-blitz snaps in plain man or zone (rest: stack box / spy)
        stackBase: 0.1, // base weight of stacking the box
        spyBase: 0.04, // base weight of spying the QB
        stackShortYardage: 3.5, // multiplier on stack-the-box at 2 yards or less to go
        spyFastQb: 3, // multiplier on spy vs a QB at or above spyFastSpeed
        spyFastSpeed: 80,
        longTwoDeep: 1.7, // multiplier on two-deep at 7+ to go
        longBlitz: 1.2, // multiplier on blitz at 7+ to go
        redZoneTwoDeep: 0.55, // multiplier on two-deep inside the 20
        redZoneMan: 1.3,
        focusBoost: 2, // plan focus (stopRun / spyQB) doubles the matching call's weight
      },
    },

    // Win probability: exact recursion over the drives left (TD / FG / nothing per drive), fit to simulated drives (tools/wp-check.ts).
    wp: {
      sdPerGame: 13.5, // SD of final margin over a full game (points); only tilts overtime odds toward the favorite
      epBase: -0.6, // expected points of a possession at own 0 (live line margin)
      epPerYard: 0.066, // expected points per yard of field position
      tdByYard: [0.129, 0.148, 0.179, 0.229, 0.284, 0.347, 0.414, 0.488, 0.571, 0.71], // P(drive ends in a TD) from the ball on own 5, 15, ... 95 (any down; tools/fit-wp.ts)
      fgByYard: [0.066, 0.077, 0.09, 0.116, 0.145, 0.196, 0.306, 0.363, 0.339, 0.229], // P(drive ends in a made FG), same spots
      // Same odds by down (1–4) and distance bucket (toGoBuckets), fit by tools/fit-wp.ts on 6000 AI games (sparse cells shrunk toward a down-by-distance multiple of the curves above).
      driveTd: [
        [
          [0.173, 0.199, 0.24, 0.307, 0.381, 0.464, 0.554, 0.653, 0.766, 0.952],
          [0.177, 0.198, 0.239, 0.291, 0.394, 0.472, 0.518, 0.619, 0.709, 0.871],
          [0.171, 0.201, 0.238, 0.282, 0.351, 0.426, 0.499, 0.588, 0.686, 0.744],
        ],
        [
          [0.177, 0.206, 0.267, 0.316, 0.381, 0.443, 0.548, 0.621, 0.739, 0.882],
          [0.166, 0.198, 0.236, 0.288, 0.354, 0.419, 0.496, 0.58, 0.678, 0.773],
          [0.11, 0.139, 0.173, 0.213, 0.265, 0.326, 0.384, 0.457, 0.54, 0.601],
        ],
        [
          [0.135, 0.166, 0.221, 0.261, 0.321, 0.376, 0.472, 0.549, 0.644, 0.813],
          [0.113, 0.13, 0.158, 0.194, 0.241, 0.316, 0.372, 0.438, 0.499, 0.554],
          [0.06, 0.063, 0.085, 0.117, 0.146, 0.182, 0.225, 0.268, 0.332, 0.38],
        ],
        [
          [0.089, 0.04, 0.033, 0.038, 0.13, 0.234, 0.35, 0.426, 0.516, 0.656],
          [0.008, 0.012, 0.012, 0.01, 0.012, 0.027, 0.065, 0.03, 0.028, 0.029],
          [0.002, 0.004, 0.003, 0.004, 0.005, 0.006, 0.009, 0.011, 0.008, 0.014],
        ],
      ] as readonly (readonly (readonly number[])[])[],
      driveFg: [
        [
          [0.009, 0.01, 0.012, 0.016, 0.02, 0.026, 0.041, 0.049, 0.046, 0.031],
          [0.058, 0.108, 0.122, 0.144, 0.175, 0.203, 0.25, 0.22, 0.216, 0.094],
          [0.084, 0.102, 0.121, 0.141, 0.179, 0.226, 0.28, 0.284, 0.236, 0.195],
        ],
        [
          [0.066, 0.091, 0.118, 0.168, 0.17, 0.237, 0.258, 0.251, 0.202, 0.088],
          [0.081, 0.105, 0.114, 0.145, 0.174, 0.215, 0.268, 0.282, 0.245, 0.177],
          [0.061, 0.072, 0.088, 0.11, 0.138, 0.207, 0.334, 0.39, 0.366, 0.313],
        ],
        [
          [0.063, 0.09, 0.104, 0.135, 0.164, 0.208, 0.268, 0.294, 0.246, 0.125],
          [0.062, 0.065, 0.082, 0.103, 0.128, 0.161, 0.294, 0.393, 0.402, 0.37],
          [0.037, 0.039, 0.043, 0.061, 0.082, 0.161, 0.379, 0.544, 0.557, 0.508],
        ],
        [
          [0.031, 0.013, 0.009, 0.022, 0.06, 0.122, 0.22, 0.226, 0.191, 0.06],
          [0.052, 0.018, 0.013, 0.008, 0.015, 0.046, 0.437, 0.773, 0.865, 0.885],
          [0.009, 0.004, 0.003, 0.003, 0.005, 0.037, 0.431, 0.767, 0.848, 0.824],
        ],
      ] as readonly (readonly (readonly number[])[])[],
      freshTd: 0.266, // P(TD) of a future drive (1st down from a typical start; tools/fit-wp.ts)
      freshFg: 0.13, // P(made FG) of a future drive
      drivesPerGame: 21, // regulation drives in a game; spreads the point-spread edge across drives
      halfDrives: [
        [0, 0],
        [30, 0.42],
        [90, 0.94],
        [150, 1.52],
        [210, 2.02],
        [270, 2.34],
        [330, 2.63],
        [450, 3.17],
        [900, 5.33],
        [1260, 7.08],
        [1800, 9.7],
      ], // [secs left in half, drives after the current one]
      lastDriveOdds: 0.5, // scoring odds of a half's last future drive vs a fresh one (it rarely gets a full clock)
      leadBurn: 40, // secs of clock a leading offense burns late (fewer drives left for the trailer)
      leadBurnFade: [360, 600], // leadBurn is full at or under the first secs left, gone by the second
      tdClockSecs: 7, // secs a TD drive needs on top of tdClockPerYard
      tdClockPerYard: 2.2, // secs per yard to go before the half runs out stops scaling a drive's TD odds
      fgLine: 65, // spot (own-goal yards) from which a FG needs no more clock
      fgClockPerYard: 1.5, // secs per yard short of fgLine
      twoPt: 0.48, // two-point conversion rate the model assumes
      toGoBuckets: [2, 6] as readonly number[], // distance buckets for the drive tables: ≤2, ≤6, longer
      otSecs: 600, // overtime length the value of a tie assumes
      maxMargin: 80, // margins beyond this are treated as decided
      snapSecs: 30, // time a 4th-down snap or kick is assumed to take
      kickoffBall: 30, // where the receiving team starts after a score
      puntNet: 40, // assumed net punt
    },

    // Point spread and over/under (fit by regression on simulated games; see line.test.ts)
    line: {
      avgOvr: 74, // starter strength treated as league average
      homeEdge: 1.25, // home-field points in the expected margin
      staffK: 5.97, // margin points per unit of coaching-index edge (staff/staff.ts coachingIndex)
      baseTotal: 43.21, // expected total for two average teams
      // Margin points per rating point of ONE starter at each position (sport.impact: also team strength's weights),
      // and total points per point of a position's combined starter average above avgOvr. Fit by tools/fit-line.ts
      // (60000 games, 6 leagues; margin RMSE 13.85); impact has a floor of 0.005, since the punter's sits in the noise.
      impact: {
        QB: 0.581,
        RB: 0.1829,
        WR: 0.1717,
        TE: 0.12,
        OT: 0.0868,
        IOL: 0.0556,
        EDGE: 0.0646,
        DT: 0.052,
        LB: 0.0827,
        CB: 0.1224,
        S: 0.0643,
        K: 0.0259,
        P: 0.005,
      } satisfies Record<FootballPos, number>,
      totalK: {
        QB: 0.421,
        RB: 0.1,
        WR: 0.335,
        TE: 0.048,
        OT: 0.088,
        IOL: 0.114,
        EDGE: -0.098,
        DT: -0.128,
        LB: -0.135,
        CB: -0.099,
        S: -0.14,
        K: 0.041,
        P: -0.016,
      } satisfies Record<FootballPos, number>,
    },

    // Halftime adjustments (interactive only). Offense-side mods apply to that side's offense.
    halftime: {
      protectPressure: -0.5, // pressure logit when keeping extra blockers in
      protectPassEdge: -0.12, // fewer routes: completion logit
      runPassRate: -0.12, // pass-rate tilt for "lean on the run"
      runEdge: 0.12,
      passPassRate: 0.12, // pass-rate tilt for "open it up"
      passEdge: 0.1,
      passRunEdge: -0.1, // run edge after "open it up" (defense stops respecting the run)
      blitzAnswer: 0.4, // completion logit vs a blitz after installing hot routes
      blitzAnswerPressure: -0.25, // pressure logit vs a blitz
      blitzAnswerDeep: -0.15, // deep completion logit (shorter drops)
      fiery: [2.5, 1.2, 0.3], // team boost when trailing by 7+, by 1-6, otherwise
      calm: 0.8, // team boost for staying the course
      stopRunEdge: -0.4, // opponent run edge after committing to the run
      stopRunPassEdge: 0.12, // opponent completion logit (fewer in coverage)
      deepEdge: -0.45, // opponent deep completion logit after rolling coverage deep
      deepShortEdge: 0.12, // opponent short completion logit
      heatBlitz: 0.15, // added blitz rate when turning up the heat
      thresholds: { sacks: 2, pressureRate: 0.33, ypc: 4.6, ypaGood: 7, ypcBad: 3.5, blitzRate: 0.3, oppYpa: 7.5, wr1Yds: 60, qbRushYds: 30, pressureLow: 0.22 },
    },
  },
  // In-game player moments (§13.3).
  moments: {
    moreChance: 0.3, // share of non-key snaps that pause on "More"
    audibleChance: 0.25, // on a key snap the QB checks the call when the look seems wrong for it, else this often
    readSpread: 1.5, // focus reads: where the coverage rolls this snap, per route (openness units, sd)...
    readRollMean: -0.4, // ...centred a little tight, so only a good read comes out ahead
    laneBase: 0.45, // pocket scramble: chance there's a running lane at speed/agility 70...
    laneSpd: 0.02, // ...plus this per speed point above 70
    laneAgi: 0.01, // ...plus this per agility point above 70
    noLaneMean: 0.5, // yards when there's no lane
    lookBase: 0.55, // chance the pre-snap look is the true call at read 0
    lookRead: 0.4, // ...plus this at read 1
    disguise: 0.25, // minus this at elite defensive awareness (scaled from 60 to 90)
    readSdMin: 0.5, // perceived openness noise (openness units) at read 1
    readSdMax: 2.0, // ...at read 0
    hurrySd: 0.35, // extra noise when throwing under pressure
    laneSdMin: 0.4, // perceived lane-quality noise at read 1
    laneSdMax: 1.8, // ...at read 0
    climbSack: 0.5, // step up: share of the normal sack chance
    scrambleSackMax: 1.0, // scramble: sack chance multiplier for a slow QB...
    scrambleSackMin: 0.25, // ...and for a fast one
    eatLoss: [2, 7] as readonly [number, number], // yards lost taking the sack on purpose
    eatStrip: 0.02, // strip chance taking the sack on purpose
    holdStrip: 0.09, // strip chance holding it too long (timer)
    bounceBase: -0.35, // bounce lane edge offset (logit units)
    bounceSpdK: 0.9, // bounce lane edge per (speed − 75) / edgeScale
    bounceFail: [1, 5] as readonly [number, number], // yards lost on a stuffed bounce
    cutBase: -0.25, // cutback lane edge offset
    cutAwrK: 0.7, // cutback lane edge per (awareness − 70) / edgeScale
    laneShared: 0.8, // lane quality noise: weight on the play-wide blocking outcome (all lanes)...
    laneOwn: 0.6, // ...and on each lane's own (squared weights sum to 1, so the called hole keeps its stuff rate)
    contactChance: 0.55, // share of moment carries (not stuffed, 3+ yards) that reach a contact moment
    truckBase: -0.2, // lower-the-shoulder success logit at an even matchup
    truckK: 1.3, // per (power − tackling) / edgeScale
    truckYds: [1, 4] as readonly [number, number], // extra yards when the truck works
    truckFail: 1, // yards given back when it doesn't (stood up)
    secureCost: 1, // yards given up going down early
    truckFumble: 1.3, // fumble multiplier on a truck
    jukeBase: -0.7, // juke success logit at an even matchup
    jukeK: 1.4,
    jukeMiss: [1, 3] as readonly [number, number], // yards given back on a failed juke
    jukeGain: 6, // mean extra yards (exponential) when the juke works
    tuckPenalty: 2.5, // yards off the scramble mean when tucking and running before the rush opens lanes
    tuckRedZone: 2.5, // ...and this many more inside the 10, where there's no room to run
    tuckSack: 0.06, // chance a tuck-and-run gets caught behind the line (coverage sack)
    groundingChance: 0.3, // throwing it away from the pocket draws intentional grounding this often
    groundingYds: 10, // yards lost on grounding (capped at half the distance to the goal)
    secureFumble: 0.25, // fumble multiplier when securing the ball
    intYds: 30, // expected-value cost of an interception, in yards (read grade)
    sackYds: 7, // expected-value cost of a sack
    goodTol: 1.2, // a choice within this many EV yards of the best is a good read
    badGap: 2.5, // ...and one this far below the best is a bad read
    timer: { min: 3, max: 8 }, // decision clock in seconds at read quality 0 → 1
    timerMult: { qbAudible: 1.3, qbPocket: 0.6, qbRead: 1, rbHole: 0.7, rbContact: 0.6 }, // clock multiplier by moment kind
    audibleTol: 0.1, // audible read grade: good within this call-matrix edge of the best call...
    audibleBad: 0.3, // ...bad this far below it
    hurriedEv: 4, // expected yards of the read after stepping up, for grading "step up" in the pocket
    checkdownAir: [2, 2] as readonly [number, number], // checkdown depth: mean and sd in yards
    filmRead: 0.12, // read quality per film-study level on this opponent (max 2 levels)
    expRead: 0.02, // read quality per season of experience (max 8)
  },
  positionChange: {
    // Allowed moves and the awareness points lost learning the new spot (waived if he's played it before).
    moves: {
      QB: { WR: 6 },
      RB: { WR: 4 },
      WR: { RB: 4, TE: 5, CB: 7 },
      TE: { WR: 4, OT: 6 },
      OT: { IOL: 2, TE: 6 },
      IOL: { OT: 3, DT: 7 },
      EDGE: { LB: 4, DT: 3 },
      DT: { EDGE: 3, IOL: 7 },
      LB: { EDGE: 4, S: 5 },
      CB: { S: 2, WR: 7 },
      S: { CB: 3, LB: 4 },
      K: { P: 3 },
      P: { K: 3 },
    },
    bodyShare: 0.5, // share of the weight gap to the new position's norm he adds or sheds
    maxBodyChange: 15, // lbs
    strPerLb: 0.25, // strength points per lb gained (lost when slimming)
    spdPerLb: 0.08, // speed points lost per lb gained (gained when slimming)
    agiPerLb: 0.06, // agility points lost per lb gained
    contactPenalty: 3, // contact-skill points lost per sd he's still undersized beyond one sd
    fitHint: 2, // perceived overall gain that earns a suggestion if he'd start there...
    fitHintAny: 4, // ...or this much gain regardless of role
  },
  // A full season for development's playing-time bonus (sport.stats.playingShare).
  fullTimeGames: 12,

  gen: {
    // Combine drills beyond 40/bench/vertical (true values, exact and public once measured).
    drills: {
      arm: { base: 32.6, perHeight: 0.45, sd: 0.7, min: 29, max: 36.5 }, // inches; perHeight per inch over 74"
      hand: { base: 9.55, perHeight: 0.08, sd: 0.35, min: 8, max: 11.25 }, // inches
      tenSplitShare: 0.346, // 10-yard split as a share of the 40 time...
      tenSplitSd: 0.018, // ...plus this much noise (s)
      broad: { base: 110, perAth: 0.4, perLb: 0.19, sd: 3.5, min: 86, max: 142 }, // inches; perAth per point of (spd+agi)/2 over 40, minus perLb per lb over 250
      cone: { base: 7.35, perAgi: 0.015, perLb: 0.0074, sd: 0.1, min: 6.4, max: 8.6 }, // seconds; minus perAgi per agility point over 40, plus perLb per lb over 230
      shuttle: { base: 4.46, perAgi: 0.009, perLb: 0.0045, sd: 0.07, min: 3.8, max: 5.3 }, // seconds; same shape as the cone
    },
    athleticMinDrills: 4, // measured drills needed for an athletic score
  },
  staff: {
    // AI game-plan tilts by scheme (added to the personnel-driven plan, then clamped to the usual bounds). Each column
    // averages to neutral across the schemes (passRate 0, multipliers 1), so the league's play mix stays calibrated.
    offPlan: {
      'west-coast': { passRate: 0.02, quick: 1.25, medium: 1.05, deep: 0.8, screen: 1.1, playAction: 0.95, inside: 1, outside: 1 },
      'air-raid': { passRate: 0.06, quick: 1.05, medium: 1.1, deep: 1.3, screen: 0.9, playAction: 0.7, inside: 1, outside: 1 },
      'power-run': { passRate: -0.06, quick: 0.85, medium: 1, deep: 0.9, screen: 0.8, playAction: 1.25, inside: 1.3, outside: 0.6 },
      'spread-option': { passRate: 0, quick: 1.05, medium: 0.9, deep: 1, screen: 1.3, playAction: 0.9, inside: 0.9, outside: 1.2 },
      'wide-zone': { passRate: -0.02, quick: 0.8, medium: 0.95, deep: 1, screen: 0.9, playAction: 1.2, inside: 0.8, outside: 1.2 },
    } as Record<string, { passRate: number; quick: number; medium: number; deep: number; screen: number; playAction: number; inside: number; outside: number }>,
    defPlan: {
      'attack-43': { blitz: 0.03, man: 0 },
      'two-gap-34': { blitz: 0.02, man: 0 },
      'tampa-2': { blitz: -0.07, man: -0.2 },
      'press-man': { blitz: 0.02, man: 0.2 },
      multiple: { blitz: 0, man: 0 },
    } as Record<string, { blitz: number; man: number }>,
    // Archetype effects, all additive on top of the skill-driven ones. pass/run/protect help his team's
    // offense; passD/runD/rush hurt the opponent's; dev adds development edge where the archetype teaches;
    // morale is target points; discipline is in disciplineK units.
    effects: {
      'off-savant': { pass: 0.09, run: 0.08, protect: 0.08, dev: 0.35 },
      'def-savant': { passD: 0.09, runD: 0.08, rush: 0.1, dev: 0.35 },
      'program-builder': { dev: 0.5, morale: 4, discipline: 1 },
      'qb-whisperer': { pass: 0.03, dev: 0.9 },
      'play-designer': { pass: 0.06, run: 0.03 },
      'run-architect': { run: 0.08, protect: 0.04, dev: 0.3 },
      'pressure-specialist': { rush: 0.1, dev: 0.3 },
      'coverage-guru': { passD: 0.08, dev: 0.3 },
      'culture-builder': { morale: 3, discipline: 1 },
      'master-tactician': { pass: 0.03, run: 0.03, passD: 0.03, runD: 0.03 },
      'talent-developer': { dev: 0.45 },
      disciplinarian: { discipline: 1, morale: -2 },
      'players-coach': { morale: 3, discipline: -1.2 }, // as common as the Disciplinarian, so the league's penalty rate stays centred
      teacher: { dev: 0.2 },
      'film-grinder': { pass: 0.015, passD: 0.015 },
      journeyman: {},
    } as Record<string, { pass?: number; run?: number; protect?: number; passD?: number; runD?: number; rush?: number; dev?: number; morale?: number; discipline?: number }>,
    fourthDownWeights: [15, 65, 20] as readonly [number, number, number], // HC philosophy: conservative / normal / aggressive
    chairWeights: { hc: 0.3, oc: 0.2, dc: 0.2, qb: 0.06, skill: 0.06, ol: 0.06, dl: 0.06, db: 0.06 }, // each chair's share of a staff's overall (sums to 1)
    disciplineRange: [0.6, 1.4] as readonly [number, number], // clamp on the penalty-rate multiplier
    dcDiscipline: 0.5, // share of the DC archetype's discipline effect (the head coach's counts in full)
    game: {
      coord: 0.75, // coordinator's share of his unit's tactics
      hc: 0.25, // head coach's share of both units
      passK: 0.09, // completion logit per unit of tactics edge
      runK: 0.1, // run edge per unit
      pressureK: 0.09, // pressure logit per unit
      fit: 1.5, // rating points for a starter who fits the scheme
      misfit: -2.2, // ...and for one who doesn't (bigger, since schemes list more fits than misfits: a typical lineup nets about zero)
      disciplineK: 0.12, // penalty-rate multiplier change per unit of HC leadership edge (and per archetype discipline point)
    },
    salary: { hc: 5500, oc: 1600, dc: 1600, qb: 500, skill: 420, ol: 450, dl: 420, db: 420 }, // $K at pivot skill
    poolTarget: { hc: 10, oc: 9, dc: 9, qb: 5, skill: 5, ol: 5, dl: 5, db: 5 }, // free agents per role after each offseason
  },
  career: {
    // Game grade 0–100 from the box score (sets the week's trust and fame change).
    grade: {
      qb: { minAtt: 8, base: 60, cmpRef: 0.62, cmp: 40, ypaRef: 6.8, ypa: 6, td: 8, int: -12, sack: -3, rushYd: 0.2 },
      rb: { minCarries: 5, base: 58, ypcRef: 4.2, ypc: 7, td: 10, fum: -15, recYd: 0.15 },
    },
    // Created rookies: overall and potential ranges, the overall pick range, and rating points added
    // to speed, strength and agility, by draft stock. Once-in-a-lifetime mirrors the gen.phenom* prospect.
    stock: {
      lifetime: { ovr: [91, 95], pot: [99, 99], pick: [1, 1], athletic: 12 },
      generational: { ovr: [84, 89], pot: [97, 99], pick: [1, 3], athletic: 6 },
      first: { ovr: [63, 69], pot: [80, 90], pick: [1, 32] },
      day2: { ovr: [58, 64], pot: [74, 85], pick: [33, 100] },
      day3: { ovr: [53, 58], pot: [68, 80], pick: [101, 224] },
      udfa: { ovr: [49, 54], pot: [64, 78], pick: [0, 0] },
    } as Record<
      'lifetime' | 'generational' | 'first' | 'day2' | 'day3' | 'udfa',
      { ovr: readonly [number, number]; pot: readonly [number, number]; pick: readonly [number, number]; athletic?: number }
    >,
    rookieStartFame: { lifetime: 70, generational: 55, first: 35, day2: 20, day3: 10, udfa: 5 },
  },
} as const;
