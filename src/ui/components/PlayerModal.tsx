import { Activity, ArrowLeftRight, ArrowRightLeft, Ban, Tag, Trophy, Wrench, Scissors, Megaphone, FileSignature, ArrowDownToLine, ArrowUpFromLine, Star } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fixDepth } from '../../engine/ai/depth';
import { CONFIG } from '../../engine/config/balance';
import { consensusBoard } from '../../engine/offseason/draft';
import { askingAav, askingYears, signPlayer, willingToResign } from '../../engine/offseason/market';
import { projectedRound } from '../../engine/prospect-report';
import { infoLevel, perceivedAttr, traitSignals } from '../../engine/perception';
import { keyAttrs, tagValue } from '../../engine/ratings';
import { tradeInterest, tradeWindowOpen } from '../../engine/trade/trade';
import { type League, type Player } from '../../engine/types';
import { useDerived, useLeague, useStore } from '../../store/store';
import { applyMoraleChange } from '../../engine/morale';
import { archetypeEst, consensusTier, devRead, etaText, gradeInfo, money, mood, notesOn, ourTier, ovrEst, personasOf, posName, potEst, teamName, viewer } from '../view';
import { applyCallUp, applySendDown, farmLevel, isProspect, levelName, setFarmPriority, topProspects } from '../../engine/club/farm';
import { MoodBadge, MoodTagBadge } from './Mood';
import { Grade, RangeBar, TeamChip, TeamSwatch, TierBadge } from './bits';
import { Measurables } from './Combine';
import { CompareButton } from './Compare';
import { MoveHint, MoveOptions } from './PositionMove';
import { RosterFit } from './Needs';
import { FitBadge } from './Staff';
import { ScoutActions, ScoutReports } from './ScoutReports';
import { Badge, Button, cx, Hover, KV, Modal, Tabs } from './ui';
import { blockReason, onBlock, releasePlayer, setBlock } from '../../engine/roster';
import { applyExtension, capHit, capSpace, deadMoneyIfReleased, restructure } from '../../engine/cap';
import type { TeamId } from '../../engine/ids';
import { rulesOf, sportOf } from '../../engine/sport';

export function PlayerModal() {
  const l = useLeague();
  const id = useStore((s) => s.playerModal);
  const open = useStore((s) => s.openPlayer);
  if (id === null) return null;
  const p = l.players[id];
  if (!p) return null;
  return (
    <Modal width="max-w-3xl" onClose={() => open(null)} title={posName(l, p.pos)}>
      <PlayerCard key={p.id} l={l} p={p} />
    </Modal>
  );
}

