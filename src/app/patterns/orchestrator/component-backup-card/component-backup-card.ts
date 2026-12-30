import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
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
  backedUpDatabases,
  backedUpDirectories,
  backupSourceChip,
  backupSourceLabel,
  componentBackupBadge,
  excludedBackupItems,
  formatBackupCopies,
  restoreTestBadge,
  type BackupBadge,
  type ExcludedBackupItem,
} from '$core/orchestrator/backups';
import type {
  BackupComponentDetail,
  BackupCopies,
  BackupDatabaseDetail,
  BackupDirectoryDetail,
  BackupRestoreTest,
  BackupSnapshot,
} from '$core/orchestrator/backups.consumes';
import { COMPONENT_BACKUP } from '$core/orchestrator/backups.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { CARD } from '$ui/components/card/base-card';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import type { LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';

/**
 * The component page's Backup card (qits-6000): shows what is backed up for the component
 * (databases and directories), the retention copies and whether each setting is a platform default
 * (`7 daily`) or declared in `backup.yml`, current and backup space, everything left out (excluded
 * databases, `entitydocs` tables, and directories) with its reason, recent snapshots, and the
 * latest restore test.
 *
 * It reads `COMPONENT_BACKUP` (`getComponentBackup`), in the browser only (the server render has
 * no session). A component without a backup record (404) or a viewer the door refuses (403) hides
 * the card; any other failure offers Retry.
 *
 * Staleness (qits-1270): backup runs are triggered by schedule or orchestrator runs; the component
 * page's Refresh calls `reload()`.
 */
