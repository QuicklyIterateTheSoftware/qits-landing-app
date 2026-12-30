import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsApiError, qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { PageVisibility } from '$core/events/page-visibility';
import { pollWhile } from '$core/events/poll-while';
import { answerAge } from './answer-age';
import {
  NODE_RESOURCES_POLL_MS,
  NOT_KNOWN,
  resourcesView,
  type NodeResourcesView,
} from './node-resources';
import type { NodeResourcesEntry } from './nodes.consumes';
import { followNodes, nodesRefresh } from './nodes-live';
import { READ_FORBIDDEN } from './nodes-refusals';
import { NODE_RESOURCES } from './nodes.operations';

/**
 * The memory, CPU and storage of the nodes, as a page of the Nodes UI shows them (qits-5331). One
 * call answers all nodes, for the overview and for one node's page. A page provides its own, so
 * nothing is read while no such page is open.
 *
 * Staleness (qits-1270): the agents send new values every 15 s and no event announces them, so while
 * the page is visible `NODE_RESOURCES` is read again as often (`pollWhile`), and once when the tab is
 * shown again. A change of the nodes reads it again too (`followNodes`, without the stream
 * `NODES_EVENTS`), since one may have joined or gone, and so does the page's Refresh (`reload`).
 *
 * A read again that fails leaves the last values, and `problem` says so. They do not stay current:
 * each attempt, also one that fails or gets no answer, counts their age anew (`resourcesView`), so
 * they turn out of date at most one poll after their minute is over.
 */
@Injectable()
export class NodeResourcesRead {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly live = followNodes();

  readonly resource = qitsResource(
    readSettled(NODE_RESOURCES, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: nodesRefresh(this.live),
      showsReloadError: true,
    },
  );

  /** The last answer and its age. */
  private readonly last = answerAge(() =>
    this.resource.hasValue() ? this.resource.value() : undefined,
  );

  /** Why the last finished read failed, undefined when it did not. A read under way keeps it. */
  private readonly failure = linkedSignal<
    { readonly pending: boolean; readonly error: unknown },
    unknown
  >({
    source: () => ({
      pending: this.resource.isLoading(),
      error:
        this.resource.status() === 'error' ? this.resource.error() : this.resource.reloadError(),
    }),
    computation: ({ pending, error }, previous) => (pending ? previous?.value : error),
  });

  private readonly views = computed((): ReadonlyMap<string, NodeResourcesView> => {
    const passed = this.last.passed();
    return new Map(
      (this.last.nodes() ?? []).map((entry) => [entry.target, resourcesView(entry, passed)]),
    );
  });

  /** Whether the first read is still under way: nothing can be said yet. */
  private readonly loading = computed(() => !this.last.nodes() && this.failure() === undefined);

  /** That the values could not be read, in one line for the page; null when they could. */
  readonly problem = computed((): string | null => {
    const failure = this.failure();
    if (failure === undefined) return null;
    const again = this.last.nodes()
      ? 'Memory, CPU and storage could not be read again. The last values are shown.'
      : 'Memory, CPU and storage could not be read.';
    return failure instanceof QitsApiError && failure.status === 403
      ? `${again} ${READ_FORBIDDEN}`
      : again;
  });

  constructor() {
    followChanged(this.live, this.resource);
    pollWhile({
      active: () => true,
      everyMs: NODE_RESOURCES_POLL_MS,
      refresh: () => this.reload(),
    });
    inject(PageVisibility)
      .shown.pipe(takeUntilDestroyed())
      .subscribe(() => this.reload());
  }

  /** The values of the node named `target`; undefined when no answer has it. */
  of(target: string): NodeResourcesView | undefined {
    return this.views().get(target);
  }

  /** The values to show of the node named `target`; undefined when it has none. */
  entry(target: string): NodeResourcesEntry | undefined {
    const view = this.of(target);
    return view?.state === 'missing' ? undefined : view?.entry;
  }

  /** What to say of the node named `target` that has no values to show. */
  absence(target: string): string {
    if (this.of(target)) return 'nothing received yet';
    return this.loading() ? '–' : NOT_KNOWN;
  }

  reload(): void {
    this.last.count();
    this.resource.reload();
  }
}