function PlayerCard({ l, p }: { l: League; p: Player }) {
  const [tab, setTab] = useState<'scouting' | 'contract' | 'stats' | 'interest'>('scouting');
  const team = p.teamId !== null ? l.teams[p.teamId] : null;
  const ovr = ovrEst(l, p);
  const pot = potEst(l, p);
  const info = infoLevel(l, viewer(l), p);
  const dev = devRead(l, p);
  const prospect = p.status === 'prospect';
  const mine = p.teamId === l.userTeamId;
  const m = mine ? mood(l, p) : null;
  const farmed = p.status === 'farm' && team;
  const status = prospect
    ? `${l.draftClassSeason} draft prospect`
    : p.status === 'fa'
      ? 'Free agent'
      : p.status === 'retired'
        ? 'Retired'
        : farmed
          ? `${teamName(team)} farm · ${levelName(l, farmLevel(l, team.id, p))}`
          : team
            ? teamName(team)
            : '';
  const prospectRank = isProspect(l, p) ? topProspects(l).find((r) => r.p.id === p.id)?.rank : undefined;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-fg">
            {p.first} {p.last}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
            <span className="font-medium text-fg">{p.pos}</span>
            <span>·</span>
            <span>{archetypeEst(l, p).name}</span>
            <span>·</span>
            <span>Age {p.age}</span>
            <span>·</span>
            {team && <TeamSwatch t={team} />}
            <span>{status}</span>
          </div>
          <div className="mt-1 text-xs text-faint">
            {p.college}
            {p.smallSchool ? ' (small school)' : ''} · {p.experience} yr exp
            {p.draft ? ` · ${p.draft.season} R${p.draft.round} #${p.draft.pick} (${l.teams[p.draft.teamId]?.abbrev})` : prospect ? '' : ' · Undrafted'}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m && <MoodBadge m={m} />}
            {m?.tags.map((t) => (
              <MoodTagBadge key={t.key} t={t} />
            ))}
            {p.injury && p.injury.weeks > 0 && (
              <Badge tone="bad">
                <Activity size={11} />
                {p.injury.desc} · {p.injury.weeks >= 17 ? 'season' : `${p.injury.weeks} wk`}
              </Badge>
            )}
            {p.suspension > 0 && (
              <Badge tone="warn">
                <Ban size={11} />
                Suspended {p.suspension}
              </Badge>
            )}
            {onBlock(l, p) && <Badge tone="accent">On trade block{blockReason(l, p) ? ` · ${blockReason(l, p)}` : ''}</Badge>}
            <MoveHint l={l} p={p} />
            {/* A free agent or prospect is read against our schemes. */}
            <FitBadge l={l} p={p} teamId={p.teamId ?? (l.userTeamId >= 0 ? l.userTeamId : null)} />
            {p.awards.map((a) => (
              <Badge key={a}>
                <Trophy size={11} />
                {a}
              </Badge>
            ))}
          </div>
          <div className="mt-3">
            <CompareButton id={p.id} />
          </div>
        </div>
        <div className="grid min-w-56 grid-cols-[auto_1fr] items-center gap-x-5 gap-y-1.5 rounded-lg border border-line bg-elevated px-4 py-3 text-[13px]">
          <span className="text-muted">Overall</span>
          <span className="flex items-center gap-2">
            <Grade e={ovr} />
            <span className="text-xs text-faint">{gradeInfo(ovr).label}</span>
          </span>
          {p.age <= 27 && (
            <>
              <span className="text-muted">Potential</span>
              <span className="flex items-center gap-2">
                <Grade e={pot} />
                <span className="text-xs text-faint">{gradeInfo(pot).label} ceiling</span>
              </span>
            </>
          )}
          {dev && p.status !== 'retired' && p.age < dev.peakAge[1] && (
            <>
              <span className="text-muted">Peak years</span>
              <span className="text-fg tabular" title="When our staff expects him to peak. Late and early bloomers are read from how he develops.">
                ~{dev.peakAge[0]}–{dev.peakAge[1]}
              </span>
            </>
          )}
          {isProspect(l, p) && (
            <>
              <span className="text-muted">ETA</span>
              <span className="text-fg tabular" title="When our staff expects him ready for the majors, from our read of where he is and how fast he's growing.">
                {etaText(l, p)}
                {prospectRank !== undefined && <span className="ml-2 text-xs text-faint">#{prospectRank} prospect</span>}
              </span>
            </>
          )}
          <span className="text-muted">Our knowledge</span>
          <div className="flex items-center gap-2">
            <div className="h-1 w-20 rounded-full bg-line-strong">
              <div className="h-1 rounded-full bg-accent" style={{ width: `${info}%` }} />
            </div>
            <span className="text-xs text-faint tabular">{Math.round(info)}</span>
          </div>
        </div>
      </div>

      {!mine && p.status !== 'retired' && <RosterFit l={l} p={p} />}

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'scouting', label: 'Scouting report' },
            { value: 'contract', label: 'Contract' },
            { value: 'stats', label: 'Stats' },
            ...(mine && p.status === 'active' ? [{ value: 'interest' as const, label: 'Trade interest' }] : []),
          ]}
        />
      </div>
      <div className="pt-4">
        {tab === 'scouting' && <ScoutingTab l={l} p={p} info={info} />}
        {tab === 'contract' && <ContractTab l={l} p={p} />}
        {tab === 'stats' && <StatsTab l={l} p={p} />}
        {tab === 'interest' && <InterestTab l={l} p={p} />}
      </div>
      {mine && <Actions l={l} p={p} onContract={() => setTab('contract')} />}
    </div>
  );
}

