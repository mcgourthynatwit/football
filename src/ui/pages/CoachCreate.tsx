// Coach mode, after picking a franchise: build your head coach before taking the job.
import { ArrowLeft, Briefcase } from 'lucide-react';
import { useState } from 'react';
import { buildLeft, buildProblem, defaultBuild, type CoachBuild } from '../../engine/staff/user-coach';
import type { League } from '../../engine/types';
import { CoachBuilder } from '../components/CoachBuilder';
import { Button, Card } from '../components/ui';
import { teamName } from '../view';
import { sportOf } from '../../engine/sport';
import type { TeamId } from '../../engine/ids';

export function CoachCreate({ league: l, teamId, onBack, onDone }: { league: League; teamId: TeamId; onBack: () => void; onDone: (b: CoachBuild) => void }) {
  const [build, setBuild] = useState<CoachBuild>(() => defaultBuild(sportOf(l).staff));
  const problem = buildProblem(sportOf(l).staff, build);
  const left = buildLeft(sportOf(l).staff, build);
  const t = l.teams[teamId]!;
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} onClick={onBack}>
        Back to teams
      </Button>
      <div className="mt-4 mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Build your head coach</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">
            You're the head coach of the {teamName(t)} and run the front office too. Spend your points on skills and a calling card, then pick the systems you'll install. The
            current head coach will be let go.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {left > 0 && <span className="text-[13px] text-warn">{left} points unspent</span>}
          <Button variant="primary" icon={<Briefcase size={14} />} disabled={!!problem} title={problem ?? undefined} onClick={() => onDone(build)}>
            Take the {t.name} job
          </Button>
        </div>
      </div>
      <Card>
        <CoachBuilder l={l} teamId={teamId} viewerId={teamId} value={build} onChange={setBuild} />
      </Card>
    </div>
  );
}
