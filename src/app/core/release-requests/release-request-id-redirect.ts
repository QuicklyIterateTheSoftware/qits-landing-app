import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { RedirectCommand, Router, type CanActivateFn } from '@angular/router';
import { isUuid } from '$core/events/event-ids';
import { projectSlugOf } from '$core/projects/selected-project';
import { withSegment } from '$core/repositories/repository-id-redirect';
import { RELEASE_REQUEST } from './release-request.operations';

/**
 * The guard of a release request's page (qits-4866): an older link names the request by its UUID in
 * `:requestId`, and the address gets its qualified id (`<repository>-rr-<n>`) instead.
 *
 * Only a value that is a UUID asks anything: then the request is read once through the project the
 * address names (`RELEASE_REQUEST`, which takes either), and its qualified id replaces the UUID
 * (so Back does not return to it), the tab and the rest of the query kept. A request
 * the project does not have, one with no qualified id, a failed read and the server render (no
 * session) leave the address alone, and the page asks for what it names.
 */
export const releaseRequestIdToQualifiedId: CanActivateFn = async (
  route,
  state,
): Promise<boolean | RedirectCommand> => {
  const id = route.paramMap.get('requestId') ?? '';
  const projectId = projectSlugOf(state.url);
  if (!projectId || !isUuid(id) || !isPlatformBrowser(inject(PLATFORM_ID))) return true;
  const router = inject(Router);
  // eslint-disable-next-line app/failed-read-says-so -- no name found: the guard goes on, and the page says what is wrong
  const { data } = await RELEASE_REQUEST.fetch({ path: { projectId, ref: id } });
  const qualifiedId = data?.request?.qualifiedId;
  if (!qualifiedId) return true;
  return new RedirectCommand(
    router.parseUrl(withSegment(state.url, id, qualifiedId)),
    // Followed inside the app the UUID's address never was an entry: the page before stays one.
    router.navigated ? {} : { replaceUrl: true },
  );
};
