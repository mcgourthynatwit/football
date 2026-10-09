// Every tunable number in the game lives here. Money is $K. Ratings are 0–100.
import type { AutoScoutSettings, Pos, TraitKey } from '../types';

export const CONFIG = {
  league: {
    startSeason: 2027,
    cap: 255_000, // $K
    capGrowth: 0.055, // per league year
    rosterMax: 53,
    offseasonRosterMax: 75,
    rosterMin: 46,
    irWeeks: 4, // players out at least this many weeks go on IR and don't count against the active roster
    minSalary: 795,
    minSalaryPerExp: 60, // added per accrued season, capped below
    minSalaryCap: 1_300,
    tradeDeadlineWeek: 9, // trades allowed through this week
    regularWeeks: 18,
    playoffTeamsPerConf: 7,
    vetBonusShare: 0.3, // share of AAV paid as prorated signing bonus
    maxProrationYears: 5,
    scoutPointsPerWeek: 6,
    scoutPointsPreDraft: 40,
    interviewCost: 2,
    newsMax: 300, // news items kept (newest first)
    teams: 32,
    draftRounds: 7,
    seasonEndingWeeks: 17, // an injury at least this long reads "out for the season"
  },

  // Contract market: AAV = min + sport.maxSalary[pos] * ((ovr - floor) / (99 - floor))^exp, then age-adjusted
  market: {
    floor: 60,
    exp: 1.4,
    tagOvr: 88, // franchise tag priced as a player of this overall...
    tagAge: 27, // ...and this age
    agingFrom: 1, // market value starts to fall this many years past his position's peak age...
    agingPerYear: 0.1, // ...by this share a year...
    agingFloor: 0.35, // ...down to this share
    rookieTop: 10_500,
    rookieDecay: 0.045,
    rookieYears: 4,
    rookieBonusShare: { early: 0.45, late: 0.15, earlyRounds: 2 }, // share of a rookie deal paid as signing bonus, by round
    // Asking price: the media's read of him, plus this share of his perceived upside while he's young.
    askUpside: 0.25,
    askUpsideMaxAge: 25,
    unhappyAskMorale: 40, // below this morale he asks for more...
    unhappyAskMult: 1.1, // ...this much more
    askRound: 5, // $K asking prices round to
    askYears: [
      [26, 4],
      [29, 3],
      [31, 2],
    ] as readonly (readonly [number, number])[], // [age at most, years asked]; older players ask for askYearsOlder
    askYearsOlder: 1,
  },

  // AI draft boards: need weighs in by a GM personality (a stable hash per team), specialists wait.
  draft: {
    needWeight: [0.4, 1.2] as readonly [number, number], // base + span × hash: how much a GM chases need over the best player
    specialistUntilPick: 150, // K/P are marked down until this pick...
    specialistPenalty: 20, // ...by this much board value
  },

  // Projected draft slots on the scouting page before the order is final.
  draftProjection: {
    preseasonSlotSwing: 6, // ± slots a team can plausibly move before any games are played
    swingGamesK: 0.5, // teams within k * sqrt(games left) wins of each other could still swap slots
  },

  // User draft-day pick trades in the draft room (priced by the normal trade margin).
  draftTrade: {
    upLookahead: 8, // AI picks ahead of the user's next pick offered as trade-up targets
    downSpan: 8, // slots after the user's pick shown by default as trade-down partners
    downMaxSpan: 32, // widest slot range priced at once
    maxPackage: 3, // most picks an AI team sends back when trading up into the user's slot
  },

  // Staff auto-scouting of the draft class (user team only; AI teams use perception.aiScoutMax).
  scouting: {
    defaults: { enabled: true, focus: 'range', reserve: 10, interviews: true } satisfies AutoScoutSettings,
    maxPerProspect: 8, // auto-scouting stops adding points to a prospect past this many
    rangeWidthMin: 5, // board slots: sd of the window around a projected pick
    rangeWidthFrac: 0.25, // window sd grows by this fraction of the pick number
    rangeBadgeSds: 1.5, // prospects within this many sds of a pick are flagged "in range"
    rangeNeedTilt: 0.1, // 'range' focus: extra priority per point of positional need
    topDecay: 40, // 'top' focus: priority ~ exp(-rank / topDecay)
    needDecay: 70, // 'needs' focus: priority ~ exp(-rank / needDecay) * (1 + need)
    targetBase: 0.5, // priority floor added for targets, so they get looks outside the focus
    targetMult: 3, // priority multiplier for prospects the user marked as targets
    specialistMult: 0.15, // K/P priority multiplier
    interviewMinScout: 3, // auto-interview only prospects scouted at least this many times
    interviewValue: 1.2, // interview priority per point, relative to the (interviewMinScout+1)th scouting point
  },

  gen: {
    teamTalentSd: 1.6, // per-team talent offset sd (overall points)
    starterMean: 74,
    starterSd: 7,
    backupMean: 62,
    backupSd: 6,
    backupTalentShare: 0.5, // share of the team talent offset applied to backups
    starChance: 0.07, // chance a generated starter gets a star bump...
    starBumpMin: 8, // ...of this many...
    starBumpMax: 16, // ...to this many overall points
    ovrMin: 40, // clamp on generated roster overall targets
    ovrMax: 97,
    starterAge: { mean: 27, sd: 3.2, min: 22, max: 36 }, // years
    backupAge: { mean: 25, sd: 2.6, min: 21, max: 33 }, // years
    capFill: [0.86, 0.96] as readonly [number, number], // payroll is scaled down to a random share of the cap in this range
    faPoolSize: 90, // unsigned veterans at generation
    faPoolMean: 58, // their overall target mean...
    faPoolSd: 6, // ...and sd
    faPoolAgeMin: 23,
    faPoolAgeMax: 33,
    // Contracts on the generated rosters. Young players are on rookie deals from an implied draft slot.
    initialContract: {
      rookieMaxExp: 3, // at most this many seasons in...
      rookieMaxAge: 25, // ...and this young: still on his rookie deal
      slotBase: 260, // implied pick = slotBase − (overall − slotOvr) × slotPerOvr + noise
      slotOvr: 45,
      slotPerOvr: 5,
      slotNoise: 30,
      slotRange: [1, 256] as readonly [number, number],
      vetAavNoise: [0.75, 1.2] as readonly [number, number], // veteran AAV multiplier on market value
      vetOldAge: 31, // veterans this old sign for at most vetOldYears, others up to vetYears
      vetOldYears: 2,
      vetYears: 5,
      vetSignedAgo: 2, // signed up to this many seasons ago
    },
    // Start-screen league options: non-default levels (the default level uses the values above).
    options: {
      parity: { even: 0.5, uneven: 3, dynasties: 5 }, // teamTalentSd
      talent: { thin: -3, deep: 3 }, // overall points added to every generated player
      stars: { rare: 0.03, common: 0.14 }, // starChance
      age: { young: -2, veteran: 2 }, // years added to mean roster age
      cap: { tight: [0.94, 0.99], loose: [0.7, 0.82] } as Record<'tight' | 'loose', readonly [number, number]>, // capFill
      draft: { weak: -3, strong: 3, loaded: 6 }, // overall points added to every draft prospect, every year (stored in league.settings)
    },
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
    attrNoise: 6,
    draftClassSize: 300,
    illusionSd: 5,
    illusionSdSmallSchool: 8,
    illusionTailChance: 0.07, // share of prospects the whole league badly misreads (the gems and busts)
    illusionTailChanceSmallSchool: 0.14,
    illusionTailSd: 11, // overall points: sd of that misread
    blueChipTop: 4, // the first N slots of a class can get a blue-chip bump...
    blueChipChance: 0.35, // ...with this chance each...
    blueChipMin: 3, // ...of this many to...
    blueChipMax: 8, // ...this many potential points
    // A once-in-a-lifetime prospect: a ceiling at the top of the scale who is already a star.
    phenomChance: 0.03, // chance per draft class; with the combine check the media's lifetime label shows about once every 45 classes, four in five of them real
    phenomOvr: [91, 95] as readonly [number, number], // true overall on draft day (uniform)
    phenomPot: 99, // true potential
    phenomAthletic: 12, // rating points added to speed, strength and agility (he tests like a freak)
  },

  // Player letter grades for overall and potential (true or perceived points). Starters run about
  // p50 75, p90 87, p99 95, so A++ is a real superstar (about 1% of starters, ~8 in the league).
  grades: {
    // Letter grades for staff, scouts and game grades (players use `player` below): the first row he reaches.
    letter: [
      { letter: 'A+', min: 93 },
      { letter: 'A', min: 88 },
      { letter: 'A-', min: 84 },
      { letter: 'B+', min: 80 },
      { letter: 'B', min: 76 },
      { letter: 'B-', min: 72 },
      { letter: 'C+', min: 68 },
      { letter: 'C', min: 64 },
      { letter: 'C-', min: 60 },
      { letter: 'D+', min: 55 },
      { letter: 'D', min: 50 },
      { letter: 'F', min: -Infinity },
    ],
    player: [
      { letter: 'A++', min: 95, label: 'Superstar' },
      { letter: 'A+', min: 92, label: 'Star' },
      { letter: 'A', min: 89, label: 'Elite' },
      { letter: 'A-', min: 86, label: 'Excellent' },
      { letter: 'B+', min: 82, label: 'Very good' },
      { letter: 'B', min: 78, label: 'Good' },
      { letter: 'B-', min: 74, label: 'Solid' },
      { letter: 'C+', min: 70, label: 'Average' },
      { letter: 'C', min: 66, label: 'Below average' },
      { letter: 'C-', min: 62, label: 'Fringe starter' },
      { letter: 'D+', min: 58, label: 'Backup' },
      { letter: 'D', min: 53, label: 'Depth' },
      { letter: 'F', min: -Infinity, label: 'Replaceable' },
    ],
  },

  // Hidden makeup beyond the six core traits, and hidden development curves (PLAN §2.2).
  makeup: {
    coreTraits: { mean: 55, sd: 18, injuryProne: 40, character: 62, range: [1, 99] as readonly [number, number] }, // the six core traits at generation (two run off the common mean)
    traitMean: { leadership: 45, ego: 45, loyalty: 50, toughness: 55, competitiveness: 55 }, // generation means (0–100)
    traitSd: 18, // generation sd for those
    peakSd: 1.2, // years: sd of a player's peak-age offset from his position's peak
    peakMax: 3, // years: offset clamp
    growthSd: 0.2, // sd of the growth-rate multiplier (mean 1)
    growthRange: [0.55, 1.5] as readonly [number, number],
    declineSd: 0.25, // sd of the decline multiplier (mean 1)
    declineRange: [0.5, 1.7] as readonly [number, number],
    retireAgePerPeak: 0.5, // retirement age moves this many years per year of peak offset
    competeVet: 1 / 120, // overall points a year per competitiveness point over 50 at the plateau and in decline
    mentorMinLeadership: 70, // a veteran leads a position room at this leadership...
    mentorMinAge: 28, // ...and this age...
    mentorAgeMax: 25, // ...for teammates at his position this young or younger...
    mentorGrowth: 0.03, // ...adding up to this much growth rate at leadership 100 (scaled from the minimum)
    toughnessInjury: 0.006, // injury length multiplier change per toughness point from 50 (0.7–1.3)
    toughnessMinWeeks: 2, // only injuries at least this long are scaled
    egoMood: 0.012, // role/pay grievance multiplier change per ego point from 50
    loyaltyTenure: 0.015, // tenure mood multiplier change per loyalty point from 50
    competeWinning: 0.01, // winning/losing mood multiplier change per competitiveness point from 50
    leaderMood: 0.08, // mood points per leadership point over mentorMinLeadership of the team's top leader
    leaderMoodMax: 3, // cap on that
    resignLoyalty: 1 / 250, // re-sign willingness per loyalty point from 50
    resignEgo: 1 / 400, // re-sign willingness lost per ego point over 50
    signalHigh: 72, // perceived trait at or above: a positive signal
    signalLow: 30, // at or below: a negative signal
    devRevealInfo: 45, // information level needed for a development read
    devBlur: 2, // development read noise multiplier: 1 + devBlur × (1 − info / 100)
    devSd: { peak: 1, growth: 0.12, decline: 0.15 }, // perception noise on each development parameter at full knowledge
    devRead: { fast: 1.18, slow: 0.82, durable: 0.78, early: 1.25, bloomer: 1.5 }, // perceived growth/decline multipliers and peak offset (years) that earn a note
    // Personas: perceived trait thresholds (at or above `hi`, at or below `lo`), checked best-first.
    personas: {
      mentor: { hi: { leadership: 70 }, minAge: 28 },
      captain: { hi: { leadership: 75 } },
      diva: { hi: { ego: 75 } },
      teamFirst: { lo: { ego: 28 } },
      gymRat: { hi: { workEthic: 70, competitiveness: 65 } },
      ironman: { hi: { toughness: 70 }, lo: { injuryProne: 35 } },
      fragile: { hi: { injuryProne: 65 }, lo: { toughness: 40 } },
      bigGame: { hi: { clutch: 75 } },
      streaky: { lo: { consistency: 30 } },
      loyal: { hi: { loyalty: 75 } },
      mercenary: { lo: { loyalty: 25 } },
      looseCannon: { hi: { ego: 60 }, lo: { character: 32 } },
      pro: { hi: { coachability: 68, consistency: 68 } },
    } as Record<string, { hi?: Partial<Record<TraitKey, number>>; lo?: Partial<Record<TraitKey, number>>; minAge?: number }>,
  },

  archetypes: {
    tilt: 8, // rating points added along an archetype's tilt at generation (overall is re-centred after)
    minSignal: 2.5, // weighted tilt score needed to read as an archetype rather than well-rounded
    wellRoundedWeight: 0.8, // generation weight of well-rounded vs. 1 for each named archetype
  },

  // Coaching staffs (engine/staff): HC, coordinators and position coaches. Skills are hidden 0–100.
  staff: {
    pivot: 69.5, // skill of a typical employed coach (league mean); every skill-driven effect is zero here
    span: 26, // skill points per unit of effect (a 92 is about +1, a 40 about -1)
    tierWeights: { legendary: 0.035, elite: 0.2, pro: 0.765 }, // archetype tier draw for HC/OC/DC
    skill: {
      legendary: { mean: 91, sd: 3 },
      elite: { mean: 80, sd: 4 },
      pro: { mean: 64, sd: 8 },
      assistant: { mean: 64, sd: 11 }, // position coaches (no archetype tier)
      min: 30,
      max: 99,
    },
    archTilt: 9, // skill points an archetype's tilt moves (tilt directions are -1..1)
    weights: {
      // role overall = weighted skills
      hc: { tactics: 0.4, develop: 0.3, lead: 0.3 },
      coord: { tactics: 0.6, develop: 0.3, lead: 0.1 },
      assistant: { tactics: 0, develop: 0.8, lead: 0.2 },
    },
    chairWeights: { hc: 0.3, oc: 0.2, dc: 0.2, qb: 0.06, skill: 0.06, ol: 0.06, dl: 0.06, db: 0.06 }, // each chair's share of a staff's overall (sums to 1)
    vacantRating: 40, // an empty chair's rating in the staff overall
    disciplineRange: [0.6, 1.4] as readonly [number, number], // clamp on the penalty-rate multiplier
    dcDiscipline: 0.5, // share of the DC archetype's discipline effect (the head coach's counts in full)
    ages: { hc: [38, 66], coord: [32, 62], assistant: [28, 62] } as const,
    salary: {
      base: { hc: 5500, oc: 1600, dc: 1600, qb: 500, skill: 420, ol: 450, dl: 420, db: 420 }, // $K at pivot skill
      perE: 24, // overall points per e-fold of salary
      legendaryMult: 1.3,
      min: 200,
    },
    budget: 21000, // $K per team per league year at the starting cap (scales with the cap)
    hireYears: { hc: 4, coord: 3, assistant: 2 }, // contract length when hired
    extendYears: 2, // years added by an extension
    buyout: 1, // seasons of salary (at most what's left on the deal) charged to this league year's budget when a coach is fired
    game: {
      coord: 0.75, // coordinator's share of his unit's tactics
      hc: 0.25, // head coach's share of both units
      vacant: -0.8, // tactics effect of an empty coordinator chair (interim play-calling)
      passK: 0.09, // completion logit per unit of tactics edge
      runK: 0.1, // run edge per unit
      pressureK: 0.09, // pressure logit per unit
      fit: 1.5, // rating points for a starter who fits the scheme
      misfit: -2.2, // ...and for one who doesn't (bigger, since schemes list more fits than misfits: a typical lineup nets about zero)
      disciplineK: 0.12, // penalty-rate multiplier change per unit of HC leadership edge (and per archetype discipline point)
    },
    dev: {
      hc: 0.2, // share of a player's development edge from the head coach...
      coord: 0.3, // ...his side's coordinator...
      pos: 0.5, // ...and his position coach
      vacant: -0.5, // develop effect of an empty chair
      growthK: 0.07, // growth-rate points per unit of development edge (base rate 0.22)
      vetK: 0.45, // overall points a year per unit on plateau and decline
      fit: 0.035, // growth-rate points for a scheme fit
      misfit: -0.035,
      fitVet: 0.3, // overall points a year for a fit past his growth years (and minus for a misfit)
      careerTrainK: 0.3, // career training gain multiplier per unit of development edge
      careerFit: 0.12, // ...and for a fit (minus for a misfit)
    },
    morale: {
      hcK: 3, // morale target points per unit of HC leadership edge
      fit: 2, // target points for a player who fits the scheme
      misfit: -6, // ...one who doesn't (surfaces as a "Miscast" tag)
    },
    fa: {
      fit: 0.035, // FA offer utility for a team whose scheme fits him
      misfit: -0.035,
      hcK: 0.02, // per unit of HC overall edge (reputation)
    },
    carousel: {
      fireHc: [
        // [win% below, min seasons in charge, chance]
        [0.3, 1, 0.55],
        [0.4, 2, 0.4],
        [0.5, 4, 0.2],
      ] as readonly (readonly [number, number, number])[],
      fireCoordWithHc: 0.5, // chance each coordinator goes with a fired head coach
      fireCoord: 0.3, // chance a coordinator is fired after a season under fireCoordWin
      fireCoordWin: 0.4,
      hcIncumbent: 2, // a head-coach search's reputation bonus for a coach already employed (a sitting coordinator)
      coordFitK: 3, // coordinator search: points per unit of how well the roster fits his scheme
      startBudgetFill: 0.92, // starting staffs are trimmed to this share of the budget
      startExp: { youngMax: 2, offsetMax: 6, max: 25, tenureMax: 4 }, // generated coaches' seasons coached and tenure
      poachMinOvr: 76, // coordinator overall needed to be hired away as a head coach
      poachWin: 0.55, // ...and his team's win%
      resignMinOvr: 60, // AI keeps an expiring coach this good
      growth: { youngAge: 48, young: 1.4, oldAge: 60, old: -1.2, sd: 1.6 }, // yearly skill change by age
      retireAge: 64, // retirement chance starts here...
      retirePerYear: 0.12, // ...rising this much a year
      poolTarget: { hc: 10, oc: 9, dc: 9, qb: 5, skill: 5, ol: 5, dl: 5, db: 5 }, // free agents per role after each offseason
      poolMaxIdle: 3, // unemployed seasons before a coach leaves the game
      savantMin: 90, // tactics needed to earn the savant label
      savantChance: 0.3, // chance a year once there
      history: 12, // seasons kept on a coach's record
    },
    repSd: { max: 7, min: 1.5, perYear: 0.8 }, // reputation noise (skill points) shrinks with seasons coached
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
    fourthDownWeights: [15, 65, 20] as readonly [number, number, number], // HC philosophy: conservative / normal / aggressive
    // The user as head coach in coach mode: skills are built from a point pool. A typical coach is `pivot` in each skill,
    // so an all-pro build (base*3 + points) lands above average; an archetype's tier costs points from the same pool.
    // Legendary costs about what its effects are worth in skill points (an Offensive Savant ~ 45 points of HC tactics).
    userCoach: {
      base: 50, // each skill before points are spent
      points: 75, // points to spend at creation
      max: 95, // highest a skill can be built to
      archCost: { legendary: 45, elite: 20, pro: 0 } as Record<'legendary' | 'elite' | 'pro', number>,
    },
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

  prospects: {
    potWeight: 0.65, // projection score = potWeight * perceived ceiling + ovrWeight * perceived now
    ovrWeight: 0.35,
    // Projection tiers on that score, best first. Set by rarity on the media's read: about one
    // generational talent every four classes, ~2 All-Pro, ~6 elite, ~20 quality starters per class.
    tiers: [
      { id: 'lifetime', label: 'Once-in-a-lifetime', min: 97 }, // checked on score + lifetimeAthK * (athletic - lifetimeAthletic), so the combine can lift or sink the tape
      { id: 'generational', label: 'Generational', min: 95 }, // the A++ floor, so two A++ reads never project below Generational
      { id: 'all-pro', label: 'All-Pro', min: 92 },
      { id: 'elite', label: 'Elite', min: 87 },
      { id: 'quality', label: 'Quality starter', min: 80 },
      { id: 'starter', label: 'Starter', min: 72.5 },
      { id: 'rotational', label: 'Rotational', min: 64 },
      { id: 'backup', label: 'Backup', min: 54 },
      { id: 'longshot', label: 'Long shot', min: -Infinity },
    ],
    specialistBestTier: 3, // K/P top out at this tier index (elite)
    lifetimeAthletic: 9, // measured athletic score (0–10) the lifetime check pivots on; unmeasured, a Generational read stays Generational
    lifetimeAthK: 2, // lifetime check points per athletic point above or below the pivot
    strongAttr: 6, // note a strength when a key attribute reads this far above the overall...
    strongMin: 68, // ...and at least this high
    weakAttr: 8, // note a weakness this far below the overall
    noteMinWeight: 0.08, // only attributes carrying at least this weight in the position overall
    rawGap: 18, // ceiling minus now at or above this: "developmental project"
    readyGap: 6, // at or below this: "pro-ready"
    sizeSd: 1.5, // height/weight this many sds off the position norm earns a size note
    youngAge: 21, // early entrant
    oldAge: 24, // older prospect
    staffGap: 4, // our projection score this far from the consensus earns a note
    thinInfo: 30, // info level below which the file is "thin"
  },

  perception: {
    maxSd: 13, // attribute sd at zero information
    minSd: 1.2,
    ownBase: 50,
    ownPerYear: 16,
    otherBase: 22,
    otherPerExp: 11,
    otherMax: 78,
    prospectBase: 12,
    userScoutPerPoint: 6,
    aiScoutMax: 40,
    combineSd: 2, // for physical attributes once measured
    potSdMult: 0.7,
    traitRevealInfo: 75, // info needed for trait signals without events/interviews
    illusionFadeYears: 3,
    lcbZ: 0.8, // AI trade valuation: incoming players at mean - z*sd
    mediaProspectInfo: 16, // the media's extra info on every prospect (consensus boards)
    prospectMaxInfo: 92, // info caps: prospects...
    ownMaxInfo: 97, // ...own players
    userOwnLooksK: 2, // info per weighted look on our own players
    userOtherLooksK: 3, // info per weighted look on other clubs' players...
    userOtherMaxBonus: 10, // ...which can lift the cap on them by this much
    ownIllusionFade: 0.5, // share of the tape illusion a club sees past per year it has had the player
    ovrSdShare: 0.6, // attribute errors are partly independent, so the overall's sd is this share of the weighted attribute sd
    potAgeFull: 28, // potential is read tightest from this age...
    potAgeSpan: 6, // ...and loosest this many years younger
    potSdFloor: 0.3, // potential sd multiplier at potAgeFull, rising by potSdAge at the youngest
    potSdAge: 0.7,
    potIllusionMult: 1.2, // the tape illusion's effect on the potential read, relative to the overall
    traitSd: { revealed: 6, read: 10 }, // trait read noise once revealed (events, interviews) or from information
    injuryProneSignal: { high: 68, low: 25 }, // injury-proneness reads that earn a durability signal
    dots: [2, 4, 6.5, 9] as readonly number[], // sd at most each for 5, 4, 3, 2 confidence dots (else 1)
    rangeZ: 1.28, // z for the 80% range shown on attributes
    readRange: [1, 99] as readonly [number, number], // perceived values stay within this range
  },

  dev: {
    growthRate: 0.22,
    workEthicGrowth: 0.3,
    playingTimeBonus: 0.08,
    growthNoise: 2.4,
    plateauNoise: 1.8,
    declinePerYear: 1.1,
    declineBase: 1.0,
    physicalDeclineMult: 1.4,
    attrNoise: 1.4,
    coachabilityPer: 400, // coachability points from 50 per point of growth rate
    fullTimeGames: 12, // games played for the full playing-time bonus
    rateRange: [0.05, 0.7] as readonly [number, number], // clamp on the growth rate (share of the gap to potential closed a year)
    plateauYears: 2, // years after peak before decline starts
    plateauDrift: -0.3, // mean overall change a plateau year (before work ethic)
    declineNoise: 1.8, // sd of a decline year's overall change
    declineWorkEthicPer: 60, // work-ethic points from 50 per overall point a declining year
    potentialNoise: 1, // sd of the yearly drift in potential before peak
    ratingMin: 15, // ratings stay within [ratingMin, ratingMax] through development
    ratingMax: 99,
  },

  // Yearly retirement chance: sigmoid(ageK × years past his retirement age + (ovrPivot − overall) / ovrPer + base, plus bumps).
  retire: {
    forcedAge: 40, // everyone retires at this age
    ageK: 0.9,
    ovrPivot: 62,
    ovrPer: 6,
    base: -1.2,
    faBump: 1.2, // unsigned
    injuryWeeks: 10, // a long injury at injuryAge or older...
    injuryAge: 30,
    injuryBump: 0.8,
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
      driveTd: [[[0.173,0.199,0.24,0.307,0.381,0.464,0.554,0.653,0.766,0.952],[0.177,0.198,0.239,0.291,0.394,0.472,0.518,0.619,0.709,0.871],[0.171,0.201,0.238,0.282,0.351,0.426,0.499,0.588,0.686,0.744]],[[0.177,0.206,0.267,0.316,0.381,0.443,0.548,0.621,0.739,0.882],[0.166,0.198,0.236,0.288,0.354,0.419,0.496,0.58,0.678,0.773],[0.11,0.139,0.173,0.213,0.265,0.326,0.384,0.457,0.54,0.601]],[[0.135,0.166,0.221,0.261,0.321,0.376,0.472,0.549,0.644,0.813],[0.113,0.13,0.158,0.194,0.241,0.316,0.372,0.438,0.499,0.554],[0.06,0.063,0.085,0.117,0.146,0.182,0.225,0.268,0.332,0.38]],[[0.089,0.04,0.033,0.038,0.13,0.234,0.35,0.426,0.516,0.656],[0.008,0.012,0.012,0.01,0.012,0.027,0.065,0.03,0.028,0.029],[0.002,0.004,0.003,0.004,0.005,0.006,0.009,0.011,0.008,0.014]]] as readonly (readonly (readonly number[])[])[],
      driveFg: [[[0.009,0.01,0.012,0.016,0.02,0.026,0.041,0.049,0.046,0.031],[0.058,0.108,0.122,0.144,0.175,0.203,0.25,0.22,0.216,0.094],[0.084,0.102,0.121,0.141,0.179,0.226,0.28,0.284,0.236,0.195]],[[0.066,0.091,0.118,0.168,0.17,0.237,0.258,0.251,0.202,0.088],[0.081,0.105,0.114,0.145,0.174,0.215,0.268,0.282,0.245,0.177],[0.061,0.072,0.088,0.11,0.138,0.207,0.334,0.39,0.366,0.313]],[[0.063,0.09,0.104,0.135,0.164,0.208,0.268,0.294,0.246,0.125],[0.062,0.065,0.082,0.103,0.128,0.161,0.294,0.393,0.402,0.37],[0.037,0.039,0.043,0.061,0.082,0.161,0.379,0.544,0.557,0.508]],[[0.031,0.013,0.009,0.022,0.06,0.122,0.22,0.226,0.191,0.06],[0.052,0.018,0.013,0.008,0.015,0.046,0.437,0.773,0.865,0.885],[0.009,0.004,0.003,0.003,0.005,0.037,0.431,0.767,0.848,0.824]]] as readonly (readonly (readonly number[])[])[],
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
      homeEdge: 1.27, // home-field points in the expected margin
      staffK: 5.33, // margin points per unit of coaching-index edge (staff/staff.ts coachingIndex)
      baseTotal: 43.43, // expected total for two average teams
      replacementOvr: 48, // overall assumed for an empty starting slot
      // Margin points per point of starter-average strength edge at each position, and total points per point
      // of combined strength above average. All fit by tools/fit-line.ts (24000 games, 6 leagues; margin RMSE 13.73).
      posK: { QB: 0.591, RB: 0.161, WR: 0.509, TE: 0.131, OT: 0.172, IOL: 0.178, EDGE: 0.157, DT: 0.126, LB: 0.123, CB: 0.369, S: 0.143, K: 0.025, P: 0.023 } satisfies Record<Pos, number>,
      totalK: { QB: 0.402, RB: 0.091, WR: 0.351, TE: 0.08, OT: 0.088, IOL: 0.087, EDGE: -0.097, DT: -0.105, LB: -0.149, CB: -0.154, S: -0.133, K: 0.051, P: -0.019 } satisfies Record<Pos, number>,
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

  trade: {
    replacement: 58,
    exp: 1.9,
    pickTop: 1000,
    pickDecay: 0.034,
    pickFloor: 18,
    futureDiscount: 0.85,
    margin: 0.08, // AI demands this share more value than it gives
    fixedMargin: 15,
    backupDiscount: 0.55, // incoming player who wouldn't start for them
    contractK: 0.01, // value per $K of annual surplus
    rosterSpotCost: 12,
    retainShares: [0.25, 0.5, 0.75, 1], // shares of this season's base salary a trading team may retain (paid as a bonus → its dead money)
    blockDiscount: 0.88, // value multiplier on a player his team is shopping
    // Perceived strength rank (for pick projections): record weighs in as games are played, fully after rankGames.
    rankGames: 10,
    rankWinPts: 40, // rank score points per 1.0 of win%
    rankRosterKeep: 0.5, // share of the roster read that fades out as the record takes over
    futureRegress: 0.3, // a future pick keeps this share of its projected distance from mid-round
    pickMode: { rebuild: 1.15, contend: 0.9 }, // pick value multiplier by team mode
    youthMaxAge: 25, // players this young are valued partly on their ceiling...
    youth: { rebuild: 0.55, other: 0.3 }, // ...this share of perceived upside
    // Age multipliers on player value (first matching row): [age at least, contender, others].
    ageMult: [
      [33, 0.4, 0.4],
      [31, 0.65, 0.65],
      [29, 0.95, 0.8],
    ] as readonly (readonly [number, number, number])[],
    rebuildVetAge: 28, // rebuilders discount players this old...
    rebuildVet: 0.75,
    contendRawAge: 23, // contenders discount raw young players (this young, below rawOvr)...
    contendRawOvr: 70,
    contendRaw: 0.8,
    surplusYears: 3, // contract surplus counts over at most this many years
    injuryWeeks: 8, // an injury this long discounts him...
    injury: { contend: 0.5, other: 0.75 },
    startMargin: 1, // he "would start" within this many points of their weakest starter
    farGap: 0.5, // rejection wording: short by more than this share of what they need...
    nearGap: 0.15, // ...or by more than this
    counterSteps: 8, // assets "what would it take" adds at most
  },

  // League-year housekeeping in the season flow.
  offseason: {
    injuryHealWeeks: 12, // weeks of an injury that heal over the offseason
    suspensionServed: 2, // suspension games served over the offseason
    resignCapCushion: 8000, // $K an AI team keeps free after re-signing one of its players
    resignMaxAge: 32, // AI teams don't re-sign players older than this...
    rebuildResignMaxAge: 28, // ...or than this when rebuilding
    notableRetireOvr: 82, // true overall at which a retirement makes the news
    notableCutOvr: 78, // true overall at which an AI cap cut makes the news
    pickYearsAhead: 3, // future drafts whose picks exist (and can be traded)
    campSignings: 3, // undrafted rookies each AI team brings to camp
    faNewsPerDay: 3, // free-agent signings per day that make the news
    faOffersPerDay: 2, // offers each AI team makes per free-agency day after the first
    aiPlanEveryWeeks: 4, // AI game plans are redrawn this often in season
    teamModes: { contend: 10, rebuildFrom: 22 }, // by perceived strength rank: the top `contend` contend, from `rebuildFrom` on they rebuild
    // Unsigned veterans who may retire at the start of the season.
    faRetire: { vetAge: 30, vetChance: 0.45, baseChance: 0.1, poorOvr: 52, poorChance: 0.5, weakOvr: 58, weakChance: 0.25 },
  },

  fa: {
    days: 7,
    reservationStart: 1.08,
    reservationEnd: 0.82,
    aiOfferSpread: 0.12,
    acceptSlack: 0.08, // with several bidders, a free agent takes the best offer this far under his reservation
    // Offer utility: money (AAV / ask, a nudge for asking-length deals once he's 29+), winning, role and loyalty, by his prefs.
    longDeal: 0.03,
    longDealMinAge: 29,
    loyalty: 0.03, // utility for the team that drafted him
    winBase: 0.7, // winning term = winBase + winK * the team's win%
    winK: 0.6,
    roleBase: 0.7, // role term = roleBase + roleK * role score
    roleK: 0.6,
    role: { starter: 1, next: 0.45, depth: 0.1 }, // role score: would start / first off the bench / deeper
    // AI bidding: what an AI team keeps free, and how it shortlists.
    aiReserve: 6000, // $K of cap room it never bids
    aiMinBudget: 1000, // $K of room below which it doesn't bid
    aiShortlist: 12, // free agents it considers per pass
    aiNeedK: 1.5, // shortlist score per point of positional need
    aiOldAge: 30, // shortlist penalty per year over this age...
    aiOldPenalty: 1.5,
    aiNoise: 2, // sd of the shortlist score noise
    aiNoNeedSkip: 0.7, // chance it passes on a player at a position it doesn't need
    aiOpeningOffers: 3, // offers per AI team on the first day
  },

  // Will an expiring player negotiate rather than test the market? morale/100 + these weights + makeup > threshold.
  resign: {
    winWeight: 0.3,
    roleWeight: 0.2,
    moneyWeight: 0.25, // subtracted
    characterPer: 300, // character points from 50 per unit of willingness
    jitter: 0.3, // stable per-player-season noise (uniform 0..jitter)
    threshold: 0.55,
  },

  // Positional need: missing bodies against the roster template, plus how far the weakest starter is below a bar.
  // Two versions for now (free agency and the draft); unifying them is a behavior change for R4 (PLAN §16.6).
  needs: {
    fa: { perMissing: 3, bar: 74, pointsPerNeed: 3, emptySlot: 45 }, // pointsPerNeed: weakest-starter points below the bar per point of need
    draft: { perMissing: 1.5, bar: 72, pointsPerNeed: 4, emptySlot: 50 },
  },

  // Roster outlook by position (ai/outlook.ts): league-rank tiers, risk flags and need scoring.
  outlook: {
    tiers: { strength: 8, solid: 20, weak: 27 }, // league rank at most this reads as each tier (a 32-team league); worse is critical
    dropAlert: 3, // a projected starter drop of at least this many points is a risk
    backupGap: 14, // a best backup this far below the starters is no reliable backup
    needRank: 12, // 'now' needs: positions ranked worse than this
    nextDelta: -1, // 'next' needs: positions projected to drop more than this (or with starters expiring)
    nextDeltaPer: 10, // 'next' need score: projected drop / this + rank share + expiring × nextExpiring
    nextExpiring: 0.25,
  },

  // AI trade blocks: who each AI club shops, and why. Scores rank the candidates (plus a stable jitter).
  tradeBlock: {
    maxByMode: { rebuild: 4, balanced: 2, contend: 2 }, // players on the block
    jitter: 4, // uniform 0..jitter added to every score
    requestScore: 30, // an unhappy player (morale under morale.thresholds.wantsOut) who asked out
    rebuildVetAge: 28, // a rebuilding club shops veterans this old...
    rebuildVetOvr: 68, // ...this good: score = read − scoreBase + perYear × (age − rebuildVetAge)
    rebuildVetPerYear: 2,
    scoreBase: 50,
    surplusOvr: 64, // a backup this good at a deep position (more than the template minus one)
    capSpace: 8000, // $K: a club under this much room shops big contracts...
    capHit: 8000, // ...of at least this hit...
    capReplacement: 60, // ...that return less than capEfficiency points above this per $1M
    capEfficiency: 1.2,
    capScore: 20, // score = capScore + hit / capPer
    capPer: 2000,
    expiringAge: 31, // a balanced club shops an expiring veteran backup this old...
    expiringOvr: 64, // ...this good: score = read − expiringBase
    expiringBase: 55,
  },

  // AI roster cuts.
  aiRoster: {
    trimPotMaxAge: 24, // camp cuts weigh upside for players this young...
    trimNow: 0.7, // ...as trimNow × read now + trimPot × read ceiling
    trimPot: 0.3,
    trimDeadPer: 1500, // $K of dead money worth a point of keep value
    trimInjuryWeeks: 12, // an injury longer than this...
    trimInjury: 5, // ...costs this much keep value
    keepExtra: 1, // bodies kept beyond the starters at each position (specialists: none)
    cleanupReserve: 3000, // $K kept free beyond minimum deals for a full roster
    cleanupReplacement: 58, // cap-cleanup efficiency is (read − this) per $1M of cap hit
    cleanupMinSavings: 800, // $K a cut must save to be worth it
  },

  // AI front offices acting on their own: trades with each other, in-season injury signings.
  aiMoves: {
    tradeAttempts: 8, // buyer searches per step (a regular-season week before the deadline, or an offseason phase)
    maxTradesPerStep: 2, // league-wide cap on AI-AI trades per step
    tradeChance: 0.8, // chance a searching buyer actually calls about its best target
    minUpgrade: 3, // perceived overall points a target must beat the buyer's weakest starter by
    targetsConsidered: 4, // best-fit block players a buyer chooses among
    maxPackage: 3, // most assets a buyer sends for one player
    injuryOutWeeks: 3, // a starter out at least this many weeks gets replaced from free agency
    signUpgrade: 1, // perceived overall points a free agent must beat the healthy fill-in by
    signDiscount: 0.7, // in-season free agents take this share of their asking AAV on a one-year deal
    capReserve: 3000, // $K an AI team keeps free after an in-season signing
    notableOvr: 70, // media-perceived overall that makes an AI signing league news
  },

  // Media power rankings: roster read blended with results, all in points of margin vs. an average team.
  powerRankings: {
    priorGames: 6, // games of results that weigh as much as the preseason roster read
    rosterPtsPerOvr: 2.7, // points of margin per point of media-perceived starter overall above league average (fit: r≈0.8)
    marginCap: 21, // per-game margin cap (pts) so blowouts count once
    winPts: 8, // rating points per 1.0 of win% above .500, so the record matters beyond margin
    sosIterations: 20, // fixed-point passes for the schedule-adjusted margin (SRS)
  },

  owner: {
    startTrust: 60,
    winDelta: 1.2,
    lossDelta: -1.4,
    fireThreshold: 12,
    forceStayTrust: 30, // owner trust after the user forces their way back into the job they were fired from
    playoffRoundBonus: 5,
    titleBonus: 20,
    goalMetBonus: 12,
    goalMissPenalty: 14,
    winFans: 1.5, // fan-meter points per win (minus per loss)
    winChem: 1, // chemistry points per win (minus per loss)
    playoffWinMult: 2, // owner trust for a playoff win, as a multiple of winDelta
    goalFans: 6, // fan-meter points for meeting the season goal (minus for missing it)
    titleFans: 20,
    titleChem: 10,
    newJob: { trust: 55, fans: 45, chem: 50 }, // meters when the user takes a new job
    jobOffers: 3, // teams that offer a fired coach a job (the worst-finishing)
    // Season goal by the media's preseason rank (0 = best): conference final for the top `conf`, playoffs below
    // `playoffs`, then `winsHigh` wins below `wins`, else `winsLow`.
    goalRanks: { conf: 4, playoffs: 12, wins: 22 },
    goalWins: { high: 8, low: 5 },
  },

  cheats: {
    capBoost: 10_000, // $K of cap space the settings cheat adds per click
  },

  // Owner mode (§14): the franchise as a business. Money is $K; ticket, parking and per-cap prices are whole dollars.
  // Scouts (PLAN §4.5): the user club's scouting staff. Skill and bias are hidden; the user learns them from reports and the track record.
  scouts: {
    start: 3, // scouts a club has when you take it over
    max: 4, // scouts you can employ
    pool: 10, // scouts on the market each league year
    skill: [30, 92] as const, // hidden skill range (0–100)
    infoMult: [0.55, 1.45] as const, // info per scouting point, relative to a plain look, at the bottom and top of the skill range
    specialtyMult: 1.5, // extra info per point on prospects in his position group
    specialtyChance: 0.7, // chance a scout has a position group
    biasChance: 0.5, // chance a scout has a hidden bias
    bias: 4, // rating points a biased scout's read is off by, on what his bias touches (scaled by his share of the looks)
    measuredBiasMult: 0.4, // athleticism bias once combine numbers are public
    repSd: 10, // noise on a scout's public reputation (skill points)
    repGrade: [45, 0.8] as const, // reputation shown as a letter on the rating scale: base + slope × (reputation − skill[0]), so an average scout reads C+
    salary: [150, 750] as const, // $K per league year from worst to best reputation (counts against the staff budget)
    years: [2, 4] as const,
    workout: { slots: 10, cost: 3, info: 14, illusionCut: 0.35 }, // private workouts per draft class: info, and a share of the college-tape misread the user's read sees through
    medical: { slots: 15, cost: 1 }, // medical checks per draft class: reveal durability
    recordMin: 2, // looks by a scout before his read goes into his track record
    extendYears: 2, // years an extension adds
    ages: [29, 64] as const,
    leanSeasons: 2, // a scout's lean shows once leanPlayers of his players have this many seasons
    leanPlayers: 3,
  },

  // Club facilities (every club; owner mode builds them). Levels 0–5; effects are indexed by level, and level 2 is the league average (no effect).
  facilities: {
    maxLevel: 5,
    neutral: 2, // the level a typical club sits at
    baseSd: 1.1, // sd of a club's hidden level around neutral (stable hash of seed, team and facility)
    marketK: 3.5, // levels per market-multiplier point above 1 (big markets spend more)
    // build = $K to reach each level from the one below; upkeep = $K per season at each level.
    training: {
      build: [0, 20_000, 40_000, 70_000, 110_000, 160_000] as const,
      upkeep: [1_500, 2_500, 4_000, 6_500, 9_500, 13_000] as const,
      growth: [-0.08, -0.04, 0, 0.07, 0.14, 0.22] as const, // growth-rate points for players short of their peak (base rate dev.growthRate)
      dev: [-1, -0.5, 0, 0.6, 1.2, 1.8] as const, // development edge in the staff's units (veterans' plateau and decline, career training)
    },
    medical: {
      build: [0, 12_000, 25_000, 45_000, 70_000, 105_000] as const,
      upkeep: [1_000, 2_000, 3_000, 5_000, 7_500, 10_500] as const,
      heal: [-0.15, -0.07, 0, 0.12, 0.25, 0.4] as const, // weekly chance per injured player of a week off (negative: a week added)
    },
    players: {
      build: [0, 15_000, 30_000, 50_000, 80_000, 120_000] as const,
      upkeep: [1_000, 2_000, 3_500, 5_500, 8_000, 11_000] as const,
      morale: [-6, -3, 0, 3, 6, 9] as const, // morale target points for the club's players
      fa: [-0.04, -0.02, 0, 0.02, 0.04, 0.06] as const, // free-agent offer utility (staff.fa units; 0.03 is roughly 9% more money)
    },
    scouting: {
      build: [0, 5_000, 10_000, 20_000, 35_000, 55_000] as const,
      upkeep: [500, 1_000, 1_500, 3_000, 4_500, 6_500] as const,
      points: [-3, -1, 0, 2, 4, 7] as const, // extra scouting points per regular-season week (user team)
      aiInfo: [-10, -5, 0, 5, 10, 15] as const, // info points an AI club's draft read gains
    },
  },

  ownerMode: {
    startCash: 45_000, // $K in the operating account when you take over
    creditLtv: 0.12, // share of franchise value the bank will lend against
    debtRate: 0.07, // annual interest on borrowed money (charged over the regular season)
    overdraftRate: 0.18, // annual interest on a negative operating balance
    borrowStep: 25_000, // $K per borrow / repay click
    mediaShare: 0.5, // league media money per team per league year, as a share of the cap
    marketSd: 0.12, // sd of the franchise's market-size multiplier (stable hash of the team)
    marketRange: [0.78, 1.3] as const, // clamp on the market multiplier
    playoffPayout: 3_500, // $K the league pays per playoff game played
    salaryFloor: 0.85, // share of the cap that must reach players each league year; any shortfall is paid to them at season's end
    eventMemory: 5, // recent random owner events that can't come up again yet
    fanRevert: 0.03, // share of the gap to 50 the fan meter closes each regular-season week (fan bases are sticky)
    valueMultiple: 7, // franchise value = revenue × this × fan premium + stadium − debt
    valueFans: [0.85, 1.15] as const, // fan premium at fans 0 and 100
    seatValue: 1.5, // $K of franchise value per seat
    suiteValue: 900, // $K per suite
    conditionValue: 900, // $K per stadium condition point

    stadium: {
      capacity: [62_000, 74_000] as const, // seats, from small to big market
      suites: [90, 150] as const,
      condition: [55, 90] as const, // 0–100 at takeover
      suiteLease: 290, // $K per suite per season at market 1
      suiteFill: 0.5, // suite occupancy share that tracks demand (the rest is multi-year leases)
      decay: 3, // condition points lost per season
      maintenance: 9_000, // $K per season at 68k seats
      conditionK: 0.004, // demand per condition point above 70
      amenityK: 0.035, // demand per amenities level (0–3)
      maxAmenities: 3,
    },

    gate: {
      refTicket: 115, // $ average ticket at market 1 where an average team about sells out
      elasticity: 1.4, // ticket demand scales by (price / ref)^-elasticity
      base: 1.02, // demand / capacity at the reference price for an average team
      fansK: 0.008, // demand per fan-meter point above 50
      winK: 0.5, // demand per point of win% above .500 (shrunk toward .500 early in the season)
      winPrior: 4, // games of .500 blended into the win% early on
      rivalK: 0.05, // extra demand for a division opponent
      priceFansK: 0.6, // fan-meter change per home game per 10% the ticket is below (+) or above (−) the ref price
      priceFansCap: 2, // cap on that change per game
      soldOutFans: 0.3, // fan-meter points for a sellout
      emptyFans: -0.6, // fan-meter points when under 85% full
      gamedayCost: 1_300, // $K per home game at 68k seats (crews, security, utilities)
      levy: 0.12, // share of ticket revenue paid into league revenue sharing
      perCap: 26, // $ concessions spend per fan at standard prices
      concElasticity: 0.7, // concession volume scales by priceLevel^-this
      parking: 40, // $ reference parking price
      carsPerFan: 0.3,
      parkingElasticity: 0.9,
      playoffPrice: 1.6, // price multiplier on a home playoff game (demand is always there)
      playoffInterest: 1.25, // demand multiplier on a home playoff game
      minInterest: 0.2, // demand index floor
      priceStep: 0.1, // priceFansK applies per this share the ticket is off the ref price
      soldOutFill: 0.999, // attendance share that counts as a sellout
      emptyFill: 0.85, // under this share full, the fans notice the empty seats
      ticketRange: [20, 1000] as readonly [number, number], // $ the user can set the average ticket to
    },

    // Price levels for concessions and merch: multiplier on price, fan-meter points per home game (merch: per week).
    priceLevels: {
      value: { mult: 0.8, fans: 0.25 },
      standard: { mult: 1, fans: 0 },
      premium: { mult: 1.25, fans: -0.2 },
      gouge: { mult: 1.6, fans: -0.7 },
    },

    merch: {
      base: 1_100, // $K per week at market 1, fans 50, .500
      fansExp: 1.3, // merch scales by (fans / 50)^this
      winK: 0.8, // per point of win% above .500
      titleBoost: 1.35, // multiplier the season after a title
      playoffWeek: 1.6, // multiplier during a playoff week you're alive in
      elasticity: 1.1,
    },

    // Supplier contracts. cogs = share of sales that goes to cost of goods.
    suppliers: {
      food: {
        local: { label: 'Local vendors', cogs: 0.42, fans: 0.25, incident: 0 },
        contract: { label: 'National contractor', cogs: 0.34, fans: 0, incident: 0.01 },
        budget: { label: 'Budget wholesaler', cogs: 0.24, fans: -0.35, incident: 0.05 },
      },
      merch: {
        domestic: { label: 'Domestic factory', cogs: 0.45, fans: 0.05 },
        overseas: { label: 'Overseas contract', cogs: 0.32, fans: 0 },
        discount: { label: 'Discount factory', cogs: 0.22, fans: -0.1 }, // gear that falls apart in the wash
      },
      staffing: {
        full: { label: 'Full crews', cost: 1.25, fans: 0.3, incident: 0.004 },
        standard: { label: 'Standard crews', cost: 1, fans: 0, incident: 0.012 },
        lean: { label: 'Skeleton crews', cost: 0.65, fans: -0.45, incident: 0.035 },
      },
    },

    // Annual budgets, levels 0–3. Level 1 is the baseline coach mode assumes (no effect).
    budgets: {
      marketing: { cost: [0, 3_000, 7_000, 13_000] as const, demand: [-0.03, 0, 0.03, 0.05] as const, fans: [-0.15, 0, 0.1, 0.2] as const },
    },

    projects: {
      seats: { cost: 95_000, seats: 4_000 },
      suites: { cost: 45_000, suites: 20 },
      board: { cost: 60_000 }, // +1 amenities (video board, fan plaza)
      renovate: { cost: 110_000, condition: 95 },
    },

    sponsors: {
      local: 14_000, // $K per season of local deals at market 1, fans 50
      localFansExp: 0.8,
      naming: [9_000, 20_000] as const, // $K per season for stadium naming rights (range by market × fans)
      patch: [5_000, 12_000] as const, // jersey patch
      pouring: [3_000, 7_000] as const, // exclusive pouring rights
      years: [3, 7] as const,
      takeoverYears: [1, 4] as const, // years left on the previous owner's deals
      marketPull: 0.5, // where an offer lands in its band: this weight on market size, the rest on the fan meter
      noise: [0.9, 1.1] as const, // multiplier on each offer
    },

    relocate: {
      subsidy: [120_000, 280_000] as const, // $K the city pays if it caves (by market)
      baseChance: 0.35, // chance the city caves
      marketK: 0.4, // extra chance per market point above 1 (big cities have more to lose)
      fansK: 0.004, // extra chance per fan-meter point above 50
      fans: -14, // fan-meter hit when you make the threat
      failFans: -8, // extra hit if the city calls your bluff
      cooldown: 3, // seasons between threats
    },

    eventChance: 0.3, // chance per regular-season week of an owner event
    logMax: 200, // owner log entries kept
    insolventGrace: 0, // $K below zero (after the credit line) at season's end that forces a sale
    bailout: 60_000, // $K of personal fortune a bailout puts back in after a forced sale for insolvency
    bailoutFans: -10,
  },

  events: {
    perWeekChance: 0.55,
    offseasonCount: 2,
  },

  // Player mood: morale drifts each week toward a target built from explainable drivers (engine/morale.ts).
  // Driver values are morale points; "pref-scaled" ones multiply by prefScale × the player's matching pref (avg pref ≈ 1/3).
  morale: {
    prefScale: 3,
    base: 63, // resting target before drivers
    characterWeight: 0.1, // target points per point of character above 50
    driftPerWeek: 0.15, // share of the gap to the target closed each regular-season week (and once at camp)
    logSize: 5, // remembered morale-moving moments per player
    noteMin: 3, // smallest morale change worth remembering
    thresholds: { happy: 75, content: 55, uneasy: 35, wantsOut: 30 }, // label cutoffs; wantsOut matches AI trade requests
    tagMin: 6, // |driver| that surfaces as a status tag
    role: {
      starter: 5, // pref-scaled boost for starting
      deservesGap: 2, // backup whose media overall is within this of the weakest starter thinks he should start
      deservesHit: -9, // pref-scaled base hit for a backup who thinks he should start
      deservesPerPt: -1, // extra per media-overall point he's better than the weakest starter
      deservesMax: -18, // floor on the "should start" hit
      vetAge: 27, // backups this old or older want a bigger role
      vetBackup: -4, // pref-scaled hit for a veteran backup
    },
    money: {
      underpaidRatio: 1.3, // asking AAV / cap hit above this feels underpaid
      perRatio: -14, // pref-scaled points per 1.0 of ratio above 1
      max: -18, // floor on the underpaid hit
      wellPaidRatio: 0.9, // ratio at or below this feels well paid
      wellPaid: 3, // pref-scaled boost
      rookieGrumbleExp: 3, // rookie-deal players start comparing pay after this many seasons
    },
    contractYear: -5, // final year, no extension, and good enough (media overall) to expect one
    contractYearMinOvr: 66,
    tagged: -8, // playing on the franchise tag
    winning: {
      scale: 24, // pref-scaled points per 1.0 win% away from .500
      vetAge: 30, // players this old weigh winning more
      vetMult: 1.3,
      priorGames: 4, // games of last season's record blended into this season's
    },
    chemistry: 0.12, // points per locker-room chemistry point from 50 (user team only)
    tenureYears: 5, // years with the team before he feels at home
    tenure: 4,
    injuryWeeks: 4, // out this long or longer is frustrating
    injury: -6,
  },

  // Player career mode (§13).
  career: {
    energyPerWeek: 4, // actions per regular-season/playoff week
    energyOffseason: 6, // actions per offseason step (re-sign period, draft, training camp)
    unusedHealth: 3, // health recovered per unspent action at week's end
    weeklyHealth: 6, // health recovered each week regardless
    gameWear: 7, // health lost per game played as a starter (half for backups)
    injuryHealth: 35, // health floor while injured
    takeHome: 0.55, // share of salary + proration that reaches your account (taxes, agent, fees)
    depthTrustK: 0.12, // overall points on your depth score per trust point from 50
    startMeters: { trust: 50, chem: 50, fame: 20, health: 90 },
    startCash: 150, // $K savings at the start of a career
    rookieStartFame: { lifetime: 70, generational: 55, first: 35, day2: 20, day3: 10, udfa: 5 },
    form: {
      health: 0.08, // rating points per health point above/below 70
      happy: 0.04, // rating points per morale point above/below 55
      max: 4, // cap on the total form shift either way
    },
    train: {
      rate: 0.9, // rating points per session at full room (before the room curve)
      roomExp: 1.5, // gain = rate · (room / 10)^exp, room = ceiling − current overall
      ceilingOverPot: 4, // soft ceiling: potential + this, in rating points
      seasonCap: 3.5, // max rating points gained per attribute per season from training
      gymMult: 1.25, // home gym multiplier on training gains
      healthCost: 4, // health spent per physical session
    },
    trustPerGrade: 0.35, // trust per game-grade point from 60 (grade 0–100)
    trustReadGood: 0.8, // trust per good read, and minus per bad read, in a played game
    trustDrift: 0.08, // weekly pull toward 50 for backups who don't play
    fameStat: 0.25, // fame per game-grade point above 70 (starters only)
    fameDecay: 0.5, // weekly fame drift down
    eventChance: 0.55, // chance of a career event each week
    eventMemory: 6, // an event can't repeat until this many others have fired
    agentSignChance: 0.35, // "call your agent" success chance per call, scaled by media overall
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
    needSoftness: 4, // team choice for a created rookie: weight exp((needBar − weakest starter) / this)
    needBar: 74,
    needEmptySlot: 45, // a missing starter counts as this overall
    rookieAge: 22,
    udfaYears: 3, // an undrafted rookie's minimum deal
    takeoverFame: { pivot: 55, perOvr: 1.5, perSeason: 2, perAward: 5, range: [5, 90] as readonly [number, number] }, // starting fame taking over an existing player
    trustGradePivot: 60, // game grade where trust doesn't move
    fameGradePivot: 70, // game grade above which fame grows
    goodGrade: 70, // the log calls a game good at or above...
    badGrade: 45, // ...and bad below
    backupWear: 0.5, // share of gameWear for a game without enough volume to grade
    gradesKept: 120, // game grades kept in the career record
    endorseMinFame: 30, // fame needed for endorsement shoots
    endorsePay: 0.1, // $K per fame² per shoot
    wantResignMinOvr: 64, // mirrors the AI re-sign rule (flow.aiWantsToResign)
    holdoutAsk: 1.15, // holding out asks this multiple of the offer
    holdoutAcceptOvr: 74, // teams meet a holdout if they rate you this high (else a coin flip)
    chefHealth: 3, // extra weekly health with a personal chef
    injuredHealthCap: 60, // health can't recover past this while injured
    offseasonHealth: 30, // health recovered at the end of a season
    // Ceiling (true potential) changes. Only before peak: from then on progression sets it to the overall.
    ceiling: {
      minGames: 8, // graded games (with volume) needed for a breakout season
      breakoutGrade: 72, // season-average game grade for a breakout...
      breakout: 1.5, // ...and the ceiling points it adds
      eliteGrade: 80, // a dominant season
      elite: 2.5,
      program: 1, // elite offseason program, once per offseason
      programCost: 200, // $K
      programEnergy: 2,
      mentor: 0.75, // a veteran taking you under his wing
      incident: -0.5, // an off-field incident (night out, party)
      injury: -1, // making an injury worse by playing through it
      lifetimeCap: 8, // total ceiling points a career can add this way
    },
    // Activity effects (meters are points, cash is $K). Training targets and gains come from `train`.
    act: {
      physicalHealth: -4, // health per weight-room or speed session
      drillsHealth: -2, // health per position-drill session
      filmAwr: 0.5, // film study: awareness training at this share of a full session
      coachesTrust: 3, // extra time with the coaches
      coachesAwr: 0.3,
      recoverHealth: 15,
      recoverInjuryChance: 0.35, // chance a recovery session takes a week off an injury
      dinnerChem: 6,
      dinnerCost: 8,
      mentorChem: 4,
      mentorTrust: 2,
      mentorMinExp: 4, // seasons before you can mentor
      mediaFame: 4,
      gaffeBase: 0.12, // interview gaffe chance at character 50...
      gaffePerChar: 0.006, // ...plus this per character point below 50
      gaffeFame: -5,
      gaffeTrust: -3,
      charityFame: 3,
      charityHappy: 5,
      nightHappy: 8,
      nightHealth: -6,
      nightCost: 5,
      incidentBase: 0.06, // night-out incident chance at character 50...
      incidentPerChar: 0.006, // ...plus this per character point below 50
      incidentFame: -8,
      incidentTrust: -8,
      familyHappy: 8,
    },
    // Lifestyle purchases: one-time cost and weekly upkeep ($K), with one-time meter effects.
    shop: {
      chef: { cost: 150, upkeep: 4 },
      gym: { cost: 250, upkeep: 2 },
      trainer: { cost: 100, upkeep: 12 },
      car: { cost: 300, upkeep: 2, happy: 10, fame: 3 },
      house: { cost: 2500, upkeep: 15, happy: 15, fame: 5 },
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
} as const;

export type Config = typeof CONFIG;
