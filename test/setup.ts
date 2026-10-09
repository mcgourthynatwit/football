// ROSTER_CHECK=1 verifies every roster lookup against a full scan (engine/contracts.ts), so a mutation that skips
// rosterChanged() fails loudly instead of reading a stale index.
import { setRosterCheck } from '../src/engine/contracts';

if (process.env.ROSTER_CHECK) setRosterCheck(true);
