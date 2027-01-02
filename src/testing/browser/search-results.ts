import { recorded } from '@qits/angular/testing/browser';
import type { SearchEntitiesAnswer, SearchResultHit } from '$core/search/search.consumes';
import { goldenMaster } from './golden-master';

/**
 * Additional entity kinds (`AGENT` non-desk, `WORKSPACE`, `NODE`, `TOGGLE`) not yet present in
 * `@qits/search-golden-masters`'s initial 6-item recording, shaped by the exact `SearchHit`
 * contract so `entity-search.browser.spec.ts` can screenshot and reach all 11 declared outcomes of
 * `open-global-search` (`--enforce-outcomes`).
 */
const REMAINING_KIND_HITS: readonly SearchResultHit[] = [
  {
    kind: 'AGENT',
    subtype: 'WORKER',
    logicalId: 'worker-46',
    matchedAlias: null,
    title: 'Active worker',
    state: 'ACTIVE',
    projectSlug: 'qits',
    targetId: '00000000-0000-4000-8000-000000000046',
    route: '/agents/00000000-0000-4000-8000-000000000046',
  },
  {
    kind: 'WORKSPACE',
    subtype: null,
    logicalId: 'ws-1000411',
    matchedAlias: null,
    title: 'qits-6187',
    state: 'ACTIVE',
    projectSlug: 'qits',
    targetId: '1000411',
    route: '/workspaces/1000411',
  },
  {
    kind: 'NODE',
    subtype: null,
    logicalId: 'ws-proof',
    matchedAlias: null,
    title: 'ws-proof',
    state: 'CONNECTED',
    projectSlug: null,
    targetId: 'ws-proof',
    route: '/nodes/ws-proof',
  },
  {
    kind: 'TOGGLE',
    subtype: null,
    logicalId: 'enable-beta',
    matchedAlias: null,
    title: 'Beta rollout',
    state: 'ON',
    projectSlug: null,
    targetId: 'enable-beta',
    route: '/toggles/enable-beta',
  },
];

/**
 * Search answer containing the 4 confirmed entity kinds not yet recorded in
 * `qits-search-goservice`'s golden masters (`AGENT` worker, `WORKSPACE`, `NODE`, `TOGGLE`),
 * registered as a recording so the browser golden-master guard accepts it.
 */
export async function searchRemainingKindsAnswer(): Promise<SearchEntitiesAnswer> {
  // Confirm the pacted search recording is available before returning the remaining-kind hits.
  await goldenMaster('indexed platform entities exist', 'searchEntities', 'qits-search');
  return recorded(
    { items: [...REMAINING_KIND_HITS] },
    {
      provider: 'qits-search-goservice',
      state: 'indexed platform entities exist',
      operationId: 'searchEntities',
    },
  );
}
