import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { entriesInOrder, introducingTickets, isUnmatched, parityKey } from '$core/release/parity';
import type { ClosedEntry, ParityReport, ReportEntry } from '$core/release/parity.consumes';
import { RELEASE_REQUEST_REPORTS } from '$core/release/parity.operations';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { loadState } from '$core/resources/load-state';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** A part of the report the tab lists: the delta's two halves, then every entry. */
interface Section {
  readonly title: string;
  readonly none: string;
  readonly entries: readonly ReportEntry[];
}

/**
 * A release request's Reports tab (qits-3721): its fold's CLI/landing feature parity report, read
 * through `RELEASE_REQUEST_REPORTS` (`getReleaseRequestReports`) only while the tab is open.
 * Information only, never a gate.
 *
 * It says which app the fold is compared with and at which release (`counterpartAt`), the counts
 * (unmatched, ignored) against main's (`main`: the release the delta is taken against), then the
 * delta: what this fold adds (`added`) and what it closes (`closed`, with what the entry is now),
 * and every entry: the operation (provider and operationId), the app that makes it, its status
 * (unmatched, or ignored with the reason) and the commit and ticket that introduced it, each ticket
 * opening its work item (`open-parity-work`). A fold without a report (`parity: null`: it ran
 * before release-tools printed one, or its parity step has not run yet) says so.
 *
 * The read follows the request: its params read the fold and the last change, so an event that
 * reads the request again reads its report again too (staleness, qits-1270).
 *
 * Marks (qits-2141): the section is the reports read, each entry an entity by its key
 * (`provider operationId madeBy`), each value its field or the fields it is derived from.
 */
