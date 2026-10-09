import { useLeague } from '../store/store';
import { sportUi, type SportUi } from './sport-ui';

type Page = 'Watch' | 'GamePlan' | 'TeamStats' | 'Lineup' | 'CareerGame';

/** A route whose page the league's sport supplies. */
export function SportPage({ page }: { page: Page }) {
  const Page: SportUi[Page] = sportUi(useLeague())[page];
  return <Page />;
}
