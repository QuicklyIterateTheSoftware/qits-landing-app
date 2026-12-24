import { isPlatformBrowser } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import type { Subscription } from 'rxjs';
import { someMayBeProject } from '$core/events/project-ref';
import { injectRefreshOn } from '$core/events/refresh-on';
import { SelectedProject } from '$core/projects/selected-project';
import { owedReload } from '$core/resources/owed-reload';
import { openIssues } from './open-issues';
import { WORK_CREATED_EVENTS, WORK_EVENTS, WORK_REFRESH_DEBOUNCE_MS } from './selected-work';
import { OPEN_ISSUES } from './work.operations';
import { OPEN_ISSUES_ONLY } from './work-queries';

/**
 * The open project's OPEN issues, as the banner's desk icon counts them (qits-2976, qits-5108): one
 * root `qitsResource` over `OPEN_ISSUES` with `archetype=ISSUE&status=OPEN` (`OPEN_ISSUES_ONLY`),
 * the few entries the badge counts, in place of the project's whole work, which the shell read for
 * it on every page of a project before. It reads in the browser only, once the shell follows it.
 * The count still narrows the answer to the OPEN issues (`openIssues`), as the Desk page lists them.
 *
 * Staleness (qits-1270): `follow(destroy)`, while the shell lives: `EntityTransitioned` naming the
 * open project in one of its `entities[].projectId` (an issue resolved) or `EntityCreated` naming it
 * as its `projectId` (an issue raised) → the open issues, read again at most once a second, and once
 * more after a read still on its way (`owedReload`); in a hidden tab, once it is shown again
 * (`refreshOn`, qits-5108). No poll.
 */
@Injectable({ providedIn: 'root' })
export class ProjectOpenIssues {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly refreshOn = injectRefreshOn();
  private readonly root = inject(DestroyRef);
  private readonly wanted = signal(false);

  /** The one subscription `follow` holds, and how many still follow through it. */
  private following: Subscription | undefined;
  private followers = 0;

  /** The open project's OPEN issues. */
  readonly resource = qitsResource(OPEN_ISSUES, () => {
    const project = this.browser && this.wanted() ? this.selected.project()?.slug : undefined;
    return project ? { path: { project }, query: OPEN_ISSUES_ONLY } : undefined;
  });

  /** How many OPEN issues the project has: 0 before the read answered or when it failed. */
  readonly count = computed(
    () =>
      openIssues(this.resource.hasValue() ? (this.resource.value()?.entities ?? []) : []).length,
  );

  /** Reads the open issues again; a read on its way gets one more after it. */
  private readonly reload = owedReload(this.resource);

  /** Reads the open project's open issues, and keeps them current while `destroy` lives. */
  follow(destroy: DestroyRef): void {
    this.wanted.set(true);
    this.followers++;
    this.following ??= this.refreshOn(
      {
        names: [...WORK_EVENTS, ...WORK_CREATED_EVENTS],
        debounceMs: WORK_REFRESH_DEBOUNCE_MS,
        when: (_, ids) => someMayBeProject(ids.projects, this.selected.project()?.slug),
        refresh: () => this.reload(),
      },
      this.root,
    );
    destroy.onDestroy(() => {
      if (--this.followers > 0) return;
      this.following?.unsubscribe();
      this.following = undefined;
    });
  }
}
