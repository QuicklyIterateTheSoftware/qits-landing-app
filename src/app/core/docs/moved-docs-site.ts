import { exit, outcomes } from '@qits/angular';

/**
 * The docs reader's old address moving to the reader under the site's publisher (qits-2486,
 * `follow-moved-docs-site`), in place, once the catalog names the publisher: no element triggers
 * it. Declared here, app-wide, rather than on the redirect page: the page is the `docs/read/:site`
 * route's, while a version is only ever followed from `docs/read/:site/-/:version` (or the split
 * `docs/read/**`), where a page-scoped declaration would never count as reached. Call it from a
 * field initializer (an injection context).
 */
export function movedDocsSiteOutcomes() {
  return outcomes(
    'follow-moved-docs-site',
    {
      reader: exit('projects/:slug/components/:repo/docs/:site'),
      version: exit('projects/:slug/components/:repo/docs/:site/-/:version'),
    },
    { triggered: false },
  );
}
