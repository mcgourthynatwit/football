import { useParams } from 'react-router-dom';
import { useLeague } from '../../store/store';
import { Card } from '../components/ui';
import { Crumbs, type Crumb } from '../crumbs';
import { sportOf } from '../../engine/sport';
import { sportUi } from '../sport-ui';

export function GamePage() {
  const l = useLeague();
  const { id } = useParams();
  const g = l.games.find((x) => x.id === Number(id));
  if (!g || !g.played || !g.box)
    return (
      <Card title="Game not found">
        <p className="text-[13px] text-muted">Box scores from past seasons aren't kept.</p>
      </Card>
    );
  const sp = sportOf(l);
  const { GameReport } = sportUi(l);
  const home = l.teams[g.home]!;
  const away = l.teams[g.away]!;
  const when = g.playoffRound ? sp.season.roundName(l, g.playoffRound) : `${sp.terms.week} ${g.week}`;
  const here: Crumb[] = [{ label: `${when} · ${away.abbrev} at ${home.abbrev}`, to: `/game/${g.id}` }];
  return (
    <Crumbs root={GAME_ROOT} here={here}>
      <div className="flex flex-col gap-4">
        <div className="text-[13px] text-muted">
          {when} · {g.season}
          {g.weather && g.weather !== 'clear' ? ` · ${g.weather}` : ''}
        </div>
        <GameReport l={l} g={g} />
      </div>
    </Crumbs>
  );
}

// Box scores opened without a trail hang off Schedule.
const GAME_ROOT: Crumb = { label: 'Schedule', to: '/schedule' };
