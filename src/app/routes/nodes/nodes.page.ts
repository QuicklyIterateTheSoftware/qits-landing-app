import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { isGateway, LINK_LABELS, type NodeLink, suggestionOf, wayOf } from '$core/nodes/node-links';
import { maintenanceTitle } from '$core/nodes/node-maintenance';
import { NodeMirrorsRead } from '$core/nodes/node-mirrors-read';
import { NodeNetwork } from '$core/nodes/node-network';
import { cpuBadge } from '$core/nodes/node-resources';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import { describeConflict } from '$core/nodes/node-subnets';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import { READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type { NodeEntry } from '$core/nodes/nodes.consumes';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ConnectDialog, type ConnectRequest } from '$patterns/nodes/connect-dialog/connect-dialog';
import { NodeLinks } from '$patterns/nodes/node-links/node-links';
import { NodeList } from '$patterns/nodes/node-list/node-list';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { type GraphLine, type GraphNode, NodeGraph } from '$ui/components/node-graph/node-graph';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** Why a pair is connected as it is, in one sentence, for a line's label. */
function titleOf(link: NodeLink): string {
  const reason = link.problem ? ` ${link.problem}` : '';
  const suggested = link.suggestion ? ` ${suggestionOf(link.suggestion)}` : '';
  return `${link.from} – ${link.to}: ${LINK_LABELS[link.state]}. ${wayOf(link)}${reason}${suggested}`;
}

/**
 * The Nodes UI's first page, at `/nodes` (qits-5015, epic qits-4986): the platform's private network
 * of machines, as a graph from 768px up and as a list at every width. The list does everything the
 * graph does, for the keyboard and for phones.
 *
 * - The graph (`ui-node-graph`): a card per joined node and a line per pair. Pressing a line marks
 *   its row in the list, where it can be changed. Dragging from a card's arrow to another card opens
 *   the dialog (`app-connect-dialog`) for "the first calls the second".
 * - The list: the nodes, then the connections (`app-node-links`) with Accept and Dismiss for a
 *   suggestion, Connect directly, Change and Delete.
 * - The nodes that have not joined, each leading to its invite.
 *
 * Each joined node shows its memory, CPU and storage in the list, and its CPU in the graph
 * (qits-5331), and the subnet of its swarm in the list (qits-5336). A node whose subnets conflict with
 * others is marked in both, with every conflict in words. When the values or the subnets cannot be
 * read, one line says so and the rest of the page stays.
 *
 * A node in maintenance is marked in both, with its end and reason (qits-5349).
 *
 * What it reads, and what keeps it fresh: `NodeNetwork`, `NodeResourcesRead` for the values and
 * `NodeSubnetsRead` for the subnets.
 */
