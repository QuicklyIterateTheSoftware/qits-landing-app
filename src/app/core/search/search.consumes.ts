import type { Consumed } from '@qits/angular';
import type { EntityKind, SearchEntitiesResponses } from '../../api/search';

/**
 * What the shell's global logical-ID search (`EntitySearch`, qits-6187) reads of
 * `qits-search-goservice`'s `GET /search/api/entities` door. `search.operations.ts` declares this
 * as `consumes`, and `search.operations.pact.spec.ts` binds the same list.
 */
export const SEARCH_ENTITIES_CONSUMES = [
  'items[].kind',
  'items[].subtype',
  'items[].logicalId',
  'items[].matchedAlias',
  'items[].title',
  'items[].state',
  'items[].projectSlug',
  'items[].targetId',
  'items[].route',
] as const;

/** The ranked entity search response, cut to what `EntitySearch` reads. */
export type SearchEntitiesAnswer = Consumed<
  SearchEntitiesResponses[200],
  typeof SEARCH_ENTITIES_CONSUMES
>;

/** One ranked search hit returned by `qits-search-goservice`. */
export type SearchResultHit = SearchEntitiesAnswer['items'][number];

/** Confirmed platform logical-ID entity kind. */
export type SearchEntityKind = EntityKind;
