import { isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';
import { QitsApiError, qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { conflictsOf } from './node-subnets';
import type { NodeSubnetsEntry, SubnetConflictEntry, SubnetsAnswer } from './nodes.consumes';
import { followNodes, nodesRefresh } from './nodes-live';
import { READ_FORBIDDEN } from './nodes-refusals';
import { SUBNET_LIST } from './nodes.operations';

const NO_CONFLICTS: readonly SubnetConflictEntry[] = [];

/**
 * The Docker subnets of the nodes, as a page of the Nodes UI shows them (qits-5336). One call answers
 * all nodes. A page provides its own, so nothing is read while no such page is open.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`) tells of subnets, settings and
 * the progress of a switch, and without it `NODES_EVENTS` do, so nothing polls. The page's Refresh
 * and a change made here read the same (`reload`).
 *
 * A read again that fails leaves the last answer, and `problem` says so.
 */
@Injectable()
export class NodeSubnetsRead {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly live = followNodes();

  readonly resource = qitsResource(
    readSettled(SUBNET_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: nodesRefresh(this.live),
      showsReloadError: true,
    },
  );

  /** The last answer: kept when a read again fails, whatever its status. */
  private readonly last = linkedSignal<SubnetsAnswer | undefined, SubnetsAnswer | null>({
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

  /** Every conflict between swarms and switches; none while nothing is read. */
  readonly conflicts = computed(() => this.last()?.conflicts ?? NO_CONFLICTS);

  /** A free subnet for the next swarm; null when none is free or nothing is read. */
  readonly suggested = computed(() => this.last()?.suggested ?? null);

  /** That the subnets could not be read, in one line for the page; null when they could. */
  readonly problem = computed((): string | null => {
    const failure = this.failure();
    if (failure === undefined) return null;
    const again = this.last()
      ? 'The subnets could not be read again. The last ones are shown.'
      : 'The subnets could not be read.';
    return failure instanceof QitsApiError && failure.status === 403
      ? `${again} ${READ_FORBIDDEN}`
      : again;
  });

  constructor() {
    followChanged(this.live, this.resource);
    // An answer is kept when it comes, not when the page first shows a value of it.
    effect(() => void this.last());
  }

  /** The node named `target` with its subnets; undefined when no answer has it. */
  of(target: string): NodeSubnetsEntry | undefined {
    return this.last()?.nodes.find((entry) => entry.node.target === target);
  }

  /** The conflicts that name the node `target`. */
  conflictsOf(target: string): readonly SubnetConflictEntry[] {
    return conflictsOf(target, this.conflicts());
  }

  reload(): void {
    this.resource.reload();
  }
}
