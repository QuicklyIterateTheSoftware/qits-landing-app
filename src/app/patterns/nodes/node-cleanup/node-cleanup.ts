import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { formatBytes } from '$core/artifacts/artifact-listings';
import { READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type { RemovalEntry } from '$core/nodes/nodes.consumes';
import { NODE_CLEANUP } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** How many entries each list shows before "Show all". */
const FIRST = 10;

/** The derived marks of the section's values. */
const marks = {
  looked: { derived: ['lookedAt'] },
  remove: { derived: ['remove'] },
  total: { derived: ['removed', 'freedBytes'] },
  rows: { derived: ['removals'] },
  nothing: { derived: ['lookedAt', 'removals'] },
  at: { derived: ['at'] },
  freed: { derived: ['freedBytes'] },
} as const;

/**
 * What the agent of one node cleaned up in the last 30 days (qits-5497, nodes-control's contract
 * §20.4): first what it could not remove, with Docker's reason, then what it removed and how much
 * space that freed. The totals are the service's. The answer has every row; each list shows its newest
 * ten, and the rest after Show all. Rows are not grouped by run, as the API does not name one.
 *
 * Without a `lookedAt` the agent has reported no clean-up yet; the service keeps older removals, so
 * they show all the same. Reasons and names come from the machine and are only ever interpolated.
 *
 * Staleness (qits-1270): nodes-control announces no clean-up and agents look every ten minutes, so
 * nothing polls: Refresh (the page's `reload`) reads it again, and "Last looked at" says how old it is.
 */
@Component({
  selector: 'app-node-cleanup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyText, LoadFailure, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="cleanup-heading">
      <h2 id="cleanup-heading" class="m-0 mb-1 text-base font-semibold">Clean-up</h2>
      <p class="mt-0 mb-2 text-sm text-fg-soft">
        The agent removes images, stopped containers and networks of the platform that nothing uses
        any more. This is what it did in the last 30 days.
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
          message="The clean-up could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          @if (answer(); as shown) {
            <div
              class="grid grid-cols-[minmax(0,1fr)] gap-4 text-sm"
              [qitsEntity]="shown.node"
              entityKey="target"
              [entitySource]="read"
            >
              <div class="grid gap-1">
                <p
                  class="m-0 text-fg-soft"
                  [fieldOf]="shown"
                  [qitsField]="marks.looked"
                  data-looked
                >
                  @if (shown.lookedAt) {
                    Last looked at {{ minute(shown.lookedAt) }}.
                  } @else {
                    Its agent has not reported a clean-up yet.
                  }
                </p>
                @if (!shown.remove) {
                  <p
                    class="m-0 text-warning-strong"
                    [fieldOf]="shown"
                    [qitsField]="marks.remove"
                    data-only-reports
                  >
                    Removing is switched off: the agents only report what is unused.
                  </p>
                }
              </div>

              @if (failures().length) {
                <div data-failures>
                  <h3
                    id="cleanup-failures-heading"
                    class="m-0 mb-1 text-sm font-semibold"
                    [fieldOf]="shown"
                    [qitsField]="marks.rows"
                  >
                    Could not be removed ({{ failures().length }})
                  </h3>
                  <ul
                    id="cleanup-failures"
                    class="m-0 list-none p-0"
                    aria-labelledby="cleanup-failures-heading"
                    [qitsEntityList]="read"
                    listPath="removals"
                  >
                    @for (row of shownFailures(); track row.id) {
                      <li
                        class="border-t border-line-subtle py-1.5"
                        [qitsEntity]="row"
                        entityKey="id"
                        [attr.data-failure]="row.id"
                      >
                        <div class="flex flex-wrap items-baseline gap-x-3">
                          <span class="text-fg-soft" [fieldOf]="row" qitsField="kind">{{
                            row.kind
                          }}</span>
                          <span
                            class="min-w-0 font-mono text-xs wrap-anywhere"
                            [fieldOf]="row"
                            qitsField="name"
                            >{{ row.name }}</span
                          >
                          <span class="text-xs text-fg-muted" [fieldOf]="row" [qitsField]="marks.at"
                            >last try {{ minute(row.at) }}</span
                          >
                        </div>
                        <p
                          class="m-0 text-danger wrap-anywhere"
                          [fieldOf]="row"
                          qitsField="problem"
                        >
                          {{ row.problem }}
                        </p>
                      </li>
                    }
                  </ul>
                  @if (failures().length > first) {
                    <button
                      type="button"
                      [class]="button"
                      [fieldOf]="shown"
                      [qitsField]="marks.rows"
                      aria-controls="cleanup-failures"
                      [attr.aria-expanded]="allFailures()"
                      (click)="allFailures.set(!allFailures())"
                    >
                      {{ allFailures() ? 'Show fewer' : 'Show all ' + failures().length }}
                      <span class="sr-only">that could not be removed</span>
                    </button>
                  }
                </div>
              }

              @if (removed().length) {
                <div>
                  <h3
                    id="cleanup-removed-heading"
                    class="m-0 mb-1 text-sm font-semibold"
                    [fieldOf]="shown"
                    [qitsField]="marks.total"
                    data-cleaned-total
                  >
                    Removed: {{ shown.removed }}, {{ bytes(shown.freedBytes) }} freed
                  </h3>
                  <div class="relative overflow-x-auto">
                    <table
                      id="cleanup-removed"
                      class="w-full border-collapse text-left tabular-nums"
                      aria-labelledby="cleanup-removed-heading"
                    >
                      <thead>
                        <tr class="border-b border-line text-xs text-fg-muted">
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Removed at</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Kind</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Name</th>
                          <th scope="col" class="py-1.5 text-right font-semibold">Freed</th>
                        </tr>
                      </thead>
                      <tbody [qitsEntityList]="read" listPath="removals">
                        @for (row of shownRemoved(); track row.id) {
                          <tr
                            class="border-b border-line-subtle align-baseline"
                            [qitsEntity]="row"
                            entityKey="id"
                            [attr.data-removed]="row.id"
                          >
                            <td
                              class="py-1.5 pr-3 whitespace-nowrap"
                              [fieldOf]="row"
                              [qitsField]="marks.at"
                            >
                              {{ minute(row.at) }}
                            </td>
                            <td class="py-1.5 pr-3" [fieldOf]="row" qitsField="kind">
                              {{ row.kind }}
                            </td>
                            <td
                              class="min-w-60 py-1.5 pr-3 font-mono text-xs wrap-anywhere"
                              [fieldOf]="row"
                              qitsField="name"
                            >
                              {{ row.name }}
                            </td>
                            <td
                              class="py-1.5 text-right whitespace-nowrap"
                              [fieldOf]="row"
                              [qitsField]="marks.freed"
                              data-freed
                            >
                              {{ freed(row) }}
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  @if (removed().length > first) {
                    <button
                      type="button"
                      [class]="button"
                      [fieldOf]="shown"
                      [qitsField]="marks.rows"
                      aria-controls="cleanup-removed"
                      [attr.aria-expanded]="allRemoved()"
                      (click)="allRemoved.set(!allRemoved())"
                    >
                      {{ allRemoved() ? 'Show fewer' : 'Show all ' + removed().length }}
                      <span class="sr-only">that were removed</span>
                    </button>
                  }
                </div>
              } @else if (shown.lookedAt) {
                <p
                  uiEmptyText
                  class="m-0 text-fg-muted"
                  [fieldOf]="shown"
                  [qitsField]="marks.nothing"
                  data-nothing-removed
                >
                  It has removed nothing in the last 30 days.
                </p>
              }
            </div>
          }
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeCleanup {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The node's name, as its target is called. */
  readonly node = input.required<string>();

  protected readonly read = qitsResource(NODE_CLEANUP, () =>
    this.browser && this.node() ? { path: { node: this.node() } } : undefined,
  );
  protected readonly answer = computed(() =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));

  private readonly rows = computed((): readonly RemovalEntry[] => this.answer()?.removals ?? []);
  protected readonly failures = computed(() => this.rows().filter((row) => row.problem !== null));
  protected readonly removed = computed(() => this.rows().filter((row) => row.problem === null));

  /** Whether each list shows more than its first ten. */
  protected readonly allFailures = signal(false);
  protected readonly allRemoved = signal(false);
  protected readonly shownFailures = computed(() =>
    this.allFailures() ? this.failures() : this.failures().slice(0, FIRST),
  );
  protected readonly shownRemoved = computed(() =>
    this.allRemoved() ? this.removed() : this.removed().slice(0, FIRST),
  );

  protected readonly first = FIRST;
  protected readonly marks = marks;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly minute = utcMinute;
  protected readonly bytes = formatBytes;
  protected readonly button =
    'mt-1 cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-fg-soft underline hover:text-fg';

  /** Reads the clean-up again. */
  reload(): void {
    this.read.reload();
  }

  /** The space a removal freed; a dash when nobody knows it. */
  protected freed(row: RemovalEntry): string {
    return row.freedBytes === null ? '–' : formatBytes(row.freedBytes);
  }
}
