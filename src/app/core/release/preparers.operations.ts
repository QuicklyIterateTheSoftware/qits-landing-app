import { qitsOperation } from '@qits/angular';
import { getReleasePreparers } from '../../api/release';
import { GET_RELEASE_PREPARERS } from './preparers.consumes';

/**
 * Every target's standing release preparer and what each runs (`getReleasePreparers`, qits-4253),
 * for the Preparer block of a card on the Targets page. A 503 says that qits-system could not be
 * read, never that there are none. `preparers.operations.pact.spec.ts` binds it.
 */
export const RELEASE_PREPARERS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleasePreparers',
  method: 'GET',
  call: getReleasePreparers,
  consumes: GET_RELEASE_PREPARERS,
});
