import { it } from 'vitest';
import { checkGolden } from './check';

it('the owner golden run matches its baseline', () => checkGolden('owner'));