@Component({
  selector: 'app-component-backup-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CARD, Chip, LoadFailure, QitsEntity, QitsEntityList, QitsExit, QitsField, Stat],
  host: { class: 'block', '[class.hidden]': 'hidden()' },
  template: `
    <section aria-labelledby="repository-backup" [qitsEntityList]="backup">
      <h2
        class="m-0 mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold text-fg"
        id="repository-backup"
      >
        Backup
        @if (detail(); as d) {
          <ui-chip
            [label]="statusBadge(d).label"
            [tone]="statusBadge(d).tone"
            [fieldOf]="d"
            [qitsField]="marks.status"
            data-backup-status
          />
          <ui-chip
            [label]="sourceLabel(d.source)"
            [tone]="sourceChip(d.source).tone"
            [fieldOf]="d"
            [qitsField]="marks.source"
            data-backup-source
          />
        }
        <a
          class="ml-auto text-sm font-normal text-accent no-underline hover:underline"
          [qitsExit]="opening.overview"
          [exitCurrent]="null"
          >All backups →</a
        >
      </h2>

      <ui-load-failure
        message="This component’s backup status could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="backup.reload()"
      />

      @if (detail(); as d) {
        <div [qitsEntity]="d" entityKey="component" data-backup-detail>
          <ui-base-card>
            <card-body>
              @if (d.declarationError; as declErr) {
                <p
                  role="alert"
                  class="m-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
                  [fieldOf]="d"
                  qitsField="declarationError"
                  data-declaration-error
                >
                  Invalid backup.yml: {{ declErr }}
                </p>
              }

              @if (!d.backedUp) {
                <p
                  class="m-0 mb-3 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                  [fieldOf]="d"
                  [qitsField]="marks.reason"
                  data-excluded-component
                >
                  Not backed up
                  @if (d.reason) {
                    : {{ d.reason }}
                  }
                </p>
              } @else if (d.nothingToBackUp) {
                <p
                  class="m-0 mb-3 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg-soft"
                  [fieldOf]="d"
                  qitsField="nothingToBackUp"
                  data-nothing-to-back-up
                >
                  This component has no databases or files to back up.
                </p>
              }

              @if (d.latestReleaseDiffers) {
                <p
                  class="m-0 mb-3 text-xs text-warning-strong"
                  [fieldOf]="d"
                  [qitsField]="marks.latestReleaseDiffers"
                  data-latest-differs
                >
                  Latest release{{ d.latestVersion ? ' (' + d.latestVersion + ')' : '' }} changes
                  the backup declaration; deployed version {{ d.version }} is still in effect.
                </p>
              }

              <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <ui-stat label="Backup space">
                  <span [fieldOf]="d" [qitsField]="marks.backupBytes" data-backup-bytes>{{
                    bytes(d.backupBytes)
                  }}</span>
                </ui-stat>
                <ui-stat label="Current data">
                  <span [fieldOf]="d" [qitsField]="marks.dataBytes" data-data-bytes>{{
                    bytes(d.dataBytes)
                  }}</span>
                </ui-stat>
                <ui-stat label="Last backup">
                  <span [fieldOf]="d" [qitsField]="marks.lastSucceededAt" data-last-backup>{{
                    d.lastSucceededAt ? instant(d.lastSucceededAt) : 'Never'
                  }}</span>
                </ui-stat>
                <ui-stat label="Last restore test">
                  @if (d.lastRestoreTest; as rt) {
                    <span
                      class="inline-flex items-center gap-1.5"
                      [fieldOf]="d"
                      [qitsField]="marks.restoreTest"
                      data-last-restore-test
                    >
                      <ui-chip
                        [label]="restoreBadge(rt.status).label"
                        [tone]="restoreBadge(rt.status).tone"
                      />
                      <span class="text-xs font-normal text-fg-muted">{{ tablesSummary(rt) }}</span>
                    </span>
                  } @else {
                    <span class="text-fg-muted" data-last-restore-test>Not tested yet</span>
                  }
                </ui-stat>
              </div>

              @if (d.lastError; as err) {
                <p
                  role="alert"
                  class="m-0 mt-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
                  [fieldOf]="d"
                  qitsField="lastError"
                  data-last-error
                >
                  Last backup error: {{ err }}
                </p>
              }

              @if (includedDatabases().length > 0 || includedDirectories().length > 0) {
                <div class="mt-4 border-t border-line pt-4">
                  <h3 class="m-0 mb-2 text-sm font-semibold text-fg">What is backed up</h3>
                  <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Backed up items">
                    @for (db of includedDatabases(); track db.database) {
                      <li
                        class="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-line bg-surface-subtle px-3 py-2 text-sm"
                        [fieldOf]="d"
                        [qitsField]="marks.databases"
                        data-backed-up-db
                      >
                        <div class="flex flex-wrap items-baseline gap-2">
                          <span class="font-mono font-medium text-fg">{{ db.database }}</span>
                          <span class="text-xs text-fg-muted">Database</span>
                          <ui-chip
                            [label]="sourceChip(db.source).label"
                            [tone]="sourceChip(db.source).tone"
                          />
                        </div>
                        <div
                          class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-soft tabular-nums"
                        >
                          <span data-copies>{{ copies(db.copies, db.source) }}</span>
                          <span>{{ bytes(db.backupBytes) }} backup</span>
                          <span>{{ bytes(db.dataBytes) }} data</span>
                          <span>{{ snapshots(db.snapshotCount) }}</span>
                        </div>
                      </li>
                    }
                    @for (dir of includedDirectories(); track dir.name) {
                      <li
                        class="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-line bg-surface-subtle px-3 py-2 text-sm"
                        [fieldOf]="d"
                        [qitsField]="marks.directories"
                        data-backed-up-dir
                      >
                        <div class="flex flex-wrap items-baseline gap-2">
                          <span class="font-mono font-medium text-fg">{{ dir.name }}</span>
                          @if (dir.containerPath) {
                            <span class="font-mono text-xs text-fg-muted">{{
                              dir.containerPath
                            }}</span>
                          }
                          <ui-chip
                            [label]="sourceChip(dir.source).label"
                            [tone]="sourceChip(dir.source).tone"
                          />
                        </div>
                        <div
                          class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-soft tabular-nums"
                        >
                          <span data-copies>{{ copies(dir.copies, dir.source) }}</span>
                          <span>{{ bytes(dir.backupBytes) }} backup</span>
                          <span>{{ bytes(dir.dataBytes) }} data</span>
                          <span>{{ snapshots(dir.snapshotCount) }}</span>
                        </div>
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (excluded().length > 0) {
                <div class="mt-4 border-t border-line pt-4">
                  <h3 class="m-0 mb-2 text-sm font-semibold text-fg">What is left out</h3>
                  <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Excluded items">
                    @for (item of excluded(); track item.key) {
                      <li
                        class="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-line bg-surface-muted/50 px-3 py-2 text-sm"
                        [fieldOf]="d"
                        [qitsField]="marks.excluded"
                        data-excluded-item
                      >
                        <div class="flex flex-wrap items-baseline gap-2">
                          <ui-chip [label]="item.kind" tone="neutral" />
                          <span class="font-mono font-medium text-fg">{{ item.name }}</span>
                          @if (item.detail) {
                            <span class="font-mono text-xs text-fg-muted">{{ item.detail }}</span>
                          }
                        </div>
                        <div class="flex flex-wrap items-baseline gap-x-3 text-xs text-fg-soft">
                          <span data-exclusion-reason>{{ item.reason }}</span>
                          @if (item.sizeBytes > 0) {
                            <span class="tabular-nums text-fg-muted">{{
                              bytes(item.sizeBytes)
                            }}</span>
                          }
                        </div>
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (snapshotsList().length > 0) {
                <div class="mt-4 border-t border-line pt-4">
                  <h3 class="m-0 mb-2 text-sm font-semibold text-fg">Recent snapshots</h3>
                  <ul class="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Recent snapshots">
                    @for (snap of snapshotsList(); track snap.snapshotId) {
                      <li
                        class="flex flex-wrap items-baseline justify-between gap-2 text-xs text-fg-soft tabular-nums"
                        [fieldOf]="d"
                        [qitsField]="marks.snapshots"
                        data-snapshot
                      >
                        <span class="flex flex-wrap items-baseline gap-2">
                          <span class="font-mono text-fg">{{ snap.snapshotId }}</span>
                          <span>{{ snap.kind }}: {{ snap.itemName }}</span>
                        </span>
                        <span class="flex flex-wrap items-baseline gap-x-3 text-fg-muted">
                          <span>{{ bytes(snap.sizeBytes) }}</span>
                          <span>created {{ instant(snap.createdAt) }}</span>
                          <span>keep until {{ instant(snap.retainUntil) }}</span>
                        </span>
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (d.lastRestoreTest; as rt) {
                @if (rt.detail) {
                  <p
                    class="m-0 mt-3 border-t border-line pt-3 text-xs text-fg-muted"
                    [fieldOf]="d"
                    [qitsField]="marks.restoreTest"
                    data-restore-test-detail
                  >
                    Restore test ({{ instant(rt.testedAt) }}): {{ rt.detail }}
                  </p>
                }
              }
            </card-body>
          </ui-base-card>
        </div>
      }
    </section>
  `,
})
export class ComponentBackupCard {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The project's slug. */
  readonly slug = input.required<string>();

