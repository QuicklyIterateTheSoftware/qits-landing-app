import { qitsOperation } from '@qits/angular';
import { searchEntities } from '../../api/search';
import { SEARCH_ENTITIES_CONSUMES } from './search.consumes';

/**
 * `qits-search-goservice`'s logical-ID search door (qits-6187) declared as an operation, for the
 * shell's global search combobox (`EntitySearch`). `search.operations.pact.spec.ts` binds it with
 * the same provider (`qits-search-goservice`), operationId (`searchEntities`), and `consumes`.
 *
 * `GET /search/api/entities` answers any signed-in caller (`x-qits-any-caller`).
 */
export const SEARCH_ENTITIES = qitsOperation({
  provider: 'qits-search-goservice',
  operationId: 'searchEntities',
  method: 'GET',
  call: searchEntities,
  consumes: SEARCH_ENTITIES_CONSUMES,
});
