// Every sport the app knows, registered on import, along with the game modes. Entry points (the app, test setup,
// tools) import this once.
import '../engine/modes';
import { registerSport } from '../engine/sport';
import { baseball } from './baseball';
import { football } from './football';

// Football first: a league or tool that names no sport plays the first registered.
registerSport(football);
registerSport(baseball);
