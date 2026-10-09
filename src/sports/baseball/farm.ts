// Baseball's farm season (sport.farmSeason): no minor-league games, a season of plate appearances against the
// typical player at the prospect's level, through the game engine's own chances (match/pa.ts). The line feeds his
// development (playing time) and his record; the UI shows it, but nothing is managed.
import type { Rng } from '../../engine/core/rng';
import { clamp } from '../../engine/core/rng';
import type { League, Player } from '../../engine/types';
import { BB } from './balance';
import { emptyLine } from './match/game';
import { extraBaseShares, hitChance, homerChance, strikeoutChance, walkChance, type PaBatter, type PaField, type PaPitcher, zb } from './match/pa';
import { isPitcher } from './ratings';
import type { BaseballAttr } from './keys';
import type { StatLine } from './types';

const S = BB.sim;
const M = BB.farmSim;

/** The typical player at a level: every rating the same distance below the majors' center. */
function levelOpponent(level: number): { bat: PaBatter; pitch: PaPitcher; field: PaField } {
  const d = M.levelDrop[level] ?? M.levelDrop[0]!;
  const b = S.center.bat - d;
  const p = S.center.pitch - d;
  const f = S.center.field - d;
  return { bat: { con: b, pow: b, eye: b, avk: b, spd: b }, pitch: { vel: p, stf: p, mov: p, ctl: p }, field: { defense: f, frame: f } };
}

type Pa = 'hbp' | 'bb' | 'so' | 'hr' | 'd3' | 'd2' | 'h' | 'out';
function plateAppearance(rng: Rng, b: PaBatter, p: PaPitcher, f: PaField): Pa {
  if (rng.chance(S.hbp)) return 'hbp';
  if (rng.chance(walkChance(b, p, f, 0))) return 'bb';
  if (rng.chance(strikeoutChance(b, p, f, 0, 0))) return 'so';
  if (rng.chance(homerChance(b, p, 0, 0, 0))) return 'hr';
  if (!rng.chance(hitChance(b, p, f, 0, 0))) return 'out';
  const x = extraBaseShares(b);
  const u = rng.next();
  return u < x.triple ? 'd3' : u < x.triple + x.double ? 'd2' : 'h';
}

const runsFrom = (s: { h: number; d2: number; d3: number; hr: number; walks: number }) => {
  const W = M.weights;
  return ((s.h - s.d2 - s.d3 - s.hr) * W.single + s.d2 * W.double + s.d3 * W.triple + s.hr * W.homer + s.walks * W.walk) * M.runScale;
};

export function farmSeason(_l: League, p: Player, level: number, share: number, rng: Rng): StatLine {
  const s = emptyLine();
  const r = p.ratings as Record<BaseballAttr, number>;
  const opp = levelOpponent(level);
  if (isPitcher(p.pos)) {
    const sp = p.pos === 'SP';
    const target = Math.round(share * (sp ? M.spOuts : M.rpOuts));
    const me: PaPitcher = { vel: r.vel, stf: r.stf, mov: r.mov, ctl: r.ctl };
    while (s.outs < target) {
      s.bf++;
      const x = plateAppearance(rng, opp.bat, me, opp.field);
      if (x === 'hbp' || x === 'bb') s.bba++;
      else if (x === 'so') {
        s.ka++;
        s.outs++;
      } else if (x === 'out') s.outs++;
      else {
        s.ha++;
        if (x === 'hr') s.hra++;
      }
    }
    s.gp = Math.round(share * (sp ? M.spGames : M.rpGames));
    s.gs = sp ? s.gp : 0;
    // Hits off him split into doubles and triples at the league's shares.
    const inPlay = s.ha - s.hra;
    s.ra = Math.round(runsFrom({ h: s.ha, d2: inPlay * S.double, d3: inPlay * S.triple, hr: s.hra, walks: s.bba }));
    s.er = Math.round(s.ra * M.earned);
    if (sp && s.outs) {
      // Win share from his runs allowed against the level's typical runs (a Pythagorean estimate).
      const ra9 = (27 * s.ra) / s.outs;
      const wp = M.levelRuns ** M.pythag / (M.levelRuns ** M.pythag + ra9 ** M.pythag);
      const dec = Math.round(s.gs * M.decisions);
      s.w = Math.round(dec * wp);
      s.l = dec - s.w;
    }
    s.pit = Math.round(s.bf * S.pitchesPerPa);
    return s;
  }
  const me: PaBatter = { con: r.con, pow: r.pow, eye: r.eye, avk: r.avk, spd: r.spd };
  const n = Math.round(share * M.pa);
  for (let i = 0; i < n; i++) {
    s.pa++;
    const x = plateAppearance(rng, me, opp.pitch, opp.field);
    if (x === 'hbp') s.hbp++;
    else if (x === 'bb') s.bb++;
    else {
      s.ab++;
      if (x === 'so') s.so++;
      else if (x !== 'out') {
        s.h++;
        if (x === 'hr') s.hr++;
        else if (x === 'd2') s.d2++;
        else if (x === 'd3') s.d3++;
      }
    }
  }
  s.gp = Math.round(share * M.games);
  const produced = runsFrom({ h: s.h, d2: s.d2, d3: s.d3, hr: s.hr, walks: s.bb + s.hbp });
  s.r = Math.round(produced * M.runShare);
  s.rbi = Math.round(produced * M.rbiShare + s.hr * M.rbiPerHomer);
  // Steals: his chances on first, at his speed's attempt and success rates against a level-average catcher.
  const onFirst = s.h - s.d2 - s.d3 - s.hr + s.bb + s.hbp;
  const tries = onFirst * clamp(S.steal.attempt + S.steal.attemptSpd * zb(r.spd), 0, S.stealMaxTry);
  const safe = clamp(S.steal.success + S.steal.spd * zb(r.spd), S.stealSafe[0], S.stealSafe[1]);
  s.sb = Math.round(tries * safe);
  s.cs = Math.round(tries) - s.sb;
  return s;
}
