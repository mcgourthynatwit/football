// Every sport the app knows, registered on import, along with the game modes. Entry points (the app, test setup,
// tools) import this once.
import '../engine/modes';
import { registerSport } from '../engine/sport';
import { football } from './football';

registerSport(football);
