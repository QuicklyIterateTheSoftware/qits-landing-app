import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { RedirectCommand, Router, type CanActivateFn } from '@angular/router';
import { PROJECT_LIST } from './projects.operations';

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
 * by its slug. qits-observability writes the rule page's link into the ISSUE it opens with the
 * project's id, because it cannot read the slug (`/projects/<projectId>/observability/rules/…`);
 * every page of this app, the shell's navigation included, knows a project by its slug.
 *
 * Only a `:slug` that looks like a project id (a uuid) asks anything: then the project list
 * (`PROJECT_LIST`, the one `SelectedProject` reads too) is read once, and a project whose slug is
 * that text is kept as it is (a slug may be anything), one whose id is replaces the address with
 * its slug (`replaceUrl`, so Back does not return to the id), and none leaves the address alone,
 * for the page to say it knows no such project. On the server (no session) and on a failed read
 * the address is left alone.
 */
export const projectIdToSlug: CanActivateFn = async (
  route,
  state,
): Promise<boolean | RedirectCommand> => {
  const id = route.paramMap.get('slug') ?? '';
  if (!PROJECT_ID.test(id) || !isPlatformBrowser(inject(PLATFORM_ID))) return true;
  const router = inject(Router);
  const { data } = await PROJECT_LIST.fetch({});
  const projects = (data?.entries ?? []).map((entry) => entry.project);
  if (projects.some((project) => project?.slug === id)) return true;
  const slug = projects.find((project) => project?.id === id)?.slug;
  if (!slug) return true;
  return new RedirectCommand(router.parseUrl(withSlug(state.url, id, slug)), { replaceUrl: true });
};
