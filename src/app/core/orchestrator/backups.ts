import { formatBytes, plural } from '$core/artifacts/artifact-listings';
import type { ChipTone } from '$ui/components/chip/chip';
import type {
  BackupComponentDetail,
  BackupComponentSummary,
  BackupCopies,
  BackupDatabaseDetail,
  BackupDirectoryDetail,
  BackupOverview,
} from './backups.consumes';

/** A status badge's label and tone. */
export interface BackupBadge {
  readonly label: string;
  readonly tone: ChipTone;
}

/** One excluded item shown in a component's "What is left out" list. */
export interface ExcludedBackupItem {
  readonly key: string;
  readonly kind: 'Database' | 'Table' | 'Directory';
  readonly name: string;
  readonly detail: string | null;
  readonly reason: string;
  readonly sizeBytes: number;
}

/** Whether `source` represents the platform default (`7 daily`) rather than `backup.yml`. */
export function isDefaultBackupSource(source: string | null | undefined): boolean {
  return (source ?? '').toLowerCase() === 'default';
}

/** Human-readable origin of a backup setting: platform default or declared in `backup.yml`. */
export function backupSourceLabel(source: string | null | undefined): string {
  return isDefaultBackupSource(source) ? 'Default (7 daily)' : 'Declared in backup.yml';
}

/** Short chip label for a backup setting's origin. */
export function backupSourceChip(source: string | null | undefined): BackupBadge {
  return isDefaultBackupSource(source)
    ? { label: 'Default', tone: 'waiting' }
    : { label: 'Declared', tone: 'neutral' };
}

/** Formats a retention copies policy (e.g. `7 daily, 4 weekly`), falling back to `7 daily` for defaults. */
export function formatBackupCopies(
  copies: BackupCopies | null | undefined,
  source?: string | null,
): string {
  if (!copies) {
    return isDefaultBackupSource(source) ? '7 daily' : '—';
  }
  const parts: string[] = [];
  if (copies.daily != null && copies.daily > 0) parts.push(`${copies.daily} daily`);
  if (copies.weekly != null && copies.weekly > 0) parts.push(`${copies.weekly} weekly`);
  if (copies.monthly != null && copies.monthly > 0) parts.push(`${copies.monthly} monthly`);
  if (copies.yearly != null && copies.yearly > 0) parts.push(`${copies.yearly} yearly`);
  if (parts.length === 0) {
    return isDefaultBackupSource(source) ? '7 daily' : '—';
  }
  return parts.join(', ');
}

/** Formats a byte count for backup space, showing `0 B` for zero. */
export function backupBytesLabel(bytes: number | null | undefined): string {
  if (bytes == null || bytes < 0) return '—';
  return formatBytes(bytes);
}

/** Status badge for a component's backup standing. */
export function componentBackupBadge(
  component: Pick<
    BackupComponentSummary,
    'backedUp' | 'nothingToBackUp' | 'neverBackedUp' | 'lastSucceededAt' | 'lastFailedAt'
  > & { readonly declarationError?: string | null },
): BackupBadge {
  if (component.declarationError) return { label: 'Invalid backup.yml', tone: 'failed' };
  if (!component.backedUp) return { label: 'Not backed up', tone: 'neutral' };
  if (component.nothingToBackUp) return { label: 'Nothing to back up', tone: 'neutral' };
  if (
    component.lastFailedAt &&
    (!component.lastSucceededAt || component.lastFailedAt > component.lastSucceededAt)
  ) {
    return { label: 'Failed', tone: 'failed' };
  }
  if (component.neverBackedUp) return { label: 'Never backed up', tone: 'waiting' };
  return { label: 'Backed up', tone: 'ok' };
}

/** Status badge for a restore test outcome. */
export function restoreTestBadge(status: string | null | undefined): BackupBadge {
  switch ((status ?? '').toUpperCase()) {
    case 'SUCCEEDED':
      return { label: 'Passed', tone: 'ok' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
    case 'RUNNING':
      return { label: 'Running', tone: 'waiting' };
    default:
      return { label: status || 'Unknown', tone: 'neutral' };
  }
}

/** Collects everything left out of a component's backup (databases, tables, directories) with reasons. */
export function excludedBackupItems(detail: BackupComponentDetail): readonly ExcludedBackupItem[] {
  const items: ExcludedBackupItem[] = [];
  for (const db of detail.databases ?? []) {
    if (!db.backedUp) {
      items.push({
        key: `db:${db.database}`,
        kind: 'Database',
        name: db.database,
        detail: db.resourceName && db.resourceName !== db.database ? db.resourceName : null,
        reason: db.reason?.trim() || detail.reason?.trim() || 'Excluded by backup.yml',
        sizeBytes: db.dataBytes,
      });
    }
    for (const table of db.excludedTables ?? []) {
      const qualified = table.schema ? `${table.schema}.${table.table}` : table.table;
      items.push({
        key: `table:${db.database}:${qualified}`,
        kind: 'Table',
        name: qualified,
        detail: db.database,
        reason: table.reason,
        sizeBytes: table.sizeBytes,
      });
    }
  }
  for (const dir of detail.directories ?? []) {
    if (!dir.backedUp) {
      items.push({
        key: `dir:${dir.name}`,
        kind: 'Directory',
        name: dir.name,
        detail: dir.containerPath || null,
        reason: dir.reason?.trim() || detail.reason?.trim() || 'Excluded by backup.yml',
        sizeBytes: dir.dataBytes,
      });
    }
  }
  return items;
}

/** Backed-up databases of a component. */
export function backedUpDatabases(detail: BackupComponentDetail): readonly BackupDatabaseDetail[] {
  return (detail.databases ?? []).filter((db) => db.backedUp);
}

/** Backed-up directories of a component. */
export function backedUpDirectories(
  detail: BackupComponentDetail,
): readonly BackupDirectoryDetail[] {
  return (detail.directories ?? []).filter((dir) => dir.backedUp);
}

/** Orders components largest-first by backup space, then current data, then project/component. */
export function componentsLargestFirst(
  components: readonly BackupComponentSummary[],
): readonly BackupComponentSummary[] {
  return [...components].sort(
    (a, b) =>
      b.backupBytes - a.backupBytes ||
      b.dataBytes - a.dataBytes ||
      a.projectSlug.localeCompare(b.projectSlug) ||
      a.component.localeCompare(b.component),
  );
}

/** One-line caption for the platform Backups overview. */
export function backupsOverviewCaption(overview: BackupOverview): string {
  const list = overview.components ?? [];
  const neverCount = list.filter((c) => c.neverBackedUp).length;
  const nothingCount = list.filter((c) => c.nothingToBackUp).length;
  const parts = [plural(list.length, 'component')];
  if (neverCount > 0) parts.push(`${neverCount} never backed up`);
  if (nothingCount > 0) parts.push(`${nothingCount} nothing to back up`);
  return parts.join(' · ');
}
