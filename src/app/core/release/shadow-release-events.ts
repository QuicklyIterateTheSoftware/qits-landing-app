import { payloadField, type WithPayload } from '$core/events/refresh-on';

/**
 * The prefix qits-release-service puts before every event name while it runs in shadow
 * (`QITS_EVENTSTREAM_NAME_PREFIX`, `shadow.` unless set; epic qits-3367). qits-events matches a
 * stream's `?names=` exactly, so the app asks for the prefixed names as they are. When the new
 * service becomes the real flow, its events lose the prefix and these names go.
 */
export const SHADOW_PREFIX = 'shadow.';

/**
 * The new service's events about one of its requests, each naming it by `releaseRequestId`: a
 * state move or a new fold (`ReleaseRequestStateChanged`, `ReleaseRequestChanged`), its volume or
 * a worktree (`ReleaseRequestCheckoutChanged`), a step run, whose end is what moves the build
 * verdict (`ReleaseRequestStepChanged`), an automation (`ReleaseRequestAutomationChanged`) and an
 * approval requirement (`ApprovalRequirementChanged`).
 */
export const MIRROR_EVENTS = [
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
  'ReleaseRequestCheckoutChanged',
  'ReleaseRequestStepChanged',
  'ReleaseRequestAutomationChanged',
  'ApprovalRequirementChanged',
].map((name) => `${SHADOW_PREFIX}${name}`);

/**
 * The Java flow's events that change a pair: its request's state and folds, and its build
 * verdict (`BuildSuccessful`, `BuildFailed`), which the shadow listener records.
 */
export const JAVA_PAIR_EVENTS = [
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
  'BuildSuccessful',
  'BuildFailed',
] as const;

/** Every event after which a pair may read differently. */
export const SHADOW_PAIR_EVENTS: readonly string[] = [...MIRROR_EVENTS, ...JAVA_PAIR_EVENTS];

/** Whether `event` is the new service's (it carries the shadow prefix). */
export function isShadowEvent(event: WithPayload): boolean {
  return (event.name ?? '').startsWith(SHADOW_PREFIX);
}

/** Whether `event` is the new service's and names its request `mirrorId`. */
export function aboutMirror(event: WithPayload, mirrorId: string | undefined): boolean {
  return !!mirrorId && isShadowEvent(event) && payloadField(event, 'releaseRequestId') === mirrorId;
}

/**
 * Whether `event` can change the pair of Java request `javaId` in repository `repoId`, whose
 * mirror is `mirrorId` (none yet: undefined): an event of either flow naming one of the two
 * requests, or a state move of the new service in that repository (a mirror opened).
 */
export function aboutPair(
  event: WithPayload,
  ids: { readonly javaId?: string; readonly mirrorId?: string; readonly repoId?: string },
): boolean {
  if (aboutMirror(event, ids.mirrorId)) return true;
  const requestId = payloadField(event, 'releaseRequestId');
  if (!isShadowEvent(event)) return !!ids.javaId && requestId === ids.javaId;
  return (
    !!ids.repoId &&
    event.name === `${SHADOW_PREFIX}ReleaseRequestStateChanged` &&
    payloadField(event, 'repoId') === ids.repoId
  );
}

/**
 * Whether `event` can change any pair of a list whose repository is `repoId` (unset: every
 * repository): every event of the new service about requests, and a Java request event.
 */
export function aboutPairs(event: WithPayload, repoId?: string): boolean {
  if (!repoId) return true;
  const named = payloadField(event, 'repoId');
  return named === undefined || named === repoId;
}
