// Baseball's widgets for the generic shell (src/ui/sport-ui.ts). Imported by src/sports/ui.ts, never by the engine.
import { registerSportUi } from '../../../ui/sport-ui';
import { DepthChart } from '../../../ui/pages/Roster';
import { Button, Card } from '../../../ui/components/ui';
import { GamePlanPage } from './GamePlan';
import { GameReport } from './GameReport';
import { TeamStats } from './TeamStats';
import { Watch } from './Watch';

/** Career mode comes later for baseball (PLAN §16.6 R7): the start screen explains and goes back. */
function CareerStart({ onBack }: { onBack: () => void }) {
  return (
    <Card title="Baseball careers are coming">
      <p className="text-[13px] text-muted">Player careers aren't available in baseball leagues yet. Start a coach or owner game instead.</p>
      <Button className="mt-3" onClick={onBack}>
        Back
      </Button>
    </Card>
  );
}

function CareerGame() {
  return (
    <Card title="Baseball careers are coming">
      <p className="text-[13px] text-muted">Player careers aren't available in baseball leagues yet.</p>
    </Card>
  );
}

registerSportUi('baseball', {
  Watch,
  GamePlan: GamePlanPage,
  TeamStats,
  Lineup: DepthChart, // per-position depth: the first at each spot starts, SP order is the rotation, RP order the bullpen (closer first)
  GameReport,
  CareerStart,
  CareerGame,
});
