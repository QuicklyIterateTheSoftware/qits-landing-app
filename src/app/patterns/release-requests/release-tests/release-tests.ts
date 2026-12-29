import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { mayNameRequest } from '$core/projects/release-request-events';
import { plainText } from '$core/release/ansi';
import { followStepEnds } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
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
  failedBuildStep,
  nothingToCompare,
  testFigures,
  testKey,
  testRows,
  type TestRef,
  type TestRow,
} from '$core/release-requests/test-report';
import { REPORT_TESTS, TEST_REPORT } from '$core/release-requests/test-report.operations';
import type { RepositoryRef } from '$core/repositories/repository-ref';
import { loadState } from '$core/resources/load-state';
import { ReleaseTest } from '$patterns/release-requests/release-test/release-test';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { TestList } from '$ui/components/test-results/test-list';
import { TestResultsView } from '$ui/components/test-results/test-results';

/**
 * A release request's Tests tab (qits-5226): the newest full test report a build of it stored, its
 * figures against the newest released version, and every test, the failed ones first.
 *
 * The report names its commit always, and is marked OUTDATED when that is not the request's current
 * one; it stays until a newer one takes its place. Once pruned only its figures are left.
 *
 * The open test is the address (`?suite=&test=`, `&nth=` for a second one of the same name), never a
 * position, which counts anew in every report: after a newer report the same test is open, or a line
 * says that the report does not have it. Its long texts are read once it is open
 * (`app-release-test`).
 *
 * Staleness (qits-5566): the small report read is made again when a step of the request ended, as
 * its live stream tells (a report is there when the step `submit reports` ends), or, without a
 * stream, after the events of its steps and changes (`RELEASE_STEP_EVENTS`). The list, which
 * may be over a megabyte, is read again only when that names another report (`stepRunId`), and the
 * old one stays shown until then. A test the service refuses because the report was replaced reads
 * the report again too.
 *
 * Marks (qits-2141): the section is the report read, its facts the report's fields; the list is the
 * tests' read.
 */
