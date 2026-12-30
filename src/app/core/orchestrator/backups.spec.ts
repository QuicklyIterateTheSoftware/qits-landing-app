import type {
  BackupComponentDetail,
  BackupComponentSummary,
  BackupOverview,
} from './backups.consumes';
import {
  backupBytesLabel,
  backupSourceChip,
  backupSourceLabel,
  backupsOverviewCaption,
  componentBackupBadge,
  componentsLargestFirst,
  excludedBackupItems,
  formatBackupCopies,
  isDefaultBackupSource,
  restoreTestBadge,
} from './backups';

const baseComponent = (
  overrides: Partial<BackupComponentSummary> = {},
): BackupComponentSummary => ({
  projectSlug: 'qits',
  component: 'qits-release',
  repositoryName: 'qits-release-service',
  applicationName: 'qits-release',
  environmentName: 'platform',
  backedUp: true,
  source: 'declared',
  reason: null,
  nothingToBackUp: false,
  neverBackedUp: false,
  latestReleaseDiffers: false,
  latestVersion: null,
  dataBytes: 1024,
  backupBytes: 512,
  databaseCount: 1,
  directoryCount: 0,
  excludedCount: 0,
  lastSucceededAt: '2026-01-01T00:00:00Z',
  lastFailedAt: null,
  ...overrides,
});

