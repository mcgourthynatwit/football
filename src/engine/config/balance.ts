// Every tunable number in the game lives here. Money is $K. Ratings are 0–100.
import type { AutoScoutSettings, TraitKey } from '../types';

export const CONFIG = {
  league: {
    startSeason: 2027,
    scoutPointsPerWeek: 6,
    scoutPointsPreDraft: 40,
    interviewCost: 2,
    newsMax: 300, // news items kept (newest first)
  },

  // Contract market: AAV = min + topSalary × value[pos] × ((ovr - floor) / (99 - floor))^exp, then age-adjusted
  market: {
    floor: 60,
    exp: 1.4,
    tagOvr: 88, // franchise tag priced as a player of this overall...
    tagAge: 27, // ...and this age
    agingFrom: 1, // market value starts to fall this many years past his position's peak age...
    agingPerYear: 0.1, // ...by this share a year...
    agingFloor: 0.35, // ...down to this share
    rookieDecay: 0.045,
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

  // Replacement level: what an empty starting slot plays like, and the read below which a player has no trade or
  // keep value (trade value, AI cap cleanup and cap-relief trade blocks all measure from it).
  replacement: {
    slot: 48, // overall
    value: 58, // overall
  },

  // AI draft boards: positional value and need weigh in (need by a GM personality, a stable hash per team); specialists wait.
  draft: {
    valuePts: 6, // board points per unit of ln(sport.value[pos]): a QB (1.6) +2.8, a running back (0.55) -3.6
    needWeight: [0.4, 1.2] as readonly [number, number], // base + span × hash: how much a GM chases need over the best player
    specialistUntilPick: 150, // K/P are marked down until this pick...
    specialistPenalty: 20, // ...by this much board value
  },

  // The luxury-tax model (engine/cap.ts luxuryTax; baseball): payroll budgets and the tax on payroll over the line.
  luxuryTax: {
    budget: [0.55, 1.08] as readonly [number, number], // payroll budget as a share of the tax line, smallest to biggest market
    mode: { contend: 1.12, balanced: 1, rebuild: 0.82 }, // ...times this by the club's plan
    rates: [0.2, 0.3, 0.5] as readonly number[], // tax on the overage: first year over, second in a row, third and on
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
    faPoolMean: 58, // their overall target mean...
    faPoolSd: 6, // ...and sd
    faPoolAgeMin: 23,
    faPoolAgeMax: 33,
    // Contracts on the generated rosters. Young players are on rookie deals from an implied draft slot.
    farmPoolFactor: 1.6, // prospects generated per farm spot at league creation (the best are dealt out)
    farmYearsMax: 3, // years in the organization a generated prospect has developed (1 to this)
    initialContract: {
      rookieMaxExp: 3, // at most this many seasons in...
      rookieMaxAge: 25, // ...and this young: still on his rookie deal
      slotBase: 260, // implied pick = slotBase − (overall − slotOvr) × slotPerOvr + noise
      slotOvr: 45,
      slotPerOvr: 5,
      slotNoise: 30,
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
      head: { tactics: 0.4, develop: 0.3, lead: 0.3 },
      coord: { tactics: 0.6, develop: 0.3, lead: 0.1 },
      assistant: { tactics: 0, develop: 0.8, lead: 0.2 },
    },
    vacantRating: 40, // an empty chair's rating in the staff overall
    ages: { head: [38, 66], coord: [32, 62], assistant: [28, 62] } as const,
    salary: {
      perE: 24, // overall points per e-fold of salary
      legendaryMult: 1.3,
      min: 200,
    },
    vacant: -0.8, // tactics and leadership effect of an empty chair (interim play-calling)
    budget: 21000, // $K per team per league year at the starting cap (scales with the cap)
    hireYears: { head: 4, coord: 3, assistant: 2 }, // contract length when hired
    extendYears: 2, // years added by an extension
    buyout: 1, // seasons of salary (at most what's left on the deal) charged to this league year's budget when a coach is fired
    dev: {
      head: 0.2, // share of a player's development edge from the head coach...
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
      poolMaxIdle: 3, // unemployed seasons before a coach leaves the game
      savantMin: 90, // tactics needed to earn the savant label
      savantChance: 0.3, // chance a year once there
      history: 12, // seasons kept on a coach's record
    },
    repSd: { max: 7, min: 1.5, perYear: 0.8 }, // reputation noise (skill points) shrinks with seasons coached
    // The user as head coach in coach mode: skills are built from a point pool. A typical coach is `pivot` in each skill,
    // so an all-pro build (base*3 + points) lands above average; an archetype's tier costs points from the same pool.
    // Legendary costs about what its effects are worth in skill points (an Offensive Savant ~ 45 points of HC tactics).
    userCoach: {
      base: 50, // each skill before points are spent
      points: 75, // points to spend at creation
      max: 95, // highest a skill can be built to
      archCost: { legendary: 45, elite: 20, pro: 0 } as Record<'legendary' | 'elite' | 'pro', number>,
      // Skill points earned each season (coach mode), spent one skill point at a time.
      earn: { season: 2, goalMet: 3, playoffs: 1, perRound: 1, title: 3 },
      develop: { maxAge: 25, minGain: 4, per: 1, max: 3 }, // a point per young player who gained this much overall in the offseason, up to max
      costAbove: 80, // a skill point costs 2 above this, 1 below
      logMax: 12, // earnings kept for display
    },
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

  trade: {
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

  // Positional need (free agency and the draft): missing bodies against the roster template, plus how far the
  // weakest starter (an empty slot plays at replacement.slot) is below a bar.
  need: {
    perMissing: 2, // need per player short of the roster template
    bar: 73, // starter overall a club is content with
    pointsPerNeed: 3.5, // weakest-starter points below the bar per point of need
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
    // ...that return less than capEfficiency points above replacement.value per $1M
    capEfficiency: 1.2,
    capScore: 20, // score = capScore + hit / capPer
    capPer: 2000,
    expiringAge: 31, // a balanced club shops an expiring veteran backup this old...
    expiringOvr: 64, // ...this good: score = read − expiringBase
    expiringBase: 55,
  },

  // AI roster cuts.
  // Farm systems (club/farm.ts, sports with rules.farm): prospect rankings and the ETA.
  farm: {
    topProspects: 100, // the consensus list's length
    prospectMaxExp: 0, // big-league seasons a prospect may have behind him
    prospectMaxAge: 25,
    score: { pot: 0.7, now: 0.3, agePer: 0.6, ageCenter: 21 }, // prospect value: ceiling and present read, plus this per year under ageCenter
    orgFloor: 55, // prospect value that adds nothing to a farm ranking
    orgTop: 15, // a club's best this many prospects make its farm ranking
    etaMaxYears: 6, // farther out than this, no ETA
    etaGrowth: { fast: 1.2, normal: 1, slow: 0.8 } as Record<'fast' | 'normal' | 'slow', number>, // read growth rate multiplier
    etaSureInfo: 70, // knowledge at which the ETA is one season rather than a two-season window
    minorDealAsk: 1.5, // a free agent takes a minor-league deal when his asking price is within this multiple of the minimum
    minorDealMinPot: 60, // an AI club signs free agents to its farm only on a read of this ceiling or better
    aiSkipMargin: 8, // an AI club promotes a prospect who didn't play the top level only on a read this far past ready
    rushPotentialChance: 0.5, // chance a rushed season costs ceiling at all
  },

  aiRoster: {
    trimPotMaxAge: 24, // camp cuts weigh upside for players this young...
    trimNow: 0.7, // ...as trimNow × read now + trimPot × read ceiling
    trimPot: 0.3,
    trimDeadPer: 1500, // $K of dead money worth a point of keep value
    trimInjuryWeeks: 12, // an injury longer than this...
    trimInjury: 5, // ...costs this much keep value
    keepExtra: 1, // bodies kept beyond the starters at each position (specialists: none)
    cleanupReserve: 3000, // $K kept free beyond minimum deals for a full roster
    // cap-cleanup efficiency is (read − replacement.value) per $1M of cap hit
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
  // Club market size (PLAN §16.10): a stable per-franchise multiplier on local revenue, bucketed into tiers.
  clubMarket: {
    sd: 0.12, // sd of the multiplier (stable hash of seed and team)
    range: [0.78, 1.3] as const, // clamp on the multiplier
    tiers: { small: 0.95, large: 1.08 }, // below small: a small market; at or above large: a large one (about 30/40/30 of clubs)
  },

  facilities: {
    maxLevel: 5,
    neutral: 2, // the level a typical club sits at
    baseSd: 1.1, // sd of a club's hidden level around neutral (stable hash of seed, team and facility)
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
    salaryFloor: 0.85, // share of the cap that must reach players each league year; any shortfall is paid to them at season's end
    eventMemory: 5, // recent random owner events that can't come up again yet
    fanRevert: 0.03, // share of the gap to 50 the fan meter closes each regular-season week (fan bases are sticky)
    valueMultiple: 7, // franchise value = revenue × this × fan premium + stadium − debt
    valueFans: [0.85, 1.15] as const, // fan premium at fans 0 and 100
    seatValue: 1.5, // $K of franchise value per seat
    suiteValue: 900, // $K per suite
    conditionValue: 900, // $K per stadium condition point

    stadium: {
      condition: [55, 90] as const, // 0–100 at takeover
      suiteLease: 290, // $K per suite per season at market 1
      suiteFill: 0.5, // suite occupancy share that tracks demand (the rest is multi-year leases)
      decay: 3, // condition points lost per season
      maintenance: 9_000, // $K per season at the sport's quote size (rules.venue.quoteSeats)
      conditionK: 0.004, // demand per condition point above 70
      amenityK: 0.035, // demand per amenities level (0–3)
      maxAmenities: 3,
    },

    gate: {
      elasticity: 1.4, // ticket demand scales by (price / ref)^-elasticity
      fansK: 0.008, // demand per fan-meter point above 50
      winK: 0.5, // demand per point of win% above .500 (shrunk toward .500 early in the season)
      rivalK: 0.05, // extra demand for a division opponent
      priceFansK: 0.6, // fan-meter change per home game per 10% the ticket is below (+) or above (−) the ref price
      priceFansCap: 2, // cap on that change per game
      soldOutFans: 0.3, // fan-meter points for a sellout
      emptyFans: -0.6, // fan-meter points when under 85% full
      levy: 0.12, // share of ticket revenue paid into league revenue sharing
      concElasticity: 0.7, // concession volume scales by priceLevel^-this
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
    needK: 0.9, // team choice for a created rookie: weight exp(this × the club's need at his position, ai/outlook positionNeed)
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
} as const;

export type Config = typeof CONFIG;
