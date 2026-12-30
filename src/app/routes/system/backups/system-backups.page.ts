import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { plural } from '$core/artifacts/artifact-listings';
import {
  backupBytesLabel,
  backupSourceChip,
  backupsOverviewCaption,
  componentBackupBadge,
  componentsLargestFirst,
  type BackupBadge,
} from '$core/orchestrator/backups';
import type { BackupComponentSummary, BackupOverview } from '$core/orchestrator/backups.consumes';
import { BACKUP_OVERVIEW } from '$core/orchestrator/backups.operations';
import { ORCHESTRATOR_ROLES, processStatusTone } from '$core/orchestrator/process-runs';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';

/** No overview read yet. */
const NO_OVERVIEW: BackupOverview = {
  generatedAt: '',
  repository: '',
  repoTotalBytes: 0,
  repoSnapshotCount: 0,
  repoMeasuredAt: null,
  lastBackupRun: null,
  lastRestoreTestRun: null,
  components: [],
};

/**
 * The System section's Backups overview page (qits-6000), at `/system/backups`: shows the
 * shared-once repository total (`repoTotalBytes`), latest backup and restore-test runs, and every
 * component across all projects ordered largest-first, highlighting `neverBackedUp` and
 * `nothingToBackUp`.
 *
 * **Load budget: 1.** `BACKUP_OVERVIEW` (`listBackups`) is the whole page, read in the browser
 * only (the server render has no session).
 *
 * Staleness (qits-1270): backup runs are triggered by schedule or orchestrator runs; Refresh reads
 * the overview again on demand.
 */