function ScoutingTab({ l, p, info }: { l: League; p: Player; info: number }) {
  const signals = traitSignals(l, viewer(l), p);
  const tags = personasOf(l, p);
  const dev = devRead(l, p);
  const prospect = p.status === 'prospect';
  return (
    <div className="flex flex-col gap-6">
      <Report l={l} p={p} />
      {!l.career && <ScoutReports l={l} p={p} />}
      <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="flex flex-col gap-2.5">
            {keyAttrs(sportOf(l), p.pos).map((a) => (
              <RangeBar key={a} label={sportOf(l).attrLabels[a]} e={perceivedAttr(l, viewer(l), p, a)} />
            ))}
          </div>
          <p className="mt-3 text-xs text-faint">
            {l.career
              ? '80% ranges from your coaches (the media if you have no team). They tighten with game film and time in the building — and can still be wrong.'
              : '80% ranges from your staff. They tighten with scouting, game film and time in your building — and can still be wrong.'}
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <Measurables l={l} p={p} />
          <div>
            <h4 className="mb-2 text-xs font-medium text-faint">Makeup</h4>
            {tags.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <Hover
                    key={t.id}
                    width={240}
                    content={
                      <div>
                        <div className="text-[13px] font-semibold">{t.label}</div>
                        <div className="mt-0.5 text-muted">{t.why}</div>
                      </div>
                    }
                  >
                    <Badge tone={t.good === true ? 'good' : t.good === false ? 'bad' : 'neutral'}>{t.label}</Badge>
                  </Hover>
                ))}
              </div>
            )}
            {signals.length === 0 ? (
              <p className="text-[13px] text-muted">
                {info >= CONFIG.perception.traitRevealInfo ? 'Nothing stands out.' : `No reliable read yet.${prospect ? ' An interview would help.' : ''}`}
              </p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {signals.map((s) => (
                  <li key={s.trait} className="flex items-start gap-2">
                    <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', s.good ? 'bg-good' : 'bg-bad')} />
                    <span className="text-fg">{s.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {dev && dev.notes.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-medium text-faint">Development</h4>
              <ul className="flex flex-col gap-1 text-[13px]">
                {dev.notes.map((n) => (
                  <li key={n.text} className="flex items-start gap-2">
                    <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', n.good === true ? 'bg-good' : n.good === false ? 'bg-bad' : 'bg-line-strong')} />
                    <span className="text-fg">{n.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!l.career && <ScoutActions l={l} p={p} />}
        </div>
      </div>
    </div>
  );
}

/** Archetype, projection and written notes: our staff's read, next to the consensus for prospects. */
function Report({ l, p }: { l: League; p: Player }) {
  const prospect = p.status === 'prospect';
  const arch = archetypeEst(l, p);
  const notes = notesOn(l, p);
  const rank = useDerived(() => (prospect ? consensusBoard(l).findIndex((x) => x.id === p.id) + 1 : 0), [p.id, prospect]);
  return (
    <div className="grid gap-4 rounded-lg border border-line p-4 md:grid-cols-[1fr_1.2fr]">
      <div className="flex flex-col gap-3">
        <div>
          <div className="text-[13px] font-semibold text-fg">{arch.name}</div>
          <p className="mt-0.5 text-[13px] text-muted">{arch.blurb}</p>
        </div>
        {prospect && (
          <KV
            items={[
              ['Consensus', <TierBadge t={consensusTier(l, p)} />],
              ['Board rank', rank > 0 ? `#${rank} · ${projectedRound(rank, l.teams.length)}` : '—'],
              ['Our staff', <TierBadge t={ourTier(l, p)} />],
            ]}
          />
        )}
      </div>
      <div>
        <h4 className="mb-2 text-xs font-medium text-faint">Scouting notes</h4>
        {notes.length === 0 ? (
          <p className="text-[13px] text-muted">Nothing stands out either way.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-[13px]">
            {notes.map((n) => (
              <li key={n.text} className="flex items-start gap-2">
                <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', n.tone === 'good' ? 'bg-good' : n.tone === 'bad' ? 'bg-bad' : 'bg-line-strong')} />
                <span className="text-fg">{n.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const INTEREST_TEAMS = 5;
const MODE_LABEL = { contend: 'Contending', rebuild: 'Rebuilding', balanced: 'Balanced' } as const;

/** Which teams want your player most, in the same trade-value points the trade builder shows. */
function InterestTab({ l, p }: { l: League; p: Player }) {
  const nav = useNavigate();
  const openPlayer = useStore((s) => s.openPlayer);
  const rows = useDerived(() => tradeInterest(l, p.id, INTEREST_TEAMS), [p.id]);
  const open = tradeWindowOpen(l);
  if (!rows.length) return <p className="text-[13px] text-muted">No team sees him as a positive asset right now. His contract, age or fit outweighs what he brings.</p>;
  const shop = (teamId: TeamId, retain: number | null) => {
    openPlayer(null);
    nav(`/trade?team=${teamId}&give=${p.id}${retain ? `&retain=${retain}` : ''}`);
  };
  return (
    <div>
      <p className="mb-3 text-xs text-muted">
        The {rows.length} teams that value him most, through their own scouting. Values are in the same points as the trade builder: what they'd put on the table for him before
        asking for anything back.
      </p>
      <table className="tbl">
        <thead>
          <tr>
            <th className="w-8">#</th>
            <th>Team</th>
            <th className="w-24">Role</th>
            <th className="w-40">Cap fit</th>
            <th className="num w-20">Value</th>
            <th className="w-24" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const t = l.teams[r.teamId]!;
            return (
              <tr key={t.id}>
                <td className="text-faint tabular">{i + 1}</td>
                <td>
                  <TeamChip t={t} full />
                  <span className="ml-2 text-xs text-faint">{MODE_LABEL[t.mode]}</span>
                </td>
                <td className={cx('text-xs', r.starter ? 'text-good' : 'text-muted')}>{r.starter ? 'Starter' : 'Depth'}</td>
                <td className="text-xs">
                  {r.retainNeeded === 0 ? (
                    <span className="text-muted">Fits · {money(r.capAfter)} left</span>
                  ) : r.retainNeeded === null ? (
                    <span className="text-bad">Can't fit his salary</span>
                  ) : (
                    <span className="text-warn">Retain {Math.round(r.retainNeeded * 100)}% to fit</span>
                  )}
                  {r.rosterFull && <div className="text-faint">Roster full: take a player back</div>}
                </td>
                <td className="num font-medium">{Math.round(r.value).toLocaleString()}</td>
                <td className="text-right">
                  <Button size="sm" icon={<ArrowLeftRight size={12} />} disabled={!open || r.retainNeeded === null} onClick={() => shop(t.id, r.retainNeeded)}>
                    Offer
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!open && <p className="mt-2 text-xs text-muted">The trade window is closed.</p>}
    </div>
  );
}

function ContractTab({ l, p }: { l: League; p: Player }) {
  const c = p.contract;
  if (p.status === 'fa')
    return (
      <KV
        items={[
          ['Asking', `${money(askingAav(l, p))} / yr`],
          ['Length', `${askingYears(p)} years`],
        ]}
      />
    );
  if (!c) return <p className="text-[13px] text-muted">No contract.</p>;
  return (
    <div className="max-w-sm">
      <KV
        items={[
          ['Cap hit this year', money(capHit(c))],
          ['Base salary', money(c.salary - c.baseCut)],
          ['Prorated bonus / yr', money(c.proration)],
          ['Years remaining', `${c.yearsLeft}${c.rookie ? ' · rookie deal' : ''}${c.tagged ? ' · franchise tag' : ''}`],
          ['Dead money if released', money(deadMoneyIfReleased(l, c))],
        ]}
      />
    </div>
  );
}

function Actions({ l, p, onContract }: { l: League; p: Player; onContract: () => void }) {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  const [confirmCut, setConfirmCut] = useState(false);
  const [moving, setMoving] = useState(false);
  const c = p.contract;
  const ask = askingAav(l, p);
  const years = askingYears(p);
  const dead = deadMoneyIfReleased(l, c);
  const canExtend = c && c.yearsLeft <= 1 && !c.tagged && ['regular', 'preseason', 'resign', 'seasonEnd'].includes(l.phase);
  // A roster move that returns why it can't (or null): report either, unless the store blocked it (a live game).
  const move = (fn: (lg: League) => string | null, done: string) => {
    const r = act(fn);
    if (r !== undefined) notify(r ?? done);
  };
  const tagUsed = Object.values(l.players).some((x) => x.teamId === l.userTeamId && x.contract?.tagged && x.contract.signedSeason === l.season);
  return (
    <div className="mt-6 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        {canExtend && (
          <Button
            variant="primary"
            size="sm"
            icon={<FileSignature size={13} />}
            onClick={() => {
              if (!willingToResign(l, p)) return notify(`${p.last} wants to test the market.`);
              if (capSpace(l, l.teams[l.userTeamId]!) + capHit(c) < ask) return notify('Not enough cap space.');
              act((lg) => {
                const x = lg.players[p.id]!;
                applyExtension(lg, x, ask, years);
                applyMoraleChange(lg, x, 10, 'Signed an extension');
              });
              notify(`${p.last} signs a ${years}-year extension at ${money(ask)}/yr.`);
              onContract();
            }}
          >
            Extend · {money(ask)} × {years}
          </Button>
        )}
        {l.phase === 'resign' && c && c.yearsLeft <= 0 && !tagUsed && (
          <Button
            size="sm"
            icon={<Tag size={13} />}
            onClick={() => {
              const v = tagValue(l, p.pos);
              if (capSpace(l, l.teams[l.userTeamId]!) < v) return notify('Not enough cap space for the tag.');
              act((lg) => signPlayer(lg, lg.players[p.id]!, lg.userTeamId, v, 1, { tag: true }));
              notify(`Franchise tag applied: ${money(v)} for one year.`);
            }}
          >
            Franchise tag · {money(tagValue(l, p.pos))}
          </Button>
        )}
        {c && c.yearsLeft >= 2 && !c.rookie && (
          <Button
            size="sm"
            icon={<Wrench size={13} />}
            onClick={() => {
              const saved = act((lg) => restructure(lg, lg.players[p.id]!));
              if (saved === undefined) return;
              notify(saved > 0 ? `Restructured: ${money(saved)} of cap space this year, pushed into future years.` : 'Nothing to restructure.');
            }}
          >
            Restructure
          </Button>
        )}
        {p.status === 'farm' && (
          <>
            <Button size="sm" variant="primary" icon={<ArrowUpFromLine size={13} />} onClick={() => move((lg) => applyCallUp(lg, lg.players[p.id]!), `${p.last} is called up.`)}>
              Call up
            </Button>
            <Button
              size="sm"
              icon={<Star size={13} />}
              onClick={() => {
                const on = l.teams[l.userTeamId]!.farmPriority.includes(p.id);
                move((lg) => setFarmPriority(lg, lg.teams[lg.userTeamId]!, p.id, !on), on ? `${p.last} goes back to sharing time.` : `${p.last} will play every day.`);
              }}
            >
              {l.teams[l.userTeamId]!.farmPriority.includes(p.id) ? 'Playing every day' : 'Play him every day'}
            </Button>
          </>
        )}
        {p.status === 'active' && rulesOf(l).farm && (
          <Button size="sm" icon={<ArrowDownToLine size={13} />} onClick={() => move((lg) => applySendDown(lg, lg.players[p.id]!), `${p.last} is sent down to the farm.`)}>
            Send down
          </Button>
        )}
        <Button size="sm" icon={<Megaphone size={13} />} onClick={() => act((lg) => setBlock(lg, lg.players[p.id]!, onBlock(lg, lg.players[p.id]!) ? null : ''))}>
          {onBlock(l, p) ? 'Remove from trade block' : 'Add to trade block'}
        </Button>
        <Button size="sm" icon={<ArrowRightLeft size={13} />} onClick={() => setMoving(!moving)}>
          Change position
        </Button>
        <div className="ml-auto">
          {!confirmCut ? (
            <Button variant="danger" size="sm" icon={<Scissors size={13} />} onClick={() => setConfirmCut(true)}>
              Release
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted">{money(dead)} dead money</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirmCut(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  act((lg) => {
                    releasePlayer(lg, lg.players[p.id]!);
                    fixDepth(lg, lg.teams[lg.userTeamId]!);
                  });
                  notify(`${p.last} released.`);
                  setConfirmCut(false);
                }}
              >
                Confirm release
              </Button>
            </div>
          )}
        </div>
      </div>
      {moving && (
        <div className="-mx-5 mt-4 border-t border-line">
          <MoveOptions l={l} p={p} onMoved={() => setMoving(false)} />
        </div>
      )}
    </div>
  );
}

function StatsTab({ p, l }: { p: Player; l: League }) {
  const seasons = Object.keys(p.stats)
    .map(Number)
    .sort((a, b) => a - b);
  const minors = Object.keys(p.minors)
    .map(Number)
    .sort((a, b) => a - b);
  const farmLines = minors.length > 0 && (
    <div className="mt-3 text-[13px]">
      <div className="mb-1 text-xs font-medium text-faint">Minor leagues</div>
      {minors.map((y) => (
        <div key={y} className="text-muted">
          {y} · {levelName(l, p.minors[y]!.level)} · {sportOf(l).stats.line(p.pos, p.minors[y]!.line)}
        </div>
      ))}
    </div>
  );
  if (!seasons.length)
    return (
      <div>
        <p className="text-[13px] text-muted">No big-league stats yet.</p>
        {farmLines}
      </div>
    );
  const cols = sportOf(l).stats.columns(p.pos);
  const tot = cols.map(({ key }) => seasons.reduce((s, y) => s + p.stats[y]![key], 0));
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="tbl">
          <thead>
            <tr>
              <th>Season</th>
              <th>Team</th>
              {cols.map((c) => (
                <th key={c.key} className="num">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {seasons.map((y) => (
              <tr key={y}>
                <td>{y}</td>
                <td className="text-muted">{l.teams[p.stats[y]!.teamId]?.abbrev ?? '—'}</td>
                {cols.map(({ key }) => (
                  <td key={key} className="num">
                    {p.stats[y]![key]}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="font-medium">
              <td>Career</td>
              <td />
              {tot.map((v, i) => (
                <td key={i} className="num">
                  {v}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {farmLines}
    </div>
  );
}
