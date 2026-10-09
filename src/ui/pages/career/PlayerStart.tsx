// Start a player career (§13.4): create a rookie who joins the league right after the draft, or take
// over an existing quarterback or running back. Everything shown is the media's read, never truth.
import { ArrowLeft, UserRound } from 'lucide-react';
import { useState } from 'react';
import { CAREER_POSITIONS, createRookie, type CareerPos, type Stock } from '../../../sports/football/career';
import { CONFIG } from '../../../engine/config/balance';
import { MEDIA } from '../../../engine/perception';
import { perceivedArchetype } from '../../../engine/prospect-report';
import type { League } from '../../../engine/types';
import { Grade, TeamSwatch } from '../../components/bits';
import { Button, Card, cx, Segmented, SortTh, Tabs, TextInput, useSort } from '../../components/ui';
import { money, ovrEstAs, pname, potEstAs } from '../../view';
import { ARCHETYPES } from '../../../sports/football/archetypes';
import { startCareer } from '../../../engine/modes/career';

const STOCKS: { value: Stock; label: string; note: string }[] = [
  { value: 'lifetime', label: 'Once-in-a-lifetime', note: 'First overall. A freak athlete who is already a star, with a ceiling at the top of the scale. Every camera is on you.' },
  { value: 'generational', label: 'Generational', note: 'A top-three pick with a star ceiling and elite tools. The hype arrives before you do.' },
  { value: 'first', label: 'First round', note: 'A big rookie deal, a fan base that expects a lot, and a head start on the depth chart.' },
  { value: 'day2', label: 'Day two', note: 'Rounds 2–3. A real shot to compete for snaps as a rookie.' },
  { value: 'day3', label: 'Day three', note: 'Rounds 4–7. You start as a backup and have to earn every rep.' },
  { value: 'udfa', label: 'Undrafted', note: 'A minimum deal and a long shot to survive cut day. Hard mode.' },
];

export function PlayerStart({ league: l, onBack, onStart }: { league: League; onBack: () => void; onStart: (l: League) => void }) {
  const [tab, setTab] = useState<'create' | 'takeover'>('create');
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} onClick={onBack}>
        Back
      </Button>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">Start your career</h1>
      <p className="mt-1 text-[13px] text-muted">{l.name}. The draft just finished and training camp is about to open.</p>
      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'create', label: 'Create a rookie' },
            { value: 'takeover', label: 'Take over a player' },
          ]}
        />
      </div>
      <div className="mt-4">{tab === 'create' ? <CreateRookie l={l} onStart={onStart} /> : <Takeover l={l} onStart={onStart} />}</div>
    </div>
  );
}

