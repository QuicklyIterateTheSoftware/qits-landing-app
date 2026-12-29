import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { mayNameRequest } from '$core/projects/release-request-events';
import { followStepEnds } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import {
  changedLinesText,
  measuredText,
  notComparedReason,
  uncoveredFiles,
} from '$core/release-requests/changed-coverage';
import { comparedWithMain } from '$core/release-requests/release-changes';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import {
  buildRuns,
  comparedReport,
  coverageFigure,
  nothingToCompare,
} from '$core/release-requests/test-report';
import { CHANGED_COVERAGE, TEST_REPORT } from '$core/release-requests/test-report.operations';
import { loadState } from '$core/resources/load-state';
import { ReleasedVersion } from '$patterns/release-requests/released-version/released-version';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * The coverage on a release request's Reports tab (qits-5227): how many of the measured lines a test
 * ran, against the newest released version, and the lines this request changed that no test ran.
 * Information only, never a gate.
 *
 * Each file, and each range of lines, opens on the Changes tab. The line numbers are those of the
 * report's own commit, so the ranges of an OUTDATED report are text. Generated files
 * (`isGenerated`) are apart, folded, and not in the count.
 *
 * The two reads are shown each as it arrives, and one failing leaves the other: the figures
 * (`TEST_REPORT`), read again after the request's steps, and the changed lines
 * (`CHANGED_COVERAGE`), which the service works out for seconds, so they are read again only for
 * another report.
 *
 * Marks (qits-2141): each part is its read, a file with uncovered lines the answer's `files`.
 */
