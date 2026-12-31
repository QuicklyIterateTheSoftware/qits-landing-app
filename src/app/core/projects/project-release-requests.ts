import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { loadState } from '$core/resources/load-state';
import type { LoadState } from '$ui/components/spinner/spinner';
import { isPendingRelease, type ReleaseRequestEntry } from './projects.consumes';
import { PROJECT_RELEASE_REQUESTS } from './projects.operations';
import { followPlaces } from '$core/release/live-places';
import { followProjects } from '$core/release/release-live';
import { releaseEventName, RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { affectsReleaseRequests, RELEASE_REQUEST_EVENTS } from './release-request-events';
import { projectQuery, ProjectScope, sameProjects, type ProjectSet } from './project-scope';

/** Empty set means all projects, shared across root pages outside `/work`, `/releases`, and `/projects/:slug`. */
const ALL_PROJECTS: ProjectSet = [];

/**
 * The events the list follows: the requests' own and their steps', each name once. Beside the live
 * stream only `ReleaseRequestStateChanged` reads it; the others are for a qits-release without one.
 */
const LIST_EVENTS: readonly string[] = [
  ...new Set<string>([...RELEASE_REQUEST_EVENTS, ...RELEASE_STEP_EVENTS]),
];

/**
 * The release requests of the projects the page is of (`ProjectScope`, qits-5892: the open project, or
 * those the filter of `/work` and `/releases` chose, or all — falling back to all projects across root
 * navigation outside `/work`, `/releases`, and `/projects/:slug`, qits-6087), as the shell reads them
 * (qits-2146): the lightning menu, the sidebar's Releases line (its newest request) and what an agent's
 * wait on a request shows (the agents menu, `app-agent-status`). One root service holding one
 * `qitsResource` over `PROJECT_RELEASE_REQUESTS`, one request however many projects, in the browser
 * only (the server render has no session to send). A failed read again keeps the requests shown.
 *
 * The lightning menu (handed `resource` by the shell) and the Release Requests page read the same
 * answer from here: one request for all of them.
 *
 * Staleness (qits-5566): the projects' live stream of qits-release (`followProjects`), one for the
 * tab. It names the requests that changed or moved in the queue; while a list of them is open
 * (`showPlaces`: the lightning menu, the Release Requests page) their places alone are read and put
 * on the rows (`followPlaces`). The list is read again when the stream is ready again, names a
 * request it lacks or one that ended, and on `ReleaseRequestStateChanged` of one of them: a state,
 * an approval and a version are in no place.
 *
 * While there is no stream (`isAway`: an older qits-release, or one that does not answer): the
 * resource's `refreshOn` (qits-1270), `RELEASE_REQUEST_EVENTS` and `RELEASE_STEP_EVENTS` about
 * them (`affectsReleaseRequests`; a deployment while one of their requests is RELEASED) → the
 * requests, debounced 1 s.
 */
@Injectable({ providedIn: 'root' })
export class ProjectReleaseRequests {
  private readonly scope = inject(ProjectScope);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /**
   * The projects whose requests are read (none named: all); undefined on the server render, or while
   * named projects wait for the project list or include an unknown slug. Root pages outside `/work`,
   * `/releases`, and `/projects/:slug` (`scope.projects() === undefined`) fall back to all projects.
   */
  readonly projects = computed(
    (): ProjectSet | undefined => {
      if (!this.browser) return undefined;
      if (this.scope.projects() === undefined) return ALL_PROJECTS;
      return this.scope.asked();
    },
    { equal: sameProjects },
  );

  /** Their one live stream. */
  private readonly live = followProjects(this.projects);

  /** Their release requests, in one queue. */
  readonly resource = qitsResource(
    readSettled(PROJECT_RELEASE_REQUESTS, () => this.live()),
    () => {
      const projects = this.projects();
      return projects && { query: projectQuery(projects) };
    },
    {
      refreshOn: {
        names: LIST_EVENTS,
        when: (event) => {
          const projects = this.projects();
          return (
            !!projects &&
            (isAway(this.live()) || releaseEventName(event) === 'ReleaseRequestStateChanged') &&
            affectsReleaseRequests(event, projects, this.pending())
          );
        },
      },
    },
  );

  /** Every request of the answer, in qits-release's order (the order work runs); none until it answered. */
  readonly requests = computed((): readonly ReleaseRequestEntry[] =>
    this.resource.hasValue() ? (this.resource.value()?.requests ?? []) : [],
  );

  /** The ones still open ({@link isPendingRelease}), in the same order. */
  readonly pending = computed(() => this.requests().filter(isPendingRelease));

  /** How many lists of the requests are open, each with their places. */
  private readonly placesShown = signal(0);

  constructor() {
    followPlaces<ReleaseRequestEntry>(this.live, {
      projects: this.projects,
      resource: this.resource,
      rows: () => (this.resource.hasValue() ? (this.resource.value()?.requests ?? []) : undefined),
      put: (requests) => this.resource.set({ ...this.resource.value(), requests }),
      shown: () => this.placesShown() > 0,
      takesNew: true,
    });
  }

  /** Keeps the requests' places current until the answered function is called. */
  showPlaces(): () => void {
    this.placesShown.update((n) => n + 1);
    let shown = true;
    return () => {
      if (shown) this.placesShown.update((n) => n - 1);
      shown = false;
    };
  }

  /** The read: loading until it answered, an error when the first read failed or none can be made. */
  readonly state = computed((): LoadState => {
    if (this.scope.projects() === undefined) return loadState(this.resource);
    const scope = this.scope.state();
    return scope === 'loaded' ? loadState(this.resource) : scope;
  });
}
