/**
 * The domain events after which bumps may have moved: a release or an artifact that makes a bump
 * owed, and a release request that changes or moves a bump's release
 * (`ReleaseRequestStateChanged` is the only event a release's READY → RELEASED → FINALIZED sends
 * for a repository with no deployment). The bumps menu reads its standing
 * again after any of them, and a repository's Depends on page the repository they name.
 */
export const BUMP_EVENTS = [
  'SoftwareRelease',
  'SCMRelease',
  'ReleaseRequestChanged',
  'ReleaseRequestStateChanged',
] as const;
