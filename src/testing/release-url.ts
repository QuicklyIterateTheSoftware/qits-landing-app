import { addressOf, type AddressedRequest } from '$core/release-requests/release-request-writes';

/**
 * The URL a page reads or writes `tail` of a release request at: the request by its qualified id,
 * its project's slug as `?project=`, then `query`.
 */
export function releaseUrl(
  request: AddressedRequest,
  tail: string,
  query: Record<string, string> = {},
): string {
  const { path, query: project } = addressOf(request);
  const asked = new URLSearchParams({ ...project, ...query }).toString();
  return `/release/api/repositories/${path.repoId}/release-requests/${path.requestId}${tail}${asked ? `?${asked}` : ''}`;
}