@Component({
  selector: 'app-release-tests',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    ReleaseTest,
    Spinner,
    TestList,
    TestResultsView,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="test-report"
      [qitsEntityList]="report"
    >
      <h2 id="test-report" class="m-0 mb-1 text-base font-semibold">Test report</h2>
      <ui-load-failure
        message="This request’s test report could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="report.reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        @if (answer(); as answer) {
          @if (answer.report; as shown) {
            <div class="contents" [qitsEntity]="shown" entityKey="stepRunId">
              <p class="mt-0 mb-2 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft">
                @if (shown.outdated) {
                  <ui-chip
                    label="OUTDATED"
                    tone="waiting"
                    [fieldOf]="shown"
                    qitsField="outdated"
                    data-outdated
                  />
                }
                <span
                  >of commit
                  <span
                    class="font-mono text-fg"
                    [title]="shown.sha"
                    [fieldOf]="shown"
                    [qitsField]="marks.sha"
                    data-report-sha
                    >{{ short(shown.sha) }}</span
                  ></span
                >
                <span
                  class="text-xs text-fg-muted"
                  [title]="instant(shown.storedAt)"
                  [fieldOf]="shown"
                  [qitsField]="marks.storedAt"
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
                  >; this report is of an earlier one.
                  {{
                    building()
                      ? 'The build is running. Its report takes the place of this one.'
                      : 'It stays until a build stores a newer one.'
                  }}
                </p>
              }
              @if (failedElsewhere(); as step) {
                <div
                  class="mb-2 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm break-words"
                  role="status"
                  [fieldOf]="request()"
                  [qitsField]="marks.build"
                  data-build-failed
                >
                  <p class="m-0">
                    <span class="font-semibold">{{
                      shown.warnings
                        ? 'The build failed, but no test in this report did: it failed outside its tests, or in one that could not be read.'
                        : 'The build failed outside its tests: every test in this report passed or was skipped.'
                    }}</span>
                    {{ plain(step.detail) }}
                  </p>
                  <a
                    class="text-accent no-underline hover:underline"
                    [qitsExit]="steps.step"
                    [exitParams]="{ slug: slug(), stepRunId: '' + step.stepRunId }"
                    >Open step {{ step.stepRunId }}</a
                  >
                </div>
              }
              <ui-test-results
                class="mb-3"
                [figures]="figures()"
                [against]="against()"
                [fieldOf]="answer"
                [qitsField]="marks.figures"
              />
              @if (shown.warnings) {
                <p
                  class="mt-0 mb-3 text-sm text-warning-strong"
                  [fieldOf]="shown"
                  [qitsField]="marks.warnings"
                  data-warnings
                >
                  {{ shown.warnings }}
                  {{ shown.warnings === 1 ? 'report file' : 'report files' }} could not be read, so
                  tests may be missing here.
                </p>
              }
              @if (shown.prunedAt) {
                <p
                  class="m-0 py-2 text-sm text-fg-soft"
                  [title]="instant(shown.prunedAt)"
                  [fieldOf]="shown"
                  [qitsField]="marks.pruned"
                  data-pruned
                >
                  The tests of this report were removed {{ ago(shown.prunedAt) }} to save room. Only
                  its figures are kept.
                </p>
              }
            </div>
            @if (listed()) {
              <ui-load-failure
                message="The tests of this report could not be read."
                [class.hidden]="testsState() !== 'error'"
                (retry)="tests.reload()"
              />
              <ui-spinner
                [state]="testsState()"
                class="min-h-24"
                [class.hidden]="testsState() === 'error'"
                [qitsEntityList]="tests"
              >
                @if (list(); as list) {
                  @if (absent(); as test) {
                    <p
                      class="mt-0 mb-2 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm break-words"
                      role="status"
                      [fieldOf]="list"
                      [qitsField]="marks.tests"
                      data-absent-test
                    >
                      This report has no test “{{ test.name }}” in {{ test.suite }}.
                    </p>
                  }
                  <ui-test-list
                    [rows]="rows()"
                    [open]="opened()?.key ?? ''"
                    [detail]="detail"
                    (toggle)="toggle($event)"
                    [fieldOf]="list"
                    [qitsField]="marks.tests"
                  />
                }
              </ui-spinner>
            }
          } @else {
            <p
              uiEmptyText
              class="m-0 py-2 text-sm text-fg-muted"
              [fieldOf]="answer"
              [qitsField]="marks.none"
              data-no-report
            >
              {{
                building()
                  ? 'No test report yet: the build is running, and its report is here when it ends.'
                  : 'No test report yet: no build of this request has stored one.'
              }}
            </p>
          }
        }
      </ui-spinner>
    </section>
    <ng-template #detail>
      @if (opened(); as test) {
        <app-release-test
          [request]="request()"
          [test]="test"
          [stepRunId]="listedRun() ?? 0"
          [sha]="shown()?.sha ?? ''"
          [repository]="repository()"
          [slug]="slug()"
          (replaced)="report.reload()"
        />
      }
    </ng-template>
  `,
})
export class ReleaseTests {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();
  /** Its repository, as qits-githost is asked for it; undefined while it is not known. */
  readonly repository = input<RepositoryRef | undefined>(undefined);
  /** The open project's slug. */
  readonly slug = input.required<string>();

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
  /** The report itself; undefined before the read, and while the request never had one. */
  protected readonly shown = computed(() => this.answer()?.report ?? undefined);

  /** Whether the report still has its tests. */
  protected readonly listed = computed(() => !!this.shown() && !this.shown()?.prunedAt);
  protected readonly tests = qitsResource(REPORT_TESTS, () =>
    this.listed() ? this.address() : undefined,
  );
  protected readonly testsState = computed(() => loadState(this.tests));
  protected readonly list = computed(() =>
    this.tests.hasValue() ? this.tests.value() : undefined,
  );
  /** The step run whose report the list is of. */
  protected readonly listedRun = computed(() => this.list()?.report?.stepRunId);
  protected readonly rows = computed(() => testRows(this.list()?.tests));

  /** Whether a build runs, so another report is on its way. */
  protected readonly building = computed(() => buildRuns(this.request()));

  /** A step's page, with its log, as the request's Overview links the failed one. */
  protected readonly steps = outcomes('open-request-step', {
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });
  /**
   * The step that made the build red although no test failed, of the report's own commit: without
   * it a red build under a report without failures reads as a mistake.
   */
  protected readonly failedElsewhere = computed(() => {
    const report = this.shown();
    return report && !report.outdated && !report.numbers.failed
      ? failedBuildStep(this.request())
      : undefined;
  });

  /** The released version's figures; none when it is this request's own release. */
  private readonly baseline = computed(() =>
    comparedReport(this.answer(), this.request().qualifiedId),
  );
  protected readonly figures = computed(() => {
    const numbers = this.shown()?.numbers;
    return numbers ? testFigures(numbers, this.baseline()?.numbers) : [];
  });
  protected readonly against = computed(() => {
    const baseline = this.baseline();
    return baseline
      ? `Changes are against the newest released version, ${baseline.version}.`
      : nothingToCompare(this.answer());
  });

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** The test the address names. */
  private readonly asked = computed((): TestRef | undefined => {
    const [suite, name] = [this.query().get('suite'), this.query().get('test')];
    return name === null ? undefined : { suite: suite ?? '', name, nth: this.nth() };
  });
  private readonly nth = computed(() => Number(this.query().get('nth')) || 1);

  /** The test the address names, in the list on show. */
  protected readonly opened = computed((): TestRow | undefined => {
    const asked = this.asked();
    const key = asked && testKey(asked);
    return key ? this.rows().find((row) => row.key === key) : undefined;
  });
  /** The test the address names, when the list on show does not have it. */
  protected readonly absent = computed(() => (this.opened() ? undefined : this.asked()));

  protected readonly marks = MARKS;
  protected readonly plain = plainText;
  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = formatRelativeTime;

  constructor() {
    followStepEnds(this.live, this.report);
    // The two reads name different reports: the older one is read again, once.
    let tried = '';
    effect(() => {
      const [shown, listed] = [this.shown()?.stepRunId, this.listedRun()];
      if (!shown || !listed || shown === listed || tried === `${shown} ${listed}`) return;
      tried = `${shown} ${listed}`;
      untracked(() => (shown > listed ? this.tests : this.report).reload());
    });
  }

  /** Opens `test`, or closes it when it is the open one: the address says which. */
  protected toggle(test: TestRow): void {
    const open = this.opened()?.key !== test.key;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        suite: open ? test.suite : null,
        test: open ? test.name : null,
        nth: open && test.nth > 1 ? test.nth : null,
      },
      queryParamsHandling: 'merge',
    });
  }
}

const MARKS = {
  sha: { derived: ['sha'] },
  storedAt: { derived: ['storedAt'] },
  outdated: { derived: ['sha', 'report.outdated'] },
  build: { derived: ['buildVerdict', 'pipeline'] },
  figures: { derived: ['report.numbers', 'released'] },
  warnings: { derived: ['warnings'] },
  pruned: { derived: ['prunedAt'] },
  none: { derived: ['report'] },
  tests: { derived: ['tests'] },
} as const;
