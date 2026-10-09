import { useState } from 'react';
import { resolveEvent } from '../../engine/events/events';
import type { GameEvent, League } from '../../engine/types';
import { useLeague, useStore } from '../../store/store';
import { Icon } from '../icons';
import { hit, money, ovrEst, pname, potEst } from '../view';
import { Grade, PlayerLink } from './bits';
import { Button, Modal } from './ui';

export function EventModal() {
  const l = useLeague();
  const act = useStore((s) => s.act);
  const [outcome, setOutcome] = useState<{ title: string; text: string; icon: string } | null>(null);
  const ev = l.events[0];
  if (outcome)
    return (
      <Modal>
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted">
            <Icon name={outcome.icon} size={18} />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-fg">{outcome.title}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{outcome.text}</p>
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={() => setOutcome(null)} autoFocus>
            Continue
          </Button>
        </div>
      </Modal>
    );
  if (!ev) return null;
  const trade = ev.defId === 'trade_offer';
  return (
    <Modal width={trade ? 'max-w-xl' : undefined}>
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon name={ev.icon} size={18} />
        </div>
        <div>
          <div className="text-xs text-faint">Decision required{l.events.length > 1 ? ` · ${l.events.length - 1} more waiting` : ''}</div>
          <h3 className="text-[15px] font-semibold text-fg">{ev.title}</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{ev.body}</p>
        </div>
      </div>
      {trade && <TradeOfferDetail l={l} ev={ev} />}
      <div className="mt-5 flex flex-col gap-1.5">
        {ev.choices.map((c) => (
          <button
            key={c.id}
            className="flex min-h-10 items-center justify-between gap-3 rounded-md border border-line-strong px-3 py-2 text-left text-[13px] text-fg transition-colors hover:border-accent hover:bg-accent-soft"
            onClick={() => {
              // Events aren't roster moves; they can be settled mid-game.
              const text = act((lg) => resolveEvent(lg, ev.uid, c.id), { inGame: true }) ?? '';
              setOutcome({ title: ev.title, text, icon: ev.icon });
            }}
          >
            <span>{c.label}</span>
            {c.hint && <span className="text-xs text-faint">{c.hint}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Side-by-side of an AI trade call: what you'd send and receive, graded through your own scouting. */
function TradeOfferDetail({ l, ev }: { l: League; ev: GameEvent }) {
  const want = l.players[Number(ev.ctx.want)];
  const give = ev.ctx.giveKind === 'pick' ? { kind: 'pick' as const, id: Number(ev.ctx.give) } : { kind: 'player' as const, id: Number(ev.ctx.give) };
  return (
    <table className="tbl mt-4 table-fixed">
      <colgroup>
        <col className="w-20" />
        <col />
        <col className="w-28" />
        <col className="w-28" />
      </colgroup>
      <thead>
        <tr>
          <th />
          <th>Asset</th>
          <th>Grade</th>
          <th>Potential</th>
        </tr>
      </thead>
      <tbody>
        <OfferRow l={l} label="You send" a={want ? { kind: 'player', id: want.id } : null} />
        <OfferRow l={l} label="You get" a={give} />
      </tbody>
    </table>
  );
}

function OfferRow({ l, label, a }: { l: League; label: string; a: { kind: 'player' | 'pick'; id: number } | null }) {
  const p = a?.kind === 'player' ? l.players[a.id] : undefined;
  const pk = a?.kind === 'pick' ? l.picks.find((x) => x.id === a.id) : undefined;
  return (
    <tr>
      <td className="text-xs text-faint">{label}</td>
      {p ? (
        <>
          <td className="truncate">
            <span className="mr-1.5 text-xs text-muted">{p.pos}</span>
            <PlayerLink id={p.id}>{pname(p)}</PlayerLink>
            <div className="text-xs text-faint tabular">
              Age {p.age} · {money(hit(p))} · {p.contract?.yearsLeft ?? 0}y
            </div>
          </td>
          <td>
            <Grade e={ovrEst(l, p)} />
          </td>
          <td>
            <Grade e={potEst(l, p)} />
          </td>
        </>
      ) : pk ? (
        <>
          <td className="truncate">
            <span className="mr-1.5 text-xs text-faint">Pick</span>
            <span className="text-fg">
              {pk.season} round {pk.round}
            </span>
            {pk.overall ? <span className="ml-1.5 text-faint tabular">#{pk.overall}</span> : null}
            <div className="text-xs text-faint">Originally {l.teams[pk.originalTeam]!.abbrev}</div>
          </td>
          <td className="text-faint">—</td>
          <td className="text-faint">—</td>
        </>
      ) : (
        <td colSpan={3} className="text-faint">
          No longer available
        </td>
      )}
    </tr>
  );
}
