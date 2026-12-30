import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { of } from 'rxjs';
import { client as orchestratorClient } from '../../../api/orchestrator/client.gen';
import { provideHeyApiClient } from '../../../api/orchestrator/client/client.gen';
import type { BackupComponentDetail } from '$core/orchestrator/backups.consumes';
import { ComponentBackupCard } from './component-backup-card';

const SAMPLE_DETAIL: BackupComponentDetail = {
  projectSlug: 'qits',
  component: 'qits-release',
  repositoryName: 'qits-release-service',
  applicationName: 'qits-release',
  environmentName: 'platform',
  version: '2026.1001.20000',
  commitSha: '0000000000000000000000000000000000000001',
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
      source: 'default',
      reason: null,
      copies: { daily: 7, weekly: null, monthly: null, yearly: null },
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
  recentSnapshots: [
    {
      snapshotId: 'snap-qits-release-1',
      runId: '00000000-0000-4000-8000-000000000001',
      kind: 'database',
      itemName: 'qits_release',
      createdAt: '2026-01-01T00:00:00Z',
      retainUntil: '2026-01-08T00:00:00Z',
      sizeBytes: 1048576,
      exclusiveBytes: 524288,
    },
  ],
  lastRestoreTest: {
    id: '00000000-0000-4000-8000-000000000002',
    runId: '00000000-0000-4000-8000-000000000003',
    itemKind: 'database',
    itemName: 'qits_release',
    snapshotId: 'snap-qits-release-1',
    status: 'SUCCEEDED',
    verifiedTables: 12,
    excludedTablesEmpty: true,
    detail: 'restored 12 tables into qits_restore_test_abcd1234',
    testedAt: '2026-01-01T00:00:00Z',
  },
};

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ComponentBackupCard', () => {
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

  it('shows backed-up items with default badge, copies, space, excluded items with reasons, and restore test', async () => {
    const fixture = TestBed.createComponent(ComponentBackupCard);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.componentRef.setInput('repo', 'qits-release-service');
    fixture.detectChanges();
    await ticked();

    http
      .expectOne('/orchestrator/api/backups/projects/qits/components/qits-release-service')
      .flush(SAMPLE_DETAIL);
    await ticked(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList.contains('hidden')).toBe(false);
    expect(host.textContent).toContain('Backed up');
    expect(host.textContent).toContain('Declared in backup.yml');
    expect(host.textContent).toContain('qits_release');
    expect(host.textContent).toContain('Default');
    expect(host.textContent).toContain('7 daily');
    expect(host.textContent).toContain('public.release_step_log');
    expect(host.textContent).toContain('ephemeral step logs');
    expect(host.textContent).toContain('cache');
    expect(host.textContent).toContain('temporary cache rebuilt on startup');
    expect(host.textContent).toContain('snap-qits-release-1');
    expect(host.textContent).toContain('Passed');
    expect(host.textContent).toContain('12 tables');
  });

  it('hides itself on 404 when a component has no backup record', async () => {
    const fixture = TestBed.createComponent(ComponentBackupCard);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.componentRef.setInput('repo', 'qits-lib');
    fixture.detectChanges();
    await ticked();

    http
      .expectOne('/orchestrator/api/backups/projects/qits/components/qits-lib')
      .flush({ message: 'not found' }, { status: 404, statusText: 'Not Found' });
    await ticked(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList.contains('hidden')).toBe(true);
  });

  it('shows exclusion reason when the whole component is not backed up', async () => {
    const fixture = TestBed.createComponent(ComponentBackupCard);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.componentRef.setInput('repo', 'qits-artifacts-goservice');
    fixture.detectChanges();
    await ticked();

    http
      .expectOne('/orchestrator/api/backups/projects/qits/components/qits-artifacts-goservice')
      .flush({
        ...SAMPLE_DETAIL,
        component: 'qits-artifacts',
        repositoryName: 'qits-artifacts-goservice',
        backedUp: false,
        reason: 'images and packages are built again from git',
        databases: [],
        directories: [],
        recentSnapshots: [],
        lastRestoreTest: null,
      });
    await ticked(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Not backed up');
    expect(host.textContent).toContain('images and packages are built again from git');
  });
});
