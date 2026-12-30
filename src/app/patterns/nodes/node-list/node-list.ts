import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { isGateway, isPublicEndpoint } from '$core/nodes/node-links';
import { NodeMirrorsRead } from '$core/nodes/node-mirrors-read';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import { NodeNetwork } from '$core/nodes/node-network';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import type { NodeEntry } from '$core/nodes/nodes.consumes';
import { utcMinute } from '$core/projects/release-requests';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { InMaintenance } from '$patterns/nodes/in-maintenance/in-maintenance';
import { NodeHealth } from '$patterns/nodes/node-health/node-health';
import { NodeMirrorSummaryLine } from '$patterns/nodes/node-mirror/node-mirror-summary';
import { NodeSwarmSubnet } from '$patterns/nodes/node-swarm-subnet/node-swarm-subnet';
import { NodeUsage } from '$patterns/nodes/node-usage/node-usage';
import { Chip } from '$ui/components/chip/chip';

/**
 * Nodes as a list (qits-5015): of one that joined what its card in the graph shows (name, address,
 * last contact, whether it is a gateway) and its CPU, memory and storage
 * (`app-node-usage`, qits-5331), the subnet of its swarm and its conflicts (`app-node-swarm-subnet`,
 * qits-5336); a node in maintenance says so with its end and reason (qits-5349), and one that gets no new containers why (nodes-145); of a target that has not joined its invite, if any. Each name opens the node's
 * page.
 *
 * It reads nothing itself: the page provides `NodeNetwork`, `NodeResourcesRead` and `NodeSubnetsRead`,
 * whose comments say what keeps them fresh. Values that are out of date say so with their age.
 */
@Component({
  selector: 'app-node-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    InMaintenance,
    NodeHealth,
    NodeMirrorSummaryLine,
    NodeSwarmSubnet,
    NodeUsage,
    QitsEntity,
    QitsExit,
    QitsField,
  ],
  host: { class: 'block' },
  template: `
    <ul class="m-0 grid list-none gap-2 p-0" [class]="columns()" [attr.aria-label]="label()">
      @for (node of nodes(); track node.target) {
        <li
          class="min-w-0 rounded-md border bg-surface px-3 py-2 text-sm"
          [class]="conflicts(node).length ? 'border-danger-line' : 'border-line'"
          [attr.data-node-row]="node.target"
          [qitsEntity]="node"
          entityKey="target"
          [entitySource]="network.nodes"
        >
          <p class="m-0 flex min-w-0 items-center gap-2 font-semibold">
            <a
              class="min-w-0 truncate text-accent no-underline hover:underline"
              [qitsExit]="opening.node"
              [exitParams]="{ node: node.target }"
              [title]="node.target"
              [fieldOf]="node"
              qitsField="target"
              >{{ node.target }}</a
            >
            @if (publicEndpoint(node)) {
              <ui-chip label="public-endpoint" tone="neutral" [fieldOf]="node" qitsField="kind" />
            } @else if (gateway(node)) {
              <ui-chip
                label="gateway"
                tone="ok"
                [fieldOf]="node"
                [qitsField]="{ derived: ['joinedAt', 'publicAddresses'] }"
              />
            }
          </p>
          @if (publicEndpoint(node)) {
            <p class="mt-1 mb-0 flex flex-wrap items-baseline gap-x-3 text-xs text-fg-soft">
              @if (node.publicAddresses.length > 0) {
                <span
                  class="font-mono"
                  [fieldOf]="node"
                  [qitsField]="{ derived: ['publicAddresses'] }"
                  >{{ publicIps(node) }}</span
                >
              }
              @if (node.publicEndpoint; as pe) {
                <span
                  [fieldOf]="node"
                  [qitsField]="{
                    derived: ['publicEndpoint.certFingerprint', 'publicEndpoint.enrollExpiresAt'],
                  }"
                >
                  @if (pe.certFingerprint) {
                    enrolled
                  } @else if (pe.enrollExpiresAt) {
                    awaiting enrollment until {{ minute(pe.enrollExpiresAt) }}
                  } @else {
                    not enrolled
                  }
                </span>
              }
            </p>
          } @else {
            @if (node.maintenance) {
              <app-in-maintenance [node]="node" [read]="network.nodes" />
            }
            @if (node.health) {
              <app-node-health [node]="node" [read]="network.nodes" />
            }
            @if (node.joinedAt) {
              <p class="mt-1 mb-0 flex flex-wrap items-baseline gap-x-3 text-xs text-fg-soft">
                <span class="font-mono" [fieldOf]="node" [qitsField]="{ derived: ['address'] }">{{
                  node.address
                }}</span>
                <span
                  [title]="instant(node.lastContactAt)"
                  [fieldOf]="node"
                  [qitsField]="{ derived: ['lastContactAt'] }"
                  >last contact {{ ago(node.lastContactAt) }}</span
                >
              </p>
              <app-node-usage
                class="mt-1.5"
                [node]="node.target"
                [entry]="resources.entry(node.target)"
              />
              <app-node-swarm-subnet
                class="mt-1.5"
                [node]="node.target"
                [entry]="subnets.of(node.target)"
                [conflicts]="conflicts(node)"
              />
              <app-node-mirror-summary class="mt-1.5" [entry]="mirrors.of(node.target)" />
            } @else if (node.joinTokenExpiresAt) {
              <p
                class="mt-1 mb-0 text-xs text-fg-soft"
                [fieldOf]="node"
                [qitsField]="{ derived: ['joinTokenExpiresAt'] }"
              >
                invited until {{ minute(node.joinTokenExpiresAt) }}
              </p>
            }
          }
        </li>
      }
    </ul>
  `,
})
export class NodeList {
  readonly nodes = input.required<readonly NodeEntry[]>();
  readonly label = input.required<string>();
  /** The list's columns, where the page has room for more than one. */
  readonly columns = input('');

  protected readonly network = inject(NodeNetwork);
  protected readonly resources = inject(NodeResourcesRead);
  protected readonly subnets = inject(NodeSubnetsRead);
  protected readonly mirrors = inject(NodeMirrorsRead);
  protected readonly opening = outcomes('open-listed-node', { node: exit('nodes/:node') });

  protected readonly gateway = isGateway;
  protected readonly publicEndpoint = isPublicEndpoint;
  protected readonly publicIps = (node: NodeEntry) =>
    node.publicAddresses.map(({ address }) => address).join(', ');
  protected readonly conflicts = (node: NodeEntry) => this.subnets.conflictsOf(node.target);
  protected readonly minute = utcMinute;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null) => formatRelativeTime(iso);
}
