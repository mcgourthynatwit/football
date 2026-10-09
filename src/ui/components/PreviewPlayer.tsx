// Read-only player card for the franchise picker, where the league isn't loaded into the store yet.
// Every grade is one viewpoint's read (the media's, or a team's own staff), never the truth.
import { MEDIA, perceivedAttr, traitSignals } from '../../engine/perception';
import { perceivedArchetype, projectionTier, scoutingNotes } from '../../engine/prospect-report';
import { keyAttrs } from '../../engine/ratings';
import { type League, type Player } from '../../engine/types';
import { ovrEstAs, pname, POS_NAMES, potEstAs, teamName } from '../view';
import { Grade, RangeBar, TeamSwatch, TierBadge } from './bits';
import { Measurables } from './Combine';
import { cx, Modal } from './ui';
import { ATTR_LABELS } from '../../sports/football/keys';
import { football } from '../../sports/football';
import type { TeamId } from '../../engine/ids';

export function PreviewPlayerModal({ l, p, as, onClose }: { l: League; p: Player; as: TeamId; onClose: () => void }) {
  const team = p.teamId !== null ? l.teams[p.teamId] : null;
  const d = p.draft;
  const arch = perceivedArchetype(l, as, p);
  const notes = scoutingNotes(l, as, p);
  const signals = traitSignals(l, as, p);
  const who = as === MEDIA ? 'the media' : `the ${l.teams[as]!.name} staff`;
  return (
    <Modal width="max-w-3xl" onClose={onClose} title={POS_NAMES[p.pos]}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight text-fg">{pname(p)}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
              <span className="font-medium text-fg">{p.pos}</span>
              <span>·</span>
              <span>{arch.name}</span>
              <span>·</span>
              <span>Age {p.age}</span>
              {team && (
                <>
                  <span>·</span>
                  <TeamSwatch t={team} />
                  <span>{teamName(team)}</span>
                </>
              )}
            </div>
            <div className="mt-1 text-xs text-faint">
              {p.college}
              {p.smallSchool ? ' (small school)' : ''}
              {d ? ` · ${d.season} draft, round ${d.round}, pick ${d.pick} (${l.teams[d.teamId]?.abbrev})` : p.status === 'prospect' ? ' · Draft prospect' : ' · Undrafted'}
            </div>
          </div>
          <div className="grid min-w-56 grid-cols-[auto_1fr] items-center gap-x-5 gap-y-1.5 rounded-lg border border-line bg-elevated px-4 py-3 text-[13px]">
            <span className="text-muted">Overall</span>
            <Grade e={ovrEstAs(l, as, p)} />
            {p.age <= 27 && (
              <>
                <span className="text-muted">Potential</span>
                <Grade e={potEstAs(l, as, p)} />
              </>
            )}
            {(p.status === 'prospect' || d?.season === l.season) && (
              <>
                <span className="text-muted">Projection</span>
                <TierBadge t={projectionTier(l, as, p)} />
              </>
            )}
          </div>
        </div>

        <div className="grid gap-4 rounded-lg border border-line p-4 md:grid-cols-[1fr_1.2fr]">
          <div>
            <div className="text-[13px] font-semibold text-fg">{arch.name}</div>
            <p className="mt-0.5 text-[13px] text-muted">{arch.blurb}</p>
          </div>
          <div>
            <h4 className="mb-2 text-xs font-medium text-faint">Scouting notes</h4>
            {notes.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing stands out either way.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {notes.map((n) => (
                  <li key={n.text} className="flex items-start gap-2">
                    <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', n.tone === 'good' ? 'bg-good' : n.tone === 'bad' ? 'bg-bad' : 'bg-line-strong')} />
                    <span className="text-fg">{n.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
          <div>
            <div className="flex flex-col gap-2.5">
              {keyAttrs(football, p.pos).map((a) => (
                <RangeBar key={a} label={ATTR_LABELS[a]} e={perceivedAttr(l, as, p, a)} />
              ))}
            </div>
            <p className="mt-3 text-xs text-faint">80% ranges as {who} sees him. Take the job and your own staff's read takes over.</p>
          </div>
          <div className="flex flex-col gap-5">
            <Measurables l={l} p={p} />
            {signals.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-medium text-faint">Makeup</h4>
                <ul className="flex flex-col gap-1 text-[13px]">
                  {signals.map((s) => (
                    <li key={s.trait} className="flex items-start gap-2">
                      <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', s.good ? 'bg-good' : 'bg-bad')} />
                      <span className="text-fg">{s.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
