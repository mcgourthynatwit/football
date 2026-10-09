import { it } from 'vitest';
import { checkGolden } from './check';

it('the career golden run matches its baseline', () => checkGolden('career'));
