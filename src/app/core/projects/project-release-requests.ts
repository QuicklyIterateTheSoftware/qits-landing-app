import { projectRef } from '$core/events/project-ref';
import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import type { LoadState } from '$ui/components/spinner/spinner';
import { isPendingRelease, type ReleaseRequestEntry } from './projects.consumes';
import { PROJECT_RELEASE_REQUESTS } from './projects.operations';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { affectsReleaseRequests, RELEASE_REQUEST_EVENTS } from './release-request-events';
import { SelectedProject } from './selected-project';

/** The events the list follows: the requests' own and their steps', each name once. */
const LIST_EVENTS: readonly string[] = [
  ...new Set<string>([...RELEASE_REQUEST_EVENTS, ...RELEASE_STEP_EVENTS]),
];

/**
 * The open project's release requests, as the shell reads them (qits-2146): the sidebar's Release
 * Requests line (its newest request) and what an agent's wait on a request shows (the agents menu, `app-agent-status`). One root service holding one `qitsResource`
 * over `PROJECT_RELEASE_REQUESTS`, read once the open project is known, in the browser only (the
 * server render has no session to send). A failed read again keeps the requests shown.
 *
 * The lightning menu (handed `resource` by the shell) and the Release Requests page read the same
 * answer from here: one request for all of them.
 *
 * Staleness (qits-1270): the resource's `refreshOn`, `RELEASE_REQUEST_EVENTS` and the step events
 * (`RELEASE_STEP_EVENTS`, qits-3953: a step that starts or ends moves the requests' order and
 * queue) about the open project (`affectsReleaseRequests`: its `projectId`; a deployment while one
 * of its requests is RELEASED) → the requests, debounced 1 s.
 */
@Injectable({ providedIn: 'root' })
export class ProjectReleaseRequests {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The open project's id, in the browser only: the read waits for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.id : undefined,
  );

  /** The open project's release requests. */
  readonly resource = qitsResource(
    PROJECT_RELEASE_REQUESTS,
    () => {
      const projectId = this.projectId();
      return projectId ? { path: { projectId } } : undefined;
    },
    {
      refreshOn: {
        names: LIST_EVENTS,
        when: (event) => {
          const project = projectRef(this.projectId(), this.selected.slug());
          return !!project && affectsReleaseRequests(event, project, this.pending());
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

  /** The read: loading until it answered, an error when the first read failed. */
  readonly state = computed((): LoadState => loadState(this.resource));
}
