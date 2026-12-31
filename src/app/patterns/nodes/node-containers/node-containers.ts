import { isPlatformBrowser } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  qitsResource,
  QitsTriggers,
  stay,
} from '@qits/angular';
import {
  canGiveUp,
  canStart,
  canStop,
  containerMemory,
  containerStateLabel,
  containerTone,
  endLabel,
  healthLabel,
} from '$core/nodes/node-containers';
import {
  nodesRefusal,
  READ_FORBIDDEN,
  readForbidden,
  TERMINAL_FORBIDDEN,
} from '$core/nodes/nodes-refusals';
import type { ContainerEntry } from '$core/nodes/nodes.consumes';
import {
  CONTAINER_GIVE_UP,
  CONTAINER_LIST,
  CONTAINER_READ,
  CONTAINER_START,
  CONTAINER_STOP,
  OPEN_NODE_TERMINAL,
} from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { isMissing } from '$core/resources/resource-family';
import { parseWorkspaceSlotId } from '$core/workspaces/workspace-previews';
import { WorkspaceRef } from '$patterns/workspaces/workspace-ref/workspace-ref';
import { Chip } from '$ui/components/chip/chip';
import { JsonBlock } from '$ui/components/json-block/json-block';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** A write on one container. */
type Verb = 'start' | 'stop' | 'give-up';

/** The derived marks of the table's cells. */
const marks = {
  state: { derived: ['state', 'lastState', 'stateSince'] },
  health: { derived: ['health'] },
  end: { derived: ['exitCode', 'outOfMemory'] },
  memory: { derived: ['memoryMb', 'memoryUsedBytes'] },
  started: { derived: ['startedAt'] },
  verbs: { derived: ['state', 'wanted'] },
} as const;

/**
 * The containers that consumers requested on one node (qits-5341, nodes-control's contract §14): who
 * asked for each and as what (`consumer`, `reference`), its state (with what it was before while its
 * node is away), Docker's health check, how it ended (exit code, out of memory), its memory and when
 * it started. Start, Stop and Give up are an administrator's (qits:admin, qits:admin-agent,
 * qits:desk-admin); this app does not know the viewer's roles, so a refusal says which it needs
 * (`nodesRefusal`). Give up is asked first, as it ends the container for good and makes its volumes
 * orphans. Inspect opens Docker's inspect document of one container, read on demand
 * (`CONTAINER_READ`), as it is.
 *
 * Staleness (qits-1270): nodes-control announces no change of a container (§14) and the node's page
 * polls nothing for them: Refresh (the page's `reload`) and each write of this list read them again.
 */
