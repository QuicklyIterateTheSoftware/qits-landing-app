import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import {
  KEPT,
  machineLabel,
  operationLabel,
  outcomeLabel,
  outcomeTone,
  runningLabel,
  serviceAddressesLabel,
  serviceName,
  serviceNetworksTitle,
  serviceStateLabel,
  serviceTone,
  swarmTitle,
} from '$core/nodes/node-services';
import type { ServiceEntry, SwarmEntry } from '$core/nodes/nodes.consumes';
import { SERVICE_LIST, SWARM_LIST } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { Chip } from '$ui/components/chip/chip';

/** The derived marks of the block's values. */
const marks = {
  title: { derived: ['actingManager.target', 'id'] },
  away: { derived: ['away', 'actingManager.target'] },
  machine: { derived: ['hostname', 'node.target'] },
  machineState: { derived: ['role', 'state', 'availability'] },
  unmanaged: { derived: ['unmanaged'] },
  name: { derived: ['name', 'application', 'id'] },
  addresses: { derived: ['live.networks'] },
  state: { derived: ['state', 'lastState'] },
  running: { derived: ['running', 'replicas'] },
  operation: { derived: ['result'] },
  result: { derived: ['result.outcome', 'result.kept'] },
  since: { derived: ['stateSince'] },
  image: { derived: ['image'] },
} as const;

/**
 * One Docker swarm on the Services page (qits-5769): who manages it, its machines, the services the
 * control service runs in it, and those it does not run yet (`unmanaged`). A service that nobody requests any more is an orphan: only their number is said, with
 * the way to the Orphans page.
 *
 * A swarm that is away hides nothing: its services keep the state from before, in words
 * (`serviceStateLabel`), below a warning that names the manager.
 */
