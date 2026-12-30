import { isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';
import { QitsApiError, qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import type { NodeMirrorSummary } from './nodes.consumes';
import { followNodes, nodesRefresh } from './nodes-live';
import { READ_FORBIDDEN } from './nodes-refusals';
import { MIRROR_LIST } from './nodes.operations';

/**
 * Every node's mirror, as the Nodes overview shows it (qits-5792). One call answers all nodes.
 * A page provides its own, so nothing is read while no such page is open.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`) tells of mirror changes, and
 * without it `NODES_EVENTS` do. The page's Refresh reads the same (`reload`).
 *
 * A read again that fails leaves the last answer, and `problem` says so.
 */
@Injectable()
export class NodeMirrorsRead {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly live = followNodes();

  readonly resource = qitsResource(
    readSettled(MIRROR_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: nodesRefresh(this.live),
      showsReloadError: true,
    },
  );

  /** The last answer: kept when a read again fails, whatever its status. */
  private readonly last = linkedSignal<
    readonly NodeMirrorSummary[] | undefined,
    readonly NodeMirrorSummary[] | null
  >({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (answer, previous) => answer ?? previous?.value ?? null,
  });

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

  /** That the mirrors could not be read, in one line for the page; null when they could. */
  readonly problem = computed((): string | null => {
    const failure = this.failure();
    if (failure === undefined) return null;
    const again = this.last()
      ? 'The mirrors could not be read again. The last ones are shown.'
      : 'The mirrors could not be read.';
    return failure instanceof QitsApiError && failure.status === 403
      ? `${again} ${READ_FORBIDDEN}`
      : again;
  });

  constructor() {
    followChanged(this.live, this.resource);
    // An answer is kept when it comes, not when the page first shows a value of it.
    effect(() => void this.last());
  }

  /** The node named `target` with its mirror; undefined when no answer has it. */
  of(target: string): NodeMirrorSummary | undefined {
    return this.last()?.find((entry) => entry.node.target === target);
  }

  reload(): void {
    this.resource.reload();
  }
}