@Component({
  selector: 'app-release-coverage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    NgTemplateOutlet,
    QitsEntityList,
    QitsField,
    ReleasedVersion,
    RouterLink,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="release-coverage"
    >
      <h2 id="release-coverage" class="m-0 mb-1 text-base font-semibold">Coverage</h2>
      <ui-load-failure
        message="This request’s coverage could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="report.reload()"
      />
      <ui-spinner
        [state]="state()"
        class="min-h-8"
        [class.hidden]="state() === 'error'"
        [qitsEntityList]="report"
      >
        @if (answer(); as answer) {
          @if (answer.report; as shown) {
            <p class="mt-0 mb-2 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft">
              @if (shown.outdated) {
                <ui-chip
                  label="OUTDATED"
                  tone="waiting"
                  [fieldOf]="answer"
                  [qitsField]="marks.report"
                  data-outdated
                />
              }
              <span
                >of commit
                <span
                  class="font-mono text-fg"
                  [title]="shown.sha"
                  [fieldOf]="answer"
                  [qitsField]="marks.report"
                  >{{ short(shown.sha) }}</span
                ></span
              >
              <span
                class="text-xs text-fg-muted"
                [title]="instant(shown.storedAt)"
                [fieldOf]="answer"
                [qitsField]="marks.report"
                >{{ ago(shown.storedAt) }}</span
              >
            </p>
            @if (shown.outdated) {
              <p
                class="mt-0 mb-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm break-words"
                role="status"
                [fieldOf]="answer"
                [qitsField]="marks.outdated"
                data-outdated-note
              >
                This request is at commit
                <span class="font-mono" [title]="answer.sha ?? ''">{{ short(answer.sha) }}</span
                >; this coverage is of an earlier one.
                {{
                  building()
                    ? 'The build is running. Its report takes the place of this one.'
                    : 'It stays until a build stores a newer one.'
                }}
              </p>
            }
            <p
              class="m-0 text-sm text-fg-soft"
              [fieldOf]="answer"
              [qitsField]="marks.figures"
              data-coverage
            >
              @if (shown.numbers.lines) {
                <strong class="text-base text-fg tabular-nums">{{ figure()?.value }}</strong>
                of the measured lines ran in a test ({{ shown.numbers.covered }} of
                {{ shown.numbers.lines }}).
                @if (figure()?.change; as change) {
                  <strong [class]="tones[figure()?.tone ?? 'none']">{{ change }}</strong>
                  against the newest released version,
                  <app-released-version
                    [version]="released()?.version ?? ''"
                    [repoName]="request().repoName"
                    [slug]="slug()"
                    [repo]="repo()"
                  />.
                } @else {
                  {{ nothingToCompare() }}
                }
              } @else {
                The build measured no coverage, so nothing is known of the changed lines either.
              }
            </p>
          } @else {
            <p
              uiEmptyText
              class="m-0 py-2 text-sm text-fg-muted"
              [fieldOf]="answer"
              [qitsField]="marks.report"
              data-no-coverage
            >
              {{
                building()
                  ? 'No coverage yet: the build is running, and its report is here when it ends.'
                  : 'No coverage yet: no build of this request has stored a test report.'
              }}
            </p>
          }
        }
      </ui-spinner>

      @if (linesWanted()) {
        <h3 class="mt-3 mb-1 text-sm font-semibold">Changed lines no test ran</h3>
        <ui-load-failure
          message="The changed lines no test ran could not be read."
          [class.hidden]="changedState() !== 'error'"
          (retry)="changed.reload()"
        />
        <ui-spinner
          [state]="changedState()"
          class="min-h-8 text-sm"
          [class.hidden]="changedState() === 'error'"
          [qitsEntityList]="changed"
        >
          @if (lines(); as lines) {
            <p class="m-0 font-semibold" [fieldOf]="lines" [qitsField]="marks.lines" data-lines>
              {{ linesText(lines) }}
            </p>
            <p class="m-0 mb-2 text-fg-soft" [fieldOf]="lines" [qitsField]="marks.measured">
              {{ measured(lines) }}
              @if (lines.baseTag; as version) {
                Compared with
                <app-released-version
                  [version]="version"
                  [repoName]="request().repoName"
                  [slug]="slug()"
                  [repo]="repo()"
                />.
              } @else if (lines.base) {
                {{ withMain(lines.base) }}
              }
            </p>
            @if (files().written.length || files().generated.length) {
              @if (linesOutdated()) {
                <p class="m-0 mb-2 text-fg-soft" [fieldOf]="lines" [qitsField]="marks.linesReport">
                  The line numbers are those of commit
                  <span class="font-mono">{{ short(lines.report?.sha) }}</span
                  >, so they may have moved since.
                </p>
              }
            }
            @if (files().written.length) {
              <ng-container
                [ngTemplateOutlet]="list"
                [ngTemplateOutletContext]="{ $implicit: files().written, label: 'Files' }"
              />
            }
            @if (files().generated.length) {
              <details class="mt-2 rounded-md border border-line px-3 py-2" data-generated>
                <summary
                  class="cursor-pointer font-semibold"
                  [fieldOf]="lines"
                  [qitsField]="marks.files"
                >
                  Generated files: {{ files().generatedLines }}
                  {{ files().generatedLines === 1 ? 'line' : 'lines' }}, not counted above
                </summary>
                <ng-container
                  [ngTemplateOutlet]="list"
                  [ngTemplateOutletContext]="{
                    $implicit: files().generated,
                    label: 'Generated files',
                  }"
                />
              </details>
            }
            @if (lines.leftOut.length) {
              <details
                class="mt-2 rounded-md border border-warning-line px-3 py-2"
                [open]="lines.leftOut.length <= 5"
                data-left-out
              >
                <summary
                  class="cursor-pointer font-semibold text-warning-strong"
                  [fieldOf]="lines"
                  [qitsField]="marks.leftOut"
                >
                  Not compared: {{ lines.leftOut.length }}
                  {{ lines.leftOut.length === 1 ? 'file' : 'files' }} with lines no test ran
                </summary>
                <ul class="m-0 mt-1 list-none p-0">
                  @for (file of lines.leftOut; track $index) {
                    <li class="py-0.5 break-words" [fieldOf]="lines" [qitsField]="marks.leftOut">
                      <span class="font-mono text-xs break-all">{{ file.path }}</span
                      >: {{ reason(file.reason) }}
                    </li>
                  }
                </ul>
              </details>
            }
          }
        </ui-spinner>
      }
    </section>

    <ng-template #list let-files let-label="label">
      <ul
        class="m-0 mt-1 list-none divide-y divide-line-subtle rounded border border-line-subtle p-0"
        [attr.aria-label]="label"
      >
        @for (file of filesOf(files); track file.path) {
          <li class="px-2 py-1.5" [attr.data-file]="file.path">
            <a
              class="font-mono text-xs break-all text-accent no-underline hover:underline"
              [routerLink]="[]"
              [queryParams]="{ tab: 'changes', path: file.path, files: null, lines: null }"
              queryParamsHandling="merge"
              >{{ file.path }}</a
            >
            <span class="ml-2 whitespace-nowrap text-fg-soft"
              >{{ file.count }} {{ file.count === 1 ? 'line' : 'lines' }}</span
            >
            <ul
              class="m-0 flex list-none flex-wrap gap-x-3 p-0 font-mono text-xs tabular-nums"
              aria-label="Lines"
            >
              @for (range of file.ranges; track range.lines) {
                <li>
                  @if (linesOutdated()) {
                    {{ range.text }}
                  } @else {
                    <a
                      class="inline-block py-0.5 text-accent no-underline hover:underline"
                      [routerLink]="[]"
                      [queryParams]="{
                        tab: 'changes',
                        path: file.path,
                        files: null,
                        lines: range.lines,
                      }"
                      queryParamsHandling="merge"
                      >{{ range.text }}</a
                    >
                  }
                </li>
              }
            </ul>
          </li>
        }
      </ul>
    </ng-template>
  `,
})
export class ReleaseCoverage {
  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();
  /** The open project's slug. */
  readonly slug = input.required<string>();
  /** The repository the page is opened under; undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });

  /** The request's live stream (qits-5566); its steps' ends read this again. */
  private readonly live = followRequest(() => this.address()?.path.requestId);

  protected readonly report = qitsResource(
    readSettled(TEST_REPORT, () => this.live()),
    this.address,
    {
      refreshOn: {
        names: RELEASE_STEP_EVENTS,
        when: (event): boolean =>
          isAway(this.live()) && mayNameRequest(event, this.request().qualifiedId),
      },
    },
  );
  protected readonly state = computed(() => loadState(this.report));
  protected readonly answer = computed(() =>
    this.report.hasValue() ? this.report.value() : undefined,
  );

  protected readonly changed = qitsResource(CHANGED_COVERAGE, this.address);
  protected readonly changedState = computed(() => loadState(this.changed));
  protected readonly lines = computed(() =>
    this.changed.hasValue() ? this.changed.value() : undefined,
  );

  /** Whether a build runs, so another report is on its way. */
  protected readonly building = computed(() => buildRuns(this.request()));

  /** Whether the changed lines have anything to add: not once it is known that nothing was measured. */
  protected readonly linesWanted = computed(() => {
    const answer = this.answer();
    return !answer || !!answer.report?.numbers.lines;
  });

  /** The released version's report; none when it is this request's own release. */
  protected readonly released = computed(() =>
    comparedReport(this.answer(), this.request().qualifiedId),
  );
  protected readonly figure = computed(() => {
    const numbers = this.answer()?.report?.numbers;
    return numbers && coverageFigure(numbers, this.released()?.numbers);
  });
  protected readonly nothingToCompare = computed(() =>
    this.released()
      ? 'The newest released version has no coverage to compare with.'
      : nothingToCompare(this.answer()),
  );

  protected readonly files = computed(() => uncoveredFiles(this.lines() ?? { files: [] }));

  /** Whether the line numbers are those of an earlier commit than the request's. */
  protected readonly linesOutdated = computed(() => {
    const of = this.lines()?.report;
    const shown = this.answer()?.report;
    return !!of?.outdated || (!!shown?.outdated && shown.stepRunId === of?.stepRunId);
  });

  protected readonly marks = MARKS;
  protected readonly tones = {
    worse: 'text-danger',
    better: 'text-success',
    none: 'text-fg',
  } as const;
  protected readonly linesText = changedLinesText;
  protected readonly measured = measuredText;
  protected readonly withMain = comparedWithMain;
  protected readonly reason = notComparedReason;
  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = formatRelativeTime;
  /** The template's own type of what its outlet hands it. */
  protected readonly filesOf = (files: ReturnType<typeof uncoveredFiles>['written']) => files;

  constructor() {
    followStepEnds(this.live, this.report);
    // The two reads name different reports: the older one is read again, once.
    let tried = '';
    effect(() => {
      const [answer, lines] = [this.answer(), this.lines()];
      if (!answer || !lines) return;
      const [shown, listed] = [answer.report?.stepRunId ?? 0, lines.report?.stepRunId ?? 0];
      if (shown === listed || tried === `${shown} ${listed}`) return;
      tried = `${shown} ${listed}`;
      untracked(() => (shown > listed ? this.changed : this.report).reload());
    });
  }
}

const MARKS = {
  report: { derived: ['report'] },
  outdated: { derived: ['sha', 'report'] },
  figures: { derived: ['report', 'released'] },
  lines: { derived: ['state', 'files', 'leftOut', 'changedFiles', 'measuredFiles'] },
  measured: { derived: ['state', 'changedFiles', 'measuredFiles', 'base', 'baseTag'] },
  linesReport: { derived: ['report'] },
  files: { derived: ['files'] },
  leftOut: { derived: ['leftOut'] },
} as const;