@Component({
  selector: 'app-swarm-services',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <section [attr.aria-labelledby]="headingId()" [attr.data-swarm]="id()">
      @if (swarm(); as swarm) {
        <div [qitsEntity]="swarm" entityKey="id" [entitySource]="swarmsRead">
          <h2
            [id]="headingId()"
            class="m-0 text-base font-semibold wrap-anywhere"
            [fieldOf]="swarm"
            [qitsField]="marks.title"
          >
            {{ title(swarm) }}
          </h2>
          @if (swarm.actingManager) {
            <p
              class="m-0 font-mono text-xs break-all text-fg-muted"
              [fieldOf]="swarm"
              qitsField="id"
            >
              {{ swarm.id }}
            </p>
          }
          @if (swarm.away) {
            <p
              class="mt-2 mb-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
              role="status"
              [fieldOf]="swarm"
              [qitsField]="marks.away"
              data-away
            >
              @if (swarm.actingManager; as manager) {
                Its manager {{ manager.target }} does not answer.
              } @else {
                None of its managers answers.
              }
              The services most probably run on. Below is what was known last. A change waits until
              the manager is back.
            </p>
          }
          <dl
            class="mt-2 mb-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm"
            aria-label="Swarm"
          >
            <dt class="text-fg-muted">Acting manager</dt>
            <dd class="m-0 wrap-anywhere">
              @if (swarm.actingManager; as manager) {
                <a
                  class="text-accent"
                  [qitsExit]="opening.node"
                  [exitParams]="{ node: manager.target }"
                  [fieldOf]="swarm"
                  qitsField="actingManager.target"
                  >{{ manager.target }}</a
                >
              } @else {
                None
              }
            </dd>
            <dt class="text-fg-muted">Machines</dt>
            <dd class="m-0">
              <ul class="m-0 list-none p-0">
                @for (machine of swarm.nodes; track machine.id) {
                  <li
                    class="wrap-anywhere"
                    [qitsEntity]="machine"
                    entityKey="id"
                    [attr.data-machine]="machine.id"
                  >
                    @if (machine.node; as node) {
                      <a
                        class="text-accent"
                        [qitsExit]="opening.node"
                        [exitParams]="{ node: node.target }"
                        [fieldOf]="machine"
                        qitsField="node.target"
                        >{{ node.target }}</a
                      >
                    } @else {
                      <span [fieldOf]="machine" qitsField="hostname">{{ machine.hostname }}</span>
                    }
                    <span
                      [class]="machine.state === 'ready' ? 'text-fg-soft' : 'text-danger'"
                      [fieldOf]="machine"
                      [qitsField]="marks.machineState"
                      >: {{ machineWords(machine) }}</span
                    >
                  </li>
                }
              </ul>
            </dd>
          </dl>
        </div>
      } @else {
        <h2 [id]="headingId()" class="m-0 text-base font-semibold break-all">{{ id() }}</h2>
        <p class="mt-1 mb-0 text-sm text-warning-strong" role="status" data-no-swarm>
          No node here is in this swarm any more, so nobody can say how its services are.
        </p>
      }

      @if (services().length) {
        <div class="relative mt-3 overflow-x-auto" data-services>
          <table
            class="w-full border-collapse text-left text-sm"
            [attr.aria-label]="'Services of ' + name()"
          >
            <thead>
              <tr class="border-b border-line text-xs text-fg-muted">
                <th scope="col" class="py-1.5 pr-3 font-semibold">Name</th>
                <th scope="col" class="py-1.5 pr-3 font-semibold">State</th>
                <th scope="col" class="py-1.5 pr-3 font-semibold">Running</th>
                <th scope="col" class="py-1.5 pr-3 font-semibold">Last change</th>
                <th scope="col" class="py-1.5 pr-3 font-semibold">Consumer</th>
                <th scope="col" class="py-1.5 pr-3 font-semibold">Image</th>
                <th scope="col" class="py-1.5 font-semibold">Since</th>
              </tr>
            </thead>
            <tbody>
              @for (row of services(); track row.id) {
                <tr
                  class="border-b border-line-subtle align-top"
                  [qitsEntity]="row"
                  entityKey="id"
                  [entitySource]="servicesRead"
                  [attr.data-service]="row.id"
                >
                  <td class="py-1.5 pr-3">
                    <a
                      class="block min-w-[7rem] font-medium wrap-anywhere text-accent"
                      [qitsExit]="opening.service"
                      [exitParams]="{ service: row.id }"
                      [fieldOf]="row"
                      [qitsField]="marks.name"
                      >{{ serviceName(row) }}</a
                    >
                    @if (addresses(row); as ips) {
                      <span
                        class="mt-0.5 block font-mono text-xs text-fg-muted"
                        [fieldOf]="row"
                        [qitsField]="marks.addresses"
                        [title]="networksTitle(row)"
                        data-addresses
                        >{{ ips }}</span
                      >
                    }
                  </td>
                  <td class="py-1.5 pr-3">
                    <ui-chip
                      [label]="stateLabel(row)"
                      [tone]="tone(row)"
                      [fieldOf]="row"
                      [qitsField]="marks.state"
                      data-state
                    />
                    @if (row.problem) {
                      &ngsp;<span
                        class="mt-1 block max-w-[20rem] min-w-[10rem] text-xs wrap-anywhere text-danger"
                        [fieldOf]="row"
                        qitsField="problem"
                        >{{ row.problem }}</span
                      >
                    }
                  </td>
                  <td
                    class="py-1.5 pr-3 whitespace-nowrap tabular-nums"
                    [fieldOf]="row"
                    [qitsField]="marks.running"
                    data-running
                  >
                    {{ running(row) }}
                  </td>
                  <td class="py-1.5 pr-3" data-result>
                    @if (row.result; as result) {
                      <span
                        class="block text-xs whitespace-nowrap text-fg-soft"
                        [fieldOf]="row"
                        [qitsField]="marks.operation"
                        >{{ operation(result) }}</span
                      >
                      &ngsp;<ui-chip
                        [label]="outcome(result)"
                        [tone]="resultTone(result)"
                        [title]="result.kept ? kept : ''"
                        [fieldOf]="row"
                        [qitsField]="marks.result"
                      />
                    } @else {
                      –
                    }
                  </td>
                  <td class="py-1.5 pr-3" [fieldOf]="row" qitsField="consumer">
                    {{ row.consumer }}
                  </td>
                  <td class="py-1.5 pr-3" [fieldOf]="row" [qitsField]="marks.image" data-image>
                    <span class="block min-w-[12rem] font-mono text-xs break-all">{{
                      row.image ?? '–'
                    }}</span>
                  </td>
                  <td
                    class="py-1.5 whitespace-nowrap"
                    [fieldOf]="row"
                    [qitsField]="marks.since"
                    data-since
                  >
                    {{ minute(row.stateSince) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="mt-3 mb-0 text-sm text-fg-muted" data-no-services>
          The control service runs no service in this swarm.
        </p>
      }

      @if (orphans(); as count) {
        <p class="mt-3 mb-0 text-sm text-fg-soft" data-orphans>
          {{ count === 1 ? '1 service is' : count + ' services are' }} left that nobody requests any
          more: <a class="text-accent" [qitsExit]="opening.orphans">see Orphans</a>
        </p>
      }

      @if (swarm(); as swarm) {
        @if (swarm.unmanaged.length) {
          <div class="mt-4" [qitsEntity]="swarm" entityKey="id" [entitySource]="swarmsRead">
            <h3 [id]="headingId() + '-others'" class="m-0 text-sm font-semibold">Not taken over</h3>
            <p class="mt-0 mb-1 text-sm text-fg-soft">
              These services run in the swarm too, but the control service does not run them yet.
            </p>
            <div class="relative overflow-x-auto" data-unmanaged>
              <table
                class="w-full border-collapse text-left text-sm"
                [attr.aria-label]="'Not taken over in ' + name()"
              >
                <thead>
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Name</th>
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Application</th>
                    <th scope="col" class="py-1.5 font-semibold">Image</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of swarm.unmanaged; track row.name) {
                    <tr
                      class="border-b border-line-subtle align-top"
                      [qitsEntity]="row"
                      entityKey="name"
                      [attr.data-other]="row.name"
                    >
                      <td class="py-1.5 pr-3">
                        <span
                          class="block min-w-[7rem] font-medium wrap-anywhere"
                          [fieldOf]="row"
                          qitsField="name"
                          >{{ row.name }}</span
                        >
                      </td>
                      <td class="py-1.5 pr-3" [fieldOf]="row" qitsField="application">
                        {{ row.application }}
                      </td>
                      <td class="py-1.5" [fieldOf]="row" qitsField="image">
                        <span class="block min-w-[12rem] font-mono text-xs break-all">{{
                          row.image
                        }}</span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class SwarmServices {
  /** The swarm's id in Docker. */
  readonly id = input.required<string>();
  /** The swarm; undefined for one that only services name, as no node is in it any more. */
  readonly swarm = input.required<SwarmEntry | undefined>();
  /** The services that nodes-control runs in it. */
  readonly services = input.required<readonly ServiceEntry[]>();
  /** How many services of it nobody requests any more. */
  readonly orphans = input.required<number>();

  /** Where the values come from, for their marks. */
  protected readonly swarmsRead = { operation: SWARM_LIST };
  protected readonly servicesRead = { operation: SERVICE_LIST };

  protected readonly opening = outcomes('open-node-service', {
    service: exit('nodes/-/services/:service'),
    node: exit('nodes/:node'),
    orphans: exit('nodes/-/orphans'),
  });

  protected readonly headingId = computed(() => `swarm-${this.id()}`);
  protected readonly name = computed(() => {
    const swarm = this.swarm();
    return swarm ? swarmTitle(swarm) : this.id();
  });

  protected readonly marks = marks;
  protected readonly kept = KEPT;
  protected readonly title = swarmTitle;
  protected readonly machineWords = machineLabel;
  protected readonly serviceName = serviceName;
  protected readonly addresses = serviceAddressesLabel;
  protected readonly networksTitle = serviceNetworksTitle;
  protected readonly stateLabel = serviceStateLabel;
  protected readonly tone = serviceTone;
  protected readonly running = runningLabel;
  protected readonly operation = operationLabel;
  protected readonly outcome = outcomeLabel;
  protected readonly resultTone = outcomeTone;
  protected readonly minute = utcMinute;
}
