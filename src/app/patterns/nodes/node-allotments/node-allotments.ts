import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import { pollWhile } from '$core/events/poll-while';
import {
  ALLOTMENT,
  allotmentOf,
  allottedServiceOf,
  keptPercent,
  largest,
  mib,
  withoutAllotment,
} from '$core/nodes/node-allotments';
import { NODE_RESOURCES_POLL_MS } from '$core/nodes/node-resources';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { nodesRefusal, READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type { AllotmentEntry } from '$core/nodes/nodes.consumes';
import {
  ALLOTMENT_DELETE,
  ALLOTMENT_LIST,
  ALLOTMENT_PUT,
  ALLOTMENTS_SWITCH,
} from '$core/nodes/nodes.operations';
import { loadState } from '$core/resources/load-state';
import { EditLine } from '$patterns/nodes/edit-line/edit-line';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * How much of a node's usable memory each service may use (nodes-65, nodes-control's contract
 * §14.11): its percentage, what its containers have, the largest new container it can get now, and
 * what is left for it when the others use the whole of theirs. An administrator sets a percentage,
 * takes it back (an empty line) and switches the allotments of the node on and off. While they are
 * off, nodes-control places containers without them, and the table shows what they would say.
 *
 * Switching on is asked first, naming the services that have containers there and no percentage, as
 * those get nothing new from then on.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`) tells of a changed percentage and
 * of the switch, and without it `NODES_EVENTS` do. Nothing tells that a container takes or frees
 * memory, so the table is read again as often as the node's memory while the page is visible.
 */
@Component({
  selector: 'app-node-allotments',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    EditLine,
    EmptyText,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="allotments-heading">
      <h2
        id="allotments-heading"
        class="m-0 mb-1 flex flex-wrap items-center gap-2 text-base font-semibold"
      >
        Memory for each service
        <ui-chip [label]="applies() ? 'on' : 'off'" [tone]="applies() ? 'ok' : 'neutral'" />
      </h2>
      <p class="mt-0 mb-2 max-w-[45rem] text-sm text-fg-soft">
        The most each service may use here, in percent of the usable memory. It sets nothing aside.
        Jobs may go past it while memory is free; other containers may not. A service without a
        percentage gets no new container.
        @if (!applies()) {
          <strong data-allotments-off
            >These are switched off: containers are placed without them, and the table shows what
            they would say.</strong
          >
        }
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
          message="The percentages could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          @if (rows().length) {
            <div class="overflow-x-auto">
              <table
                class="w-full border-collapse text-left text-sm tabular-nums"
                aria-label="Memory for each service"
              >
                <thead>
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Service</th>
                    <th scope="col" class="py-1.5 pr-3 font-semibold">May use</th>
                    <th scope="col" class="py-1.5 pr-3 text-right font-semibold">Uses</th>
                    <th scope="col" class="py-1.5 pr-3 text-right font-semibold">
                      Largest new job
                    </th>
                    <th scope="col" class="py-1.5 pr-3 text-right font-semibold">
                      Largest other container
                    </th>
                    <th scope="col" class="py-1.5 text-right font-semibold">
                      Left when the others use all of theirs
                    </th>
                  </tr>
                </thead>
                <tbody [qitsEntityList]="list">
                  @for (row of rows(); track row.service) {
                    <tr
                      class="border-b border-line-subtle align-top"
                      [qitsEntity]="row"
                      entityKey="service"
                      [attr.data-allotment]="row.service"
                    >
                      <th scope="row" class="py-1.5 pr-3 font-medium break-all">
                        <span [fieldOf]="row" qitsField="service">{{ row.service }}</span>
                        @if (row.waits) {
                          <ui-chip
                            class="ml-1"
                            label="waits for memory"
                            tone="waiting"
                            [fieldOf]="row"
                            [qitsField]="marks.waits"
                          />
                        }
                      </th>
                      <td class="py-1.5 pr-3">
                        <app-edit-line
                          [label]="'Percentage of ' + row.service"
                          example="45"
                          [unit]="' %, ' + mib(row.allottedMb)"
                          none="None: gets nothing new"
                          [value]="'' + (row.percent ?? '')"
                          [save]="saving(row.service)"
                          [fieldOf]="row"
                          [qitsField]="marks.allotted"
                        />
                      </td>
                      <td class="py-1.5 pr-3 text-right" [fieldOf]="row" [qitsField]="marks.used">
                        {{ mib(row.usedMb) }}
                      </td>
                      <td class="py-1.5 pr-3 text-right" [fieldOf]="row" [qitsField]="marks.job">
                        {{ mib(most(row).job) }}
                      </td>
                      <td
                        class="py-1.5 pr-3 text-right"
                        [fieldOf]="row"
                        [qitsField]="marks.permanent"
                      >
                        {{ mib(most(row).other) }}
                      </td>
                      <td
                        class="py-1.5 text-right"
                        [fieldOf]="row"
                        [qitsField]="marks.kept"
                        data-kept
                      >
                        {{ kept(row) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p uiEmptyText class="m-0 text-sm text-fg-muted">
              No service has a percentage or a container on this node.
            </p>
          }
        </ui-spinner>

        <form
          class="mt-3 flex flex-wrap items-end gap-2"
          aria-label="Give a service a percentage"
          (submit)="$event.preventDefault(); add()"
        >
          <label class="grid gap-1 text-xs text-fg-muted">
            Service, by the client it signs in as
            <input
              #service
              class="h-9 w-72 max-w-full rounded-md border border-line-strong bg-surface px-2 font-mono text-sm text-fg"
              type="text"
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <label class="grid gap-1 text-xs text-fg-muted">
            Percent
            <input
              #percent
              class="h-9 w-20 rounded-md border border-line-strong bg-surface px-2 font-mono text-sm text-fg"
              type="text"
              inputmode="numeric"
              autocomplete="off"
            />
          </label>
          <ui-action-button [action]="adding()" />
        </form>
        @if (refusal(); as text) {
          <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-allotment-refusal>
            {{ text }}
          </p>
        }

        @if (asking()) {
          <div
            class="mt-3 max-w-[45rem] rounded-md border border-warning-line bg-warning-soft px-4 py-3 text-sm text-fg"
            role="alertdialog"
            aria-label="Switch the percentages on"
            aria-describedby="allotments-switch-text"
          >
            <p id="allotments-switch-text" class="mt-0 mb-3">
              From now on, new containers and more memory on {{ node() }} follow the percentages.
              Nothing that runs is stopped.
              @if (bare().length) {
                <strong data-bare
                  >Without a percentage, and so without new containers here:
                  @for (row of bare(); track row.service; let last = $last) {
                    <span [qitsEntity]="row" entityKey="service"
                      ><span [fieldOf]="row" qitsField="service">{{ row.service }}</span
                      >{{ last ? '.' : ', ' }}</span
                    >
                  }
                </strong>
              }
              A service that is not in the table gets none either.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="confirm()" />
              <ui-action-button [action]="leave" />
            </div>
          </div>
        } @else {
          <div class="mt-3"><ui-action-button [action]="turning()" /></div>
        }
      }
    </section>
  `,
})
export class NodeAllotments {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  /** The node's target name. */
  readonly node = input.required<string>();
  /** Whether the allotments of the node are switched on (the node's `allotmentsApply`). */
  readonly applies = input.required<boolean>();
  /** The switch was turned: the node has to be read again. */
  readonly switched = output();

