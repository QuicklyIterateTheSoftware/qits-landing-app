import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsApiError, qitsResource } from '@qits/angular';
import { PageVisibility } from '$core/events/page-visibility';
import { pollWhile } from '$core/events/poll-while';
import { loadState } from '$core/resources/load-state';
import { PUBLIC_EDGE } from './deployments.operations';
import { PUBLIC_EDGE_EVENTS, PUBLIC_EDGE_POLL_MS } from './public-edge';

/**
 * What the public ingress serves, as the Public page shows it (qits-5261). The page provides its own,
 * so nothing is read while it is closed.
 *
 * Staleness (qits-1270): no event announces what the edge does (a service that disconnects, a
 * request), so while the page is visible `PUBLIC_EDGE` is read again every 30 s (`pollWhile`), and
 * once when the tab is shown again. What is declared and deployed follows `PUBLIC_EDGE_EVENTS`. The
 * page's Refresh reads the same (`reload`).
 */
@Injectable()
export class PublicEdgeRead {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly resource = qitsResource(PUBLIC_EDGE, () => (this.browser ? {} : undefined), {
    refreshOn: { names: PUBLIC_EDGE_EVENTS },
    showsReloadError: true,
  });

  /**
   * The last answer of qits-deployments: a read again that fails leaves it here (`reloadError`), but
   * for a 404.
   */
  readonly last = computed(() =>
    this.resource.hasValue() ? (this.resource.value() ?? null) : null,
  );
  readonly state = computed(() => loadState(this.resource));

  /** Why qits-deployments could not be read the last time, undefined when it could. */
  private readonly failure = computed(() =>
    this.resource.status() === 'error' ? this.resource.error() : this.resource.reloadError(),
  );
  readonly failed = computed(() => this.failure() !== undefined);

  /** Whether the edge's state is known: it answered when last asked, and that could be read here. */
  readonly known = computed(() => this.last()?.state === 'ok' && !this.failed());

  /** Whether the viewer's roles may not read it. */
  readonly forbidden = computed(() => {
    const error = this.failure();
    return error instanceof QitsApiError && error.status === 403;
  });

  constructor() {
    pollWhile({
      active: () => true,
      everyMs: PUBLIC_EDGE_POLL_MS,
      refresh: () => this.reload(),
    });
    inject(PageVisibility)
      .shown.pipe(takeUntilDestroyed())
      .subscribe(() => this.reload());
  }

  reload(): void {
    this.resource.reload();
  }
}
