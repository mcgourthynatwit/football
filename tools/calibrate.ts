import '../src/sports';
import { formatCalibration, runCalibration } from '../src/sports/football/calibration';

const args = process.argv.slice(2);
const gi = args.indexOf('--games');
const games = gi >= 0 ? Number(args[gi + 1]) : 4000;
const si = args.indexOf('--seed');
const seed = si >= 0 ? String(args[si + 1]) : 'calib';
const t0 = Date.now();
const r = runCalibration(games, seed);
const ms = Date.now() - t0;
console.log(formatCalibration(r));
console.log(`\n${games} games in ${ms} ms (${(ms / games).toFixed(2)} ms/game). ${r.failures.length} metric(s) out of band.`);
process.exit(r.failures.length ? 1 : 0);
