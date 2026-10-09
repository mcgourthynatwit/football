import { ArrowRightLeft } from 'lucide-react';
import { applyPositionChange, positionFits, suggestedMove, type PositionFit } from '../position-change';
import type { League, Player } from '../../../engine/types';
import { useStore } from '../../../store/store';
import { viewer } from '../../../ui/view';
import { POS_NAMES } from '../display';
import { fbPlayer, fbPos } from '../types';
import { Grade } from '../../../ui/components/bits';
import { Badge, Button, cx, Empty, Hover } from '../../../ui/components/ui';
import { football } from '..';

function fitNotes(p: Player, f: PositionFit): string[] {
  const out: string[] = [];
  const w = f.conv.weightChange;
  if (w >= 3) out.push(`Adds ~${w} lbs: stronger, a step slower`);
  else if (w <= -3) out.push(`Sheds ~${-w} lbs: quicker, less power`);
  if (f.conv.undersized > 0.05) out.push('Still undersized there; contact skills suffer');
  out.push(f.conv.learnCost ? `Learning curve: ${f.conv.learnCost} awareness` : fbPlayer(p).learned.includes(fbPos(f.to)) ? `Has played ${f.to} before` : 'No learning curve');
  return out;
}

/** Every realistic move for a player with our staff's projection; the Move button only for our players. */
export function PositionOptions({ l, p, onMoved }: { l: League; p: Player; onMoved?: () => void }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const fits = positionFits(l, viewer(l), p);
  const mine = p.teamId === l.userTeamId;
  if (fits.length === 0) return <Empty>No realistic position change for a {p.pos}.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="tbl min-w-[760px] table-fixed">
        <thead>
          <tr>
            <th className="w-32">Move to</th>
            <th className="w-40">Projected</th>
            <th className="num w-16">Change</th>
            <th className="w-32">Plays as</th>
            <th className="w-16">Depth</th>
            <th>Notes</th>
            {mine && <th className="w-20" />}
          </tr>
        </thead>
        <tbody>
          {fits.map((f) => (
            <tr key={f.to}>
              <td className="font-medium text-fg">{POS_NAMES[fbPos(f.to)]}</td>
              <td>
                <Grade e={f.est} />
              </td>
              <td className={cx('num tabular', f.gain >= 0.5 ? 'text-good' : f.gain <= -0.5 ? 'text-bad' : 'text-muted')}>
                {f.gain >= 0 ? '+' : ''}
                {f.gain.toFixed(1)}
              </td>
              <td className="text-muted">{f.arch.name}</td>
              <td className={cx('tabular', f.depthSlot <= football.starters[f.to] ? 'text-fg' : 'text-muted')}>
                {f.to}
                {f.depthSlot}
              </td>
              <td className="text-xs !whitespace-normal text-muted">{fitNotes(p, f).join(' · ')}</td>
              {mine && (
                <td className="!py-1 text-right">
                  <Button
                    size="sm"
                    onClick={() => {
                      const err = act((lg) => applyPositionChange(lg, lg.players[p.id]!, f.to));
                      if (err) return notify(err);
                      notify(`${p.last} moves to ${f.to}.`);
                      onMoved?.();
                    }}
                  >
                    Move
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-2 text-xs text-faint">Projections are your staff's read of how his skills carry over. Moving back to a spot he's played costs nothing to relearn.</p>
    </div>
  );
}

/** "Fits S +3": shown where a move projects clearly better (our staff's read). */
export function FitHint({ l, p, className }: { l: League; p: Player; className?: string }) {
  const f = suggestedMove(l, viewer(l), p);
  if (!f) return null;
  return (
    <span className={className}>
      <Hover
        width={260}
        content={
          <span className="text-[13px]">
            Projects better at {POS_NAMES[fbPos(f.to)].toLowerCase()} ({f.arch.name}), +{f.gain.toFixed(1)} by your staff's read.
          </span>
        }
      >
        <Badge tone="accent">
          <ArrowRightLeft size={11} />
          {f.to} +{f.gain.toFixed(0)}
        </Badge>
      </Hover>
    </span>
  );
}
