import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { map } from 'rxjs';
import { capabilityList, NOT_REPORTED } from '$core/nodes/node-containers';
import { isGateway, isPublicEndpoint, nameProblemOf, type NodeLink } from '$core/nodes/node-links';
import { maintenanceTitle } from '$core/nodes/node-maintenance';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { NodeNetwork } from '$core/nodes/node-network';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import {
  addressesLine,
  MEMORY,
  memoryOf,
  parseAddresses,
  parsePorts,
  portsLine,
  USABLE_MEMORY,
  usableMemoryOf,
} from '$core/nodes/node-settings';
import { isInSwarm } from '$core/nodes/node-services';
import {
  nodesRefusal,
  READ_FORBIDDEN,
  readForbidden,
  TERMINAL_FORBIDDEN,
} from '$core/nodes/nodes-refusals';
import {
  ALLOWED_PORTS_PUT,
  MEMORY_LIMIT_PUT,
  NODE_DELETE,
  NODE_READ,
  NODE_REMOVE,
  OPEN_NODE_TERMINAL,
  PUBLIC_ADDRESSES_PUT,
  USABLE_MEMORY_DELETE,
  USABLE_MEMORY_PUT,
} from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { isMissing } from '$core/resources/resource-family';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ConnectDialog, type ConnectRequest } from '$patterns/nodes/connect-dialog/connect-dialog';
import { EditLine } from '$patterns/nodes/edit-line/edit-line';
import { NodeAllotments } from '$patterns/nodes/node-allotments/node-allotments';
import { NodeBackup } from '$patterns/nodes/node-backup/node-backup';
import { NodeCleanup } from '$patterns/nodes/node-cleanup/node-cleanup';
import { NodeContainers } from '$patterns/nodes/node-containers/node-containers';
import { NodeHealth } from '$patterns/nodes/node-health/node-health';
import { NodeLinks } from '$patterns/nodes/node-links/node-links';
import { NodeMaintenance } from '$patterns/nodes/node-maintenance/node-maintenance';
import { NodeManaged } from '$patterns/nodes/node-managed/node-managed';
import { NodeMirror } from '$patterns/nodes/node-mirror/node-mirror';
import { NodeResources } from '$patterns/nodes/node-resources/node-resources';
import { NodeSubnets } from '$patterns/nodes/node-subnets/node-subnets';
import { TakeBackInvite } from '$patterns/nodes/take-back-invite/take-back-invite';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** An address's kind, in words. */
const KINDS: Readonly<Record<string, string>> = {
  lan: 'local network',
  public: 'public',
  other: 'other',
};

/**
 * One node, at `/nodes/<its target's name>` (qits-5015): how it reaches the others, what its machine
 * reported, and its settings. Reading is open to the read roles; the settings, the invite and Remove
 * need an admin role, which the service checks: a refused edit says so (`nodesRefusal`).
 *
 * The node is its own read (`getNode`), so the page of a target that has not joined shows too, with
 * its invite. The others come from `NodeNetwork`, which reads this node's paths only.
 *
 * A joined node shows its memory, CPU and storage (`app-node-resources`, qits-5331), what its machine
 * can do (gateway, Docker, swarm, KVM, architecture: `capabilities`, qits-5341) and the containers
 * consumers requested on it, with Start, Stop, Give up and their inspect documents
 * (`app-node-containers`, qits-5341), once its agent has reported Docker (`dockerReportedAt`): the
 * control service places a container only where Docker answers, so before that there is none to
 * read.
 *
 * With Docker, it also shows how much of its memory each service may use (`app-node-allotments`,
 * nodes-65), which reads and polls itself. A nodes-control from before that has none.
 *
 * A joined node also shows its maintenance windows, which an administrator sets and ends there
 * (`app-node-maintenance`, qits-5349); while one holds, the line under its name says so.
 * So does a node that gets no new containers because of its machine (`app-node-health`, nodes-145).
 *
 * A node whose Docker is in a swarm leads to the Services page (qits-5769).
 *
 * With Docker, it also shows what its agent cleaned up (`app-node-cleanup`, qits-5497), below the
 * containers.
 *
 * Its Docker subnets, their conflicts, the subnet for a new swarm and the switch to one are
 * `app-node-subnets`'s (qits-5336), over `NodeSubnetsRead`.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`), and `NODES_EVENTS` without it,
 * read the node again, and all `NodeNetwork` holds. A field that
 * is open for editing keeps what was typed. The memory, CPU and storage are `NodeResourcesRead`'s,
 * which polls. No event announces a container's change or a clean-up: Refresh reads both
 * again too.
 */
