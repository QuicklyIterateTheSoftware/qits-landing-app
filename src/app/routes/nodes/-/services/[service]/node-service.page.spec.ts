import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, QITS_SIGN_IN, QitsTokens, type QitsDomainEvent } from '@qits/angular';
import { signal } from '@angular/core';
import { filter, Subject } from 'rxjs';
import { client as deploymentsClient } from '../../../../../api/deployments/client.gen';
import { provideHeyApiClient as provideDeploymentsClient } from '../../../../../api/deployments/client/client.gen';
import { client as nodesClient } from '../../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../../api/nodes/client/client.gen';
import {
  deploymentsGoldenMaster,
  nodesGoldenMaster,
} from '../../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../../testing/live-release';
import { READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeServicePage } from './node-service.page';

const HEALTHY = 'a healthy service, asked by an admin';
const UPDATING = 'a service that is being updated, asked by an admin';
const ROLLED_BACK = 'a service that was rolled back, asked by an admin';
const IMAGE_MISSING = 'a service whose image is missing, asked by an admin';
const KEPT = 'a service whose tasks were kept, asked by an admin';
const TAKING_OVER = 'a service that is being taken over, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const PUT_BACK = 'a service whose version before was put back, asked by an admin';
const AWAY = 'a healthy service in a swarm that is away, asked by an admin';
const GONE = 'no such service, asked by an admin';
const SERVICE_REMOVED = 'a service that was removed, asked by an admin';
const LOGS_OK = 'a healthy service whose manager answers about logs, asked by an admin';
const LOGS_TIMEOUT =
  'a healthy service whose manager does not answer about logs, asked by an admin';
