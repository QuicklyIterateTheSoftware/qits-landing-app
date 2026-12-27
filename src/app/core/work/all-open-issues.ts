import { isPlatformBrowser } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import type { Subscription } from 'rxjs';
import { injectRefreshOn } from '$core/events/refresh-on';
import { owedReload } from '$core/resources/owed-reload';
import { mayNameIssue, openIssues, readFailed } from './open-issues';
import { WORK_CREATED_EVENTS, WORK_EVENTS, WORK_REFRESH_DEBOUNCE_MS } from './selected-work';
import { OPEN_ISSUES } from './work.operations';
import { OPEN_ISSUES_ONLY } from './work-queries';

/**
 * The OPEN issues of all projects, as the banner's desk icon counts them on every page (qits-2976,
 * qits-5417): one root `qitsResource` over `OPEN_ISSUES` with `archetype=ISSUE&status=OPEN`
 * (`OPEN_ISSUES_ONLY`). It reads in the browser only, once the shell follows it. The Desk page
 * lists the same read, so an event has them read once.
 *
 * Staleness (qits-1270): `follow(destroy)`, while the shell or the Desk page lives: `EntityTransitioned` naming an
 * issue of any project (one resolved) or `EntityCreated` naming one (one raised) → the open issues,
 * read again at most once a second, and once more after a read still on its way (`owedReload`); in
 * a hidden tab, once it is shown again (`refreshOn`, qits-5108). No poll.
 */
@Injectable({ providedIn: 'root' })
export class AllOpenIssues {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly refreshOn = injectRefreshOn();
  private readonly root = inject(DestroyRef);
  private readonly wanted = signal(false);

  /** The one subscription `follow` holds, and how many still follow through it. */
  private following: Subscription | undefined;
  private followers = 0;

  /** The OPEN issues of all projects. */
  readonly resource = qitsResource(
    OPEN_ISSUES,
    () => (this.browser && this.wanted() ? { query: OPEN_ISSUES_ONLY } : undefined),
    { showsReloadError: true },
  );

  /** The OPEN issues last read; none before the read answered or when it failed ({@link failed}). */
  readonly issues = computed(() =>
    openIssues(this.resource.hasValue() ? (this.resource.value()?.entities ?? []) : []),
  );

  /** Whether more issues are open than the service listed. */
  readonly truncated = computed(
    () => this.resource.hasValue() && this.resource.value()?.truncated === true,
  );

  /** Whether the last read failed: how many issues are open is not known then. */
  readonly failed = computed(() => readFailed(this.resource));

  /** Reads the open issues again; a read on its way gets one more after it. */
  readonly reload = owedReload(this.resource);

  /** Reads the open issues, and keeps them current while `destroy` lives. */
  follow(destroy: DestroyRef): void {
    this.wanted.set(true);
    this.followers++;
    this.following ??= this.refreshOn(
      {
        names: [...WORK_EVENTS, ...WORK_CREATED_EVENTS],
        debounceMs: WORK_REFRESH_DEBOUNCE_MS,
        when: mayNameIssue,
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
