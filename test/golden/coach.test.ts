import { it } from 'vitest';
import { checkGolden } from './check';

it('the coach golden run matches its baseline', () => checkGolden('coach'));
