import { Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CONFIG } from '../../engine/config/balance';
import { generateLeague, setUserTeam, type GenTuning } from '../../engine/gen/league';
import { startOwner } from '../../engine/owner/owner';
import { saveProblem } from '../../engine/schema';
import { applyUserCoach, type CoachBuild } from '../../engine/staff/user-coach';
import type { League } from '../../engine/types';
import { saves as saveStore, type SaveMeta } from '../../store/saves';
import { saveName, useStore } from '../../store/store';
import { Button, Card, Empty, IconButton, Segmented, Switch, TextInput } from '../components/ui';
import { sportUi } from '../sport-ui';
import { registeredSports } from '../../engine/sport';
import { CoachCreate } from './CoachCreate';
import { FranchisePicker } from './FranchisePicker';
import type { TeamId } from '../../engine/ids';

const G = CONFIG.gen;
const GO = G.options;

interface GenLevels {
  parity: 'even' | 'normal' | 'uneven' | 'dynasties';
  talent: 'thin' | 'normal' | 'deep';
  stars: 'rare' | 'normal' | 'common';
  age: 'young' | 'normal' | 'veteran';
  cap: 'tight' | 'normal' | 'loose';
  draft: 'weak' | 'normal' | 'strong' | 'loaded';
  prior: boolean;
}

const DEFAULT_LEVELS: GenLevels = { parity: 'normal', talent: 'normal', stars: 'normal', age: 'normal', cap: 'normal', draft: 'normal', prior: true };

// 'normal' leaves the CONFIG.gen default in place.
function toTuning(s: GenLevels): Partial<GenTuning> {
  const t: Partial<GenTuning> = {};
  if (s.parity !== 'normal') t.teamTalentSd = GO.parity[s.parity];
  if (s.talent !== 'normal') t.talentShift = GO.talent[s.talent];
  if (s.stars !== 'normal') t.starChance = GO.stars[s.stars];
  if (s.age !== 'normal') t.ageShift = GO.age[s.age];
  if (s.cap !== 'normal') t.capFill = GO.cap[s.cap];
  if (s.draft !== 'normal') t.draftStrength = GO.draft[s.draft];
  return t;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const range = ([lo, hi]: readonly [number, number]) => `${pct(lo)}–${pct(hi)}`;
const opts = <T extends string>(...vals: [T, string, string][]) => vals.map(([value, label, note]) => ({ value, label, note }));

const LEVEL_ROWS = [
  {
    key: 'parity',
    label: 'Team parity',
    options: opts(
      ['even', 'Even', 'Every roster starts close to league average. Any team can contend with a good offseason.'],
      ['normal', 'Normal', 'Some separation between the best and worst rosters, like a typical league.'],
      ['uneven', 'Uneven', 'Clear contenders and clear rebuilds from day one.'],
      ['dynasties', 'Dynasties', 'A few stacked rosters, and several teams that need to be torn down.'],
    ),
  },
  {
    key: 'talent',
    label: 'League talent',
    options: opts(
      ['thin', 'Thin', `Every player generates ${-GO.talent.thin} overall points lower. Good starters are scarce and depth is thin.`],
      ['normal', 'Normal', 'The standard talent level.'],
      ['deep', 'Deep', `Every player generates ${GO.talent.deep} overall points higher, free agents included. Starters are easier to find.`],
    ),
  },
  {
    key: 'stars',
    label: 'Stars',
    options: opts(
      ['rare', 'Rare', `About ${pct(GO.stars.rare)} of starters get a star bump. True difference-makers are hard to find.`],
      ['normal', 'Normal', `About ${pct(G.starChance)} of starters get a star bump of ${G.starBumpMin}–${G.starBumpMax} overall points.`],
      ['common', 'Common', `About ${pct(GO.stars.common)} of starters get a star bump. Most teams have a star or two.`],
    ),
  },
  {
    key: 'age',
    label: 'Roster age',
    options: opts(
      ['young', 'Young', `Rosters average ${-GO.age.young} years younger. More players on rookie deals with room to grow.`],
      ['normal', 'Normal', 'A typical mix of rookies, players in their prime and veterans.'],
      ['veteran', 'Veteran', `Rosters average ${GO.age.veteran} years older. Better polish now, with more decline and retirements soon.`],
    ),
  },
  {
    key: 'cap',
    label: 'Cap room',
    options: opts(
      ['tight', 'Tight', `Payrolls start at ${range(GO.cap.tight)} of the cap. Little room to add free agents without cutting someone.`],
      ['normal', 'Normal', `Payrolls start at ${range(G.capFill)} of the cap.`],
      ['loose', 'Loose', `Payrolls start at ${range(GO.cap.loose)} of the cap. Plenty of room for free agency and extensions.`],
    ),
  },
  {
    key: 'draft',
    label: 'Draft strength',
    options: opts(
      ['weak', 'Weak', `Prospects generate ${-GO.draft.weak} points lower. Fewer day-one starters, and league talent slowly drifts down.`],
      ['normal', 'Normal', 'Standard draft classes. Most years have a handful of elite prospects.'],
      ['strong', 'Strong', `Prospects generate ${GO.draft.strong} points higher. More starters in every class, and league talent slowly climbs.`],
      ['loaded', 'Loaded', `Prospects generate ${GO.draft.loaded} points higher. Elite prospects every year, and league talent climbs fast.`],
    ),
  },
] as const;

function GenSettings({ value, onChange }: { value: GenLevels; onChange: (v: GenLevels) => void }) {
  const custom = JSON.stringify(value) !== JSON.stringify(DEFAULT_LEVELS);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-fg">League settings</span>
        {custom && (
          <button className="text-xs text-muted hover:text-fg" onClick={() => onChange(DEFAULT_LEVELS)}>
            Reset
          </button>
        )}
      </div>
      {LEVEL_ROWS.map((r) => (
        <div key={r.key} className="text-[13px]">
          <span className="mb-1 block text-muted">{r.label}</span>
          <Segmented<string> full value={value[r.key]} options={[...r.options]} onChange={(v) => onChange({ ...value, [r.key]: v })} />
          <span className="mt-1 block text-xs text-faint">{r.options.find((o) => o.value === value[r.key])?.note}</span>
        </div>
      ))}
      <Switch
        checked={value.prior}
        onChange={(prior) => onChange({ ...value, prior })}
        label="Play a season before you arrive"
        description="Standings, a draft and free agency behind you. Off is faster."
      />
      <span className="text-xs text-faint">Draft strength applies to every draft, including the one played before you arrive. The rest shape the starting rosters only.</span>
    </div>
  );
}