  /** The component or repository name. */
  readonly repo = input.required<string>();

  /** Link to the platform Backups overview. */
  protected readonly opening = outcomes('open-repository-backups', {
    overview: exit('system/backups'),
  });

  /** Marks over derived fields (class constants, trusted by the lint rule). */
  protected readonly marks = {
    status: {
      derived: [
        'backedUp',
        'nothingToBackUp',
        'neverBackedUp',
        'lastSucceededAt',
        'lastFailedAt',
        'declarationError',
      ],
    },
    source: { derived: ['source'] },
    reason: { derived: ['backedUp', 'reason'] },
    latestReleaseDiffers: { derived: ['latestReleaseDiffers', 'latestVersion', 'version'] },
    backupBytes: { derived: ['backupBytes'] },
    dataBytes: { derived: ['dataBytes'] },
    lastSucceededAt: { derived: ['lastSucceededAt'] },
    restoreTest: { derived: ['lastRestoreTest'] },
    databases: { derived: ['databases'] },
    directories: { derived: ['directories'] },
    excluded: { derived: ['databases', 'directories', 'reason'] },
    snapshots: { derived: ['recentSnapshots'] },
  } as const;

  /** The component's backup detail, in the browser only. */
  protected readonly backup = qitsResource(COMPONENT_BACKUP, () => {
    const slug = this.slug();
    const repo = this.repo();
    return this.browser && slug && repo ? { path: { slug, repo } } : undefined;
  });

  protected readonly detail = computed((): BackupComponentDetail | undefined =>
    this.backup.hasValue() ? this.backup.value() : undefined,
  );

  protected readonly includedDatabases = computed((): readonly BackupDatabaseDetail[] => {
    const d = this.detail();
    return d ? backedUpDatabases(d) : [];
  });

  protected readonly includedDirectories = computed((): readonly BackupDirectoryDetail[] => {
    const d = this.detail();
    return d ? backedUpDirectories(d) : [];
  });

  protected readonly excluded = computed((): readonly ExcludedBackupItem[] => {
    const d = this.detail();
    return d ? excludedBackupItems(d) : [];
  });

  protected readonly snapshotsList = computed((): readonly BackupSnapshot[] =>
    (this.detail()?.recentSnapshots ?? []).slice(0, 5),
  );

  protected readonly state = computed((): LoadState => loadState(this.backup));

  /** Whether the door answered 404 (no backup record) or 403 (role refused). */
  private readonly ignoredError = computed(() => {
    if (this.backup.status() !== 'error') return false;
    const error = this.backup.error();
    return error instanceof QitsApiError && (error.status === 404 || error.status === 403);
  });

  /** Hidden until there is a backup record or an actionable error (not 404/403). */
  protected readonly hidden = computed(() => {
    if (this.state() === 'error') return this.ignoredError();
    return !this.detail();
  });

  /** Reads the component's backup detail again. */
  reload(): void {
    this.backup.reload();
  }

  protected statusBadge(d: BackupComponentDetail): BackupBadge {
    return componentBackupBadge(d);
  }

  protected sourceLabel(source: string): string {
    return backupSourceLabel(source);
  }

  protected sourceChip(source: string): BackupBadge {
    return backupSourceChip(source);
  }

  protected copies(copies: BackupCopies | null | undefined, source: string): string {
    return formatBackupCopies(copies, source);
  }

  protected bytes(value: number | null | undefined): string {
    return backupBytesLabel(value);
  }

  protected instant(iso: string): string {
    return formatInstant(iso);
  }

  protected snapshots(count: number): string {
    return plural(count, 'snapshot');
  }

  protected restoreBadge(status: string): BackupBadge {
    return restoreTestBadge(status);
  }

  protected tablesSummary(rt: BackupRestoreTest): string {
    return plural(rt.verifiedTables, 'table');
  }
}
