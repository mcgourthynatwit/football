// Football's widgets for the generic shell (src/ui/sport-ui.ts). Imported by src/sports/ui.ts, never by the engine.
import { registerSportUi } from '../../../ui/sport-ui';
import { DepthChart } from '../../../ui/pages/Roster';
import { GamePlanPage } from './GamePlan';
import { GameReport } from './GameReport';
import { PlayGame } from './PlayGame';
import { PlayerStart } from './PlayerStart';
import { FitHint, PositionOptions } from './PositionChange';
import { TeamStats } from './TeamStats';
import { Watch } from './Watch';

registerSportUi('football', {
  Watch,
  GamePlan: GamePlanPage,
  TeamStats,
  Lineup: DepthChart, // the generic per-position depth chart is football's lineup
  GameReport,
  CareerStart: PlayerStart,
  CareerGame: PlayGame,
  positionChange: { Hint: FitHint, Options: PositionOptions },
});