export function StartScreen() {
  const setLeague = useStore((s) => s.setLeague);
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [where, setWhere] = useState<'sqlite' | 'browser' | null>(null);
  const [sportId, setSportId] = useState(() => registeredSports()[0]!.id);
  const sport = registeredSports().find((s) => s.id === sportId)!;
  const [mode, setMode] = useState<'coach' | 'player' | 'owner'>('coach');
  const pickSport = (id: string) => {
    setSportId(id);
    if (!registeredSports().find((s) => s.id === id)!.career.available && mode === 'player') setMode('coach');
  };
  const [coach, setCoach] = useState('Coach');
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2, 8));
  const [levels, setLevels] = useState<GenLevels>(DEFAULT_LEVELS);
  const [preview, setPreview] = useState<League | null>(null);
  const [building, setBuilding] = useState<TeamId | null>(null); // coach mode: the team whose job we're building a coach for
  const [generating, setGenerating] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    void saveStore.list().then(setSaves);
    void saveStore.location().then(setWhere);
  }, []);

  const load = async (id: string) => {
    const row = await saveStore.get(id);
    if (!row) return;
    const problem = saveProblem(row.data);
    if (problem) return setErr(problem);
    setLeague(row.data, row.id);
  };

  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text()) as League;
      const problem = saveProblem(data);
      if (problem) throw new Error(problem);
      const id = `save-${Date.now()}`;
      await saveStore.put({ id, name: `${saveName(data)} (imported)`, updatedAt: Date.now(), summary: 'Imported', data });
      setLeague(data, id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  // Generating plays a full prior season (~1-2 s); yield a frame so the button can show progress.
  const generate = () => {
    setGenerating(true);
    setErr('');
    setTimeout(() => {
      try {
        setPreview(generateLeague(seed, coach || 'Coach', { sport: sportId, priorSeason: levels.prior, tuning: toTuning(levels) }));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setGenerating(false);
      }
    }, 30);
  };

  const takeJob = async (lg: League, teamId: TeamId, build?: CoachBuild) => {
    setUserTeam(lg, teamId);
    if (mode === 'owner') startOwner(lg, teamId);
    if (build) {
      const err = applyUserCoach(lg, build);
      if (err) return setErr(err);
    }
    const t = lg.teams[teamId]!;
    const id = `save-${Date.now()}`;
    await saveStore.put({ id, name: saveName(lg), updatedAt: Date.now(), summary: `${mode === 'owner' ? 'Owner · ' : ''}${t.city} ${t.name} · ${lg.season}`, data: lg });
    setLeague(lg, id);
  };

  const startPlayer = async (lg: League) => {
    const id = `save-${Date.now()}`;
    await saveStore.put({ id, name: saveName(lg), updatedAt: Date.now(), summary: `Player career · ${lg.season}`, data: lg });
    setLeague(lg, id);
  };

  if (preview && mode === 'player') {
    const { CareerStart } = sportUi(preview);
    return <CareerStart league={preview} onBack={() => setPreview(null)} onStart={(lg) => void startPlayer(lg)} />;
  }
  if (preview && building !== null) return <CoachCreate league={preview} teamId={building} onBack={() => setBuilding(null)} onDone={(b) => void takeJob(preview, building, b)} />;
  if (preview)
    return (
      <FranchisePicker
        league={preview}
        owner={mode === 'owner'}
        onBack={() => setPreview(null)}
        onTake={(id) => (mode === 'coach' ? setBuilding(id) : void takeJob(preview, id))}
      />
    );

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight text-fg">Front Office {sport.name}</h1>
      <p className="mt-2 max-w-xl text-[15px] text-muted">
        Run a franchise as general manager and head coach, or live one player's career from draft day to retirement. Every player is a mystery wrapped in a scouting report.
      </p>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <Card title="New career">
          <div className="flex flex-col gap-3">
            {registeredSports().length > 1 && (
              <div className="text-[13px]">
                <Segmented<string> full value={sportId} onChange={pickSport} options={registeredSports().map((s) => ({ value: s.id, label: s.name }))} />
              </div>
            )}
            <div className="text-[13px]">
              <Segmented<'coach' | 'player' | 'owner'>
                full
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'coach', label: 'Coach & GM' },
                  { value: 'owner', label: 'Owner' },
                  ...(sport.career.available ? [{ value: 'player' as const, label: 'Player career' }] : []),
                ]}
              />
              <span className="mt-1 block text-xs text-faint">
                {mode === 'coach'
                  ? "You're the head coach and the GM: build your coach, install your schemes, build the roster and make the calls."
                  : mode === 'owner'
                    ? 'Everything the GM does, plus the business: ticket prices, suppliers, sponsors, the stadium and payroll. Nobody can fire you, but the bank can force a sale if the money runs out.'
                    : sport.career.blurb}
              </span>
            </div>
            {mode !== 'player' && (
              <label className="text-[13px]">
                <span className="mb-1 block text-muted">Your name</span>
                <TextInput className="w-full" value={coach} onChange={(e) => setCoach(e.target.value)} />
              </label>
            )}
            <label className="text-[13px]">
              <span className="mb-1 block text-muted">League seed</span>
              <TextInput className="w-full" value={seed} onChange={(e) => setSeed(e.target.value)} />
              <span className="mt-1 block text-xs text-faint">The same seed and settings always generate the same league.</span>
            </label>
            <GenSettings value={levels} onChange={setLevels} />
            <Button variant="primary" className="mt-1" disabled={generating} onClick={generate}>
              {generating ? (levels.prior ? 'Simulating last season…' : 'Generating…') : 'Generate league'}
            </Button>
            {levels.prior && <span className="text-xs text-faint">Generating plays out a full season, playoffs, free agency and draft before you arrive.</span>}
          </div>
        </Card>
        <Card
          title="Continue"
          subtitle={where === 'sqlite' ? 'Saved to data/football.sqlite' : where === 'browser' ? 'Saved in this browser only. Run npm run dev to save to disk.' : undefined}
          pad={false}
          action={
            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-muted hover:bg-hover hover:text-fg">
              <Upload size={13} />
              Import
              <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
            </label>
          }
        >
          {saves.length === 0 ? (
            <Empty>No saved careers yet.</Empty>
          ) : (
            <table className="tbl">
              <tbody>
                {saves.map((s) => (
                  <tr key={s.id} className="row-click" onClick={() => void load(s.id)}>
                    <td>
                      <div className="truncate font-medium text-fg">{s.name}</div>
                      <div className="truncate text-xs text-faint">{s.summary}</div>
                    </td>
                    <td className="w-10 text-right" onClick={(e) => e.stopPropagation()}>
                      <IconButton
                        label="Delete save"
                        onClick={async () => {
                          if (!confirm(`Delete "${s.name}"? This can't be undone.`)) return;
                          await saveStore.delete(s.id);
                          setSaves(await saveStore.list());
                        }}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {err && <p className="px-4 py-2 text-[13px] text-bad">{err}</p>}
        </Card>
      </div>
    </div>
  );
}
