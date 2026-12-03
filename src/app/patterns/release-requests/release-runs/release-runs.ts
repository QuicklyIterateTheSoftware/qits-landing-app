import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { CiRunLinks } from '$core/ci/ci-run-links';
import type { CiRun } from '$core/ci/ci-runs.consumes';
import type { CommitBuild, ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import { requestRuns } from '$core/release-requests/release-runs';
import type { ChipTone } from '$ui/components/chip/chip';
import { Chip } from '$ui/components/chip/chip';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

const STATUS_TONES: Readonly<Record<string, ChipTone>> = {
  SUCCESS: 'ok',
  QUEUED: 'waiting',
  RUNNING: 'waiting',
  FAILED: 'failed',
  CONFIG_ERROR: 'failed',
  TIMED_OUT: 'failed',
};

/**
 * The CI runs of a release request, newest first, each a link to its page (`CiRunLinks`,
 * qits-2321): the runs that name the request (its QA runs, one per fold, and the
 * release run of its tag), its CI verdicts, and its automations' runs (`requestRuns`). Each shows
 * what it was for, its status, branch, commit and when it started. A run only the request names
 * (older than the repository's newest runs, or in another repository) shows its id alone.
 *
 * Below the list, a link to all of the repository's runs, its CI page in this app
 * (`open-release-repository-ci`, `projects/:slug/releases/ci/:repo`; qits-3040, it was qits-ci's own
 * page).
 *
 * Marks (qits-2141): each row is a run (`qitsEntity` by its id), its values derived from the run as
 * qits-ci lists it (`run.*`) or, for what it was for, from the request's phases, verdicts and
 * automations; the footer's link names the request's repository.
 */
@Component({
  selector: 'app-release-runs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsExit, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section class="rounded-md border border-line bg-surface px-3 py-2">
      <h2 class="m-0 mb-1 text-base font-semibold">Builds</h2>
      <ui-spinner [state]="state()" class="min-h-8">
        <ul class="m-0 flex list-none flex-col gap-1 p-0">
          @for (entry of entries(); track entry.id) {
            <li
              class="flex flex-wrap items-baseline gap-2 text-sm"
              [qitsEntity]="entry"
              entityKey="id"
            >
              <ui-chip
                [class.hidden]="!entry.run?.status"
                [label]="(entry.run?.status ?? '').toLowerCase().replace('_', ' ')"
                [tone]="tone(entry.run)"
                [fieldOf]="entry"
                [qitsField]="{ derived: ['run.status', 'run'] }"
              />
              @if (links.slug()) {
                <a
                  class="text-accent no-underline hover:underline"
                  [qitsExit]="links.opening.run"
                  [exitParams]="links.params(entry.id)"
                  [fieldOf]="entry"
                  [qitsField]="marks.label"
                  >{{ entry.label }}</a
                >
              } @else {
                <span [fieldOf]="entry" [qitsField]="marks.label">{{ entry.label }}</span>
              }
              <span
                class="font-mono text-xs text-fg-muted"
                [fieldOf]="entry"
                [qitsField]="{ derived: ['run.branch', 'id'] }"
                >{{ entry.run?.branch ?? entry.id }}</span
              >
              @if (entry.run?.commitSha; as sha) {
                <span
                  class="font-mono text-xs text-fg-muted"
                  [title]="sha"
                  [fieldOf]="entry"
                  [qitsField]="{ derived: ['run.commitSha'] }"
                  >{{ short(sha) }}</span
                >
              }
              @if (entry.run?.createdAt; as at) {
                <span
                  class="text-xs text-fg-muted"
                  [title]="instant(at)"
                  [fieldOf]="entry"
                  [qitsField]="{ derived: ['run.createdAt'] }"
                  >{{ ago(at) }}</span
                >
              }
            </li>
          }
        </ul>
        <p
          class="m-0 py-1 text-sm text-fg-muted"
          [class]="state() === 'loaded' && entries().length === 0 ? 'block' : 'hidden'"
        >
          No build of this request yet.
        </p>
      </ui-spinner>
      @if (links.slug() && request().repoName; as repo) {
        <p class="mt-2 mb-0 text-sm">
          <a
            class="text-accent no-underline hover:underline"
            [qitsExit]="repository.all"
            [exitParams]="{ slug: links.slug(), repo }"
            [qitsEntity]="request()"
            entityKey="id"
            [fieldOf]="request()"
            [qitsField]="{ derived: ['repoName'] }"
            >All runs of {{ request().repoName }} in CI</a
          >
        </p>
      }
    </section>
  `,
})
export class ReleaseRuns {
  protected readonly links = inject(CiRunLinks);

  /** The repository's CI page in this app, all its runs (qits-3040). */
  protected readonly repository = outcomes('open-release-repository-ci', {
    all: exit('projects/:slug/releases/ci/:repo'),
  });

  readonly request = input.required<ReleaseRequest>();
  /** The CI verdicts on the fold. */
  readonly builds = input.required<readonly CommitBuild[]>();
  /** The repository's newest runs. */
  readonly runs = input.required<readonly CiRun[]>();
  readonly state = input.required<LoadState>();

  protected readonly short = shortShaOrNone;
  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string) => formatRelativeTime(iso);

  protected readonly entries = computed(() =>
    requestRuns(this.request(), this.builds(), this.runs()),
  );

  protected tone(run: CiRun | undefined): ChipTone {
    return STATUS_TONES[run?.status ?? ''] ?? 'neutral';
  }
}

/**
 * What a run is for (`requestRuns`): qits-ci's phase of the run, else the request's own name for it
 * (a QA or Publish phase, a CI verdict's branch, an automation's label).
 */
const MARKS = {
  label: { derived: ['run.phase', 'id'] },
} as const;
