// Scouting page, Scouts view (PLAN §4.5): your scouting staff, each scout's track record, and the market.
// Skill and bias are hidden: the user sees a reputation, and learns the rest from how a scout's reads turn out.
import { Fragment, useState } from 'react';
import { CONFIG } from '../../engine/config/balance';
import { letterGrade } from '../../engine/ratings';
import { scoutAsk, scoutMarket, scoutRepValue, scoutReputation, teamScouts } from '../../engine/scouts';
import { applyExtendScout, applyFireScout, applyHireScout, hireScoutProblem, scoutLean, scoutTrackRecord } from '../../engine/scouting';
import { staffBudget, staffPayroll } from '../../engine/staff/staff';
import type { League, Scout } from '../../engine/types';
import { useLeague, useStore } from '../../store/store';
import { gradeInfo, gradeTone, money } from '../view';
import { Grade } from './bits';
import { scoutName } from './ScoutReports';
import { Button, Card, cx, Empty } from './ui';
import { SCOUT_GROUP_LABEL } from '../../sports/football/scouting';

function useRun() {
  const act = useStore((s) => s.act);
  const notify = useStore((s) => s.notify);
  return (fn: (l: League) => string | null, ok?: string) => {
    const err = act(fn);
    if (err) notify(err);
    else if (ok) notify(ok);
  };
}

const specialty = (s: Scout) => (s.specialty ? SCOUT_GROUP_LABEL[s.specialty as keyof typeof SCOUT_GROUP_LABEL] : 'Generalist');

function Reputation({ l, s }: { l: League; s: Scout }) {
  const g = letterGrade(scoutRepValue(l, s));
  return <span className={cx('font-semibold', gradeTone(g))}>{g}</span>;
}

function LeanText({ l, s }: { l: League; s: Scout }) {
  const lean = scoutLean(l, s.id);
  if (!lean) return <span className="text-faint">Not enough seasoned picks yet</span>;
  const x = lean.lean;
  if (Math.abs(x) < 1.5) return <span className="text-good">On target ({lean.n} players)</span>;
  return (
    <span className="text-warn">
      Reads ran {Math.abs(x).toFixed(1)} {x > 0 ? 'high' : 'low'} ({lean.n} players)
    </span>
  );
}

function TrackRecord({ l, s }: { l: League; s: Scout }) {
  const open = useStore((st) => st.openPlayer);
  const rows = scoutTrackRecord(l, s.id);
  if (!rows.length) return <Empty>No drafted players with enough of his looks yet. His reads are logged when the draft ends.</Empty>;
  return (
    <table className="tbl table-fixed">
      <colgroup>
        <col className="w-16" />
        <col />
        <col className="w-24" />
        <col className="w-28" />
        <col className="w-40" />
      </colgroup>
      <thead>
        <tr>
          <th>Pos</th>
          <th>Player</th>
          <th className="num">Drafted</th>
          <th>His read</th>
          <th>Our read now</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ rec, p, now }) => {
          const his = gradeInfo({ mean: rec.ovr, sd: 0 }).letter;
          return (
            <tr key={`${rec.scoutId}-${p.id}`} className="row-click" onClick={() => open(p.id)}>
              <td className="text-muted">{p.pos}</td>
              <td className="truncate text-fg">
                {p.first} {p.last}
              </td>
              <td className="num text-muted">
                {rec.season} #{p.draft?.pick}
              </td>
              <td>
                <span className={cx('font-semibold', gradeTone(his))}>{his}</span>
              </td>
              <td>{now ? <Grade e={now} /> : <span className="text-xs text-faint">No film yet</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ScoutStaff() {
  const l = useLeague();
  const run = useRun();
  const [openId, setOpenId] = useState<number | null>(null);
  const staff = teamScouts(l);
  const market = scoutMarket(l).sort((a, b) => scoutReputation(l, b) - scoutReputation(l, a));
  const S = CONFIG.scouts;
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-[13px] text-muted">
        Every scouting point is a look by one of your scouts. Better scouts learn more per look, and specialists more in their position group. Some scouts' reads run consistently
        high or low on certain players: more looks from the same man won't fix that, but a second opinion will. Their track record shows who to trust.
      </p>
      <Card
        title={`Your scouts (${staff.length} / ${S.max})`}
        subtitle={`Staff budget: ${money(staffPayroll(l, l.userTeamId))} of ${money(staffBudget(l))} used, coaches included`}
        pad={false}
      >
        {staff.length === 0 ? (
          <Empty>No scouts. Your looks are plain ones until you hire some.</Empty>
        ) : (
          <table className="tbl table-fixed">
            <colgroup>
              <col />
              <col className="w-14" />
              <col className="w-36" />
              <col className="w-24" />
              <col className="w-56" />
              <col className="w-24" />
              <col className="w-16" />
              <col className="w-44" />
            </colgroup>
            <thead>
              <tr>
                <th>Scout</th>
                <th className="num">Age</th>
                <th>Specialty</th>
                <th>Reputation</th>
                <th>Track record</th>
                <th className="num">Salary</th>
                <th className="num">Years</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <Fragment key={s.id}>
                  <tr className="row-click" onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                    <td className="truncate font-medium text-fg">{scoutName(s)}</td>
                    <td className="num">{s.age}</td>
                    <td className="text-muted">{specialty(s)}</td>
                    <td>
                      <Reputation l={l} s={s} />
                    </td>
                    <td className="truncate text-xs">
                      <LeanText l={l} s={s} />
                    </td>
                    <td className="num">{money(s.salary)}</td>
                    <td className="num">{s.years}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            run((lg) => applyExtendScout(lg, s.id), `${scoutName(s)} signed for two more years.`);
                          }}
                        >
                          Extend
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            run((lg) => applyFireScout(lg, s.id), `${scoutName(s)} has been let go.`);
                          }}
                        >
                          Let go
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {openId === s.id && (
                    <tr>
                      <td colSpan={8} className="bg-elevated p-0">
                        <TrackRecord l={l} s={s} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Scouts on the market" subtitle="A new group is available each league year. Extending asks his going rate." pad={false}>
        {market.length === 0 ? (
          <Empty>Nobody is looking for work right now.</Empty>
        ) : (
          <table className="tbl table-fixed">
            <colgroup>
              <col />
              <col className="w-14" />
              <col className="w-36" />
              <col className="w-24" />
              <col className="w-24" />
              <col className="w-28" />
            </colgroup>
            <thead>
              <tr>
                <th>Scout</th>
                <th className="num">Age</th>
                <th>Specialty</th>
                <th>Reputation</th>
                <th className="num">Asks</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {market.map((s) => {
                const why = hireScoutProblem(l, s);
                return (
                  <tr key={s.id}>
                    <td className="truncate font-medium text-fg">{scoutName(s)}</td>
                    <td className="num">{s.age}</td>
                    <td className="text-muted">{specialty(s)}</td>
                    <td>
                      <Reputation l={l} s={s} />
                    </td>
                    <td className="num">{money(scoutAsk(l, s))}</td>
                    <td className="text-right">
                      <Button size="sm" disabled={!!why} title={why ?? undefined} onClick={() => run((lg) => applyHireScout(lg, s.id), `Hired ${scoutName(s)}.`)}>
                        Hire
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