describe('backups helpers', () => {
  it('identifies default vs declared sources', () => {
    expect(isDefaultBackupSource('default')).toBe(true);
    expect(isDefaultBackupSource('declared')).toBe(false);
    expect(backupSourceLabel('default')).toBe('Default (7 daily)');
    expect(backupSourceLabel('declared')).toBe('Declared in backup.yml');
    expect(backupSourceChip('default')).toEqual({ label: 'Default', tone: 'waiting' });
    expect(backupSourceChip('declared')).toEqual({ label: 'Declared', tone: 'neutral' });
  });

  it('formats retention copies and falls back to 7 daily for defaults', () => {
    expect(
      formatBackupCopies({ daily: 7, weekly: 4, monthly: null, yearly: null }, 'declared'),
    ).toBe('7 daily, 4 weekly');
    expect(formatBackupCopies({ daily: 7, weekly: null, monthly: 12, yearly: 1 })).toBe(
      '7 daily, 12 monthly, 1 yearly',
    );
    expect(formatBackupCopies(null, 'default')).toBe('7 daily');
    expect(formatBackupCopies(null, 'declared')).toBe('—');
  });

  it('derives component status badges for backed up, excluded, never backed up, nothing, failed, and invalid', () => {
    expect(componentBackupBadge(baseComponent())).toEqual({ label: 'Backed up', tone: 'ok' });
    expect(componentBackupBadge(baseComponent({ backedUp: false }))).toEqual({
      label: 'Not backed up',
      tone: 'neutral',
    });
    expect(componentBackupBadge(baseComponent({ nothingToBackUp: true }))).toEqual({
      label: 'Nothing to back up',
      tone: 'neutral',
    });
    expect(
      componentBackupBadge(baseComponent({ neverBackedUp: true, lastSucceededAt: null })),
    ).toEqual({
      label: 'Never backed up',
      tone: 'waiting',
    });
    expect(
      componentBackupBadge(
        baseComponent({
          lastSucceededAt: '2026-01-01T00:00:00Z',
          lastFailedAt: '2026-01-02T00:00:00Z',
        }),
      ),
    ).toEqual({ label: 'Failed', tone: 'failed' });
    expect(
      componentBackupBadge({ ...baseComponent(), declarationError: 'unknown volume' }),
    ).toEqual({ label: 'Invalid backup.yml', tone: 'failed' });
  });

  it('collects excluded databases, tables, and directories with reasons', () => {
    const detail: BackupComponentDetail = {
      projectSlug: 'qits',
      component: 'qits-release',
      repositoryName: 'qits-release-service',
      applicationName: 'qits-release',
      environmentName: 'platform',
      version: '2026.1001.20000',
      commitSha: 'abc',
      variant: null,
      node: '',
      backedUp: true,
      source: 'declared',
      reason: null,
      nothingToBackUp: false,
      neverBackedUp: false,
      latestReleaseDiffers: false,
      latestVersion: null,
      declarationError: null,
      dataBytes: 1048576,
      backupBytes: 524288,
      repoTotalBytes: 524288,
      lastSucceededAt: '2026-01-01T00:00:00Z',
      lastFailedAt: null,
      lastError: null,
      planUpdatedAt: '2026-01-01T00:00:00Z',
      databases: [
        {
          resourceName: 'db',
          database: 'qits_release',
          backedUp: true,
          source: 'declared',
          reason: null,
          copies: { daily: 7, weekly: 4, monthly: null, yearly: null },
          dataBytes: 1048576,
          backupBytes: 524288,
          snapshotCount: 3,
          lastSucceededAt: '2026-01-01T00:00:00Z',
          lastFailedAt: null,
          lastError: null,
          excludedTables: [
            {
              schema: 'public',
              table: 'release_step_log',
              reason: 'ephemeral step logs',
              sizeBytes: 4096,
            },
          ],
        },
      ],
      directories: [
        {
          name: 'cache',
          containerPath: '/data',
          hostPath: '/srv/qits/qits-release/data',
          node: '',
          backedUp: false,
          source: 'declared',
          reason: 'temporary cache rebuilt on startup',
          copies: null,
          dataBytes: 0,
          backupBytes: 0,
          snapshotCount: 0,
          lastSucceededAt: null,
          lastFailedAt: null,
          lastError: null,
        },
      ],
      recentSnapshots: [],
      lastRestoreTest: null,
    };

    expect(excludedBackupItems(detail)).toEqual([
      {
        key: 'table:qits_release:public.release_step_log',
        kind: 'Table',
        name: 'public.release_step_log',
        detail: 'qits_release',
        reason: 'ephemeral step logs',
        sizeBytes: 4096,
      },
      {
        key: 'dir:cache',
        kind: 'Directory',
        name: 'cache',
        detail: '/data',
        reason: 'temporary cache rebuilt on startup',
        sizeBytes: 0,
      },
    ]);
  });

  it('sorts components largest-first and formats overview caption', () => {
    const small = baseComponent({ component: 'small', backupBytes: 100, dataBytes: 200 });
    const big = baseComponent({ component: 'big', backupBytes: 5000, dataBytes: 6000 });
    const never = baseComponent({
      component: 'never',
      backupBytes: 0,
      dataBytes: 900,
      neverBackedUp: true,
    });
    const nothing = baseComponent({
      component: 'nothing',
      backupBytes: 0,
      dataBytes: 0,
      nothingToBackUp: true,
    });

    expect(componentsLargestFirst([small, nothing, never, big]).map((c) => c.component)).toEqual([
      'big',
      'small',
      'never',
      'nothing',
    ]);

    const overview: BackupOverview = {
      generatedAt: '2026-01-01T00:00:00Z',
      repository: '/srv/qits/orchestrator/backup',
      repoTotalBytes: 5100,
      repoSnapshotCount: 4,
      repoMeasuredAt: '2026-01-01T00:00:00Z',
      lastBackupRun: null,
      lastRestoreTestRun: null,
      components: [big, small, never, nothing],
    };
    expect(backupsOverviewCaption(overview)).toBe(
      '4 components · 1 never backed up · 1 nothing to back up',
    );
    expect(backupBytesLabel(0)).toBe('0 B');
    expect(restoreTestBadge('SUCCEEDED')).toEqual({ label: 'Passed', tone: 'ok' });
    expect(restoreTestBadge('FAILED')).toEqual({ label: 'Failed', tone: 'failed' });
  });
});
