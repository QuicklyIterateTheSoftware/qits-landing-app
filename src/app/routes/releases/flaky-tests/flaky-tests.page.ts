import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
  type QitsDomainEvent,
} from '@qits/angular';
import { mayNameOneOf } from '$core/events/project-ref';
import { payloadField } from '$core/events/refresh-on';
import { projectQuery, ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { formatInstant } from '$core/release-requests/release-request-model';
import { PROJECT_FLAKY_TESTS, type FlakyTest } from '$core/release/flaky-tests.operations';
import { withPrefixed } from '$core/release/release-step-events';
import { loadState } from '$core/resources/load-state';
import { ProjectFilter } from '$patterns/projects/project-filter/project-filter';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { QitsWorkRef } from '$ui/components/work-refs/work-ref';

/**
 * The flaky tests of all projects, or of those "Project" (`app-project-filter`, qits-5892) chooses, at `/releases/flaky-tests` (qits-4741): every test that
 * passed, failed, and passed again on the commit it failed at, the newest failure first, in the order
 * qits-release answers (`PROJECT_FLAKY_TESTS`, in the browser only). Each shows its repository, how
 * often it failed, when and in which request it failed last, the error lines of that failure, and
 * the bug ticket qits-release filed; until it is filed the row says so.
 *
 * Staleness (qits-1270): a release request of theirs that changes state reads the list again.
 */
@Component({
  selector: 'app-flaky-tests-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    ProjectFilter,
    ProjectTag,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    QitsWorkRef,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Flaky tests" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Tests that passed, failed, and passed again on the same commit. They do not block a
          release; each gets a bug ticket.
        </p>
        <app-project-filter class="mb-4" />
        <ui-load-failure
          message="The flaky tests could not be read."
          [class.hidden]="state() !== 'error' || scope.unknown().length"
          (retry)="retry()"
        />
        <ui-spinner [state]="state()" class="min-h-24" [class.hidden]="state() === 'error'">
          <section [qitsEntityList]="flaky" aria-label="Flaky tests" data-flaky-tests>
            @if (tests().length) {
              <ul
                class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0 text-sm"
              >
                @for (test of tests(); track $index) {
                  <li
                    class="flex flex-col gap-1 px-3 py-2"
                    data-flaky-test
                    [qitsEntity]="test"
                    entityKey="name"
                  >
                    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span
                        class="font-mono font-semibold break-all text-fg"
                        [fieldOf]="test"
                        qitsField="name"
                        >{{ test.name }}</span
                      >
                      <app-project-tag
                        [fieldOf]="test"
                        qitsField="projectSlug"
                        [slug]="test.projectSlug"
                      />
                      <span class="text-xs text-fg-soft" [fieldOf]="test" qitsField="repoName">{{
                        test.repoName
                      }}</span>
                    </div>
                    <div
                      class="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-fg-muted"
                    >
                      <span [fieldOf]="test" [qitsField]="marks.failures">{{ times(test) }}</span>
                      <span [fieldOf]="test" [qitsField]="marks.last"
                        >last {{ instant(test.lastFailedAt) }} in</span
                      >
                      <a
                        class="font-mono text-accent no-underline hover:underline"
                        [qitsExit]="work.request"
                        [exitParams]="{ requestId: test.requestQualifiedId ?? '' }"
                        [fieldOf]="test"
                        qitsField="requestQualifiedId"
                        >{{ test.requestQualifiedId }}</a
                      >
                      @if (test.ticket; as ticket) {
                        <span>ticket</span>
                        <qits-work-ref
                          lazy
                          class="font-mono text-accent"
                          [qualifiedId]="ticket"
                          [fieldOf]="test"
                          qitsField="ticket"
                        />
                      } @else {
                        <span data-no-ticket>ticket not filed yet</span>
                      }
                    </div>
                    @if (test.lines?.length) {
                      <pre
                        class="m-0 mt-1 rounded bg-surface-muted px-2 py-1 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-fg"
                        [fieldOf]="test"
                        [qitsField]="marks.lines"
                        >{{
                          test.lines?.join(
                            '
'
                          )
                        }}</pre>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" data-no-flaky-tests>
                No flaky tests found.
              </p>
            }
          </section>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class FlakyTestsPage {
  private readonly selected = inject(SelectedProject);
  protected readonly scope = inject(ProjectScope);

  protected readonly flaky = qitsResource(
    PROJECT_FLAKY_TESTS,
    () => {
      const projects = this.scope.asked();
      return projects && { query: projectQuery(projects) };
    },
    {
      refreshOn: {
        names: withPrefixed(['ReleaseRequestStateChanged']),
        when: (event: QitsDomainEvent) => mayNameOneOf(event, this.scope.asked()),
      },
    },
  );

  protected readonly state = computed(() => {
    const scope = this.scope.state();
    return scope === 'loaded' ? loadState(this.flaky) : scope;
  });
  protected readonly tests = computed(
    (): readonly FlakyTest[] =>
      (this.flaky.hasValue() ? this.flaky.value()?.tests : undefined) ?? [],
  );

  /** The request a flaky test failed in last. Tickets open through `<qits-work-ref lazy>` (`open-work-ref:opened`). */
  protected readonly work = outcomes('open-flaky-test-work', {
    request: exit('releases/requests/:requestId'),
  });

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;

  /** Reads again what failed: the project list, which the page waits for, or the tests. */
  protected retry(): void {
    if (this.selected.listState() === 'error') this.selected.projects.reload();
    else this.flaky.reload();
  }

  protected times(test: FlakyTest): string {
    return test.failures === 1 ? 'failed once,' : `failed ${test.failures ?? 0} times,`;
  }

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.flaky.reload() },
  ];
}

/** What a row derives from the test rather than shows as is. */
const MARKS = {
  failures: { derived: ['failures'] },
  last: { derived: ['lastFailedAt'] },
  lines: { derived: ['lines'] },
} as const;
