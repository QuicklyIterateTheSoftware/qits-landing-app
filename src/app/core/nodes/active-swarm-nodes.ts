import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { SelectedProject } from '$core/projects/selected-project';
import { uiAt } from '$layout/shell/platform-uis';
import { isInSwarm } from './node-services';
import { followNodes, nodesRefresh } from './nodes-live';
import type { NodeSwarmRole } from './nodes.consumes';
import { NODE_SWARM_ROLES } from './nodes.operations';

/**
 * The nodes with an active Docker Swarm (`manager` or `worker`), shared by the Nodes sidebar
 * (`ShellLayout`) and `NodeServicesPage` (qits-6098): one root service holding one `qitsResource`
 * over `NODE_SWARM_ROLES`, read only in the browser while the URL is in the Nodes UI (`uiAt`), so
 * non-Nodes pages issue zero requests and open zero live streams.
 *
 * Staleness (qits-1270, nodes-104): follows nodes-control's live stream (`followNodes(inNodes)`)
 * while in the Nodes UI, falling back to `NODES_EVENTS` (`nodesRefresh`) while no stream answers.
 * While loading or after a failure (403/5xx), `active()` returns `[]` silently.
 */
@Injectable({ providedIn: 'root' })
export class ActiveSwarmNodes {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);

  private readonly inNodes = computed(() => uiAt(this.selected.url()) === 'nodes');
  private readonly live = followNodes(this.inNodes);

  readonly resource = qitsResource(
    readSettled(NODE_SWARM_ROLES, () => this.live()),
    () => (this.browser && this.inNodes() ? {} : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );

  constructor() {
    followChanged(this.live, this.resource);
  }

  /** Every node with its Docker Swarm role, in nodes-control's order; none until answered. */
  readonly nodes = computed((): readonly NodeSwarmRole[] =>
    this.resource.hasValue() ? (this.resource.value() ?? []) : [],
  );

  /** Targets with an active Docker Swarm (`manager` or `worker`), preserving response order. */
  readonly active = computed((): readonly string[] =>
    this.nodes()
      .filter(({ capabilities }) => isInSwarm(capabilities.dockerSwarm))
      .map(({ target }) => target),
  );
}