@Component({
  selector: 'app-nodes-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    ConnectDialog,
    EmptyText,
    LoadFailure,
    NodeGraph,
    NodeLinks,
    NodeList,
    PageLayoutComponent,
    QitsExit,
    Spinner,
  ],
  providers: [NodeNetwork, NodeResourcesRead, NodeSubnetsRead, NodeMirrorsRead],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[96rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Nodes" [actions]="actions">
        <p class="mt-0 mb-4 max-w-[60rem] text-sm text-fg-soft">
          The machines of the platform’s private network. Two nodes reach each other through a
          gateway, a node with a public address, or directly once a direct connection is defined.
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
            message="The nodes could not be read."
            [class.hidden]="network.state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner
            [state]="network.state()"
            class="min-h-16"
            [class.hidden]="network.state() === 'error'"
          >
            @if (network.joined().length > 0) {
              <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
                <section class="hidden min-w-0 md:block" aria-label="Graph">
                  <ui-node-graph
                    [nodes]="cards()"
                    [lines]="lines()"
                    [open]="opening.node"
                    [picked]="picked()"
                    (pick)="picked.set($event)"
                    (draw)="connect($event.from, $event.to)"
                  />
                  <p class="mt-2 mb-0 text-xs text-fg-muted">
                    Press a line to see and change it in the list. To connect two nodes directly,
                    drag from the arrow of the one that calls to the other.
                  </p>
                </section>

                <div class="grid min-w-0 gap-6">
                  <section aria-labelledby="nodes-heading">
                    <h2 id="nodes-heading" class="m-0 mb-2 text-base font-semibold">
                      In the network
                    </h2>
                    @if (resources.problem(); as problem) {
                      <p
                        class="mt-0 mb-2 text-sm text-warning-strong"
                        role="status"
                        data-resources-problem
                      >
                        {{ problem }}
                      </p>
                    }
                    @if (subnets.problem(); as problem) {
                      <p
                        class="mt-0 mb-2 text-sm text-warning-strong"
                        role="status"
                        data-subnets-problem
                      >
                        {{ problem }}
                      </p>
                    }
                    @if (mirrors.problem(); as problem) {
                      <p
                        class="mt-0 mb-2 text-sm text-warning-strong"
                        role="status"
                        data-mirrors-problem
                      >
                        {{ problem }}
                      </p>
                    }
                    <app-node-list label="In the network" [nodes]="network.joined()" />
                  </section>

                  <section aria-labelledby="links-heading">
                    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h2 id="links-heading" class="m-0 text-base font-semibold">Connections</h2>
                      @if (network.joined().length > 1) {
                        <ui-action-button [action]="connectTwo" />
                      }
                    </div>
                    <ui-load-failure
                      message="The connections could not be read."
                      [class.hidden]="network.linksState() !== 'error'"
                      (retry)="network.reload()"
                    />
                    <ui-spinner
                      class="min-h-12"
                      [state]="network.linksState()"
                      [class.hidden]="network.linksState() === 'error'"
                    >
                      @if (network.unread().length > 0) {
                        <p class="mt-0 mb-2 text-sm text-warning-strong" role="status">
                          The paths of {{ network.unread().join(', ') }} could not be read.
                        </p>
                      }
                      @if (network.links().length > 0) {
                        <app-node-links
                          [links]="network.links()"
                          [picked]="picked()"
                          (connect)="change($event)"
                        />
                      } @else {
                        <p uiEmptyText class="m-0 text-sm text-fg-muted">
                          No node has reported a path to another yet.
                        </p>
                      }
                    </ui-spinner>
                  </section>
                </div>
              </div>
            } @else {
              <div
                uiEmptyText
                class="rounded-md border border-line bg-surface px-4 py-5"
                data-no-nodes
              >
                <h2 class="mt-0 mb-1 text-base font-semibold">No node has joined yet</h2>
                <p class="mt-0 mb-3 max-w-[45rem] text-sm text-fg-soft">
                  To add the first, make an invite for a machine and run its line there. Then record
                  its public address on its page: that makes it a gateway, which the next nodes
                  connect through.
                </p>
                <a
                  class="inline-block rounded-md border border-success bg-success px-3 py-1.5 text-sm text-fg-on-accent no-underline hover:bg-success/90"
                  [qitsExit]="opening.add"
                  >Add the first node</a
                >
              </div>
            }

            @if (network.waiting().length > 0) {
              <section class="mt-8" aria-labelledby="waiting-heading">
                <h2 id="waiting-heading" class="m-0 mb-1 text-base font-semibold">
                  Not joined yet
                </h2>
                <p class="mt-0 mb-2 text-sm text-fg-soft">
                  Nodes whose machine is not in the network.
                </p>
                <app-node-list
                  label="Not joined yet"
                  columns="sm:grid-cols-2 lg:grid-cols-4"
                  [nodes]="network.waiting()"
                />
              </section>
            }

            @if (network.publicEndpoints().length > 0) {
              <section
                class="mt-8"
                aria-labelledby="public-endpoints-heading"
                data-public-endpoints
              >
                <h2 id="public-endpoints-heading" class="m-0 mb-1 text-base font-semibold">
                  Public endpoints
                </h2>
                <p class="mt-0 mb-2 text-sm text-fg-soft">
                  Standalone hosts running the public ingress without WireGuard, Docker or a node
                  agent.
                </p>
                <app-node-list
                  label="Public endpoints"
                  columns="sm:grid-cols-2 lg:grid-cols-4"
                  [nodes]="network.publicEndpoints()"
                />
              </section>
            }
          </ui-spinner>
        }
      </app-page-layout>
      @if (request(); as asked) {
        <app-connect-dialog
          [nodes]="network.joined()"
          [request]="asked"
          (closed)="request.set(null)"
        />
      }
    </div>
  `,
})
export class NodesPage {
  protected readonly network = inject(NodeNetwork);
  protected readonly resources = inject(NodeResourcesRead);
  protected readonly subnets = inject(NodeSubnetsRead);
  protected readonly mirrors = inject(NodeMirrorsRead);

  protected readonly opening = outcomes('open-node', {
    node: exit('nodes/:node'),
    add: exit('nodes/-/add'),
    orphans: exit('nodes/-/orphans'),
  });

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly forbidden = computed(() => readForbidden(this.network.nodes));

  /** The line pressed in the graph, by its pair's key. */
  protected readonly picked = signal<string | null>(null);
  /** What the dialog was opened for. */
  protected readonly request = signal<ConnectRequest | null>(null);

  protected readonly cards = computed((): readonly GraphNode[] =>
    this.network.joined().map((node: NodeEntry) => ({
      name: node.target,
      address: node.address ?? '',
      contact: `last contact ${formatRelativeTime(node.lastContactAt)}`,
      contactTitle: formatInstant(node.lastContactAt),
      gateway: isGateway(node),
      cpu: cpuBadge(this.resources.of(node.target)),
      conflict: this.conflict(node.target),
      maintenance: node.maintenance
        ? `${node.target} is ${maintenanceTitle(node.maintenance)}`
        : null,
    })),
  );
  protected readonly lines = computed((): readonly GraphLine[] =>
    this.network.links().map((link) => ({
      key: link.key,
      from: link.from,
      to: link.to,
      state: link.state,
      label: LINK_LABELS[link.state],
      title: titleOf(link),
    })),
  );

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.reload() },
    {
      label: 'Orphans',
      variant: 'muted',
      outcomes: [this.opening.orphans],
      callback: () => void this.opening.orphans.go(),
    },
    {
      label: 'Add a node',
      variant: 'success',
      outcomes: [this.opening.add],
      callback: () => void this.opening.add.go(),
    },
  ];

  protected readonly connectTwo: Action = {
    label: 'Connect two nodes directly',
    variant: 'muted',
    callback: () => {
      const [one, other] = this.network.joined();
      this.connect(other.target, one.target);
    },
  };

  constructor() {
    this.network.follow(() => null);
  }

  protected reload(): void {
    this.network.reload();
    this.resources.reload();
    this.subnets.reload();
    this.mirrors.reload();
  }

  /** Every conflict of the node's subnets in one text, for its card; null without one. */
  private conflict(target: string): string | null {
    const conflicts = this.subnets.conflictsOf(target).map(describeConflict);
    return conflicts.length ? `Subnet conflict: ${conflicts.join('; ')}` : null;
  }

  /** Opens the dialog for "`from` calls `to`", with the pair's direct connection. */
  protected connect(from: string, to: string): void {
    const direct =
      this.network
        .links()
        .find(
          (link) =>
            link.direct && [link.from, link.to].includes(from) && [link.from, link.to].includes(to),
        )?.direct ?? null;
    this.request.set({ from, to, direct });
  }

  protected change(link: NodeLink): void {
    this.request.set({ from: link.from, to: link.to, direct: link.direct });
  }
}
