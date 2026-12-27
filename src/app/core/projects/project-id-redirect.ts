import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { RedirectCommand, Router, type CanActivateFn } from '@angular/router';
import { PROJECT_DETAIL } from './projects.operations';

/** A project id as qits-projects writes it: a uuid. */
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The address `url` names with its project's id in place of the slug, rewritten to the slug: the
 * first segment after `/projects/` replaced, the rest (path, query, fragment) kept as it is.
 */
export function withSlug(url: string, id: string, slug: string): string {
  const prefix = `/projects/${id}`;
  return url.startsWith(prefix)
    ? `/projects/${encodeURIComponent(slug)}${url.slice(prefix.length)}`
    : url;
}

/**
 * The project in `/projects/<id>/…` addressed by its id rather than its slug (qits-3215), replaced
 * by its slug: qits-observability wrote the rule page's link into the ISSUE it opens with the
 * project's id when it could not read the slug, and a person may have kept any address written so.
 * Every page of this app, the shell's navigation included, knows a project by its slug alone.
 *
 * Only a `:slug` that looks like a project id (a uuid) asks anything: then `getProject`, which
 * takes a project's slug, name or id, is asked for it once, and the address gets the slug it
 * answers (`replaceUrl`, so Back does not return to the id). A project whose slug is that text
 * (a slug may be anything) keeps its address. No such project and a failed read leave the address
 * alone, for the page to say it knows no such project; so does the server render (no session).
 */
export const projectIdToSlug: CanActivateFn = async (
  route,
  state,
): Promise<boolean | RedirectCommand> => {
  const id = route.paramMap.get('slug') ?? '';
  if (!PROJECT_ID.test(id) || !isPlatformBrowser(inject(PLATFORM_ID))) return true;
  const router = inject(Router);
  // eslint-disable-next-line app/failed-read-says-so -- no name found: the guard goes on, and the page says what is wrong
  const { data } = await PROJECT_DETAIL.fetch({ path: { id } });
  const slug = data?.project?.slug;
  if (!slug || slug === id) return true;
  return new RedirectCommand(router.parseUrl(withSlug(state.url, id, slug)), { replaceUrl: true });
};
