// Coach mode: build the user's head coach from a pool of skill points (archetype tier, three skills) and pick the
// systems he installs. Skills are the user's own choices, so they're shown as exact numbers.
import { Minus, Plus } from 'lucide-react';
import { CONFIG } from '../../engine/config/balance';
import { FB } from '../../sports/football/balance';
import { SKILL_LABEL, SKILLS, type Skill } from '../../engine/staff/staff';
import { archCost, buildLeft, skillRoom, userArchetypes, type CoachBuild } from '../../engine/staff/user-coach';
import { letterGrade } from '../../engine/ratings';
import type { League } from '../../engine/types';
import { gradeTone, rosterFitEst } from '../view';
import { Badge, cx, IconButton } from './ui';
import type { CoachTier, Scheme } from '../../engine/staff/model';
import { coachArchetype, DEF_SCHEMES, OFF_SCHEMES, STAFF } from '../../sports/football/staff-defs';
import type { TeamId } from '../../engine/ids';

const U = CONFIG.staff.userCoach;

const SKILL_WHY: Record<Skill, string> = {
  tactics: 'Your share of the play calling on both sides of the ball, next to your coordinators.',
  develop: 'How fast every player on the roster grows, kickers included.',
  lead: 'The mood of the locker room, and how many flags your team draws.',
};

const TIER_LABEL: Record<CoachTier, string> = { legendary: 'Legendary', elite: 'Elite', pro: 'Pro' };
const TIER_TONE = { legendary: 'accent', elite: 'good', pro: 'neutral' } as const;

const EFFECT_LABEL = {
  pass: 'Passing game',
  run: 'Run game',
  protect: 'Protection',
  passD: 'Pass defense',
  runD: 'Run defense',
  rush: 'Pass rush',
  morale: 'Morale',
  discipline: 'Discipline',
} as const;

/** What an archetype does, in words (its public calling card, not numbers). */
function effectTags(archId: string): { text: string; good: boolean }[] {
  const e = FB.staff.effects[archId] ?? {};
  const out: { text: string; good: boolean }[] = [];
  for (const k of Object.keys(EFFECT_LABEL) as (keyof typeof EFFECT_LABEL)[]) {
    const v = e[k];
    if (v) out.push({ text: `${EFFECT_LABEL[k]} ${v > 0 ? '+' : '−'}`, good: v > 0 });
  }
  if (e.dev) {
    const t = coachArchetype(archId)?.teaches;
    const where = !t ? 'roster' : t === 'off' ? 'offense' : t === 'def' ? 'defense' : t.join('/');
    out.push({ text: `Develops ${where}`, good: true });
  }
  return out;
}

