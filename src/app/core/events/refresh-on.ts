import { assertInInjectionContext, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  buffer,
  connect,
  debounceTime,
  exhaustMap,
  filter,
  race,
  startWith,
  take,
  timer,
  type Subscription,
} from 'rxjs';
import type { QitsDomainEvent } from '@qits/angular';
import { DomainEvents, type DomainEvent } from './domain-events';
import { heldWhileHidden, PageVisibility } from './page-visibility';

/** How long a burst of domain events waits before a subscriber reads again: at most once a second. */
export const REFRESH_DEBOUNCE_MS = 1_000;

/**
 * The longest a burst waits for that pause, from its first event: while events keep coming a
 * subscriber reads again every 3 s (qits-5573). A longer `debounceMs` is its own limit.
 */
export const REFRESH_LONGEST_WAIT_MS = 3_000;

/**
 * The ids an event's payload names, read once per event so a subscriber can narrow by them. Each is
 * a string (a number, such as a slot's row id, is read as its string), absent when the payload does
 * not name it. qits-events' payloads spell some ids two ways; each field says which it reads.
 */
export interface PayloadIds {
  /**
   * The project the event is about: its slug (`projectSlug`, else a `projectId` that is itself the
   * slug), or its UUID where the event names nothing else (`project-ref.ts` compares it).
   */
  readonly project?: string;
  /** `releaseRequestId`. */
  readonly releaseRequestId?: string;
  /** `runId`: a CI run. */
  readonly runId?: string;
  /** `workQualifiedId`: an agent's work item (`<slug>-<n>`), as qits-workspaces names it (qits-4912). */
  readonly workQualifiedId?: string;
  /** `agentId`. */
  readonly agentId?: string;
  /** `workspaceId`: a workspace slot's row id. */
  readonly workspaceId?: string;
  /** `deploymentId`. */
  readonly deploymentId?: string;
  /** `runnerId`. */
  readonly runnerId?: string;
  /**
   * Every item a qits-projects event names, by its qualified id: `qualifiedId`, and each of
   * `entities[].qualifiedId` (`EntityTransitioned` moves several at once and names them only there).
   */
  readonly qualifiedIds: readonly string[];
  /** Every project the event names, as `project`: its own, and each of its `entities[]`'. */
  readonly projects: readonly string[];
}

/**
 * What the payload readers take: a `DomainEvent`, or the same event as a `qitsResource`'s
 * `refreshOn.when` sees it (`QitsDomainEvent`, whose `payload` is `unknown`: the library keeps it
 * loose, and `app.config.ts` hands it `DomainEvents`, so it is the JSON string all the same).
 */
export type WithPayload = DomainEvent | QitsDomainEvent;