@Component({
  selector: 'app-node-containers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    JsonBlock,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsField,
    QitsTriggers,
    Spinner,
    WorkspaceRef,
  ],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="containers-heading">
      <h2 id="containers-heading" class="m-0 mb-1 text-base font-semibold">Containers</h2>
      <p class="mt-0 mb-2 text-sm text-fg-soft">
        What consumers requested on this node through the control service. Starting, stopping and
        giving up need an administrator.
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
          message="The containers could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          @if (refusal(); as text) {
            <p class="mt-0 mb-2 text-sm text-danger" role="alert" data-container-refusal>
              {{ text }}
            </p>
          }
          @if (rows().length) {
            <!-- The size container: 100cqw below is its visible width, however far the table scrolls. -->
            <div class="@container relative overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm" aria-label="Containers">
                <thead>
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th class="py-1.5 pr-3 font-semibold">Consumer</th>
                    <th class="py-1.5 pr-3 font-semibold">State</th>
                    <th class="py-1.5 pr-3 font-semibold">Health</th>
                    <th class="py-1.5 pr-3 font-semibold">Ended</th>
                    <th class="py-1.5 pr-3 font-semibold">Memory</th>
                    <th class="py-1.5 pr-3 font-semibold">Started</th>
                    <th class="py-1.5 font-semibold"><span class="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody [qitsEntityList]="list">
                  @for (row of rows(); track row.id) {
                    <tr
                      class="border-b border-line-subtle align-top"
                      [qitsEntity]="row"
                      entityKey="id"
                      [attr.data-container]="row.id"
                    >
                      <td class="py-1.5 pr-3">
                        <span class="block font-medium" [fieldOf]="row" qitsField="consumer">{{
                          row.consumer
                        }}</span>
                        @if (row.reference) {
                          @if (workspaceSlotId(row); as slotId) {
                            <span class="block text-xs">
                              <app-workspace-ref
                                [slotId]="slotId"
                                [label]="row.reference"
                                [fieldOf]="row"
                                qitsField="reference"
                              />
                            </span>
                          } @else {
                            <span
                              class="block text-xs text-fg-soft"
                              [fieldOf]="row"
                              qitsField="reference"
                              >{{ row.reference }}</span
                            >
                          }
                        }
                        <span
                          class="block font-mono text-xs break-all text-fg-muted"
                          [fieldOf]="row"
                          qitsField="image"
                          >{{ row.image }}</span
                        >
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
                          <span
                            class="mt-1 block max-w-[24rem] text-xs break-words text-danger"
                            [fieldOf]="row"
                            qitsField="problem"
                            >{{ row.problem }}</span
                          >
                        }
                      </td>
                      <td
                        class="py-1.5 pr-3"
                        [fieldOf]="row"
                        [qitsField]="marks.health"
                        data-health
                      >
                        {{ health(row) ?? '–' }}
                      </td>
                      <td class="py-1.5 pr-3" [fieldOf]="row" [qitsField]="marks.end" data-ended>
                        {{ ended(row) || '–' }}
                      </td>
                      <td
                        class="py-1.5 pr-3 whitespace-nowrap"
                        [fieldOf]="row"
                        [qitsField]="marks.memory"
                        data-memory
                      >
                        {{ memory(row) }}
                      </td>
                      <td
                        class="py-1.5 pr-3 whitespace-nowrap"
                        [fieldOf]="row"
                        [qitsField]="marks.started"
                      >
                        {{ minute(row.startedAt ?? undefined) || '–' }}
                      </td>
                      <td
                        class="py-1.5 whitespace-nowrap"
                        [fieldOf]="row"
                        [qitsField]="marks.verbs"
                      >
                        @if (row.state === 'running') {
                          <button
                            type="button"
                            [class]="button"
                            [disabled]="busy() !== null"
                            [qitsTriggers]="[openingTerminal.terminal, openingTerminal.refused]"
                            [attr.aria-label]="'bash in ' + (row.reference || row.id)"
                            (click)="openShell(row, 'bash')"
                          >
                            bash
                          </button>
                          <button
                            type="button"
                            [class]="button"
                            [disabled]="busy() !== null"
                            [qitsTriggers]="[openingTerminal.terminal, openingTerminal.refused]"
                            [attr.aria-label]="'sh in ' + (row.reference || row.id)"
                            (click)="openShell(row, 'sh')"
                          >
                            sh
                          </button>
                        }
                        @if (startable(row)) {
                          <button
                            type="button"
                            [class]="button"
                            [disabled]="busy() !== null"
                            (click)="act(row, 'start')"
                          >
                            Start
                          </button>
                        }
                        @if (stoppable(row)) {
                          <button
                            type="button"
                            [class]="button"
                            [disabled]="busy() !== null"
                            (click)="act(row, 'stop')"
                          >
                            Stop
                          </button>
                        }
                        @if (givable(row)) {
                          <button
                            type="button"
                            [class]="button"
                            [disabled]="busy() !== null"
                            [attr.aria-expanded]="confirming() === row.id"
                            (click)="askGiveUp(row)"
                          >
                            Give up…
                          </button>
                        }
                        <button
                          type="button"
                          [class]="button"
                          [attr.aria-expanded]="inspected() === row.id"
                          [attr.aria-label]="'Inspect ' + (row.reference || row.id)"
                          (click)="toggleInspect(row)"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                    @if (confirming() === row.id) {
                      <tr class="border-b border-line-subtle" data-confirm>
                        <td colspan="7" class="p-0">
                          <div
                            #question
                            class="sticky left-0 w-[100cqw] py-1.5 text-right"
                            [fieldOf]="row"
                            [qitsField]="marks.verbs"
                          >
                            <span class="mr-2 text-xs text-danger" role="status"
                              >Ends it for good; its volumes stay a week as orphans.</span
                            >
                            <button
                              type="button"
                              [class]="dangerButton"
                              [disabled]="busy() !== null"
                              (click)="act(row, 'give-up')"
                            >
                              {{ busy() === row.id ? 'Giving up…' : 'Give it up' }}
                            </button>
                            <button type="button" [class]="button" (click)="confirming.set(null)">
                              Keep it
                            </button>
                          </div>
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="list">
              No consumer has a container on this node.
            </p>
          }

          @if (inspected(); as id) {
            <section
              class="mt-4 rounded-md border border-line p-3"
              aria-labelledby="inspect-heading"
              data-inspect
            >
              <div class="mb-2 flex items-center justify-between gap-2">
                <h3 id="inspect-heading" class="m-0 text-sm font-semibold break-all">
                  docker inspect {{ id }}
                </h3>
                <button type="button" [class]="button" (click)="inspected.set(null)">Close</button>
              </div>
              @if (inspectGone()) {
                <p class="m-0 text-sm text-fg" role="status">
                  This container is gone; it was given up after the list was read.
                </p>
              } @else {
                <ui-load-failure
                  message="The inspect document could not be read."
                  [class.hidden]="inspectState() !== 'error'"
                  (retry)="inspect.reload()"
                />
                <ui-spinner
                  [state]="inspectState()"
                  class="min-h-12"
                  [class.hidden]="inspectState() === 'error'"
                >
                  @if (document(); as shown) {
                    <div [qitsEntity]="shown" entityKey="id" [entitySource]="inspect">
                      @if (inspectText(shown); as json) {
                        <details open>
                          <summary class="cursor-pointer text-xs text-fg-soft">
                            Docker’s document, as the node reported it
                          </summary>
                          <ui-json-block
                            class="mt-2"
                            heading="docker inspect"
                            [json]="json"
                            [fieldOf]="shown"
                            [qitsField]="{ derived: ['inspect'] }"
                          />
                        </details>
                      } @else {
                        <p
                          class="m-0 text-sm text-fg-muted"
                          role="status"
                          [fieldOf]="shown"
                          [qitsField]="{ derived: ['inspect'] }"
                        >
                          The node has not reported an inspect document yet: it comes soon after the
                          container runs.
                        </p>
                      }
                    </div>
                  }
                </ui-spinner>
              }
            </section>
          }
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeContainers {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The node's name, as its target is called. */
  readonly node = input.required<string>();

  protected readonly marks = marks;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly button =
    'mr-1 cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-fg-soft hover:bg-surface-muted disabled:cursor-default disabled:opacity-60 aria-expanded:bg-accent-soft aria-expanded:text-fg';
  protected readonly dangerButton =
    'mr-1 cursor-pointer rounded-md border border-danger-line bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger hover:bg-surface-muted disabled:cursor-default disabled:opacity-60';

  protected readonly list = qitsResource(CONTAINER_LIST, () =>
    this.browser && this.node() ? { query: { node: this.node() } } : undefined,
  );
  protected readonly rows = computed(
    (): readonly ContainerEntry[] => (this.list.hasValue() ? this.list.value() : undefined) ?? [],
  );
  protected readonly state = computed(() => loadState(this.list));
  protected readonly forbidden = computed(() => readForbidden(this.list));

  /** The container whose inspect document is open. */
  protected readonly inspected = signal<string | null>(null);
  protected readonly inspect = qitsResource(CONTAINER_READ, () => {
    const container = this.inspected();
    return this.browser && container ? { path: { container } } : undefined;
  });
  protected readonly document = computed(() =>
    this.inspect.hasValue() ? this.inspect.value() : undefined,
  );
  protected readonly inspectState = computed(() => loadState(this.inspect));
  protected readonly inspectGone = computed(() => isMissing(this.inspect));

  /** The container whose Give up waits for its confirmation. */
  protected readonly confirming = signal<string | null>(null);
  /** The open confirmation. It opens below its row, so the page scrolls to it when it is not seen. */
  private readonly question = viewChild<ElementRef<HTMLElement>>('question');
  private readonly showQuestion = afterRenderEffect(() =>
    this.question()?.nativeElement.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
  );
  /** The container a write is under way for. */
  protected readonly busy = signal<string | null>(null);
  protected readonly refusal = signal<string | null>(null);

  private readonly starting = qitsMutation(CONTAINER_START);
  private readonly stopping = qitsMutation(CONTAINER_STOP);
  private readonly givingUp = qitsMutation(CONTAINER_GIVE_UP);
  private readonly opening = qitsMutation(OPEN_NODE_TERMINAL);
  protected readonly openingTerminal = outcomes('open-node-terminal', {
    terminal: exit('nodes/-/terminals/:terminal'),
    refused: stay(),
  });

  protected readonly stateLabel = containerStateLabel;
  protected readonly tone = containerTone;
  protected readonly health = healthLabel;
  protected readonly ended = endLabel;
  protected readonly memory = containerMemory;
  protected readonly minute = utcMinute;
  protected readonly startable = canStart;
  protected readonly stoppable = canStop;
  protected readonly givable = canGiveUp;

  protected workspaceSlotId(row: ContainerEntry): number | undefined {
    return row.consumer === 'qits-workspaces' ? parseWorkspaceSlotId(row.reference) : undefined;
  }

  /** Reads the containers again, and the open inspect document. */
  reload(): void {
    this.list.reload();
    if (this.inspected()) this.inspect.reload();
  }

  protected toggleInspect(row: ContainerEntry): void {
    this.inspected.set(this.inspected() === row.id ? null : row.id);
  }

  protected askGiveUp(row: ContainerEntry): void {
    this.refusal.set(null);
    this.confirming.set(row.id);
  }

  /** Docker's document, pretty-printed; empty while the node has not reported one. */
  protected inspectText(shown: { inspect?: unknown }): string {
    return shown.inspect === null || shown.inspect === undefined
      ? ''
      : JSON.stringify(shown.inspect, null, 2);
  }

  protected async openShell(row: ContainerEntry, shell: 'bash' | 'sh'): Promise<void> {
    const node = this.node();
    if (!node || this.busy() !== null) return;
    this.refusal.set(null);
    this.busy.set(row.id);
    try {
      const opened = await this.opening.run({
        path: { node },
        body: { kind: 'EXEC', container: row.id, shell },
      });
      if (opened?.id) {
        void this.openingTerminal.terminal.go({ terminal: opened.id }, { queryParams: { node } });
      }
    } catch (error) {
      this.openingTerminal.refused.reach();
      this.refusal.set(nodesRefusal(error, TERMINAL_FORBIDDEN));
    } finally {
      this.busy.set(null);
    }
  }

  protected async act(row: ContainerEntry, verb: Verb): Promise<void> {
    const path = { container: row.id };
    this.refusal.set(null);
    this.busy.set(row.id);
    try {
      if (verb === 'start') await this.starting.run({ path });
      else if (verb === 'stop') await this.stopping.run({ path });
      else await this.givingUp.run({ path });
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.busy.set(null);
      this.confirming.set(null);
    }
    this.reload();
  }
}