const LOGS_OLD_AGENT = 'a healthy service whose manager has an older agent, asked by an admin';
const ID = '00000000-0000-4000-8000-000000000001';
const API = '/nodes/api';
const SERVICE = `${API}/services/${ID}`;
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeServicePage', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;
  let fixture: ComponentFixture<unknown>;
  let streams: FakeLiveStreams;

  // No live stream: the moves of a service are read at once, and polled.
  beforeEach(() => {
    streams = new FakeLiveStreams();
    streams.exist = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };

  /** The page of a viewer with `roles`; without any nobody is signed in. */
  async function start(...roles: string[]) {
    events = new Subject();
    const token = ['', btoa(JSON.stringify({ groups: roles })), ''].join('.');
    TestBed.configureTestingModule({
      providers: [
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter(({ name }) => names.includes(name ?? ''))),
          },
        },
        streams.provider,
        ...(roles.length
          ? [
              { provide: QITS_SIGN_IN, useValue: {} },
              {
                provide: QitsTokens,
                useValue: {
                  renewals: signal(0),
                  subject: signal('alice'),
                  accessToken: () => Promise.resolve(token),
                },
              },
            ]
          : []),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'nodes/-/services/:service', component: NodeServicePage },
          { path: '**', children: [] },
        ]),
        provideHeyApiClient(nodesClient),
        provideDeploymentsClient(deploymentsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create(`/nodes/-/services/${ID}`);
    fixture = harness.fixture;
    await redraw();
  }

  /** Answers the page's own two reads with `state`, or with `service` derived from it. */
  async function answer(state: string, service = nodesGoldenMaster(state, 'getService')) {
    http.expectOne(SERVICE).flush(service);
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(HEALTHY, 'listSwarms'));
    await redraw();
  }

  /** The links to the application: qits-deployments knows none, unless a test says so. */
  async function answerApplications(applications: object[] = []) {
    for (const read of http.match(({ url }) => url.endsWith('/applications'))) {
      read.flush({ applications });
    }
    await redraw();
  }

  /** The service's application. Derived: qits-deployments' recordings name no service of nodes-control's. */
  async function answerApplication() {
    await answerApplications([
      {
        name: 'example',
        environmentName: 'dev',
        repositoryName: 'example-service',
        projectSlug: 'shop',
      },
    ]);
    http
      .expectOne(({ url }) => url.split('?')[0].endsWith('/deployments'))
      .flush({
        deployments: [
          { applicationName: 'example', environmentName: 'dev', containerName: 'dev-example' },
        ],
      });
    await redraw();
  }

  async function open(state: string, service?: object) {
    await start();
    await answer(state, service);
    await answerApplications();
  }

  it('shows the state, the facts and who requested it', async () => {
    await open(HEALTHY);
    expect(text('[data-name]')).toBe('dev-example');
    expect(text('[data-state]')).toBe('running');
    expect(text('[data-running]')).toBe('1 of 1');
    expect(text('[data-memory]')).toBe('256 MiB');
    expect(text('[data-image]')).toBe('registry.example.org/example:1');
    expect(text('[data-swarm]')).toBe('Swarm of laptop');
    expect(text('[data-networks]')).toBe('example-net · 10.231.0.7');
    expect(element().querySelectorAll('[data-network]')).toHaveLength(1);
    expect(text('[data-requested]')).toBe(
      '2026-01-01 00:00 UTC by 00000000-0000-4000-8000-000000000002',
    );
  });

  it('says that a service has no memory limit (qits-5893)', async () => {
    // Derived: every recorded service with an image has a limit.
    await open(HEALTHY, { ...nodesGoldenMaster(HEALTHY, 'getService'), memoryMb: null });
    expect(text('[data-memory]')).toBe('no limit');
  });

  it('lists every live network and falls back for missing names or addresses', async () => {
    const base = nodesGoldenMaster(HEALTHY, 'getService');
    await open(HEALTHY, {
      ...base,
      live: {
        ...base.live,
        networks: [
          { name: 'qits-private', address: '10.231.0.147' },
          { name: null, address: '10.0.0.5' },
          { name: 'pending-net', address: null },
        ],
      },
    });
    const rows = [...element().querySelectorAll('[data-network]')].map((item) =>
      item.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual([
      'qits-private · 10.231.0.147',
      'unknown network · 10.0.0.5',
      'pending-net · –',
    ]);
  });

  it('shows an en-dash when live networks are empty', async () => {
    const base = nodesGoldenMaster(HEALTHY, 'getService');
    await open(HEALTHY, { ...base, live: { ...base.live, networks: [] } });
    expect(text('[data-networks]')).toBe('–');
    expect(element().querySelectorAll('[data-network]')).toHaveLength(0);
  });

  it('lists each task with its node, state and health', async () => {
    await open(ROLLED_BACK);
    const tasks = [...element().querySelectorAll('[data-task]')].map((row) =>
      row.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(tasks).toEqual([
      '1 runninglaptop healthy 2026-01-01 00:00 UTC – Logs bash sh',
      '1 failedtask: non-zero exit (1): dockerexec: unhealthy containerlaptop unhealthy 2026-01-01 00:00 UTC exit code 1 Logs',
    ]);
    expect(element().querySelector('[data-task] a')?.getAttribute('href')).toBe('/nodes/laptop');
  });

  it('says that a task ran out of memory', async () => {
    const service = nodesGoldenMaster(ROLLED_BACK, 'getService');
    // Derived: no recorded task ran out of memory.
    const tasks = service.tasks.map((task: object) => ({ ...task, outOfMemory: true }));
    await open(ROLLED_BACK, { ...service, tasks });
    expect(text('[data-ended]')).toContain('out of memory');
  });

  it('says what became of a version that was rolled back, with the failed task and its log', async () => {
    await open(ROLLED_BACK);
    const result = text('[data-last-result]');
    expect(text('[data-last-result] [data-outcome]')).toBe('rolled back');
    expect(result).toContain('The version from before runs again.');
    expect(result).toContain('A new task did not get healthy.');
    expect(result).toContain('A task failed on laptop with exit code 1');
    expect(text('[data-failed-task] [data-log] pre')).toContain('no database at db:5432');
    expect(element().querySelector<HTMLDetailsElement>('[data-log]')?.open).toBe(false);
  });

  it('says why a version failed, and that nothing runs', async () => {
    await open(IMAGE_MISSING);
    expect(text('[data-state]')).toBe('gone');
    expect(text('[data-reason]')).toBe('The registry does not have the image.');
    expect(text('[data-no-inspect]')).toBe('Docker has no document of it now.');
  });

  it('says that nothing changed when the tasks were kept', async () => {
    await open(KEPT);
    expect(text('[data-kept]')).toBe('Nothing changed, the tasks ran on.');
  });

  it('names what is not known yet while it is taken over', async () => {
    await open(TAKING_OVER);
    expect(text('[data-name]')).toBe(nodesGoldenMaster(TAKING_OVER, 'getService').application);
    expect(text('[data-taking-over]')).toContain('has not taken it over yet');
    expect(text('[data-image]')).toBe('–');
    expect(text('[data-memory]')).toBe('–');
    expect(text('[data-running]')).toBe('–');
    expect(text('[data-networks]')).toBe('–');
    expect(element().querySelectorAll('[data-network]')).toHaveLength(0);
  });

  it('says why every value is hidden right after a takeover', async () => {
    await open(TAKEN_OVER);
    expect(text('[data-all-hidden]')).toContain('*** for every value of its environment');
    expect(text('[data-no-environment]')).toBe('Its environment is not known yet.');
  });

  it('has the environment, the names of the secrets and Docker’s document without their values', async () => {
    await open(HEALTHY);
    expect(element().querySelector('[data-all-hidden]')).toBeNull();
    expect(text('[data-environment] dl')).toBe('LOG_LEVEL info VERSION 1');
    expect(text('[data-secrets]')).toBe('Secrets, whose values nobody can read here: TOKEN');
    expect(text('[data-inspect] pre')).toContain('TOKEN=***');
  });

  it('reads the earlier changes only once they are opened', async () => {
    await start();
    await answer(HEALTHY, nodesGoldenMaster(PUT_BACK, 'getService'));
    await answerApplications();
    http.expectNone(`${SERVICE}/results`);
    const fold = element().querySelector<HTMLDetailsElement>('[data-earlier]')!;
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    await redraw();
    http.expectOne(`${SERVICE}/results`).flush(nodesGoldenMaster(PUT_BACK, 'listServiceResults'));
    await redraw();
    // The present one is shown above, so two of the three are left.
    expect(fold.querySelectorAll('[data-result]')).toHaveLength(2);
  });

  it('warns while the swarm is away, and keeps what was known last', async () => {
    await start();
    http.expectOne(SERVICE).flush(nodesGoldenMaster(AWAY, 'getService'));
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(AWAY, 'listSwarms'));
    await redraw();
    await answerApplications();
    expect(text('[data-away]')).toContain('The manager of its swarm, laptop, does not answer.');
    expect(text('[data-state]')).toBe('swarm away (was running)');
    expect(element().querySelectorAll('[data-task]')).toHaveLength(1);
  });

  it('leads to its component and the deployment requests of its project', async () => {
    await start();
    await answer(HEALTHY);
    await answerApplication();
    http.expectOne('/deployments/api/moves').flush({ moves: [] });
    await redraw();
    const links = [...element().querySelectorAll('[data-links] a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/projects/shop/components/example-service',
      '/projects/shop/deployments/requests',
    ]);
  });

  const labels = () =>
    [...element().querySelectorAll('[data-page-actions] button')].map((each) =>
      each.textContent?.trim(),
    );
  /** The recorded move, as one of this page's service. */
  const move = (over: object) => ({
    ...deploymentsGoldenMaster('services that were moved', 'listMoves').moves[0],
    service: 'dev-example',
    ...over,
  });

  it.each([
    ['qits:desk', ['Move to another node', 'Refresh']],
    ['qits:agent', ['Refresh']],
  ])('offers a move to who may move it: %s (qits-5941)', async (role, offered) => {
    await start(role);
    await answer(HEALTHY);
    expect(labels()).toEqual(['Refresh']);
    await answerApplication();
    http.expectOne('/deployments/api/moves').flush({ moves: [] });
    await redraw();
    expect(labels()).toEqual(offered);
    if (offered.length === 1) return;
    element().querySelector<HTMLButtonElement>('[data-page-actions] button')!.click();
    await redraw();
    expect(text('[data-choice] h2')).toBe('Move dev-example to another node');
    http.expectOne(`${API}/nodes`).flush([]);
  });

  it('leads from the old copy, also once it is gone, to the new one (qits-5941)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await start('qits:admin');
    await answer(HEALTHY);
    await answerApplication();
    http.expectOne('/deployments/api/moves').flush({ moves: [move({ step: 'ending' })] });
    await redraw();
    const [service] = nodesGoldenMaster(HEALTHY, 'listServices');
    const copy = { ...service, id: 'new-copy' };
    http.expectOne(`${API}/services`).flush([service, copy]);
    await redraw();
    expect(labels()).toEqual(['Refresh']);
    expect(text('[data-step="now"]')).toContain('End the old copy on n1');

    // No stream here: the moves are read every 5 s.
    vi.advanceTimersByTime(5_000);
    await redraw();
    http
      .expectOne('/deployments/api/moves')
      .flush({ moves: [move({ step: 'done', result: 'moved' })] });
    await redraw();
    http.expectOne(`${API}/services`).flush([copy]);
    http
      .expectOne(SERVICE)
      .flush(nodesGoldenMaster(GONE, 'getService'), { status: 404, statusText: 'Not Found' });
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(HEALTHY, 'listSwarms'));
    await redraw();
    expect(text('#move-heading')).toBe('The service moved to workstation');
    expect(element().querySelector('[data-missing]')).toBeNull();
    element().querySelector<HTMLAnchorElement>('[data-other-copy]')!.click();
    await redraw();
    expect(TestBed.inject(Router).url).toBe('/nodes/-/services/new-copy');
    expect(element().querySelector('app-service-move')).toBeNull();
    http.expectOne(`${API}/services/new-copy`).flush(null, { status: 404, statusText: 'x' });
  });

  it('asks nobody for the application of another consumer’s service', async () => {
    await start();
    // Derived: every recorded service is one of qits-deployments.
    await answer(HEALTHY, {
      ...nodesGoldenMaster(HEALTHY, 'getService'),
      consumer: 'somebody-else',
    });
    expect(element().querySelector('[data-links]')).toBeNull();
    http.expectNone(({ url }) => url.endsWith('/applications'));
  });

  it('says that a service is gone, also when that happens while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open(HEALTHY);
    vi.advanceTimersByTime(15_000);
    await redraw();
    http
      .expectOne(SERVICE)
      .flush(nodesGoldenMaster(GONE, 'getService'), { status: 404, statusText: 'Not Found' });
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(HEALTHY, 'listSwarms'));
    await redraw();
    expect(text('[data-missing]')).toBe(
      'This service is gone: it was removed, handed back or moved to another node. See all services',
    );
    element().querySelector<HTMLAnchorElement>('[data-missing] a')!.click();
    await redraw();
    expect(TestBed.inject(Router).url).toBe('/nodes/-/services');
  });

  it('shows how a change went within 20 s, by reading every 5 s while it is under way', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open(UPDATING);
    expect(text('[data-last-result] [data-outcome]')).toBe('under way');
    vi.advanceTimersByTime(5_000);
    await redraw();
    await answer(ROLLED_BACK);
    expect(text('[data-last-result] [data-outcome]')).toBe('rolled back');
    vi.advanceTimersByTime(5_000);
    await redraw();
    http.expectNone(SERVICE);
    vi.advanceTimersByTime(10_000);
    await redraw();
    await answer(HEALTHY);
    expect(text('[data-last-result] [data-outcome]')).toBe('healthy');
  });

  it('offers no way to change it (only read/copy and task shells)', async () => {
    await open(ROLLED_BACK);
    const labels = [...element().querySelectorAll('button')].map((each) =>
      each.textContent?.trim(),
    );
    expect(
      labels.filter(
        (label) =>
          !['', 'Refresh', 'Retry', 'Copy JSON', 'Logs', 'bash', 'sh'].includes(label ?? ''),
      ),
    ).toEqual([]);
  });

  it('opens a shell in a running service task and navigates with ?service= (qits-5352)', async () => {
    await open(HEALTHY);
    const bash = [...element().querySelectorAll<HTMLButtonElement>('[data-task] button')].find(
      (b) => b.textContent?.trim() === 'bash',
    );
    expect(bash).toBeDefined();
    bash!.click();
    await redraw();
    const post = http.expectOne(`${API}/nodes/laptop/terminals`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      kind: 'EXEC',
      container: '3f1c0a9be27d4586b1c0f3e2d4a5968778695a4d2e3f0c1b6854d72eb9a0c1f3',
      shell: 'bash',
    });
    const term = nodesGoldenMaster<{ id: string }>(
      'a node ready for a terminal, asked by an admin',
      'openTerminal',
    );
    post.flush(term);
    await redraw();
    expect(TestBed.inject(Router).url).toBe(`/nodes/-/terminals/${term.id}?service=${ID}`);
  });

  it('names the roles a read needs', async () => {
    await start();
    http.expectOne(SERVICE).flush(null, { status: 403, statusText: 'Forbidden' });
    http.expectOne(`${API}/swarms`).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });

  it('reads all-tasks logs on demand, refreshes, and closes (nodes-76)', async () => {
    await open(HEALTHY);
    http.expectNone(`${SERVICE}/logs`);
    expect(element().querySelector('[data-service-logs]')).toBeNull();

    element().querySelector<HTMLButtonElement>('[data-all-logs]')!.click();
    await redraw();

    expect(text('[data-logs-heading]')).toBe('Logs — all running tasks');
    expect(text('[data-logs-loading]')).toContain('Asking the swarm manager');
    const first = http.expectOne(`${SERVICE}/logs`);
    expect(first.request.method).toBe('GET');
    first.flush(nodesGoldenMaster(LOGS_OK, 'getServiceLogs'));
    await redraw();

    expect(element().querySelector('[data-logs-loading]')).toBeNull();
    const lines = [...element().querySelectorAll('[data-log-stream]')];
    expect(lines).toHaveLength(2);
    expect(lines[0].getAttribute('data-log-stream')).toBe('stdout');
    expect(lines[0].textContent).toContain('#1 laptop');
    expect(lines[0].textContent).toContain('listening on :8080');
    expect(lines[1].getAttribute('data-log-stream')).toBe('stderr');
    expect(lines[1].textContent).toContain('stderr');
    expect(lines[1].textContent).toContain('ready');

    element().querySelector<HTMLButtonElement>('[data-logs-refresh]')!.click();
    await redraw();
    http.expectOne(`${SERVICE}/logs`).flush(nodesGoldenMaster(LOGS_OK, 'getServiceLogs'));
    await redraw();

    element().querySelector<HTMLButtonElement>('[data-logs-close]')!.click();
    await redraw();
    expect(element().querySelector('[data-service-logs]')).toBeNull();
  });

  it('reads per-task logs with ?task= and shows task scope heading (nodes-76)', async () => {
    await open(HEALTHY);
    const taskId = nodesGoldenMaster<{ tasks: { id: string }[] }>(HEALTHY, 'getService').tasks[0]
      .id;

    element().querySelector<HTMLButtonElement>('[data-task-logs]')!.click();
    await redraw();

    expect(text('[data-logs-heading]')).toBe('Logs — Task slot 1 on laptop');
    const req = http.expectOne(`${SERVICE}/logs?task=${taskId}`);
    req.flush(nodesGoldenMaster(LOGS_OK, 'getServiceLogs'));
    await redraw();

    const lines = [...element().querySelectorAll('[data-log-stream]')];
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).not.toContain('#1 laptop');
    expect(lines[0].textContent).toContain('listening on :8080');
  });

  it('shows top-level and per-task log problems (nodes-76)', async () => {
    await open(HEALTHY);
    element().querySelector<HTMLButtonElement>('[data-all-logs]')!.click();
    await redraw();

    http.expectOne(`${SERVICE}/logs`).flush({
      tasks: [
        {
          id: 't1',
          slot: 1,
          node: { id: 'n1', hostname: 'worker-1.example.org', target: 'worker-1' },
          state: 'running',
          problem: 'container logs unavailable',
        },
      ],
      lines: [],
      problem: 'no task had a readable container',
    });
    await redraw();

    expect(text('[data-logs-problem]')).toBe('no task had a readable container');
    expect(text('[data-logs-task-problem="t1"]')).toBe(
      'Task 1 (worker-1): container logs unavailable',
    );
    expect(element().querySelector('[data-logs-empty]')).toBeNull();
  });

  it('shows an empty message when no log lines were written yet (nodes-76)', async () => {
    await open(HEALTHY);
    element().querySelector<HTMLButtonElement>('[data-all-logs]')!.click();
    await redraw();

    http.expectOne(`${SERVICE}/logs`).flush({ tasks: [], lines: [], problem: null });
    await redraw();

    expect(text('[data-logs-empty]')).toBe('No log lines were written yet.');
  });

  it.each([
    ['403', 403, null, READ_FORBIDDEN],
    [
      '404 unknown-service',
      404,
      nodesGoldenMaster(GONE, 'getServiceLogs'),
      'No such service: nobody requested it, or it was removed or handed back and is gone',
    ],
    [
      '409 ended',
      409,
      nodesGoldenMaster(SERVICE_REMOVED, 'getServiceLogs'),
      'The service with this id is being removed or handed back: after a removal take a new id',
    ],
    [
      '409 agent-too-old',
      409,
      nodesGoldenMaster(LOGS_OLD_AGENT, 'getServiceLogs'),
      "The agent of the swarm's acting manager cannot read service logs yet: ask again when it is updated",
    ],
    [
      '503 node-away',
      503,
      nodesGoldenMaster(AWAY, 'getServiceLogs'),
      'The acting manager of the swarm cannot be asked now: its agent has not called for a minute, or there is none',
    ],
    [
      '504 no-answer',
      504,
      nodesGoldenMaster(LOGS_TIMEOUT, 'getServiceLogs'),
      'The node has not answered in time: try again',
    ],
  ] as const)(
    'shows refusal %s on service logs and retries cleanly (nodes-76)',
    async (_label, status, body, expected) => {
      await open(HEALTHY);
      element().querySelector<HTMLButtonElement>('[data-all-logs]')!.click();
      await redraw();

      http.expectOne(`${SERVICE}/logs`).flush(body, { status, statusText: 'Error' });
      await redraw();

      expect(text('[data-logs-error]')).toContain(expected);

      element().querySelector<HTMLButtonElement>('[data-logs-error] button')!.click();
      await redraw();
      http.expectOne(`${SERVICE}/logs`).flush(nodesGoldenMaster(LOGS_OK, 'getServiceLogs'));
      await redraw();

      expect(element().querySelectorAll('[data-log-stream]')).toHaveLength(2);
    },
  );

  it("reads again when nodes-control's live stream names a node, the earlier changes too (nodes-104)", async () => {
    streams.exist = true;
    streams.readyAtOnce = true;
    await open(HEALTHY);
    const fold = element().querySelector<HTMLDetailsElement>('[data-earlier]')!;
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    await redraw();
    const results = () =>
      http.expectOne(`${SERVICE}/results`).flush(nodesGoldenMaster(PUT_BACK, 'listServiceResults'));
    results();
    await redraw();
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    results();
    await answer(ROLLED_BACK);
    expect(text('[data-last-result] [data-outcome]')).toBe('rolled back');
  });
});
