// Coaching staff display pieces: reputation grades, archetype and scheme badges, scheme-fit badges.
// Coach skills are hidden: everything here is reputation (letter grades with confidence) and public labels.
import { coachGrade, coachRating, repConfidence, repSkill, SKILL_LABEL, SKILLS } from '../../engine/staff/staff';
import { letterGrade } from '../../engine/ratings';
import type { League, Player, Staffer, StaffRole } from '../../engine/types';
import { fitEst, gradeTone, teamName } from '../view';
import { Dots } from './bits';
import { Badge, cx, Hover } from './ui';
import { coachArchetype, type Fit, FIT_LABEL, type Scheme, schemeById } from '../../engine/staff/model';
import { sportOf } from '../../engine/sport';
import type { TeamId } from '../../engine/ids';

/** A coach's public overall (reputation) with its letter grade and how well known he is. */
export function CoachGrade({ l, s, as }: { l: League; s: Staffer; as?: StaffRole }) {
  const g = coachGrade(l, s, as);
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap tabular"
      title="Overall by reputation. The dots show how established he is; a short track record can mislead."
    >
      <span className="w-5 text-right font-semibold text-fg">{coachRating(l, s, as)}</span>
      <span className={cx('w-5 text-xs font-semibold', gradeTone(g))}>{g}</span>
      <Dots n={repConfidence(s)} />
    </span>
  );
}

export function SkillGrade({ l, s, k }: { l: League; s: Staffer; k: (typeof SKILLS)[number] }) {
  const g = letterGrade(repSkill(l, s, k));
  return <span className={cx('font-semibold tabular', gradeTone(g))}>{g}</span>;
}

const TIER_TONE = { legendary: 'accent', elite: 'good', pro: 'neutral' } as const;
const TIER_LABEL = { legendary: 'Legendary', elite: 'Elite', pro: '' } as const;

/** Archetype name, toned by rarity, with its blurb on hover. Position coaches have none. */
export function ArchBadge({ l, s }: { l: League; s: Staffer }) {
  const a = coachArchetype(sportOf(l).staff, s.arch);
  if (!a) return <span className="text-faint">—</span>;
  return (
    <Hover
      width={280}
      content={
        <div>
          <div className="font-semibold">
            {a.name}
            {TIER_LABEL[a.tier] && <span className="ml-1.5 font-normal text-muted">· {TIER_LABEL[a.tier]}</span>}
          </div>
          <p className="mt-1 text-muted">{a.blurb}</p>
        </div>
      }
    >
      <Badge tone={TIER_TONE[a.tier]}>{a.name}</Badge>
    </Hover>
  );
}

export function SchemeLabel({ scheme }: { scheme: Scheme | null }) {
  if (!scheme) return <span className="text-faint">—</span>;
  return (
    <Hover width={280} content={<p className="text-muted">{scheme.blurb}</p>}>
      <span className="text-fg">{scheme.name}</span>
    </Hover>
  );
}

const FIT_TONE: Record<Fit, 'good' | 'neutral' | 'warn'> = { 1: 'good', 0: 'neutral', [-1]: 'warn' };

/** Our staff's read of how a player fits a team's scheme. Neutral fits render nothing unless `always`. */
export function FitBadge({ l, p, teamId, always = false }: { l: League; p: Player; teamId?: TeamId | null; always?: boolean }) {
  const { fit, scheme } = fitEst(l, p, teamId === undefined ? p.teamId : teamId);
  if (!scheme || (fit === 0 && !always)) return null;
  const why =
    fit > 0
      ? `His style suits the ${scheme.name}. Scheme fits play a little better and develop a little faster.`
      : fit < 0
        ? `His style clashes with the ${scheme.name}. Poor fits play a little worse, develop slower and can grow unhappy.`
        : `Nothing about his style helps or hurts in the ${scheme.name}.`;
  return (
    <Hover width={280} content={<p className="text-muted">{why}</p>}>
      <Badge tone={FIT_TONE[fit]}>{FIT_LABEL[fit]}</Badge>
    </Hover>
  );
}

/** A coach's card body: archetype, scheme, reputation by skill and his record. */
export function CoachDetail({ l, s }: { l: League; s: Staffer }) {
  const st = sportOf(l).staff;
  const a = coachArchetype(st, s.arch);
  const scheme = schemeById(st, s.scheme);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <span className="font-semibold">
          {s.first} {s.last}
        </span>
        <span className="text-muted">
          {' '}
          · {st.label[s.role]} · age {s.age}
        </span>
      </div>
      {a && <p className="text-muted">{a.blurb}</p>}
      {scheme && (
        <p className="text-muted">
          <span className="text-fg">{scheme.name}:</span> {scheme.blurb}
        </p>
      )}
      {s.schemes && (
        <p className="text-muted">
          Installs{' '}
          {st.sides.map((sd, i) => (
            <span key={sd}>
              {i > 0 && ' and '}
              the <span className="text-fg">{schemeById(st, s.schemes![sd])?.name}</span> {st.sideNoun[sd]}
            </span>
          ))}
          .
        </p>
      )}
      <div className="flex gap-4">
        {SKILLS.map((k) => (
          <span key={k} className="text-muted">
            {SKILL_LABEL[k]} <SkillGrade l={l} s={s} k={k} />
          </span>
        ))}
      </div>
      {st.notes?.(s).map((n) => (
        <p key={n} className="text-muted">
          {n}
        </p>
      ))}
      <p className="text-faint">
        {s.exp} season{s.exp === 1 ? '' : 's'} coaching in the league
        {s.record.length > 0 &&
          ` · last: ${s.record[0]!.season} ${l.teams[s.record[0]!.teamId]?.abbrev ?? ''} ${s.record[0]!.w}-${s.record[0]!.l}${s.record[0]!.t ? `-${s.record[0]!.t}` : ''}`}
      </p>
    </div>
  );
}

export function CoachName({ l, s }: { l: League; s: Staffer }) {
  return (
    <Hover width={320} content={<CoachDetail l={l} s={s} />}>
      <span className="font-medium text-fg">
        {s.first} {s.last}
      </span>
    </Hover>
  );
}

export function staffTeamLabel(l: League, s: Staffer): string {
  return s.teamId === null ? 'Free agent' : teamName(l.teams[s.teamId]!);
}