@Component({
  selector: 'app-node-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    ConnectDialog,
    EditLine,
    EmptyText,
    LoadFailure,
    NodeAllotments,
    NodeBackup,
    NodeCleanup,
    NodeContainers,
    NodeHealth,
    NodeLinks,
    NodeMaintenance,
    NodeManaged,
    NodeMirror,
    NodeResources,
    NodeSubnets,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
    TakeBackInvite,
  ],
  providers: [NodeNetwork, NodeResourcesRead, NodeSubnetsRead],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout [title]="name()" [actions]="actions()">
        @if (glancesRefusal(); as text) {
          <p class="mt-0 mb-4 text-sm text-danger" role="alert" data-glances-refusal>
            {{ text }}
          </p>
        }
        @if (missing()) {
          <p class="m-0 text-sm text-fg-soft" role="alert">
            There is no node {{ name() }}.
            <a class="text-accent" [qitsExit]="leaving.overview">See all nodes</a>
          </p>
        } @else if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The node could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            @if (node(); as shown) {
              @if (publicEndpoint(shown)) {
                <div
                  [qitsEntity]="shown"
                  entityKey="target"
                  class="grid grid-cols-[minmax(0,1fr)] gap-8"
                  data-public-endpoint
                >
                  <div class="grid gap-3">
                    <p class="m-0 flex flex-wrap items-center gap-2 text-sm text-fg-soft">
                      <ui-chip
                        label="public-endpoint"
                        tone="neutral"
                        [fieldOf]="shown"
                        qitsField="kind"
                      />
                      @if (shown.publicEndpoint; as pe) {
                        @if (pe.certFingerprint) {
                          <ui-chip
                            label="enrolled"
                            tone="ok"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['publicEndpoint.certFingerprint'] }"
                          />
                        } @else if (pe.enrollExpiresAt) {
                          <ui-chip
                            label="awaiting enrollment"
                            tone="waiting"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['publicEndpoint.enrollExpiresAt'] }"
                          />
                        } @else {
                          <ui-chip
                            label="not enrolled"
                            tone="waiting"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['publicEndpoint'] }"
                          />
                        }
                      }
                    </p>
                  </div>

                  <section aria-labelledby="public-endpoint-heading">
                    <h2 id="public-endpoint-heading" class="m-0 mb-1 text-base font-semibold">
                      Public endpoint
                    </h2>
                    <p class="mt-0 mb-3 text-sm text-fg-soft">
                      Standalone host for the public ingress without WireGuard, Docker or a node
                      agent.
                    </p>
                    <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                      <dt class="text-fg-muted">Public addresses</dt>
                      <dd class="m-0">
                        <ul class="m-0 list-none p-0">
                          @for (addr of shown.publicAddresses; track addr.address) {
                            <li
                              class="font-mono"
                              [qitsEntity]="addr"
                              entityKey="address"
                              [fieldOf]="addr"
                              qitsField="address"
                            >
                              {{ addr.address }}
                            </li>
                          } @empty {
                            <li class="text-fg-muted">None</li>
                          }
                        </ul>
                      </dd>
                      <dt class="text-fg-muted">Management port</dt>
                      <dd
                        class="m-0 font-mono"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['publicEndpoint.managementPort'] }"
                      >
                        {{ shown.publicEndpoint?.managementPort ?? '–' }}
                      </dd>
                      <dt class="text-fg-muted">Enrollment</dt>
                      <dd
                        class="m-0"
                        [fieldOf]="shown"
                        [qitsField]="{
                          derived: [
                            'publicEndpoint.certFingerprint',
                            'publicEndpoint.pinnedAt',
                            'publicEndpoint.enrollExpiresAt',
                            'publicEndpoint.pinnedVersion',
                          ],
                        }"
                      >
                        @if (shown.publicEndpoint; as pe) {
                          @if (pe.certFingerprint) {
                            Enrolled{{ pe.pinnedAt ? ' at ' + minute(pe.pinnedAt) : '' }}
                          } @else if (pe.enrollExpiresAt) {
                            Awaiting enrollment until {{ minute(pe.enrollExpiresAt) }}
                            @if (pe.pinnedVersion) {
                              (public-ingress {{ pe.pinnedVersion }})
                            }
                          } @else {
                            Not enrolled
                          }
                        } @else {
                          –
                        }
                      </dd>
                      <dt class="text-fg-muted">Certificate fingerprint</dt>
                      <dd
                        class="m-0 font-mono break-all"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['publicEndpoint.certFingerprint'] }"
                      >
                        {{ shown.publicEndpoint?.certFingerprint ?? 'Not pinned yet' }}
                      </dd>
                    </dl>
                  </section>

                  <section aria-labelledby="remove-public-endpoint-heading">
                    <h2
                      id="remove-public-endpoint-heading"
                      class="m-0 mb-1 text-base font-semibold"
                    >
                      Remove public endpoint
                    </h2>
                    @if (removing()) {
                      <div
                        class="max-w-[45rem] rounded-md border border-danger-line bg-danger-soft px-4 py-3 text-sm text-fg"
                        role="alertdialog"
                        aria-labelledby="remove-public-endpoint-heading"
                        aria-describedby="remove-public-endpoint-text"
                      >
                        <p id="remove-public-endpoint-text" class="mt-0 mb-3">
                          Remove {{ name() }} from the list of nodes? Its entry, pinned certificate
                          and any open enrollment are deleted. Nothing on the host itself is
                          stopped.
                        </p>
                        <div class="flex flex-wrap gap-2">
                          <ui-action-button [action]="confirmDelete()" />
                          <ui-action-button [action]="keep" />
                        </div>
                      </div>
                    } @else {
                      <p class="mt-0 mb-2 text-sm text-fg-soft">
                        Removes this public endpoint from the list. Nothing on the host itself is
                        stopped.
                      </p>
                      <ui-action-button [action]="askRemove" />
                    }
                    @if (deleteRefusal(); as text) {
                      <p class="mt-2 mb-0 text-sm text-danger" role="alert">{{ text }}</p>
                    }
                  </section>
                </div>
              } @else {
                <div
                  [qitsEntity]="shown"
                  entityKey="target"
                  class="grid grid-cols-[minmax(0,1fr)] gap-8"
                >
                  <div class="grid gap-3">
                    <p class="m-0 flex flex-wrap items-center gap-2 text-sm text-fg-soft">
                      @if (shown.joinedAt) {
                        <ui-chip
                          [label]="gateway(shown) ? 'gateway' : 'node'"
                          [tone]="gateway(shown) ? 'ok' : 'neutral'"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['publicAddresses'] }"
                        />
                        <span [fieldOf]="shown" [qitsField]="{ derived: ['lastContactAt'] }"
                          >last contact
                          {{ minute(shown.lastContactAt ?? undefined) || 'never' }}</span
                        >
                        @if (shown.maintenance; as held) {
                          <span
                            class="font-semibold wrap-anywhere text-warning-strong"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['maintenance'] }"
                            data-in-maintenance
                            >{{ maintenanceTitle(held) }}</span
                          >
                        }
                      } @else {
                        <ui-chip
                          label="not joined"
                          tone="waiting"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['joinedAt'] }"
                        />
                        <a
                          class="text-accent"
                          [qitsExit]="leaving.add"
                          [exitQueryParams]="{ target: name() }"
                          >Invite it</a
                        >
                      }
                    </p>
                    @if (shown.health) {
                      <app-node-health [node]="shown" [read]="read" explain />
                    }
                    @if (nameProblem(shown); as problem) {
                      <p
                        class="m-0 text-sm text-warning-strong"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['nameProblem'] }"
                      >
                        {{ problem }}
                      </p>
                    }
                    @if (shown.joinTokenExpiresAt; as until) {
                      <div
                        class="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface-subtle px-3 py-2 text-sm"
                        data-invite
                      >
                        <span [fieldOf]="shown" [qitsField]="{ derived: ['joinTokenExpiresAt'] }"
                          >It has an unused invite, valid until {{ minute(until) }}.</span
                        >
                        <app-take-back-invite [node]="name()" (taken)="inviteTaken(shown)" />
                      </div>
                    } @else if (inviteTakenBack() && !shown.joinedAt) {
                      <div
                        class="grid gap-2 rounded-md border border-line bg-surface-subtle px-3 py-2 text-sm"
                        role="status"
                        data-invite-taken-back
                      >
                        <div class="flex flex-wrap items-center gap-3">
                          <span>The invite is taken back.</span>
                          <ui-action-button [action]="removeFromList()" />
                        </div>
                        @if (deleteRefusal(); as text) {
                          <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
                        }
                      </div>
                    }
                  </div>

                  @if (shown.joinedAt) {
                    <section aria-labelledby="paths-heading">
                      <h2 id="paths-heading" class="m-0 mb-2 text-base font-semibold">
                        Paths to the other nodes
                      </h2>
                      <ui-load-failure
                        message="The connections could not be read."
                        [class.hidden]="network.linksState() !== 'error'"
                        (retry)="reload()"
                      />
                      <ui-spinner
                        class="min-h-12"
                        [state]="network.linksState()"
                        [class.hidden]="network.linksState() === 'error'"
                      >
                        @if (network.unread().length > 0) {
                          <p class="mt-0 mb-2 text-sm text-warning-strong" role="status">
                            Its paths could not be read.
                          </p>
                        }
                        @if (links().length > 0) {
                          <app-node-links
                            label="Paths to the other nodes"
                            [links]="links()"
                            (connect)="change($event)"
                          />
                        } @else {
                          <p uiEmptyText class="m-0 text-sm text-fg-muted">
                            It has not reported a path to another node yet.
                          </p>
                        }
                      </ui-spinner>
                    </section>

                    <app-node-resources
                      [node]="name()"
                      [entry]="resources.entry(name())"
                      [virtualDisk]="shown.report?.wsl2Nat === true"
                    />

                    <app-node-maintenance [node]="name()" (changed)="read.reload()" />

                    <app-node-subnets
                      [node]="name()"
                      [entry]="subnets.of(name())"
                      [conflicts]="subnets.conflictsOf(name())"
                    />

                    @if (shown.capabilities.dockerReportedAt) {
                      @if (hasAllotments(shown)) {
                        <app-node-allotments
                          [node]="name()"
                          [applies]="shown.allotmentsApply"
                          (switched)="reload()"
                        />
                      }

                      @if (inSwarm(shown.capabilities.dockerSwarm)) {
                        <section aria-labelledby="services-heading">
                          <h2 id="services-heading" class="m-0 mb-1 text-base font-semibold">
                            Services
                          </h2>
                          <p
                            class="m-0 text-sm text-fg-soft"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['capabilities.dockerSwarm'] }"
                            data-in-swarm
                          >
                            It is one of the machines of a Docker swarm.
                            <a
                              class="text-accent"
                              [qitsExit]="leaving.services"
                              [exitQueryParams]="{ node: name() }"
                              >See the services of the swarms</a
                            >
                          </p>
                        </section>
                      }

                      <app-node-mirror [node]="name()" />

                      <app-node-containers [node]="name()" />

                      <app-node-managed [node]="name()" />

                      <app-node-cleanup [node]="name()" />
                    } @else {
                      <section aria-labelledby="no-containers-heading">
                        <h2 id="no-containers-heading" class="m-0 mb-1 text-base font-semibold">
                          Containers
                        </h2>
                        <p
                          class="m-0 text-sm text-fg-muted"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['capabilities.dockerReportedAt'] }"
                          data-no-docker
                        >
                          Its agent has not reported Docker yet, so no container can run here.
                        </p>
                      </section>
                    }
                  }

                  <section aria-labelledby="machine-heading">
                    <h2 id="machine-heading" class="m-0 mb-2 text-base font-semibold">Machine</h2>
                    <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                      <dt class="text-fg-muted">Address in the network</dt>
                      <dd
                        class="m-0 font-mono"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['address'] }"
                      >
                        {{ shown.address ?? '–' }}
                      </dd>
                      <dt class="text-fg-muted">Joined</dt>
                      <dd class="m-0" [fieldOf]="shown" [qitsField]="{ derived: ['joinedAt'] }">
                        {{ minute(shown.joinedAt ?? undefined) || '–' }}
                      </dd>
                      <dt class="text-fg-muted">Agent</dt>
                      <dd
                        class="m-0"
                        [fieldOf]="shown"
                        [qitsField]="{
                          derived: ['report.agentVersion', 'report.port', 'report.reportedAt'],
                        }"
                      >
                        @if (shown.report; as report) {
                          {{ report.agentVersion }}, UDP port {{ report.port }}, reported
                          {{ minute(report.reportedAt) }}
                        } @else {
                          No report yet
                        }
                      </dd>
                      <dt class="text-fg-muted">Can do</dt>
                      <dd class="m-0 flex flex-wrap items-center gap-1.5" data-capabilities>
                        @for (can of capabilities(shown); track can.label) {
                          <ui-chip
                            [label]="can.on ? can.label : 'no ' + can.label"
                            [tone]="can.on ? 'ok' : 'neutral'"
                            [attr.data-capability]="can.label"
                            [fieldOf]="shown"
                            [qitsField]="marks.capabilities"
                          />
                        }
                      </dd>
                      <dt class="text-fg-muted">Architecture</dt>
                      <dd
                        class="m-0"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['capabilities.architecture'] }"
                      >
                        {{ shown.capabilities.architecture || notReported }}
                      </dd>
                      <dt class="text-fg-muted">Docker reported</dt>
                      <dd
                        class="m-0"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['capabilities.dockerReportedAt'] }"
                      >
                        {{ minute(shown.capabilities.dockerReportedAt ?? undefined) || 'never' }}
                      </dd>
                      <dt class="text-fg-muted">Reported addresses</dt>
                      <dd class="m-0">
                        @if (shown.report?.wsl2Nat) {
                          <p class="mt-0 mb-1 text-warning-strong">
                            It runs in WSL2 behind its host, so other nodes cannot call it. It can
                            call them.
                          </p>
                        }
                        <ul class="m-0 list-none p-0">
                          @for (from of shown.report?.addresses ?? []; track from.address) {
                            <li
                              class="break-all"
                              [qitsEntity]="from"
                              entityKey="address"
                              [fieldOf]="from"
                              [qitsField]="{ derived: ['address', 'interface', 'kind'] }"
                            >
                              <span class="font-mono">{{ from.address }}</span>
                              <span class="text-fg-muted">
                                {{ from.interface }}, {{ kinds[from.kind] ?? from.kind }}</span
                              >
                            </li>
                          } @empty {
                            <li class="text-fg-muted">None</li>
                          }
                        </ul>
                      </dd>
                    </dl>
                  </section>

                  <app-node-backup
                    [node]="name()"
                    [backupStore]="shown.backup.store"
                    [restoreTest]="shown.backup.restoreTest"
                    [dockerReady]="shown.capabilities.docker"
                    [fieldOf]="shown"
                    [qitsField]="{
                      derived: ['backup.store', 'backup.restoreTest', 'capabilities.docker'],
                    }"
                    (changed)="read.reload()"
                  />

                  <section aria-labelledby="settings-heading">
                    <h2 id="settings-heading" class="m-0 mb-1 text-base font-semibold">Settings</h2>
                    <p class="mt-0 mb-3 text-sm text-fg-soft">
                      Only an administrator may change them.
                    </p>
                    <div class="grid gap-5">
                      <div>
                        <h3 class="m-0 text-sm font-semibold">Allowed ports</h3>
                        <p class="mt-0 mb-1 text-xs text-fg-muted">
                          What other nodes may reach on this one. Everything else is closed.
                        </p>
                        <app-edit-line
                          label="Allowed ports"
                          example="tcp/22, udp/53"
                          [value]="ports(shown.allowedPorts)"
                          [save]="savePorts"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['allowedPorts'] }"
                        />
                      </div>
                      <div>
                        <h3 class="m-0 text-sm font-semibold">Public addresses</h3>
                        <p class="mt-0 mb-1 text-xs text-fg-muted">
                          Where the internet reaches it. A node with one is a gateway: it passes
                          encrypted packets on for nodes that cannot reach each other.
                        </p>
                        <app-edit-line
                          label="Public addresses"
                          example="203.0.113.7:27812"
                          [value]="addresses(shown.publicAddresses)"
                          [save]="saveAddresses"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['publicAddresses'] }"
                        />
                      </div>
                      <div>
                        <h3 class="m-0 text-sm font-semibold">Usable memory</h3>
                        <p class="mt-0 mb-1 max-w-[45rem] text-xs text-fg-muted">
                          How much of the machine’s memory is given out, for a machine that reports
                          more than it has or has to keep some for itself. What else runs there
                          comes out of it too, so what is set aside is room for that to grow. Empty:
                          all but
                          {{ usableMemory.kept }} MiB. It stops nothing that runs. A value above
                          what the machine has does nothing.
                        </p>
                        <app-edit-line
                          label="Usable memory"
                          unit=" MiB"
                          [none]="'Not set: all but ' + usableMemory.kept + ' MiB'"
                          [value]="'' + (shown.usableMemoryMb ?? '')"
                          [save]="saveUsableMemory"
                          [fieldOf]="shown"
                          qitsField="usableMemoryMb"
                        />
                      </div>
                      <div>
                        <h3 class="m-0 text-sm font-semibold">Memory limit</h3>
                        <p class="mt-0 mb-1 text-xs text-fg-muted">
                          The most memory its agent may use, {{ memory.min }} to
                          {{ memory.max }} MB.
                        </p>
                        <app-edit-line
                          label="Memory limit"
                          unit=" MB"
                          [value]="'' + shown.memoryLimitMb"
                          [save]="saveMemory"
                          [fieldOf]="shown"
                          qitsField="memoryLimitMb"
                        />
                      </div>
                    </div>
                  </section>

                  @if (shown.joinedAt) {
                    <section aria-labelledby="remove-heading">
                      <h2 id="remove-heading" class="m-0 mb-1 text-base font-semibold">
                        Remove from the network
                      </h2>
                      @if (removing()) {
                        <div
                          class="max-w-[45rem] rounded-md border border-danger-line bg-danger-soft px-4 py-3 text-sm text-fg"
                          role="alertdialog"
                          aria-labelledby="remove-heading"
                          aria-describedby="remove-text"
                        >
                          <p id="remove-text" class="mt-0 mb-3">
                            No other node reaches {{ name() }} any more, at once. It loses its key,
                            its address, its allowed ports, its memory limit and an unused invite.
                            Its public addresses and direct connections stay. To bring it back,
                            invite it again.
                          </p>
                          <div class="flex flex-wrap gap-2">
                            <ui-action-button [action]="confirmRemove()" />
                            <ui-action-button [action]="keep" />
                          </div>
                        </div>
                      } @else {
                        <p class="mt-0 mb-2 text-sm text-fg-soft">
                          The machine and its entry in the list stay; it is only out of the network.
                        </p>
                        <ui-action-button [action]="askRemove" />
                      }
                      @if (removeRefusal(); as text) {
                        <p class="mt-2 mb-0 text-sm text-danger" role="alert">{{ text }}</p>
                      }
                    </section>
                  }
                </div>
              }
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
export class NodePage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();
  private readonly route = inject(ActivatedRoute);
  protected readonly network = inject(NodeNetwork);
  protected readonly resources = inject(NodeResourcesRead);
  protected readonly subnets = inject(NodeSubnetsRead);

  protected readonly inSwarm = isInSwarm;
  protected readonly leaving = outcomes('leave-node', {
    overview: exit('nodes'),
    add: exit('nodes/-/add'),
    services: exit('nodes/-/services'),
  });
  protected readonly openingTerminal = outcomes('open-node-terminal', {
    terminal: exit('nodes/-/terminals/:terminal'),
    refused: stay(),
  });

  /** The node's name in the URL. */
  protected readonly name = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('node') ?? '')),
    { initialValue: '' },
  );

  protected readonly read = qitsResource(
    readSettled(NODE_READ, this.live),
    () => (this.browser && this.name() ? { path: { node: this.name() } } : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );
  protected readonly node = computed(() => (this.read.hasValue() ? this.read.value() : undefined));
  protected readonly state = computed(() => loadState(this.read));
  protected readonly missing = computed(() => isMissing(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));
  protected readonly links = computed(() =>
    this.network.links().filter((link) => link.from === this.name() || link.to === this.name()),
  );

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly gateway = isGateway;
  protected readonly publicEndpoint = isPublicEndpoint;
  protected readonly nameProblem = nameProblemOf;
  protected readonly minute = utcMinute;
  protected readonly maintenanceTitle = maintenanceTitle;
  protected readonly kinds = KINDS;
  protected readonly notReported = NOT_REPORTED;
  protected readonly marks = {
    capabilities: {
      derived: [
        'capabilities.gateway',
        'capabilities.docker',
        'capabilities.dockerSwarm',
        'capabilities.kvm',
      ],
    },
  } as const;
  /** A nodes-control from before nodes-65 (2026.1229.10055) answers without the field. */
  protected hasAllotments(shown: { allotmentsApply?: boolean }): boolean {
    return shown.allotmentsApply !== undefined;
  }
  protected capabilities(shown: { capabilities: Parameters<typeof capabilityList>[0] }) {
    return capabilityList(shown.capabilities);
  }

  private readonly allotments = viewChild(NodeAllotments);
  private readonly backup = viewChild(NodeBackup);
  private readonly mirror = viewChild(NodeMirror);
  private readonly containers = viewChild(NodeContainers);
  private readonly managed = viewChild(NodeManaged);
  private readonly cleanup = viewChild(NodeCleanup);
  private readonly maintenance = viewChild(NodeMaintenance);
  protected readonly memory = MEMORY;
  protected readonly usableMemory = USABLE_MEMORY;
  protected readonly ports = portsLine;
  protected readonly addresses = addressesLine;

  protected readonly request = signal<ConnectRequest | null>(null);

  private readonly openingGlances = qitsMutation(OPEN_NODE_TERMINAL);
  private readonly glancesPending = signal(false);
  protected readonly glancesRefusal = signal<string | null>(null);

  protected readonly actions = computed((): readonly Action[] => {
    const shown = this.node();
    const list: Action[] = [];
    if (
      shown &&
      !isPublicEndpoint(shown) &&
      shown.joinedAt &&
      shown.capabilities.dockerReportedAt
    ) {
      list.push({
        label: this.glancesPending() ? 'Opening glances…' : 'Load (glances)',
        variant: 'muted',
        disabled: this.glancesPending(),
        outcomes: [this.openingTerminal.terminal, this.openingTerminal.refused],
        callback: () => void this.openGlances(),
      });
    }
    list.push({ label: 'Refresh', variant: 'muted', callback: () => this.reload() });
    return list;
  });

  private readonly puttingPorts = qitsMutation(ALLOWED_PORTS_PUT);
  private readonly puttingAddresses = qitsMutation(PUBLIC_ADDRESSES_PUT);
  private readonly puttingMemory = qitsMutation(MEMORY_LIMIT_PUT);
  private readonly puttingUsable = qitsMutation(USABLE_MEMORY_PUT);
  private readonly clearingUsable = qitsMutation(USABLE_MEMORY_DELETE);
  private readonly removal = qitsMutation(NODE_REMOVE);
  private readonly deleting = qitsMutation(NODE_DELETE);

  /** Whether an unjoined node's invite was just taken back on this page. */
  protected readonly inviteTakenBack = linkedSignal({
    source: this.name,
    computation: () => false,
  });
  private readonly deletePending = signal(false);
  protected readonly deleteRefusal = signal<string | null>(null);
  protected readonly removeFromList = computed((): Action => ({
    label: this.deletePending() ? 'Removing…' : `Remove ${this.name()} from the list`,
    variant: 'muted',
    disabled: this.deletePending(),
    outcomes: [this.leaving.overview],
    callback: () => void this.deleteFromList(),
  }));

  /** Whether Remove waits for its confirmation, and whether it is under way. */
  protected readonly removing = signal(false);
  private readonly removePending = signal(false);
  protected readonly removeRefusal = signal<string | null>(null);

  protected readonly askRemove: Action = {
    label: 'Remove…',
    variant: 'muted',
    callback: () => {
      this.removeRefusal.set(null);
      this.removing.set(true);
    },
  };
  protected readonly keep: Action = {
    label: 'Keep it',
    variant: 'muted',
    callback: () => this.removing.set(false),
  };
  protected readonly confirmRemove = computed((): Action => ({
    label: this.removePending() ? 'Removing…' : `Remove ${this.name()}`,
    variant: 'danger',
    disabled: this.removePending(),
    callback: () => void this.remove(),
  }));
  protected readonly confirmDelete = computed((): Action => ({
    label: this.deletePending() ? 'Removing…' : `Remove ${this.name()}`,
    variant: 'danger',
    disabled: this.deletePending(),
    outcomes: [this.leaving.overview],
    callback: () => void this.deleteFromList(),
  }));

  constructor() {
    followChanged(this.live, this.read);
    this.network.follow(() => this.name());
  }

  protected reload(): void {
    this.read.reload();
    this.network.reload();
    this.resources.reload();
    this.subnets.reload();
    this.allotments()?.reload();
    this.backup()?.reload();
    this.mirror()?.reload();
    this.containers()?.reload();
    this.managed()?.reload();
    this.cleanup()?.reload();
    this.maintenance()?.reload();
  }

  protected async openGlances(): Promise<void> {
    const node = this.name();
    if (!node || this.glancesPending()) return;
    this.glancesPending.set(true);
    this.glancesRefusal.set(null);
    try {
      const opened = await this.openingGlances.run({
        path: { node },
        body: { kind: 'GLANCES' },
      });
      if (opened?.id) {
        void this.openingTerminal.terminal.go({ terminal: opened.id }, { queryParams: { node } });
      }
    } catch (error) {
      this.openingTerminal.refused.reach();
      this.glancesRefusal.set(nodesRefusal(error, TERMINAL_FORBIDDEN));
    } finally {
      this.glancesPending.set(false);
    }
  }

  protected change(link: NodeLink): void {
    this.request.set({ from: link.from, to: link.to, direct: link.direct });
  }

  protected readonly savePorts = async (line: string): Promise<string | null> => {
    const typed = parsePorts(line);
    if ('problem' in typed) return typed.problem;
    return this.save((path) => this.puttingPorts.run({ path, body: { ports: [...typed.value] } }));
  };

  protected readonly saveAddresses = async (line: string): Promise<string | null> => {
    const typed = parseAddresses(line);
    if ('problem' in typed) return typed.problem;
    return this.save((path) =>
      this.puttingAddresses.run({ path, body: { addresses: [...typed.value] } }),
    );
  };

  protected readonly saveMemory = async (line: string): Promise<string | null> => {
    const memoryLimitMb = memoryOf(line);
    if (memoryLimitMb === null) {
      return `The limit is a number of MB from ${MEMORY.min} to ${MEMORY.max}.`;
    }
    return this.save((path) => this.puttingMemory.run({ path, body: { memoryLimitMb } }));
  };

  /** An empty line takes the setting back. */
  protected readonly saveUsableMemory = async (line: string): Promise<string | null> => {
    if (!line.trim()) return this.save((path) => this.clearingUsable.run({ path }));
    const usableMemoryMb = usableMemoryOf(line);
    if (usableMemoryMb === null) {
      return `It is a number of MiB from ${USABLE_MEMORY.min} to ${USABLE_MEMORY.max}, or empty.`;
    }
    return this.save((path) => this.puttingUsable.run({ path, body: { usableMemoryMb } }));
  };

  /** Runs an edit and reads the node again; answers why it was refused, or null. */
  private async save(run: (path: { node: string }) => Promise<unknown>): Promise<string | null> {
    try {
      await run({ node: this.name() });
    } catch (error) {
      return nodesRefusal(error);
    }
    this.reload();
    return null;
  }

  protected inviteTaken(shown: { joinedAt: string | null }): void {
    if (!shown.joinedAt) {
      this.inviteTakenBack.set(true);
      this.deleteRefusal.set(null);
    }
    this.reload();
  }

  private async deleteFromList(): Promise<void> {
    const node = this.name();
    if (!node || this.deletePending()) return;
    this.deleteRefusal.set(null);
    this.deletePending.set(true);
    try {
      await this.deleting.run({ path: { node } });
      void this.leaving.overview.go();
    } catch (error) {
      this.deleteRefusal.set(nodesRefusal(error));
    } finally {
      this.deletePending.set(false);
    }
  }

  private async remove(): Promise<void> {
    this.removePending.set(true);
    try {
      await this.removal.run({ path: { node: this.name() } });
      this.reload();
    } catch (error) {
      this.removeRefusal.set(nodesRefusal(error));
    } finally {
      this.removing.set(false);
      this.removePending.set(false);
    }
  }
}
