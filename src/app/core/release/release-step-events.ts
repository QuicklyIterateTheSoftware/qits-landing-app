import { someMayBeIn } from '$core/events/project-ref';
import { payloadField, payloadIds, type WithPayload } from '$core/events/refresh-on';
import type { ProjectSet } from '$core/projects/project-scope';
import { mayNameRequest } from '$core/projects/release-request-events';

/**
 * The prefix qits-release-service may put before its event names
 * (`QITS_EVENTSTREAM_NAME_PREFIX`; `shadow.` while it ran beside the Java flow, epic qits-3367).
 * qits-events matches `?names=` exactly, so a reader asks for both spellings.
 */
export const RELEASE_PREFIX = 'shadow.';

/** `names` as they are and with {@link RELEASE_PREFIX}. */
export function withPrefixed(names: readonly string[]): readonly string[] {
  return [...names, ...names.map((name) => `${RELEASE_PREFIX}${name}`)];
}

/** An event's name without {@link RELEASE_PREFIX}. */
export function releaseEventName(event: WithPayload): string {
  const name = event.name ?? '';
  return name.startsWith(RELEASE_PREFIX) ? name.slice(RELEASE_PREFIX.length) : name;
}

/**
 * The events after which a project's step runs may read differently (qits-3953): a step failed or
 * `build and test` succeeded (`ReleaseRequestStepChanged`; the states in between are on
 * qits-release's live stream alone, `followRequest`, qits-5566), or its request
 * moved or changed (`ReleaseRequestStateChanged`, `ReleaseRequestChanged`), which can add steps,
 * skip them or change a wait reason. Each in both spellings.
 */
export const RELEASE_STEP_EVENTS = withPrefixed([
  'ReleaseRequestStepChanged',
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
]);

/** Whether `event` is about a step run (`ReleaseRequestStepChanged`, either spelling). */
export function isStepChange(event: WithPayload): boolean {
  return releaseEventName(event) === 'ReleaseRequestStepChanged';
}

/**
 * Whether `event` is one of {@link RELEASE_STEP_EVENTS} and is, or may be, about one of `projects`
 * (none named: any; undefined: nothing is read): a step's event whose publisher could not read its request names no project, and counts.
 */
export function aboutProjectSteps(event: WithPayload, projects: ProjectSet | undefined): boolean {
  if (!projects || !RELEASE_STEP_EVENTS.includes(event.name ?? '')) return false;
  const named = payloadIds(event).project;
  return named === undefined || someMayBeIn([named], projects);
}

/**
 * Whether `event` can change the one step run `stepRunId` of request `requestQualifiedId`: a change of
 * that step (`stepRunId`), or any event of its request (`mayNameRequest`), which can move its wait.
 */
export function aboutStep(
  event: WithPayload,
  ids: { readonly stepRunId?: string; readonly requestQualifiedId?: string },
): boolean {
  if (!RELEASE_STEP_EVENTS.includes(event.name ?? '')) return false;
  if (isStepChange(event) && ids.stepRunId && payloadField(event, 'stepRunId') === ids.stepRunId) {
    return true;
  }
  return mayNameRequest(event, ids.requestQualifiedId);
}
