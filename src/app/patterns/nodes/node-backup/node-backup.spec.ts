import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import type { BackupConfigAnswer } from '$core/nodes/nodes.consumes';
import { EDIT_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeBackup } from './node-backup';

const BACKUP_CONFIGURED =
  'a Docker node configured as backup host and restore-test node, asked by an admin';
const BACKUP_READY = 'a Docker node ready for backup roles, asked by an admin';
const BACKUP_PORT_443 = 'a Docker node with port 443 in use for backup roles, asked by an admin';
const BACKUP_NO_DOCKER = 'a node without Docker for backup roles, asked by an admin';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeBackup', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeBackup>;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

  async function open(
    options: {
      node?: string;
      backupStore?: boolean;
      restoreTest?: boolean;
      dockerReady?: boolean;
      config?: BackupConfigAnswer;
    } = {},
  ) {
    fixture = TestBed.createComponent(NodeBackup);
    fixture.componentRef.setInput('node', options.node ?? 'laptop');
    fixture.componentRef.setInput('backupStore', options.backupStore ?? false);
    fixture.componentRef.setInput('restoreTest', options.restoreTest ?? false);
    fixture.componentRef.setInput('dockerReady', options.dockerReady ?? true);
    fixture.detectChanges();
    await settle();
    const answer =
      options.config ?? nodesGoldenMaster<BackupConfigAnswer>(BACKUP_CONFIGURED, 'getBackup');
    http.expectOne(`${API}/backup`).flush(answer);
    await redraw();
  }

  it('shows backup host details (URL, path, state, cert expiry, problem) and restore-test readiness', async () => {
    const recorded = nodesGoldenMaster<BackupConfigAnswer>(BACKUP_CONFIGURED, 'getBackup');
    const withDetails: BackupConfigAnswer = {
      ...recorded,
      backupHost: {
        ...recorded.backupHost!,
        certNotAfter: '2027-01-01T00:00:00Z',
        problem: 'certificate renewal pending',
      },
    };
    await open({
      node: 'laptop',
      backupStore: true,
      restoreTest: true,
      dockerReady: true,
      config: withDetails,
    });

    expect(element().querySelector('[data-backup-host-url]')?.textContent?.trim()).toBe(
      'https://laptop.nodes.example.org/',
    );
    expect(element().querySelector('[data-backup-host-path]')?.textContent?.trim()).toBe(
      '/srv/qits/orchestrator/backup',
    );
    expect(element().querySelector('[data-backup-host-state]')?.textContent).toContain('running');
    expect(element().querySelector('[data-backup-host-cert]')?.textContent).toContain(
      '2027-01-01 00:00 UTC',
    );
    expect(element().querySelector('[data-backup-host-problem]')?.textContent).toContain(
      'certificate renewal pending',
    );
    expect(element().querySelector('[data-restore-test-status]')?.textContent).toContain(
      'Docker ready',
    );
    expect(button('Disable backup store')?.disabled).toBe(false);
    expect(button('Disable restore test')?.disabled).toBe(false);
  });

  it('disables enable buttons with a clear reason when Docker is unavailable', async () => {
    await open({
      node: 'platform',
      backupStore: false,
      restoreTest: false,
      dockerReady: false,
      config: { backupHost: null, restoreTestNodes: [] },
    });

    expect(button('Enable backup store')?.disabled).toBe(true);
    expect(button('Enable restore test')?.disabled).toBe(true);
    expect(element().querySelector('[data-backup-store-no-docker]')?.textContent).toContain(
      'Requires Docker on this node.',
    );
    expect(element().querySelector('[data-restore-test-no-docker]')?.textContent).toContain(
      'Requires Docker on this node.',
    );
  });

  it('enables and disables backup store and surfaces 409 conflicts cleanly', async () => {
    await open({
      node: 'laptop',
      backupStore: false,
      restoreTest: false,
      dockerReady: true,
      config: { backupHost: null, restoreTestNodes: [] },
    });
    const changes: number[] = [];
    fixture.componentInstance.changed.subscribe(() => changes.push(1));

    // 409 port-443-in-use displays the server refusal cleanly.
    button('Enable backup store')!.click();
    await redraw();
    const conflict = http.expectOne(`${API}/nodes/laptop/backup-store`);
    expect(conflict.request.method).toBe('PUT');
    expect(conflict.request.body).toEqual({ enabled: true });
    conflict.flush(nodesGoldenMaster(BACKUP_PORT_443, 'putNodeBackupStore'), {
      status: 409,
      statusText: 'Conflict',
    });
    await redraw();
    expect(element().querySelector('[data-backup-store-refusal]')?.textContent).toContain(
      'Port 443 on laptop is already in use',
    );
    expect(changes).toHaveLength(0);

    // Succeeding PUT reloads GET /nodes/api/backup and emits changed.
    button('Enable backup store')!.click();
    await redraw();
    const ok = http.expectOne(`${API}/nodes/laptop/backup-store`);
    expect(ok.request.body).toEqual({ enabled: true });
    ok.flush(nodesGoldenMaster(BACKUP_READY, 'putNodeBackupStore'));
    await redraw();
    http
      .expectOne(`${API}/backup`)
      .flush(nodesGoldenMaster<BackupConfigAnswer>(BACKUP_CONFIGURED, 'getBackup'));
    await redraw();
    expect(element().querySelector('[data-backup-store-refusal]')).toBeNull();
    expect(changes).toHaveLength(1);
  });

  it('toggles restore test and displays 409 no-docker and 403 forbidden refusals', async () => {
    await open({
      node: 'laptop',
      backupStore: false,
      restoreTest: false,
      dockerReady: true,
      config: { backupHost: null, restoreTestNodes: [] },
    });

    button('Enable restore test')!.click();
    await redraw();
    const noDocker = http.expectOne(`${API}/nodes/laptop/restore-test`);
    expect(noDocker.request.method).toBe('PUT');
    expect(noDocker.request.body).toEqual({ enabled: true });
    noDocker.flush(nodesGoldenMaster(BACKUP_NO_DOCKER, 'putNodeRestoreTest'), {
      status: 409,
      statusText: 'Conflict',
    });
    await redraw();
    expect(element().querySelector('[data-restore-test-refusal]')?.textContent).toContain(
      'no Docker that answers',
    );

    button('Enable restore test')!.click();
    await redraw();
    http
      .expectOne(`${API}/nodes/laptop/restore-test`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[data-restore-test-refusal]')?.textContent?.trim()).toBe(
      EDIT_FORBIDDEN,
    );

    // Succeeding toggle emits changed and refreshes backup config.
    button('Enable restore test')!.click();
    await redraw();
    http
      .expectOne(`${API}/nodes/laptop/restore-test`)
      .flush(nodesGoldenMaster(BACKUP_READY, 'putNodeRestoreTest'));
    await redraw();
    http
      .expectOne(`${API}/backup`)
      .flush(nodesGoldenMaster<BackupConfigAnswer>(BACKUP_CONFIGURED, 'getBackup'));
    await redraw();
    expect(element().querySelector('[data-restore-test-refusal]')).toBeNull();
  });

  it('explains when another node hosts the backup store', async () => {
    await open({
      node: 'platform',
      backupStore: false,
      restoreTest: false,
      dockerReady: true,
    });

    expect(element().querySelector('[data-backup-other-host]')?.textContent).toContain(
      'Hosted on laptop (https://laptop.nodes.example.org/)',
    );
  });
});