@Component({
  selector: 'app-system-backups-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
    Stat,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Backups" [actions]="actions">
        <p class="mt-0 mb-2 text-sm text-fg-soft">
          Every component’s databases and files across all projects, ordered largest-first. The
          repository total counts shared deduplicated data once.
        </p>

        @if (state() !== 'error') {
          <p
            class="mt-0 mb-4 text-sm text-fg-soft"
            [class.invisible]="state() !== 'loaded'"
            [qitsEntityList]="overview"
            data-lede
          >
            <span [fieldOf]="answer()" [qitsField]="marks.caption">{{ caption() }}</span>
          </p>
        }

        @if (refused()) {
          <p
            role="alert"
            class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          >
            Reading backups needs a platform role: {{ roles }}.
          </p>
        } @else {
          <ui-load-failure
            message="The platform backups could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="overview.reload()"
          />

          <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
            <div class="flex flex-col gap-6" [qitsEntityList]="overview">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ui-stat label="Repository total (shared once)">
                  <span [fieldOf]="answer()" [qitsField]="marks.repoTotal" data-repo-total>{{
                    bytes(answer().repoTotalBytes)
                  }}</span>
                  <span
                    class="mt-1 block text-xs font-normal text-fg-muted"
                    [fieldOf]="answer()"
                    [qitsField]="marks.repoTotal"
                  >
                    {{ snapshots(answer().repoSnapshotCount) }}
                    @if (answer().repository) {
                      · <span class="font-mono">{{ answer().repository }}</span>
                    }
                  </span>
                </ui-stat>

                <ui-stat label="Attention">
                  <span [fieldOf]="answer()" [qitsField]="marks.attention" data-attention>
                    {{ neverBackedUpCount() }} never backed up
                  </span>
                  <span
                    class="mt-1 block text-xs font-normal text-fg-muted"
                    [fieldOf]="answer()"
                    [qitsField]="marks.attention"
                  >
                    {{ nothingToBackUpCount() }} nothing to back up
                  </span>
                </ui-stat>

                <ui-stat label="Latest backup run">
                  @if (answer().lastBackupRun; as run) {
                    <span
                      class="inline-flex flex-wrap items-center gap-1.5"
                      [fieldOf]="answer()"
                      [qitsField]="marks.lastBackupRun"
                      data-last-backup-run
                    >
                      <ui-chip [label]="run.status" [tone]="runTone(run.status)" />
                      <span class="text-xs font-normal text-fg-muted">{{
                        instant(run.startedAt)
                      }}</span>
                    </span>
                  } @else {
                    <span class="text-fg-muted" data-last-backup-run>No run yet</span>
                  }
                </ui-stat>

                <ui-stat label="Latest restore test">
                  @if (answer().lastRestoreTestRun; as run) {
                    <span
                      class="inline-flex flex-wrap items-center gap-1.5"
                      [fieldOf]="answer()"
                      [qitsField]="marks.lastRestoreTestRun"
                      data-last-restore-test-run
                    >
                      <ui-chip [label]="run.status" [tone]="runTone(run.status)" />
                      <span class="text-xs font-normal text-fg-muted">{{
                        instant(run.startedAt)
                      }}</span>
                    </span>
                  } @else {
                    <span class="text-fg-muted" data-last-restore-test-run>No run yet</span>
                  }
                </ui-stat>
              </div>

              @if (rows().length === 0) {
                <p
                  uiEmptyText
                  role="status"
                  class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                >
                  No component backups are recorded yet.
                </p>
              } @else {
                <section aria-labelledby="backups-components-heading">
                  <h2
                    id="backups-components-heading"
                    class="m-0 mb-3 text-base font-semibold text-fg"
                  >
                    Components (largest first)
                  </h2>
                  <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Component backups">
                    @for (row of rows(); track row.projectSlug + '/' + row.component) {
                      @let badge = statusBadge(row);
                      @let origin = sourceChip(row.source);
                      <li
                        class="flex flex-wrap items-baseline justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3"
                        [qitsEntity]="row"
                        entityKey="component"
                        data-backup-component
                      >
                        <div class="flex min-w-0 flex-col gap-1">
                          <div class="flex flex-wrap items-center gap-2">
                            <a
                              class="font-mono text-sm font-semibold text-accent no-underline hover:underline"
                              [qitsExit]="opening.component"
                              [exitParams]="{
                                slug: row.projectSlug,
                                repo: row.repositoryName || row.component,
                              }"
                              [exitCurrent]="null"
                              [fieldOf]="row"
                              [qitsField]="marks.rowName"
                              >{{ row.repositoryName || row.component }}</a
                            >
                            <span
                              class="font-mono text-xs text-fg-muted"
                              [fieldOf]="row"
                              qitsField="projectSlug"
                              >{{ row.projectSlug }}</span
                            >
                            <ui-chip
                              [label]="badge.label"
                              [tone]="badge.tone"
                              [fieldOf]="row"
                              [qitsField]="marks.rowStatus"
                              data-row-status
                            />
                            <ui-chip
                              [label]="origin.label"
                              [tone]="origin.tone"
                              [fieldOf]="row"
                              [qitsField]="marks.rowSource"
                              data-row-source
                            />
                            @if (row.latestReleaseDiffers) {
                              <ui-chip label="Release differs" tone="waiting" />
                            }
                          </div>

                          @if (!row.backedUp && row.reason) {
                            <p
                              class="m-0 text-xs text-fg-soft"
                              [fieldOf]="row"
                              qitsField="reason"
                              data-row-reason
                            >
                              {{ row.reason }}
                            </p>
                          } @else {
                            <p
                              class="m-0 text-xs text-fg-muted"
                              [fieldOf]="row"
                              [qitsField]="marks.rowCounts"
                            >
                              {{ itemCounts(row) }}
                              @if (row.lastSucceededAt) {
                                · last backup {{ instant(row.lastSucceededAt) }}
                              } @else if (row.neverBackedUp) {
                                · never backed up
                              }
                            </p>
                          }
                        </div>

                        <div
                          class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-right text-sm tabular-nums"
                        >
                          <div>
                            <span class="block text-xs text-fg-muted">Backup</span>
                            <span
                              class="font-semibold text-fg"
                              [fieldOf]="row"
                              [qitsField]="marks.rowBackupBytes"
                              data-row-backup-bytes
                              >{{ bytes(row.backupBytes) }}</span
                            >
                          </div>
                          <div>
                            <span class="block text-xs text-fg-muted">Data</span>
                            <span
                              class="text-fg-soft"
                              [fieldOf]="row"
                              [qitsField]="marks.rowDataBytes"
                              data-row-data-bytes
                              >{{ bytes(row.dataBytes) }}</span
                            >
                          </div>
                        </div>
                      </li>
                    }
                  </ul>
                </section>
              }
            </div>
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class SystemBackupsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly roles = ORCHESTRATOR_ROLES;

  /** Opening a component's page from the Backups overview. */
  protected readonly opening = outcomes('open-backup-component', {
    component: exit('projects/:slug/components/:repo'),
  });

  /** Marks over derived fields. */
  protected readonly marks = {
    caption: { derived: ['components'] },
    repoTotal: { derived: ['repoTotalBytes', 'repoSnapshotCount', 'repository'] },
    attention: { derived: ['components'] },
    lastBackupRun: { derived: ['lastBackupRun'] },
    lastRestoreTestRun: { derived: ['lastRestoreTestRun'] },
    rowName: { derived: ['repositoryName', 'component'] },
    rowStatus: {
      derived: ['backedUp', 'nothingToBackUp', 'neverBackedUp', 'lastSucceededAt', 'lastFailedAt'],
    },
    rowSource: { derived: ['source'] },
    rowCounts: {
      derived: [
        'databaseCount',
        'directoryCount',
        'excludedCount',
        'lastSucceededAt',
        'neverBackedUp',
      ],
    },
    rowBackupBytes: { derived: ['backupBytes'] },
    rowDataBytes: { derived: ['dataBytes'] },
  } as const;

  protected readonly overview = qitsResource(BACKUP_OVERVIEW, () =>
    this.browser ? {} : undefined,
  );

  protected readonly answer = computed(
    (): BackupOverview =>
      (this.overview.hasValue() ? this.overview.value() : undefined) ?? NO_OVERVIEW,
  );

  protected readonly rows = computed((): readonly BackupComponentSummary[] =>
    componentsLargestFirst(this.answer().components ?? []),
  );

  protected readonly neverBackedUpCount = computed(
    () => this.rows().filter((c) => c.neverBackedUp).length,
  );

  protected readonly nothingToBackUpCount = computed(
    () => this.rows().filter((c) => c.nothingToBackUp).length,
  );

  protected readonly caption = computed(() => backupsOverviewCaption(this.answer()));

  protected readonly state = computed((): LoadState => loadState(this.overview));

  protected readonly refused = computed(() => {
    if (this.overview.status() !== 'error') return false;
    const error = this.overview.error();
    return error instanceof QitsApiError && error.status === 403;
  });

  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => this.overview.reload(),
    },
  ];

  protected bytes(value: number | null | undefined): string {
    return backupBytesLabel(value);
  }

  protected snapshots(count: number): string {
    return plural(count, 'snapshot');
  }

  protected statusBadge(row: BackupComponentSummary): BackupBadge {
    return componentBackupBadge(row);
  }

  protected sourceChip(source: string): BackupBadge {
    return backupSourceChip(source);
  }

  protected runTone(status: string): ChipTone {
    return processStatusTone(status);
  }

  protected instant(iso: string): string {
    return formatInstant(iso);
  }

  protected itemCounts(row: BackupComponentSummary): string {
    const parts = [
      plural(row.databaseCount, 'database'),
      plural(row.directoryCount, 'directory', 'directories'),
    ];
    if (row.excludedCount > 0) parts.push(`${row.excludedCount} excluded`);
    return parts.join(' · ');
  }
}
