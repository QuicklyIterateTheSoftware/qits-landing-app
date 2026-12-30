import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { of } from 'rxjs';
import { client as orchestratorClient } from '../../../api/orchestrator/client.gen';
import { provideHeyApiClient } from '../../../api/orchestrator/client/client.gen';
import type { BackupOverview } from '$core/orchestrator/backups.consumes';
import { SystemBackupsPage } from './system-backups.page';

const SAMPLE_OVERVIEW: BackupOverview = {
  generatedAt: '2026-01-01T00:00:00Z',
  repository: '/srv/qits/orchestrator/backup',
  repoTotalBytes: 2097152,
  repoSnapshotCount: 9,
  repoMeasuredAt: '2026-01-01T00:00:00Z',
  lastBackupRun: {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'backup',
    trigger: 'schedule',
    dryRun: false,
    status: 'SUCCEEDED',
    startedAt: '2026-01-01T00:00:00Z',
    finishedAt: '2026-01-01T00:02:00Z',
    summary: 'backed up 2 components',
  },
  lastRestoreTestRun: {
    id: '00000000-0000-4000-8000-000000000002',
    kind: 'restore-test',
    trigger: 'schedule',
    dryRun: false,
    status: 'SUCCEEDED',
    startedAt: '2026-01-01T01:00:00Z',
    finishedAt: '2026-01-01T01:05:00Z',
    summary: 'verified 12 tables',
  },
  components: [
    {
      projectSlug: 'qits',
      component: 'qits-small',
      repositoryName: 'qits-small-service',
      applicationName: 'qits-small',
      environmentName: 'platform',
      backedUp: true,
      source: 'default',
      reason: null,
      nothingToBackUp: false,
      neverBackedUp: true,
      latestReleaseDiffers: false,
      latestVersion: null,
      dataBytes: 4096,
      backupBytes: 0,
      databaseCount: 1,
      directoryCount: 0,
      excludedCount: 0,
      lastSucceededAt: null,
      lastFailedAt: null,
    },
    {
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
      dataBytes: 3145728,
      backupBytes: 1572864,
      databaseCount: 1,
      directoryCount: 1,
      excludedCount: 1,
      lastSucceededAt: '2026-01-01T00:00:00Z',
      lastFailedAt: null,
    },
    {
      projectSlug: 'qits',
      component: 'qits-empty',
      repositoryName: 'qits-empty-service',
      applicationName: 'qits-empty',
      environmentName: 'platform',
      backedUp: true,
      source: 'default',
      reason: null,
      nothingToBackUp: true,
      neverBackedUp: false,
      latestReleaseDiffers: false,
      latestVersion: null,
      dataBytes: 0,
      backupBytes: 0,
      databaseCount: 0,
      directoryCount: 0,
      excludedCount: 0,
      lastSucceededAt: null,
      lastFailedAt: null,
    },
  ],
};

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('SystemBackupsPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    orchestratorClient.setConfig({ baseUrl: '' });
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(orchestratorClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => of() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  async function ticked(fixture?: ComponentFixture<unknown>) {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
    fixture?.detectChanges();
  }

  it('orders components largest-first and shows shared-once total, neverBackedUp, nothingToBackUp, and latest runs', async () => {
    const fixture = TestBed.createComponent(SystemBackupsPage);
    fixture.detectChanges();
    await ticked();

    http.expectOne('/orchestrator/api/backups').flush(SAMPLE_OVERVIEW);
    await ticked(fixture);

    const host = fixture.nativeElement as HTMLElement;
    const rows = [...host.querySelectorAll('[data-backup-component]')].map((el) =>
      el.querySelector('a')?.textContent?.trim(),
    );
    expect(rows).toEqual(['qits-release-service', 'qits-small-service', 'qits-empty-service']);
    expect(host.querySelector('[data-repo-total]')?.textContent).toContain('2.00 MiB');
    expect(host.querySelector('[data-attention]')?.textContent).toContain('1 never backed up');
    expect(host.textContent).toContain('1 nothing to back up');
    expect(host.querySelector('[data-last-backup-run]')?.textContent).toContain('SUCCEEDED');
    expect(host.querySelector('[data-last-restore-test-run]')?.textContent).toContain('SUCCEEDED');
  });

  it('says when reading backups is refused (403)', async () => {
    const fixture = TestBed.createComponent(SystemBackupsPage);
    fixture.detectChanges();
    await ticked();

    http
      .expectOne('/orchestrator/api/backups')
      .flush({ message: 'forbidden' }, { status: 403, statusText: 'Forbidden' });
    await ticked(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'Reading backups needs a platform role',
    );
  });
});
