// Side-by-side player comparison. Everything shown is the user's perception (ranges, grades),
// plus public facts (measurables once measured, contracts, stats).
import { Check, Columns3, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { capHit } from '../../engine/contracts';
import { askingAav, askingYears } from '../../engine/offseason/market';
import { infoLevel, perceivedAttr, traitSignals, type Estimate } from '../../engine/perception';
import { keyAttrs } from '../../engine/ratings';
import { type Attr, type Player } from '../../engine/types';
import { MAX_COMPARE, useLeague, useStore } from '../../store/store';
import { gradeInfo, gradeTone, money, ovrEst, pname, potEst, teamName } from '../view';
import { TeamSwatch } from './bits';
import { Button, cx, IconButton, Modal } from './ui';
import { ATTRS } from '../../sports/football/keys';
import { ATTR_LABELS } from '../../sports/football/keys';
import { football } from '../../sports/football';

/** Row-level toggle used as a leading table cell. Stops the row click from opening the card. */
export function CompareCheck({ id }: { id: number }) {
  const on = useStore((s) => s.compare.includes(id));
  const toggle = useStore((s) => s.toggleCompare);
  return (
    <td className="w-9 !pr-0" onClick={(e) => e.stopPropagation()}>
      <button
        role="checkbox"
        aria-checked={on}
        aria-label={on ? 'Remove from compare' : 'Add to compare'}
        title={on ? 'Remove from compare' : 'Add to compare'}
        onClick={() => toggle(id)}
        className={cx('flex h-4 w-4 items-center justify-center rounded border transition-colors', on ? 'border-accent bg-accent text-on-accent' : 'border-line-strong hover:border-muted')}
      >
        {on && <Check size={11} strokeWidth={3} />}
      </button>
    </td>
  );
}

export function CompareHeader() {
  return (
    <th className="w-9 !pr-0" title="Compare">
      <Columns3 size={13} className="text-faint" />
    </th>
  );
}

export function CompareButton({ id, size = 'sm' }: { id: number; size?: 'sm' | 'md' }) {
  const on = useStore((s) => s.compare.includes(id));
  const toggle = useStore((s) => s.toggleCompare);
  return (
    <Button size={size} variant={on ? 'primary' : 'secondary'} icon={<Columns3 size={13} />} onClick={() => toggle(id)}>
      {on ? 'In compare' : 'Compare'}
    </Button>
  );
}

export function CompareTray() {
  const l = useLeague();
  const ids = useStore((s) => s.compare);
  const toggle = useStore((s) => s.toggleCompare);
  const clear = useStore((s) => s.clearCompare);
  const setOpen = useStore((s) => s.setCompareOpen);
  const players = ids.map((id) => l.players[id]).filter((p): p is Player => !!p);
  if (!players.length) return null;
  return (
    <div className="fixed bottom-5 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-line-strong bg-elevated px-3 py-2 shadow-2xl shadow-black/30">
      <Columns3 size={15} className="shrink-0 text-muted" />
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {players.map((p) => (
          <span key={p.id} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface pl-2 pr-1 text-[13px]">
            <span className="text-xs text-faint">{p.pos}</span>
            <span className="text-fg">{p.last}</span>
            <button className="rounded p-0.5 text-faint hover:bg-hover hover:text-fg" aria-label={`Remove ${pname(p)}`} onClick={() => toggle(p.id)}>
              <X size={12} />
            </button>
          </span>
        ))}
        {players.length < MAX_COMPARE && <span className="self-center px-1 text-xs text-faint">{MAX_COMPARE - players.length} more</span>}
      </div>
      <Button size="sm" variant="ghost" onClick={clear}>
        Clear
      </Button>
      <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
        Compare {players.length}
      </Button>
    </div>
  );
}

const ht = (i: number) => `${Math.floor(i / 12)}'${i % 12}"`;

/** One-line summary of the most recent season with games played. */
function lastSeasonLine(p: Player): string {
  const seasons = Object.keys(p.stats)
    .map(Number)
    .filter((y) => (p.stats[y]?.gp ?? 0) > 0)
    .sort((a, b) => b - a);
  const y = seasons[0];
  if (y === undefined) return '—';
  const s = p.stats[y]!;
  const n = (v: number) => v.toLocaleString();
  let body: string;
  switch (p.pos) {
    case 'QB':
      body = `${n(s.py)} yds · ${s.ptd} TD · ${s.pint} INT`;
      break;
    case 'RB':
      body = `${n(s.ry)} rush yds · ${s.rtd + s.rectd} TD`;
      break;
    case 'WR':
    case 'TE':
      body = `${s.rec} rec · ${n(s.recy)} yds · ${s.rectd} TD`;
      break;
    case 'K':
      body = `${s.fgm}/${s.fga} FG`;
      break;
    case 'P':
      body = `${s.pun} punts · ${s.pun ? (s.puny / s.pun).toFixed(1) : 0} avg`;
      break;
    case 'OT':
    case 'IOL':
      body = `${s.gp} games`;
      break;
    default:
      body = `${s.tkl} tkl · ${s.sacks} sk · ${s.dint} INT`;
  }
  return `${y}: ${body}`;
}

function GradeCell({ e, best }: { e: Estimate | null; best: boolean }) {
  if (!e) return <td className="text-faint">—</td>;
  const g = gradeInfo(e);
  return (
    <td className={cx(best && 'bg-good-soft')}>
      <span className={cx('font-semibold', gradeTone(g.letter))}>{g.letter}</span>
      <span className="ml-1.5 text-xs text-faint tabular">
        {g.lo}–{g.hi}
      </span>
    </td>
  );
}

/** Index of the best value, or -1 when there's nothing to compare or no real difference. */
function bestIdx(vals: (number | null)[], higherIsBetter = true, minGap = 1): number {
  const present = vals.map((v, i) => [v, i] as const).filter(([v]) => v !== null) as [number, number][];
  if (present.length < 2) return -1;
  present.sort((a, b) => (higherIsBetter ? b[0] - a[0] : a[0] - b[0]));
  return Math.abs(present[0]![0] - present[1]![0]) >= minGap ? present[0]![1] : -1;
}

function Section({ title, cols }: { title: string; cols: number }) {
  return (
    <tr>
      <td colSpan={cols + 1} className="bg-elevated !py-1 text-xs font-medium text-faint">
        {title}
      </td>
    </tr>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <tr>
      <td className="text-muted">{label}</td>
      {children}
    </tr>
  );
}

export function CompareModal() {
  const l = useLeague();
  const open = useStore((s) => s.compareOpen);
  const ids = useStore((s) => s.compare);
  const setOpen = useStore((s) => s.setCompareOpen);
  const toggle = useStore((s) => s.toggleCompare);
  const openPlayer = useStore((s) => s.openPlayer);
  if (!open) return null;
  const ps = ids.map((id) => l.players[id]).filter((p): p is Player => !!p);
  if (!ps.length) return null;
  const n = ps.length;
  const me = l.userTeamId;

  // Attributes: those relevant to any compared position, in canonical order.
  const attrSet = new Set<Attr>(ps.flatMap((p) => keyAttrs(football, p.pos)));
  const attrs = ATTRS.filter((a) => attrSet.has(a));
  const ovr = ps.map((p) => ovrEst(l, p));
  const pot = ps.map((p) => (p.age <= 27 ? potEst(l, p) : null));

  return (
    <Modal onClose={() => setOpen(false)} width="max-w-5xl" title={`Compare ${n} player${n > 1 ? 's' : ''}`}>
      <div className="-mx-5 -mb-5 overflow-x-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-40" />
            {ps.map((p) => (
              <col key={p.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th />
              {ps.map((p) => {
                const t = p.teamId !== null ? l.teams[p.teamId] : null;
                return (
                  <th key={p.id} className="!whitespace-normal !py-3 align-top">
                    <div className="flex items-start justify-between gap-2">
                      <button className="min-w-0 text-left" onClick={() => openPlayer(p.id)}>
                        <div className="truncate text-[14px] font-semibold text-fg hover:underline">{pname(p)}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs font-normal text-muted">
                          {p.pos} · {p.age}
                          {t && (
                            <>
                              <span>·</span>
                              <TeamSwatch t={t} />
                              {t.id === me ? 'Your team' : t.abbrev}
                            </>
                          )}
                          {!t && <span>· {p.status === 'prospect' ? 'Prospect' : p.status === 'fa' ? 'Free agent' : 'Retired'}</span>}
                        </div>
                      </button>
                      <IconButton label="Remove" onClick={() => toggle(p.id)}>
                        <X size={14} />
                      </IconButton>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <Section title="Our evaluation" cols={n} />
            <Row label="Overall">
              {ovr.map((e, i) => (
                <GradeCell key={i} e={e} best={bestIdx(ovr.map((x) => x.mean)) === i} />
              ))}
            </Row>
            <Row label="Potential">
              {pot.map((e, i) => (
                <GradeCell key={i} e={e} best={bestIdx(pot.map((x) => x?.mean ?? null)) === i} />
              ))}
            </Row>
            <Row label="Our knowledge">
              {ps.map((p) => (
                <td key={p.id} className="tabular text-muted">
                  {Math.round(infoLevel(l, me, p))} / 100
                </td>
              ))}
            </Row>
            <Row label="Availability">
              {ps.map((p) => (
                <td key={p.id} className={cx(p.injury && p.injury.weeks > 0 ? 'text-bad' : p.suspension > 0 ? 'text-warn' : 'text-muted')}>
                  {p.injury && p.injury.weeks > 0 ? `Injured · ${p.injury.weeks >= 17 ? 'season' : `${p.injury.weeks} wk`}` : p.suspension > 0 ? `Suspended ${p.suspension}` : 'Available'}
                </td>
              ))}
            </Row>

            <Section title="Contract" cols={n} />
            <Row label="Cap hit / asking">
              {(() => {
                const vals = ps.map((p) => (p.status === 'fa' ? askingAav(l, p) : p.contract ? capHit(p.contract) : null));
                const b = bestIdx(vals, false, 250);
                return ps.map((p, i) => (
                  <td key={p.id} className={cx('tabular', b === i && 'bg-good-soft')}>
                    {vals[i] === null ? <span className="text-faint">—</span> : `${money(vals[i]!)}${p.status === 'fa' ? ' asking' : ''}`}
                  </td>
                ));
              })()}
            </Row>
            <Row label="Years">
              {ps.map((p) => (
                <td key={p.id} className="tabular">
                  {p.status === 'fa' ? `${askingYears(p)} (asking)` : (p.contract?.yearsLeft ?? '—')}
                  {p.contract?.rookie && <span className="ml-1.5 text-xs text-faint">rookie deal</span>}
                </td>
              ))}
            </Row>

            <Section title="Measurables" cols={n} />
            {(
              [
                ['Height', (p: Player) => p.height, (p: Player) => ht(p.height) + (p.measured ? '' : ' (listed)'), true, false],
                ['Weight', (p: Player) => p.weight, (p: Player) => `${p.weight}${p.measured ? '' : ' (listed)'}`, true, false],
                ['40-yard', (p: Player) => (p.measured ? p.forty : null), (p: Player) => (p.measured ? p.forty.toFixed(2) : '—'), false, true],
                ['Bench reps', (p: Player) => (p.measured ? p.bench : null), (p: Player) => (p.measured ? String(p.bench) : '—'), true, true],
                ['Vertical', (p: Player) => (p.measured ? p.vertical : null), (p: Player) => (p.measured ? `${p.vertical}"` : '—'), true, true],
              ] as const
            ).map(([label, val, fmt, higher, highlight]) => {
              const b = highlight ? bestIdx(ps.map(val), higher, label === '40-yard' ? 0.02 : 1) : -1;
              return (
                <Row key={label} label={label}>
                  {ps.map((p, i) => (
                    <td key={p.id} className={cx('tabular', b === i && 'bg-good-soft', val(p) === null && 'text-faint')}>
                      {fmt(p)}
                    </td>
                  ))}
                </Row>
              );
            })}

            <Section title="Scouting report (80% ranges)" cols={n} />
            {attrs.map((a) => {
              const est = ps.map((p) => (keyAttrs(football, p.pos).includes(a) ? perceivedAttr(l, me, p, a) : null));
              const b = bestIdx(est.map((e) => e?.mean ?? null), true, 2);
              return (
                <Row key={a} label={ATTR_LABELS[a]}>
                  {est.map((e, i) => (
                    <GradeCell key={i} e={e} best={b === i} />
                  ))}
                </Row>
              );
            })}

            <Section title="Makeup & production" cols={n} />
            <Row label="Makeup">
              {ps.map((p) => {
                const sig = traitSignals(l, me, p);
                return (
                  <td key={p.id} className="!whitespace-normal align-top text-xs">
                    {sig.length === 0 ? (
                      <span className="text-faint">No clear read</span>
                    ) : (
                      <ul className="flex flex-col gap-0.5">
                        {sig.map((s) => (
                          <li key={s.trait} className={s.good ? 'text-good' : 'text-bad'}>
                            {s.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                );
              })}
            </Row>
            <Row label="Last season">
              {ps.map((p) => (
                <td key={p.id} className="!whitespace-normal text-xs text-muted">
                  {lastSeasonLine(p)}
                </td>
              ))}
            </Row>
            <Row label="Awards">
              {ps.map((p) => (
                <td key={p.id} className="!whitespace-normal text-xs text-muted">
                  {p.awards.length ? p.awards.join(', ') : '—'}
                </td>
              ))}
            </Row>
          </tbody>
        </table>
        <p className="px-5 py-3 text-xs text-faint">Highlighted cells are the best of the group by your staff's estimate. Wide ranges mean your read is uncertain. {teamName(l.teams[me]!)} scouts' view.</p>
      </div>
    </Modal>
  );
}