function CreateRookie({ l, onStart }: { l: League; onStart: (l: League) => void }) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [pos, setPos] = useState<CareerPos>('QB');
  const [arch, setArch] = useState(ARCHETYPES.QB[0]!.id);
  const [stock, setStock] = useState<Stock>('day2');
  const styles = ARCHETYPES[pos];
  const style = styles.find((a) => a.id === arch) ?? styles[0]!;
  const ready = first.trim() && last.trim();
  return (
    <Card>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[13px]">
              <span className="mb-1 block text-muted">First name</span>
              <TextInput className="w-full" value={first} onChange={(e) => setFirst(e.target.value)} />
            </label>
            <label className="text-[13px]">
              <span className="mb-1 block text-muted">Last name</span>
              <TextInput className="w-full" value={last} onChange={(e) => setLast(e.target.value)} />
            </label>
          </div>
          <div className="text-[13px]">
            <span className="mb-1 block text-muted">Position</span>
            <Segmented<CareerPos>
              full
              value={pos}
              onChange={(v) => {
                setPos(v);
                setArch(ARCHETYPES[v][0]!.id);
              }}
              options={CAREER_POSITIONS.map((p) => ({ value: p, label: p === 'QB' ? 'Quarterback' : 'Running back' }))}
            />
          </div>
          <div className="text-[13px]">
            <span className="mb-1 block text-muted">Style</span>
            <Segmented<string> full value={style.id} onChange={setArch} options={styles.map((a) => ({ value: a.id, label: a.name }))} />
            <span className="mt-1 block text-xs text-faint">{style.blurb}</span>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="text-[13px]">
            <span className="mb-1 block text-muted">Draft stock</span>
            <div className="flex flex-col gap-1.5">
              {STOCKS.map((s) => (
                <button
                  key={s.value}
                  onClick={() => setStock(s.value)}
                  className={cx(
                    'rounded-md border px-3 py-2 text-left transition-colors',
                    stock === s.value ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover',
                  )}
                >
                  <div className="font-medium text-fg">{s.label}</div>
                  <div className="text-xs text-muted">{s.note}</div>
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-faint">
            A team with a need at {pos} picks you. Your true ratings and ceiling stay hidden, from you too: you'll see what your coaches and the media think.
          </p>
          <Button
            variant="primary"
            disabled={!ready}
            icon={<UserRound size={14} />}
            onClick={() => {
              createRookie(l, { first, last, pos, archetype: style.id, stock });
              onStart(l);
            }}
          >
            {ready ? `Start ${first.trim()} ${last.trim()}'s career` : 'Name your player'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Takeover({ l, onStart }: { l: League; onStart: (l: League) => void }) {
  const [pos, setPos] = useState<CareerPos>('QB');
  // The preview league doesn't change, so its player list is built once per position.
  const [rows] = useState(() =>
    Object.values(l.players)
      .filter((p) => p.status === 'active' && p.teamId !== null && (CAREER_POSITIONS as readonly string[]).includes(p.pos))
      .map((p) => ({ p, e: ovrEstAs(l, MEDIA, p), pot: potEstAs(l, MEDIA, p), arch: perceivedArchetype(l, MEDIA, p).name })),
  );
  const [sel, setSel] = useState<number | null>(null);
  const list = rows.filter((r) => r.p.pos === pos);
  const { sorted, sort, onSort } = useSort<(typeof list)[number], 'name' | 'age' | 'ovr' | 'pot' | 'exp' | 'team'>(
    list,
    { name: (r) => r.p.last, age: (r) => r.p.age, ovr: (r) => r.e.mean, pot: (r) => r.pot.mean, exp: (r) => r.p.experience, team: (r) => l.teams[r.p.teamId!]!.abbrev },
    { key: 'ovr', dir: 'desc' },
    ['name', 'age', 'team'],
  );
  const chosen = sel !== null ? l.players[sel] : undefined;
  return (
    <Card
      pad={false}
      title={
        <Segmented<CareerPos>
          value={pos}
          onChange={(v) => {
            setPos(v);
            setSel(null);
          }}
          options={CAREER_POSITIONS.map((p) => ({ value: p, label: p === 'QB' ? 'Quarterbacks' : 'Running backs' }))}
        />
      }
      action={
        <Button
          variant="primary"
          disabled={!chosen}
          icon={<UserRound size={14} />}
          onClick={() => {
            startCareer(l, chosen!.id);
            onStart(l);
          }}
        >
          {chosen ? `Become ${pname(chosen)}` : 'Pick a player'}
        </Button>
      }
    >
      <div className="max-h-[60vh] overflow-y-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col />
            <col className="w-40" />
            <col className="w-14" />
            <col className="w-14" />
            <col className="w-32" />
            <col className="w-32" />
            <col className="w-24" />
          </colgroup>
          <thead>
            <tr>
              <SortTh k="name" sort={sort} onSort={onSort}>
                Player
              </SortTh>
              <SortTh k="team" sort={sort} onSort={onSort}>
                Team
              </SortTh>
              <SortTh k="age" sort={sort} onSort={onSort} num>
                Age
              </SortTh>
              <SortTh k="exp" sort={sort} onSort={onSort} num>
                Exp
              </SortTh>
              <SortTh k="ovr" sort={sort} onSort={onSort}>
                Media grade
              </SortTh>
              <SortTh k="pot" sort={sort} onSort={onSort}>
                Ceiling
              </SortTh>
              <th className="num">Salary</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const t = l.teams[r.p.teamId!]!;
              return (
                <tr key={r.p.id} className={cx('row-click', sel === r.p.id && 'row-selected')} onClick={() => setSel(r.p.id)}>
                  <td>
                    <div className="truncate font-medium text-fg">{pname(r.p)}</div>
                    <div className="truncate text-xs text-faint">{r.arch}</div>
                  </td>
                  <td>
                    <span className="flex items-center gap-1.5 truncate">
                      <TeamSwatch t={t} />
                      {t.city} {t.name}
                    </span>
                  </td>
                  <td className="num">{r.p.age}</td>
                  <td className="num">{r.p.experience}</td>
                  <td>
                    <Grade e={r.e} />
                  </td>
                  <td>
                    <Grade e={r.pot} />
                  </td>
                  <td className="num">{r.p.contract ? money(r.p.contract.salary) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2 text-xs text-faint">
        Stars start with fame and a starting job; backups start with something to prove. Your coach's trust starts at {CONFIG.career.startMeters.trust} either way.
      </p>
    </Card>
  );
}