/** An event's payload as an object; undefined when it has none, or it is not a JSON object. */
export function payloadOf(event: WithPayload): Readonly<Record<string, unknown>> | undefined {
  if (typeof event.payload !== 'string' || !event.payload) return undefined;
  try {
    const payload: unknown = JSON.parse(event.payload);
    return payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** A string or a number, as a string; undefined for anything else. */
const idOf = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;

/** One top-level field of an event's payload: a string or a number, as a string; else undefined. */
export function payloadField(event: WithPayload, key: string): string | undefined {
  return idOf(payloadOf(event)?.[key]);
}

/** The ids `event`'s payload names ({@link PayloadIds}); none when it names none, or is not JSON. */
export function payloadIds(event: WithPayload): PayloadIds {
  return idsOf(payloadOf(event) ?? {});
}

/** The project `holder` (a payload, or one of its `entities[]`) names (`PayloadIds.project`). */
const projectOf = (holder: Readonly<Record<string, unknown>>): string | undefined =>
  idOf(holder['projectSlug']) || idOf(holder['projectId']);

function idsOf(payload: Readonly<Record<string, unknown>>): PayloadIds {
  const entities = Array.isArray(payload['entities'])
    ? payload['entities'].filter(
        (entity): entity is Record<string, unknown> => !!entity && typeof entity === 'object',
      )
    : [];
  const named = (ids: readonly (string | undefined)[]) => [
    ...new Set(ids.filter((id): id is string => id !== undefined)),
  ];
  return {
    project: projectOf(payload),
    releaseRequestId: idOf(payload['releaseRequestId']),
    runId: idOf(payload['runId']),
    workQualifiedId: idOf(payload['workQualifiedId']),
    agentId: idOf(payload['agentId']),
    workspaceId: idOf(payload['workspaceId']),
    deploymentId: idOf(payload['deploymentId']),
    runnerId: idOf(payload['runnerId']),
    qualifiedIds: named(
      [payload, ...entities].map((holder: Readonly<Record<string, unknown>>) =>
        idOf(holder['qualifiedId']),
      ),
    ),
    projects: named([projectOf(payload), ...entities.map(projectOf)]),
  };
}

/** What a subscriber reads again after, and when: one {@link refreshOn} subscription. */
export interface RefreshOnOptions {
  /** The event names that can change what the subscriber holds; narrow, never `*` for staleness. */
  readonly names: readonly string[];
  /**
   * Whether this event is about what the subscriber holds, by its payload ids (the open project,
   * a request, a slot…). Read when the event arrives, so it can read the current scope. Every
   * event of `names` counts when absent.
   */
  readonly when?: (event: DomainEvent, ids: PayloadIds) => boolean;
  /**
   * How long a burst waits after its last event before `refresh` runs; {@link REFRESH_DEBOUNCE_MS}.
   * `refresh` runs at the latest {@link REFRESH_LONGEST_WAIT_MS} after the burst's first event, or
   * `debounceMs` after it when that is longer.
   */
  readonly debounceMs?: number;
  /**
   * Reads again. Handed the burst's events (those `when` let through, oldest first), so it can
   * read one row again when every event names one, and the whole list when one may move the list.
   */
  readonly refresh: (events: readonly DomainEvent[]) => void | Promise<void>;
}

/** {@link refreshOn}, bound to the `DomainEvents` of the injection context it was made in. */
export type RefreshOn = (options: RefreshOnOptions, destroy: DestroyRef) => Subscription;

/**
 * How a store or a page stays current (qits-1270): it reads again after the domain events that
 * can change what it holds, through the app's one stream (`DomainEvents`), never by polling.
 *
 * - Subscribes to `options.names` through `DomainEvents.on`.
 * - Keeps the events `options.when` lets through, handing it each event's {@link payloadIds}.
 * - Waits for a burst to pause (`options.debounceMs`, a second by default: one release sends
 *   several events) and runs `options.refresh` once, with the burst's events. A burst that does
 *   not pause is cut {@link REFRESH_LONGEST_WAIT_MS} after its first event (`options.debounceMs`
 *   when longer); what comes later is the next burst, so no event is lost (qits-5573).
 * - Reads nothing again while the tab is hidden (`document.visibilityState === 'hidden'`,
 *   qits-5108): a burst that ends then is held, and once the tab is shown again `options.refresh`
 *   runs once, with every event held meanwhile (`heldWhileHidden`, `page-visibility.ts`). A tab
 *   that heard nothing while hidden reads nothing on its return.
 * - Stops when `destroy` is destroyed (the injection context's `DestroyRef` when not given).
 * - Always called in an injection context; outside one, use {@link injectRefreshOn}.
 * - On the server it does nothing: `DomainEvents.on` completes empty there.
 *
 * In a component or a service, call it from the constructor (an injection context). In a
 * signalStore method that a page calls later, use {@link injectRefreshOn} in `withMethods` and
 * hand it the page's `DestroyRef`.
 */
export function refreshOn(options: RefreshOnOptions, destroy?: DestroyRef): Subscription {
  assertInInjectionContext(refreshOn);
  return subscribe(
    inject(DomainEvents),
    inject(PageVisibility),
    options,
    destroy ?? inject(DestroyRef),
  );
}

/**
 * {@link refreshOn} for later: called in an injection context (a signalStore's `withMethods`, a
 * service's field), it gives a function that subscribes whenever it is called, until the
 * `DestroyRef` it is handed is destroyed.
 */
export function injectRefreshOn(): RefreshOn {
  assertInInjectionContext(injectRefreshOn);
  const events = inject(DomainEvents);
  const page = inject(PageVisibility);
  return (options, destroy) => subscribe(events, page, options, destroy);
}

function subscribe(
  events: DomainEvents,
  page: PageVisibility,
  { names, when, debounceMs = REFRESH_DEBOUNCE_MS, refresh }: RefreshOnOptions,
  destroy: DestroyRef,
): Subscription {
  return events
    .on(names)
    .pipe(
      filter((event) => !when || when(event, payloadIds(event))),
      // Collects the burst until it pauses or has waited the longest, so `refresh` sees every event it answers.
      connect((burst) =>
        burst.pipe(
          buffer(
            // One wait per burst: it starts with the first event and ends by a pause or the limit.
            burst.pipe(
              exhaustMap(() =>
                race(
                  burst.pipe(startWith(undefined), debounceTime(debounceMs)),
                  timer(Math.max(REFRESH_LONGEST_WAIT_MS, debounceMs)),
                ).pipe(take(1)),
              ),
            ),
          ),
        ),
      ),
      filter((burst) => burst.length > 0),
      // A hidden tab reads nothing again; it reads once when shown, if it heard anything.
      heldWhileHidden<DomainEvent>(page),
      takeUntilDestroyed(destroy),
    )
    .subscribe((burst) => void refresh(burst));
}
