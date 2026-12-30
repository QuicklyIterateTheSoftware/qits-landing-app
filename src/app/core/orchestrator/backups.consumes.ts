import type { Consumed } from '@qits/angular';
import type { GetComponentBackupResponses, ListBackupsResponses } from '../../api/orchestrator';

/**
 * What the app reads from qits-orchestrator's backup doors (qits-6000), for the platform Backups
 * overview (`/system/backups`) and a component's Backup card (`projects/:slug/components/:repo`).
 * `backups.operations.ts` declares each with these lists, so nothing can read any other field, and
 * `backups.operations.pact.spec.ts` binds the same.
 */

/**
 * `BACKUP_OVERVIEW` (`listBackups`): repository-wide shared-once space, latest backup and
 * restore-test runs, and every component's backup status sorted largest-first.
 */
export const LIST_BACKUPS = [
  'generatedAt',
  'repository',
  'repoTotalBytes',
  'repoSnapshotCount',
  'repoMeasuredAt',
  'lastBackupRun',
  'lastRestoreTestRun',
  'components[].projectSlug',
  'components[].component',
  'components[].repositoryName',
  'components[].applicationName',
  'components[].environmentName',
  'components[].backedUp',
  'components[].source',
  'components[].reason',
  'components[].nothingToBackUp',
  'components[].neverBackedUp',
  'components[].latestReleaseDiffers',
  'components[].latestVersion',
  'components[].dataBytes',
  'components[].backupBytes',
  'components[].databaseCount',
  'components[].directoryCount',
  'components[].excludedCount',
  'components[].lastSucceededAt',
  'components[].lastFailedAt',
] as const;

/** Platform backup overview, cut to what the page reads. */
export type BackupOverview = Consumed<ListBackupsResponses[200], typeof LIST_BACKUPS>;

/** One component row in the platform backup overview. */
export type BackupComponentSummary = BackupOverview['components'][number];

/**
 * `COMPONENT_BACKUP` (`getComponentBackup`): one component's backup declaration, databases,
 * directories, excluded tables/directories with reasons, copies, space, recent snapshots, and
 * latest restore test.
 */
export const GET_COMPONENT_BACKUP = [
  'projectSlug',
  'component',
  'repositoryName',
  'applicationName',
  'environmentName',
  'version',
  'commitSha',
  'variant',
  'node',
  'backedUp',
  'source',
  'reason',
  'nothingToBackUp',
  'neverBackedUp',
  'latestReleaseDiffers',
  'latestVersion',
  'declarationError',
  'dataBytes',
  'backupBytes',
  'repoTotalBytes',
  'lastSucceededAt',
  'lastFailedAt',
  'lastError',
  'planUpdatedAt',
  'databases[].resourceName',
  'databases[].database',
  'databases[].backedUp',
  'databases[].source',
  'databases[].reason',
  'databases[].copies.daily',
  'databases[].copies.weekly',
  'databases[].copies.monthly',
  'databases[].copies.yearly',
  'databases[].dataBytes',
  'databases[].backupBytes',
  'databases[].snapshotCount',
  'databases[].lastSucceededAt',
  'databases[].lastFailedAt',
  'databases[].lastError',
  'databases[].excludedTables[].schema',
  'databases[].excludedTables[].table',
  'databases[].excludedTables[].reason',
  'databases[].excludedTables[].sizeBytes',
  'directories[].name',
  'directories[].containerPath',
  'directories[].hostPath',
  'directories[].node',
  'directories[].backedUp',
  'directories[].source',
  'directories[].reason',
  'directories[].copies',
  'directories[].dataBytes',
  'directories[].backupBytes',
  'directories[].snapshotCount',
  'directories[].lastSucceededAt',
  'directories[].lastFailedAt',
  'directories[].lastError',
  'recentSnapshots[].snapshotId',
  'recentSnapshots[].runId',
  'recentSnapshots[].kind',
  'recentSnapshots[].itemName',
  'recentSnapshots[].createdAt',
  'recentSnapshots[].retainUntil',
  'recentSnapshots[].sizeBytes',
  'recentSnapshots[].exclusiveBytes',
  'lastRestoreTest.id',
  'lastRestoreTest.runId',
  'lastRestoreTest.itemKind',
  'lastRestoreTest.itemName',
  'lastRestoreTest.snapshotId',
  'lastRestoreTest.status',
  'lastRestoreTest.verifiedTables',
  'lastRestoreTest.excludedTablesEmpty',
  'lastRestoreTest.detail',
  'lastRestoreTest.testedAt',
] as const;

/** One component's backup detail, cut to what the card reads. */
export type BackupComponentDetail = Consumed<
  GetComponentBackupResponses[200],
  typeof GET_COMPONENT_BACKUP
>;

/** One database entry in a component's backup detail. */
export type BackupDatabaseDetail = BackupComponentDetail['databases'][number];

/** One directory entry in a component's backup detail. */
export type BackupDirectoryDetail = BackupComponentDetail['directories'][number];

/** One excluded table on a database in a component's backup detail. */
export type BackupExcludedTable = BackupDatabaseDetail['excludedTables'][number];

/** Retention copies policy on a database or directory. */
export type BackupCopies = NonNullable<BackupDatabaseDetail['copies']>;

/** One recent restic snapshot of a component. */
export type BackupSnapshot = BackupComponentDetail['recentSnapshots'][number];

/** Latest restore-test record of a component. */
export type BackupRestoreTest = NonNullable<BackupComponentDetail['lastRestoreTest']>;