export function CoachBuilder({
  l,
  teamId,
  viewerId,
  value,
  onChange,
  schemesOnly = false,
}: {
  l: League;
  teamId: TeamId;
  viewerId?: TeamId; // whose read of the roster to show (default: the user's)
  value: CoachBuild;
  onChange: (b: CoachBuild) => void;
  schemesOnly?: boolean;
}) {
  const left = buildLeft(STAFF, value);
  const setSkill = (k: Skill, v: number) => onChange({ ...value, [k]: Math.max(U.base, Math.min(skillRoom(STAFF, value, k), Math.round(v))) });
  // Switching archetype refunds the old tier's cost first; if the new one costs more than is left, trim the top skill.
  const setArch = (arch: string) => {
    const next = { ...value, arch };
    let over = -buildLeft(STAFF, next);
    for (const k of [...SKILLS].sort((a, b) => next[b] - next[a])) {
      if (over <= 0) break;
      const cut = Math.min(over, next[k] - U.base);
      next[k] -= cut;
      over -= cut;
    }
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-6">
      {!schemesOnly && (
        <>
          <section>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-fg">Skills</h3>
              <span className={cx('text-[13px] tabular', left > 0 ? 'text-good' : left < 0 ? 'text-bad' : 'text-muted')}>
                {left} of {U.points} points left
              </span>
            </div>
            <p className="mb-3 text-xs text-faint">
              Every skill starts at {U.base} and tops out at {U.max}. A typical head coach sits near {Math.round(CONFIG.staff.pivot)} in each. Legendary and elite archetypes cost
              points from the same pool.
            </p>
            <div className="flex flex-col gap-3">
              {SKILLS.map((k) => {
                const g = letterGrade(value[k]);
                return (
                  <div key={k} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3">
                    <div>
                      <div className="text-[13px] text-fg">{SKILL_LABEL[k]}</div>
                    </div>
                    <div>
                      <input
                        type="range"
                        min={U.base}
                        max={U.max}
                        value={value[k]}
                        onChange={(e) => setSkill(k, Number(e.target.value))}
                        className="w-full accent-accent"
                        aria-label={SKILL_LABEL[k]}
                      />
                      <div className="text-xs text-faint">{SKILL_WHY[k]}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <IconButton label={`Lower ${SKILL_LABEL[k]}`} disabled={value[k] <= U.base} onClick={() => setSkill(k, value[k] - 1)}>
                        <Minus size={13} />
                      </IconButton>
                      <span className="w-7 text-right font-semibold tabular text-fg">{value[k]}</span>
                      <span className={cx('w-5 text-xs font-semibold', gradeTone(g))}>{g}</span>
                      <IconButton label={`Raise ${SKILL_LABEL[k]}`} disabled={value[k] >= skillRoom(STAFF, value, k)} onClick={() => setSkill(k, value[k] + 1)}>
                        <Plus size={13} />
                      </IconButton>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-[13px] font-semibold text-fg">Archetype</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {userArchetypes(STAFF).map((a) => {
                const cost = archCost(STAFF, a.id);
                const on = value.arch === a.id;
                return (
                  <button
                    key={a.id}
                    onClick={() => setArch(a.id)}
                    aria-pressed={on}
                    className={cx('flex flex-col gap-1.5 rounded-md border p-3 text-left transition-colors', on ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-fg">{a.name}</span>
                      <span className="flex items-center gap-1.5">
                        <Badge tone={TIER_TONE[a.tier]}>{TIER_LABEL[a.tier]}</Badge>
                        <span className="text-xs tabular text-muted">{cost ? `${cost} pts` : 'free'}</span>
                      </span>
                    </div>
                    <span className="text-xs text-muted">{a.blurb}</span>
                    <span className="flex flex-wrap gap-1">
                      {effectTags(a.id).map((t) => (
                        <span key={t.text} className={cx('text-[11px]', t.good ? 'text-good' : 'text-warn')}>
                          {t.text}
                        </span>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}

      <section>
        <h3 className="mb-1 text-[13px] font-semibold text-fg">Your systems</h3>
        <p className="mb-3 text-xs text-faint">
          You install the schemes; your coordinators run them. Starters who fit play and develop a little better, poor fits worse. Counts are your current starters, as scouted.
          {!schemesOnly && ' You can change systems in any offseason.'}
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <SchemePick
            l={l}
            teamId={teamId}
            viewerId={viewerId}
            title="Offense"
            schemes={OFF_SCHEMES}
            value={value.schemes.off}
            onChange={(off) => onChange({ ...value, schemes: { ...value.schemes, off } })}
          />
          <SchemePick
            l={l}
            teamId={teamId}
            viewerId={viewerId}
            title="Defense"
            schemes={DEF_SCHEMES}
            value={value.schemes.def}
            onChange={(def) => onChange({ ...value, schemes: { ...value.schemes, def } })}
          />
        </div>
      </section>
    </div>
  );
}

function SchemePick({
  l,
  teamId,
  viewerId,
  title,
  schemes,
  value,
  onChange,
}: {
  l: League;
  teamId: TeamId;
  viewerId?: TeamId;
  title: string;
  schemes: readonly Scheme[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-xs text-muted">{title}</div>
      {schemes.map((s) => {
        const rf = rosterFitEst(l, teamId, s, viewerId);
        const on = value === s.id;
        return (
          <button
            key={s.id}
            onClick={() => onChange(s.id)}
            aria-pressed={on}
            className={cx('rounded-md border px-3 py-2 text-left transition-colors', on ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover')}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-fg">{s.name}</span>
              <span className="text-xs tabular">
                <span className="text-good">{rf.fit} fit</span>
                <span className="text-faint"> · </span>
                <span className={rf.poor ? 'text-warn' : 'text-faint'}>{rf.poor} poor</span>
              </span>
            </div>
            <div className="text-xs text-muted">{s.blurb}</div>
          </button>
        );
      })}
    </div>
  );
}
