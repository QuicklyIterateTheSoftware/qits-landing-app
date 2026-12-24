import { isPlatformBrowser } from '@angular/common';
import { EnvironmentInjector, inject, PLATFORM_ID, runInInjectionContext } from '@angular/core';
import { RedirectCommand, Router, type CanActivateFn } from '@angular/router';
import { PROJECT_LIST } from '$core/projects/projects.operations';
import { projectSlugOf } from '$core/projects/selected-project';
import { PROJECT_REPOSITORY_NAMES } from './repository-records.operations';

/** A repository id as the githost writes it: a uuid. */
const REPOSITORY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `text` is written like a repository's id. */
export const isRepositoryId = (text: string): boolean => REPOSITORY_ID.test(text);

/** `url` with the path segment `id` rewritten to `name`; the query and the fragment stay. */
export function withRepositoryName(url: string, id: string, name: string): string {
  const end = url.search(/[?#]/);
  const path = end < 0 ? url : url.slice(0, end);
  const segments = path.split('/');
  const at = segments.indexOf(id);
  if (at < 0) return url;
  segments[at] = encodeURIComponent(name);
  return segments.join('/') + url.slice(path.length);
}

/**
 * The guard of a page whose address names a repository in the route parameter `param` (qits-4893,
 * qits-4898): a repository's id there, as older links have it (qits-observability's ISSUEs, a
 * release request's "The deployment of this release"), is replaced by the repository's name.
 *
 * Only a value that looks like an id (a uuid) asks anything: then the open project's id (from
 * `PROJECT_LIST`, by the slug in the address) and its repositories (`PROJECT_REPOSITORY_NAMES`) are
 * read once. The repository with that id in that project replaces the address with its name
 * (`replaceUrl`, so Back does not return to the id). An id the project does not hold, a repository
 * named like that, a failed read and the server render (no session) leave the address alone, and the
 * page asks for what it names.
 */
export function repositoryIdToName(param: string): CanActivateFn {
  return async (route, state): Promise<boolean | RedirectCommand> => {
    const id = route.paramMap.get(param) ?? '';
    if (!isRepositoryId(id) || !isPlatformBrowser(inject(PLATFORM_ID))) return true;
    const router = inject(Router);
    const injector = inject(EnvironmentInjector);
    const slug = projectSlugOf(state.url);
    const { data: projects } = await PROJECT_LIST.fetch({});
    const project = projects?.entries?.find((entry) => entry.project?.slug === slug)?.project?.id;
    if (!project) return true;
    const { data } = await runInInjectionContext(injector, () =>
      PROJECT_REPOSITORY_NAMES.fetch({ path: { project } }),
    );
    const repositories = (data?.entries ?? []).map((entry) => entry.repository);
    if (repositories.some((repository) => repository?.name === id)) return true;
    const name = repositories.find((repository) => repository?.id === id.toLowerCase())?.name;
    if (!name) return true;
    return new RedirectCommand(router.parseUrl(withRepositoryName(state.url, id, name)), {
      replaceUrl: true,
    });
  };
}
