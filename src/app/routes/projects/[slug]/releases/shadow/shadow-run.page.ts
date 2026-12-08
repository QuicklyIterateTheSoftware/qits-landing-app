import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { formatSeconds, pairLines, pairSums } from '$core/release/shadow-release';
import { aboutPairs, SHADOW_PAIR_EVENTS } from '$core/release/shadow-release-events';
import type { ShadowPair } from '$core/release/shadow-release.consumes';
import { SHADOW_PAIRS, SHADOW_SUMMARY } from '$core/release/shadow-release.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The Shadow run page (`projects/<slug>/releases/shadow`, qits-3380): how the new release service
 * (qits-release) compares with the Java flow on this project's release requests.
 *
 * - Head: this project's pairs in sum (`pairSums`): how many requests the run saw, how many both
 *   flows judged, how many verdicts agree or differ, and each side's median time to verdict.
 *   Below it, one line for the whole run (`SHADOW_SUMMARY`), named as such: the run is one for the
 *   platform, so its sum is not this project's.
 * - Table: one row per Java request of the project (the run's newest pairs, `SHADOW_PAIRS` with no
 *   `repoId`, kept to `projectId`): the request (a link to its page), the repository, the mirror's
 *   id, each side's verdict and time to verdict, and whether they agree; the reason a request was
 *   not mirrored under it.
 *
 * Staleness (qits-1270): both reads follow `SHADOW_PAIR_EVENTS` (the new service's `shadow.` events
 * and the Java requests' own), at most once a second each. A failed read shows the page's usual
 * failure with Retry.
 *
 * Marks (qits-2141): each row is its pair (`qitsEntity` by `openedAt`), its cells derived from the
 * pair's sides.
 */
@Component({
  selector: 'app-shadow-run-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Shadow run">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The new release service builds each of this project’s release requests beside the Java
          flow, without releasing anything. Here the two verdicts and the time each flow took are
          side by side.
        </p>
        <ui-load-failure
          message="The new release service could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="state() === 'error'"
          [qitsEntityList]="pairsRead"
        >
          @let sums = projectSums();
          @if (pairsAnswer(); as answer) {
            <dl class="m-0 mb-2 flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="shadow-sums">
              <div>
                <dt class="inline text-fg-muted">Requests:</dt>
                <dd class="ml-1 inline" [fieldOf]="answer" [qitsField]="marks.sums">
                  {{ sums.pairs }}
                </dd>
              </div>
              <div>
                <dt class="inline text-fg-muted">Both judged:</dt>
                <dd class="ml-1 inline" [fieldOf]="answer" [qitsField]="marks.sums">
                  {{ sums.bothVerdicts }}
                </dd>
              </div>
              <div>
                <dt class="inline text-fg-muted">Agree:</dt>
                <dd class="ml-1 inline" [fieldOf]="answer" [qitsField]="marks.sums">
                  {{ sums.sameVerdict }}
                </dd>
              </div>
              <div>
                <dt class="inline text-fg-muted">Differ:</dt>
                <dd class="ml-1 inline" [fieldOf]="answer" [qitsField]="marks.sums">
                  {{ sums.differentVerdict }}
                </dd>
              </div>
              <div>
                <dt class="inline text-fg-muted">Median time to verdict:</dt>
                <dd class="ml-1 inline" [fieldOf]="answer" [qitsField]="marks.sums">
                  Java {{ sums.javaMedian }}, new {{ sums.releaseMedian }}
                </dd>
              </div>
            </dl>
          }
          @if (summaryRead.hasValue() ? summaryRead.value() : undefined; as all) {
            <p class="m-0 mb-4 text-xs text-fg-muted" data-testid="shadow-run-sums">
              <span [qitsEntity]="all" entityKey="pairs">
                <span [fieldOf]="all" [qitsField]="marks.summary">
                  The whole run, every project: {{ all.pairs }} requests,
                  {{ all.sameVerdict }} agree, {{ all.differentVerdict }} differ; median Java
                  {{ seconds(all.java.medianSecondsToVerdict) }}, new
                  {{ seconds(all.release.medianSecondsToVerdict) }}.
                </span>
              </span>
            </p>
          }
          @if (pairs().length === 0) {
            <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-empty>
              The new release service has not mirrored a request of this project yet.
            </p>
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm" data-testid="shadow-pairs">
                <thead>
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th class="py-1 pr-3 font-semibold">Request</th>
                    <th class="py-1 pr-3 font-semibold">Repository</th>
                    <th class="py-1 pr-3 font-semibold">New service</th>
                    <th class="py-1 pr-3 font-semibold">Java verdict</th>
                    <th class="py-1 pr-3 font-semibold">New verdict</th>
                    <th class="py-1 font-semibold">Verdicts</th>
                  </tr>
                </thead>
                <tbody>
                  @for (pair of pairs(); track pair.java.id) {
                    @let line = lineOf(pair);
                    <tr
                      class="border-b border-line-subtle align-top"
                      [qitsEntity]="pair"
                      entityKey="openedAt"
                      [attr.data-pair]="line.javaQualifiedId"
                    >
                      <td class="py-1 pr-3 font-mono text-xs">
                        <a
                          class="text-accent no-underline hover:underline"
                          [qitsExit]="opening.request"
                          [exitParams]="{ slug: slug(), requestId: line.javaQualifiedId }"
                          [fieldOf]="pair"
                          [qitsField]="marks.java"
                          >{{ line.javaQualifiedId }}</a
                        >
                      </td>
                      <td class="py-1 pr-3" [fieldOf]="pair" [qitsField]="marks.repository">
                        {{ line.repository }}
                      </td>
                      <td
                        class="py-1 pr-3 font-mono text-xs"
                        [fieldOf]="pair"
                        [qitsField]="marks.release"
                      >
                        {{ line.releaseQualifiedId }}
                        @if (line.detail) {
                          <span class="block font-sans text-fg-soft">{{ line.detail }}</span>
                        }
                      </td>
                      <td class="py-1 pr-3" [fieldOf]="pair" [qitsField]="marks.java">
                        <ui-chip [label]="line.java.label" [tone]="line.java.tone" />
                        <span class="ml-1 text-xs text-fg-muted tabular-nums">{{
                          line.javaTime
                        }}</span>
                      </td>
                      <td class="py-1 pr-3" [fieldOf]="pair" [qitsField]="marks.release">
                        <ui-chip [label]="line.release.label" [tone]="line.release.tone" />
                        <span class="ml-1 text-xs text-fg-muted tabular-nums">{{
                          line.releaseTime
                        }}</span>
                      </td>
                      <td class="py-1" [fieldOf]="pair" [qitsField]="marks.same">
                        <ui-chip [label]="line.agreement.label" [tone]="line.agreement.tone" />
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ShadowRunPage {
  private readonly selected = inject(SelectedProject);

  protected readonly slug = computed(() => this.selected.slug() ?? '');
  protected readonly marks = MARKS;
  protected readonly seconds = formatSeconds;

  /** The run's newest pairs, every project's: the API has no project filter. */
  protected readonly pairsRead = qitsResource(SHADOW_PAIRS, () => ({}), {
    refreshOn: { names: SHADOW_PAIR_EVENTS, when: (event) => aboutPairs(event) },
  });

  /** The whole run in sum. */
  protected readonly summaryRead = qitsResource(SHADOW_SUMMARY, () => ({}), {
    refreshOn: { names: SHADOW_PAIR_EVENTS, when: (event) => aboutPairs(event) },
  });

  /** This project's pairs; none until the project is known. */
  protected readonly pairs = computed((): readonly ShadowPair[] => {
    const project = this.selected.project();
    if (!project || !this.pairsRead.hasValue()) return [];
    return (this.pairsRead.value()?.pairs ?? []).filter((pair) => ofProject(pair, project));
  });

  protected readonly projectSums = computed(() => pairSums(this.pairs()));

  /** The pairs' answer, the sums' data mark. */
  protected readonly pairsAnswer = computed(() =>
    this.pairsRead.hasValue() ? this.pairsRead.value() : undefined,
  );

  protected readonly state = computed((): LoadState => {
    const read = loadState(this.pairsRead);
    if (read !== 'loaded') return read;
    return this.selected.project() ? 'loaded' : this.selected.listState();
  });

  /** A row opens the Java request's page. */
  protected readonly opening = outcomes('open-shadow-run-request', {
    request: exit('projects/:slug/releases/requests/:requestId'),
  });

  protected lineOf(pair: ShadowPair) {
    return pairLines([pair])[0];
  }

  protected retry(): void {
    if (this.pairsRead.status() === 'error') this.pairsRead.reload();
    if (this.summaryRead.status() === 'error') this.summaryRead.reload();
  }
}

/**
 * Whether `pair` is of `project`. The deployed service (2026-12-08) answers the project's slug as
 * `projectId`, its recordings the project's id: either counts.
 */
function ofProject(pair: ShadowPair, project: { readonly id: string; readonly slug?: string }) {
  return pair.projectId === project.id || (!!project.slug && pair.projectId === project.slug);
}

/** The data marks (qits-2141) of the page: what each cell is derived from. */
const MARKS = {
  java: { derived: ['java'] },
  release: { derived: ['release', 'detail'] },
  repository: { derived: ['repoName', 'repoId'] },
  same: { derived: ['same'] },
  sums: { derived: ['pairs'] },
  summary: { derived: ['pairs', 'sameVerdict', 'differentVerdict', 'java', 'release'] },
} as const;