@Component({
  selector: 'app-release-parity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, EmptyText, LoadFailure, QitsEntity, QitsEntityList, QitsExit, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="parity-report"
      [qitsEntityList]="reports"
      data-parity-report
    >
      <h2 id="parity-report" class="m-0 mb-1 text-base font-semibold">Feature parity</h2>
      <ui-load-failure
        message="This request’s reports could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="reports.reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        @if (report(); as report) {
          <p class="mt-0 mb-2 text-sm text-fg-soft" data-parity-summary>
            <span [fieldOf]="report" [qitsField]="marks.compared"
              >{{ report.repository }} against {{ report.counterpart }} at
              {{ report.counterpartAt }}:</span
            >
            <span class="font-semibold text-fg" [fieldOf]="report" [qitsField]="marks.unmatched">
              {{ report.unmatched ?? 0 }} unmatched</span
            >,
            <span [fieldOf]="report" [qitsField]="marks.ignored"
              >{{ report.ignored ?? 0 }} ignored</span
            >
            @if (report.main; as main) {
              {{ ' '
              }}<span class="text-fg-muted" [fieldOf]="report" [qitsField]="marks.main"
                >(main {{ main.version }}: {{ main.unmatched ?? 0 }} unmatched)</span
              >
            }
          </p>
          <p class="mt-0 mb-2 text-xs text-fg-muted">
            Information only: drift between the two apps never holds a release back.
          </p>

          @for (section of sections(); track section.title) {
            <h3
              class="mt-3 mb-1 text-sm font-semibold"
              [fieldOf]="report"
              [qitsField]="marks.sections"
            >
              {{ section.title }}
            </h3>
            @if (section.entries.length) {
              <ul
                class="m-0 flex list-none flex-col divide-y divide-line-subtle rounded border border-line-subtle p-0 text-sm"
              >
                @for (entry of section.entries; track key(entry)) {
                  <li
                    class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 py-1.5"
                    data-parity-entry
                    [qitsEntity]="entry"
                    entityKey="operationId"
                  >
                    <span
                      class="font-mono break-all text-fg"
                      [fieldOf]="entry"
                      [qitsField]="marks.operation"
                      >{{ entry.provider }} {{ entry.operationId }}</span
                    >
                    <span class="text-xs text-fg-soft" [fieldOf]="entry" qitsField="madeBy"
                      >made by {{ entry.madeBy }}</span
                    >
                    <ui-chip
                      [label]="entry.status ?? 'unknown'"
                      [tone]="unmatched(entry) ? 'waiting' : 'neutral'"
                      [fieldOf]="entry"
                      [qitsField]="marks.status"
                    />
                    @if (nowOf(entry); as now) {
                      <span class="text-xs text-success" [fieldOf]="report" [qitsField]="marks.now"
                        >now {{ now }}</span
                      >
                    }
                    @if (entry.reason) {
                      <span
                        class="text-xs text-fg-muted italic"
                        [fieldOf]="entry"
                        qitsField="reason"
                        >{{ entry.reason }}</span
                      >
                    }
                    <span
                      class="ml-auto flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted"
                      [fieldOf]="entry"
                      [qitsField]="marks.introduction"
                    >
                      <span class="font-mono" [title]="entry.introduction?.subject ?? ''">{{
                        entry.introduction?.shortSha
                      }}</span>
                      @for (ticket of tickets(entry); track ticket) {
                        <a
                          class="font-mono text-accent no-underline hover:underline"
                          [qitsExit]="work.item"
                          [exitParams]="{ slug: slug(), id: ticket }"
                          >{{ ticket }}</a
                        >
                      }
                    </span>
                  </li>
                }
              </ul>
            } @else {
              <p class="m-0 text-sm text-fg-muted" [fieldOf]="report" [qitsField]="marks.sections">
                {{ section.none }}
              </p>
            }
          }
        } @else {
          <p uiEmptyText class="m-0 py-2 text-sm text-fg-muted" data-no-parity-report>
            This fold has no parity report yet: its parity step has not run, or ran before reports
            were kept.
          </p>
        }
      </ui-spinner>
    </section>
  `,
})
export class ReleaseParity {
  /** The request on show: its repository, id, fold and last change address and time the read. */
  readonly request = input.required<ReleaseRequest>();
  /** The open project's slug, for the tickets' links. */
  readonly slug = input('');

  /** The fold's reports, read again whenever the request on show changes. */
  protected readonly reports = qitsResource(RELEASE_REQUEST_REPORTS, () => {
    const request = this.request();
    const repoId = request.repoId ?? '';
    const requestId = request.id ?? '';
    // Read again for a new fold or change of the request: its report moves with it.
    void [request.mergedSha, request.updatedAt];
    return repoId && requestId ? { path: { repoId, requestId } } : undefined;
  });

  protected readonly state = computed(() => loadState(this.reports));

  /** The fold's parity report; undefined before the read and while the fold has none. */
  protected readonly report = computed((): ParityReport | undefined =>
    this.reports.hasValue() ? (this.reports.value()?.parity ?? undefined) : undefined,
  );

  /** What this fold adds, what it closes, then every entry, each unmatched first. */
  protected readonly sections = computed((): readonly Section[] => {
    const report = this.report();
    return [
      { title: 'This fold adds', none: 'Nothing new.', entries: entriesInOrder(report?.added) },
      {
        title: 'This fold closes',
        none: 'Nothing closed.',
        entries: entriesInOrder(report?.closed),
      },
      {
        title: 'Every entry',
        none: 'The two apps make the same calls.',
        entries: entriesInOrder(report?.entries),
      },
    ];
  });

  /** What a closed entry is now (`matched`, …), by its key; undefined for any other entry. */
  private readonly closedNow = computed(
    (): ReadonlyMap<string, string> =>
      new Map(
        (this.report()?.closed ?? []).map((entry: ClosedEntry) => [parityKey(entry), entry.now]),
      ),
  );

  protected nowOf(entry: ReportEntry): string | undefined {
    return this.closedNow().get(parityKey(entry));
  }

  /** A ticket of an entry: its work item. */
  protected readonly work = outcomes('open-parity-work', {
    item: exit('projects/:slug/work/detail/:id'),
  });

  protected readonly marks = MARKS;
  protected readonly unmatched = isUnmatched;
  protected readonly tickets = introducingTickets;
  protected readonly key = parityKey;
}

/** What the tab derives from the report and its entries rather than shows as is. */
const MARKS = {
  compared: { derived: ['repository', 'counterpart', 'counterpartAt'] },
  main: { derived: ['main'] },
  operation: { derived: ['provider', 'operationId'] },
  introduction: { derived: ['introduction'] },
  status: { derived: ['status'] },
  sections: { derived: ['added', 'closed', 'entries'] },
  now: { derived: ['closed'] },
  unmatched: { derived: ['unmatched'] },
  ignored: { derived: ['ignored'] },
} as const;
