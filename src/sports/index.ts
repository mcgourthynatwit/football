// Every sport the app knows, registered on import. Entry points (the app, test setup, tools) import this once.
import { registerSport } from '../engine/sport';
import { football } from './football';

registerSport(football);
