import '../src/sports';
import { generateLeague, setUserTeam } from '../src/engine/gen/league';
import { advance } from '../src/engine/season/flow';
import { asTeamId } from '../src/engine/ids';
const tg = Date.now();
const lg = generateLeague('prof');
console.log(`generateLeague (with prior season): ${Date.now() - tg} ms`);
setUserTeam(lg, asTeamId(0));
const times: Record<string, number> = {};
const t00 = Date.now();
const h0 = lg.history.length; // the generated prior season
for (let i = 0; i < 60 && lg.history.length < h0 + 2; i++) {
  lg.events = [];
  const ph = lg.phase;
  const t0 = Date.now();
  if (lg.phase === 'fired') {
    lg.phase = 'seasonEnd';
  }
  const r = advance(lg);
  times[ph] = (times[ph] ?? 0) + Date.now() - t0;
  if (!r.ok) {
    console.log(r.message);
    break;
  }
}
console.log(times, Date.now() - t00);
