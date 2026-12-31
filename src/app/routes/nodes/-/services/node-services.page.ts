import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { exit, outcomes, QitsExit, qitsResource } from '@qits/angular';
import { map } from 'rxjs';
import { ActiveSwarmNodes } from '$core/nodes/active-swarm-nodes';
import { isPending, swarmBlocks, swarmHasNode, unreportedNodes } from '$core/nodes/node-services';
import { followChanged, readSettled } from '$core/events/live-changes';
import { SERVICE_EVENTS } from '$core/nodes/nodes-events';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import { ORPHAN_LIST, SERVICE_LIST, SWARM_LIST } from '$core/nodes/nodes.operations';
import { pollServices } from '$core/nodes/poll-services';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { SwarmServices } from '$patterns/nodes/swarm-services/swarm-services';
import { UnreportedNode } from '$patterns/nodes/unreported-node/unreported-node';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The services in the Docker swarms of the nodes, at `/nodes/-/services` (qits-5769; `-` is no node's
 * name; nodes-control's contract §16): one block for each swarm (`app-swarm-services`), with what the
 * control service runs in it and what it does not, optionally filtered to a single node via
 * `?node=<target>` (qits-6098). A node that says it is in a swarm while no swarm has it is named, as
 * its services are missing here. The page only shows: whoever requested a service changes it.
 *
 * Four reads, all nodes-control's, make the page, so they load and fail as one. The node list is
 * shared with the Nodes sidebar through `ActiveSwarmNodes`.
 *
 * Staleness (qits-1270): nodes-control announces no change of a service, so the page polls while it is
 * visible: every 15 s, every 5 s while a change is under way (`pollServices`). `SERVICE_EVENTS`
 * and a change of the nodes (`followNodes`) read at once. When nodes-control does not answer, the last
 * answer stays, and the shell says so.
 */
@Component({
  selector: 'app-node-services-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsExit,
    Spinner,
    SwarmServices,
    UnreportedNode,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout [title]="pageTitle()" [actions]="actions">
        <p class="mt-0 mb-4 max-w-[48rem] text-sm text-fg-soft">
          Programs that run in a Docker swarm: a group of machines that decides itself on which of
          them a program runs. Whoever requested a service changes it, not this page.
        </p>
        @if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The services could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            @for (node of unreported(); track node.target) {
              <app-unreported-node class="mb-3" [node]="node" [read]="nodes" />
            }
            @if (blocks().length) {
              <div class="grid grid-cols-[minmax(0,1fr)] gap-10">
                @for (block of blocks(); track block.id) {
                  <app-swarm-services
                    [id]="block.id"
                    [swarm]="block.swarm"
                    [services]="block.services"
                    [orphans]="block.orphans"
                  />
                }
              </div>
            } @else if (selectedNode(); as target) {
              @if (!unreported().length) {
                <p uiEmptyText class="m-0 text-sm text-fg-muted">
                  No active Docker swarm is known for {{ target }}.
                  <a class="text-accent" [qitsExit]="clearFilter.all" [exitCurrent]="null"
                    >See all services</a
                  >
                </p>
              }
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted">
                No swarm of the nodes is known here, so there is no service to show.
              </p>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeServicesPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly activeSwarmNodes = inject(ActiveSwarmNodes);
  private readonly live = followNodes();
  private readonly params = () => (this.browser ? {} : undefined);
  private readonly refresh = { refreshOn: nodesRefresh(this.live, SERVICE_EVENTS, 1_000) };

  protected readonly clearFilter = outcomes('clear-node-services-filter', {
    all: exit('nodes/-/services'),
  });

  protected readonly selectedNode = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => {
        const target = params.get('node')?.trim();
        return target ? target : null;
      }),
    ),
    { initialValue: this.route.snapshot.queryParamMap.get('node')?.trim() || null },
  );

  protected readonly pageTitle = computed(() => {
    const target = this.selectedNode();
    return target ? `Services on ${target}` : 'Services';
  });

  protected readonly swarms = qitsResource(
    readSettled(SWARM_LIST, this.live),
    this.params,
    this.refresh,
  );
  protected readonly services = qitsResource(
    readSettled(SERVICE_LIST, this.live),
    this.params,
    this.refresh,
  );
  protected readonly orphans = qitsResource(
    readSettled(ORPHAN_LIST, this.live),
    this.params,
    this.refresh,
  );
  protected readonly nodes = this.activeSwarmNodes.resource;
  private readonly reads = [this.swarms, this.services, this.orphans, this.nodes] as const;

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly forbidden = computed(() => this.reads.some((read) => readForbidden(read)));

  /** The four reads as one: failed when one is, loaded once all are. */
  protected readonly state = computed((): LoadState => {
    const states = this.reads.map((read) => loadState(read));
    if (states.includes('error')) return 'error';
    return states.every((state) => state === 'loaded') ? 'loaded' : 'loading';
  });

  private readonly serviceRows = computed(() =>
    this.services.hasValue() ? (this.services.value() ?? []) : [],
  );
  private readonly swarmRows = computed(() =>
    this.swarms.hasValue() ? (this.swarms.value() ?? []) : [],
  );
  protected readonly blocks = computed(() => {
    const all = swarmBlocks(
      this.swarmRows(),
      this.serviceRows(),
      this.orphans.hasValue() ? (this.orphans.value() ?? []) : [],
    );
    const target = this.selectedNode();
    if (!target) return all;
    return all.filter((block) => block.swarm !== undefined && swarmHasNode(block.swarm, target));
  });
  protected readonly unreported = computed(() => {
    const all = unreportedNodes(this.activeSwarmNodes.nodes(), this.swarmRows());
    const target = this.selectedNode();
    return target ? all.filter((node) => node.target === target) : all;
  });

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.reload() },
  ];

  constructor() {
    for (const read of [this.swarms, this.services, this.orphans]) followChanged(this.live, read);
    pollServices(this.reads, () => this.serviceRows().some(isPending));
  }

  protected reload(): void {
    for (const read of this.reads) read.reload();
  }
}