  protected readonly list = qitsResource(
    readSettled(ALLOTMENT_LIST, this.live),
    () => (this.browser && this.node() ? { query: { node: this.node() } } : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );
  protected readonly rows = computed(
    (): readonly AllotmentEntry[] => (this.list.hasValue() ? this.list.value() : undefined) ?? [],
  );
  protected readonly state = computed(() => loadState(this.list));
  protected readonly forbidden = computed(() => readForbidden(this.list));
  protected readonly bare = computed(() => withoutAllotment(this.rows()));

  private readonly putting = qitsMutation(ALLOTMENT_PUT);
  private readonly clearing = qitsMutation(ALLOTMENT_DELETE);
  private readonly switching = qitsMutation(ALLOTMENTS_SWITCH);

  private readonly service = viewChild<ElementRef<HTMLInputElement>>('service');
  private readonly percent = viewChild<ElementRef<HTMLInputElement>>('percent');

  protected readonly pending = signal(false);
  protected readonly asking = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly mib = mib;
  protected readonly marks = {
    allotted: { derived: ['percent', 'allottedMb'] },
    used: { derived: ['usedMb'] },
    job: { derived: ['newJobMb', 'percent'] },
    permanent: { derived: ['newPermanentMb', 'allottedMb', 'usedMb'] },
    kept: { derived: ['percent'] },
    waits: { derived: ['waits'] },
  } as const;

  protected readonly adding = computed((): Action => ({
    label: 'Set percentage',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => void this.add(),
  }));
  protected readonly turning = computed((): Action =>
    this.applies()
      ? {
          label: 'Switch off',
          variant: 'muted',
          disabled: this.pending(),
          callback: () => void this.turn('off'),
        }
      : {
          label: 'Switch on…',
          variant: 'muted',
          disabled: this.pending(),
          callback: () => {
            this.refusal.set(null);
            this.asking.set(true);
          },
        },
  );
  protected readonly confirm = computed((): Action => ({
    label: `Switch on for ${this.node()}`,
    variant: 'danger',
    disabled: this.pending(),
    callback: () => void this.turn('on'),
  }));
  protected readonly leave: Action = {
    label: 'Leave them off',
    variant: 'muted',
    callback: () => this.asking.set(false),
  };

  constructor() {
    followChanged(this.live, this.list);
    pollWhile({
      active: () => true,
      everyMs: NODE_RESOURCES_POLL_MS,
      refresh: () => this.reload(),
    });
  }

  reload(): void {
    this.list.reload();
  }

  protected most(row: AllotmentEntry) {
    return largest(row, this.applies());
  }

  protected kept(row: AllotmentEntry): string {
    const percent = keptPercent(row, this.rows());
    return percent === null ? '–' : `${percent} %`;
  }

  /** What Save of a service's line does; an empty line takes its percentage back. */
  protected saving(service: string): (line: string) => Promise<string | null> {
    return (line) => this.set(service, line);
  }

  protected async add(): Promise<void> {
    const service = this.service()?.nativeElement;
    const percent = this.percent()?.nativeElement;
    if (!service || !percent || this.pending()) return;
    const named = allottedServiceOf(service.value);
    if (named === null) {
      this.refusal.set('Name the service by the client it signs in as, such as dev-qits-release.');
      return;
    }
    if (!percent.value.trim()) {
      this.refusal.set(NO_PERCENT);
      return;
    }
    this.pending.set(true);
    const refusal = await this.set(named, percent.value);
    this.pending.set(false);
    this.refusal.set(refusal);
    if (refusal === null) service.value = percent.value = '';
  }

  /** Sets or takes back one percentage; answers why it was refused, or null. */
  private async set(service: string, line: string): Promise<string | null> {
    const path = { node: this.node(), service };
    try {
      if (!line.trim()) {
        await this.clearing.run({ path });
      } else {
        const percent = allotmentOf(line);
        if (percent === null) return NO_PERCENT;
        await this.putting.run({ path, body: { percent } });
      }
    } catch (error) {
      return nodesRefusal(error);
    }
    this.reload();
    return null;
  }

  private async turn(state: 'on' | 'off'): Promise<void> {
    if (this.pending()) return;
    this.pending.set(true);
    try {
      await this.switching.run({ path: { node: this.node() }, body: { state } });
      this.refusal.set(null);
      this.reload();
      this.switched.emit();
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.asking.set(false);
      this.pending.set(false);
    }
  }
}

const NO_PERCENT = `It is a whole number of percent from ${ALLOTMENT.min} to ${ALLOTMENT.max}.`;
