import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  untracked,
} from '@angular/core';
import { QitsApiError, QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import { testPlace } from '$core/release-requests/test-code';
import { hasFailed, type TestRow } from '$core/release-requests/test-report';
import type { ReportTest } from '$core/release-requests/test-report.consumes';
import { REPORT_TEST } from '$core/release-requests/test-report.operations';
import type { RepositoryRef } from '$core/repositories/repository-ref';
import { loadState } from '$core/resources/load-state';
import { ReleaseTestCode } from '$patterns/release-requests/release-test-code/release-test-code';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { OutputText } from '$ui/components/output-text/output-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** Why a test could not be read, by the refusal's code. */
const REFUSALS: Readonly<Record<string, string>> = {
  TEST_REPORT_REPLACED: 'A newer report took the place of this one.',
  TEST_REPORT_PRUNED: 'The tests of this report were removed to save room.',
  NO_SUCH_TEST: 'The report no longer has this test.',
};

/**
 * An open test of a release request's test report (qits-5226): its suite and name in full, why it
 * failed, its stack and its output, as text, and a failed one's code (`app-release-test-code`).
 *
 * It is read once it is open, by its position in the report `stepRunId` names. When that report was
 * replaced or pruned meanwhile, `replaced` asks for the report again: a newer one brings another
 * `stepRunId`, and the same test is read from it.
 */
@Component({
  selector: 'app-release-test',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LoadFailure,
    OutputText,
    QitsEntity,
    QitsEntityList,
    QitsField,
    ReleaseTestCode,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <ui-load-failure
      [message]="refusal()"
      [class.hidden]="state() !== 'error'"
      (retry)="read.reload()"
    />
    <ui-spinner
      [state]="state()"
      class="min-h-12"
      [class.hidden]="state() === 'error'"
      [qitsEntityList]="read"
    >
      @if (shown(); as shown) {
        <div class="flex flex-col gap-3" [qitsEntity]="shown" entityKey="name">
          <div>
            <p class="m-0 font-semibold break-words" [fieldOf]="shown" qitsField="name">
              {{ shown.name }}
            </p>
            <p
              class="m-0 font-mono text-xs break-all text-fg-muted"
              [fieldOf]="shown"
              qitsField="suite"
            >
              {{ shown.suite }}
            </p>
          </div>
          @if (shown.message) {
            <ui-output-text
              label="Message"
              [text]="shown.message"
              [fieldOf]="shown"
              qitsField="message"
            />
          }
          @if (place(); as place) {
            <app-release-test-code
              [repository]="repository()"
              [sha]="sha()"
              [place]="place"
              [slug]="slug()"
            />
          }
          @if (shown.stack) {
            <ui-output-text
              label="Stack"
              [text]="shown.stack"
              [fieldOf]="shown"
              qitsField="stack"
            />
          }
          @if (shown.output) {
            <ui-output-text
              label="Output"
              [text]="shown.output"
              [fieldOf]="shown"
              qitsField="output"
            />
          }
          @if (!shown.message && !shown.stack && !shown.output) {
            <p class="m-0 text-fg-muted" data-silent>This test wrote nothing.</p>
          }
        </div>
      }
    </ui-spinner>
  `,
})
export class ReleaseTest {
  readonly request = input.required<ReleaseRequest>();
  /** The test, as the list names it. */
  readonly test = input.required<TestRow>();
  /** The report the test's position is of. */
  readonly stepRunId = input.required<number>();
  /** The report's commit. */
  readonly sha = input.required<string>();
  readonly repository = input<RepositoryRef | undefined>(undefined);
  readonly slug = input.required<string>();
  /** The report is no longer the one the test was listed in. */
  readonly replaced = output<void>();

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });
  private readonly position = computed(() => this.test().position);

  protected readonly read = qitsResource(REPORT_TEST, () => {
    const address = this.address();
    return (
      address && {
        path: { ...address.path, position: this.position() },
        query: { ...address.query, stepRunId: this.stepRunId() },
      }
    );
  });
  protected readonly state = computed(() => loadState(this.read));
  protected readonly shown = computed((): ReportTest | undefined =>
    this.read.hasValue() ? this.read.value() : undefined,
  );

  /** Where a failed test failed, when its texts say it. */
  protected readonly place = computed(() => {
    const shown = this.shown();
    return shown && hasFailed(this.test().status) ? testPlace(shown) : undefined;
  });

  /** The refusal's code; `''` for any other failure. */
  private readonly code = computed(() => {
    const error = this.read.status() === 'error' ? this.read.error() : undefined;
    const body = error instanceof QitsApiError ? (error.error as { code?: unknown } | null) : null;
    return typeof body?.code === 'string' ? body.code : '';
  });
  protected readonly refusal = computed(
    () => REFUSALS[this.code()] ?? 'This test could not be read.',
  );

  constructor() {
    effect(() => {
      if (this.code() in REFUSALS) untracked(() => this.replaced.emit());
    });
  }
}
