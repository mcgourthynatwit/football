// Registers the game modes (imported with the sports by src/sports/index.ts).
import { careerMode } from './career';
import { coachMode } from './coach';
import { registerMode } from './mode';
import { ownerMode } from './owner';

for (const m of [coachMode, ownerMode, careerMode]) registerMode(m);
