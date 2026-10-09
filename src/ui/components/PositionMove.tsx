// Position changes, for a sport that has them (sport UI: positionChange); nothing otherwise.
import type { League, Player } from '../../engine/types';
import { sportUi } from '../sport-ui';
import { Modal } from './ui';

/** "Fits elsewhere" badge, where a move projects clearly better. */
export function MoveHint({ l, p, className }: { l: League; p: Player; className?: string }) {
  const pc = sportUi(l).positionChange;
  return pc ? <pc.Hint l={l} p={p} className={className} /> : null;
}

/** Every realistic move for a player, with our staff's projection. */
export function MoveOptions({ l, p, onMoved }: { l: League; p: Player; onMoved?: () => void }) {
  const pc = sportUi(l).positionChange;
  return pc ? <pc.Options l={l} p={p} onMoved={onMoved} /> : null;
}

export function MoveModal({ l, p, onClose }: { l: League; p: Player; onClose: () => void }) {
  return (
    <Modal width="max-w-4xl" onClose={onClose} title={`Change position · ${p.pos} ${p.first} ${p.last}`}>
      <div className="-mx-5 -mb-5">
        <MoveOptions l={l} p={p} onMoved={onClose} />
      </div>
    </Modal>
  );
}
