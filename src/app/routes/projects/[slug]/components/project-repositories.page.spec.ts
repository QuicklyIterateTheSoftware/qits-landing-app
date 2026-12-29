import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { client as githostClient } from '../../../../api/githost/client.gen';
import { client as maintenanceClient } from '../../../../api/maintenance/client.gen';
import { client as deploymentsClient } from '../../../../api/deployments/client.gen';
import { client as systemClient } from '../../../../api/system/client.gen';
import { client as releaseClient } from '../../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { SelectedProject } from '$core/projects/selected-project';
import type { RepositoryEntry, WrapperView } from '$core/repositories/repository-records.consumes';
import {
  deploymentsGoldenMaster,
  githostGoldenMaster,
  maintenanceGoldenMaster,
  nodesGoldenMaster,
  releaseGoldenMasters,
  systemGoldenMaster,
} from '../../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { ProjectRepositoriesPage } from './project-repositories.page';

/** A socket the spec drives by hand. */
class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  closed = false;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
  deliver(text: string) {
    this.onmessage?.(new MessageEvent('message', { data: text }));
  }
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIST = '/githost/api/projects/p/repositories';
const SYNC = '/githost/api/projects/p/repositories/backup-sync';
const ORIGIN = 'https://githost.qits.example';
/** The githost's answer to the sync (qits-3841): one scheduled. */
const SYNCED = githostGoldenMaster<{ scheduled: number }>(
  "a repository with a backup twin, asked for by its project's slug",
  'backupSyncProjectRepositories',
);
/**
 * A refusal of the sync. No githost recording refuses it, and the page reads only that it failed,
 * so the body is the githost's error shape for an unknown project.
 */
const REFUSED = { error: 'no-such-project', detail: 'No such project.' };

type Answer = { entries: RepositoryEntry[]; wrapper: WrapperView };

/**
 * qits-githost's rows of a project with a wrapper (qits-3387): contract-old-service (SERVICE, not
 * mounted), the wrapper contract-qits and qits-ci-service (SERVICE), none with a backup remote. No
 * githost recording holds a frontend or a backup, so two rows are changed here:
 * contract-old-service gets a backup remote whose last backup is AUTH_REQUIRED, and qits-ci-service
 * becomes a FRONTEND.
 */
const recorded = (): Answer => {
  const answer = githostGoldenMaster<Answer>(
    'a project with a wrapper repository, asked for by its slug',
    'listProjectRepositoryRecords',
  );
  return {
    ...answer,
    entries: answer.entries.map((entry) => {
      const repository = entry.repository!;
      if (repository.name === 'contract-old-service') {
        return {
          ...entry,
          repository: {
            ...repository,
            backupUrl: 'https://forge.example.test/contract/contract-old-service.git',
            lastBackup: {
              at: '2026-01-01T00:00:00Z',
              outcome: 'AUTH_REQUIRED' as const,
              detail: null,
              succeededAt: null,
              unsyncedCommits: null,
            },
          },
        };
      }
      if (repository.name === 'qits-ci-service') {
        return { ...entry, repository: { ...repository, archetype: 'FRONTEND' as const } };
      }
      return entry;
    }),
  };
};

/** The recording with the wrapper given a backup remote (it has none), so it can sign in. */
function withWrapperTwin(answer: Answer): Answer {
  return {
    ...answer,
    entries: answer.entries.map((entry) =>
      entry.repository?.name === answer.wrapper.repositoryName
        ? {
            ...entry,
            repository: { ...entry.repository, backupUrl: 'https://forge.example.test/w.git' },
          }
        : entry,
    ),
  };
}

/** The answer without its AUTH_REQUIRED outcome (contract-old-service reads "Never" instead). */
function withoutAuthRequired(answer: Answer): Answer {
  return {
    ...answer,
    entries: answer.entries.map((entry) =>
      entry.repository?.lastBackup?.outcome === 'AUTH_REQUIRED'
        ? { ...entry, repository: { ...entry.repository, lastBackup: null } }
        : entry,
    ),
  } as Answer;
}

/** The id of the recorded qits-ci-service row ("a project with a wrapper repository"). */
const CI_SERVICE = '00000000-0000-4000-8000-000000000003';

/** One answer per facts read (qits-3653): a body, or an error status. */
interface Facts {
  readonly loc: object | number;
  readonly artifacts: object | number;
  readonly applications: object | number;
  readonly deployments: object | number;
  readonly services: object | number;
  /** The swarm services that nodes-control runs (qits-5769). */
  readonly nodeServices: object | number;
  /** Each repository's last release request, or a status; `pending` leaves the read open. */
  readonly releases: object | number | 'pending';
  readonly adoption: object | number;
  /** The project's feature parity (qits-3721), or a status. */
  readonly parity: object | number;
}

/** Every facts read refused (403): the tiles show their rows alone. */
const refusedFacts = (): Facts => ({
  loc: 403,
  artifacts: 403,
  applications: 403,
  deployments: 403,
  services: 403,
  nodeServices: 403,
  releases: 403,
  adoption: 403,
  parity: 403,
});

/**
 * Every facts read answered for qits-ci-service. The providers' recordings name other
 * repositories, so each is moved onto qits-ci-service's recorded id or name: qits-githost's counted
 * lines ("a repository with counted lines": Java 3/2, TypeScript 4/1), qits-ci's first summary with
 * a pipeline ("a project whose repositories have runs", named `java-service`), qits-maintenance's artifacts
 * of contract-service ("released artifacts, some behind": two), qits-deployments' application and
 * its deployment ("an application running in an environment", "the deployments of an
 * environment asked for by its name"), qits-system's first service ("a single-node swarm", `1/1`) renamed to the
 * deployment's `containerName`, and qits-release's last release requests ("a project with a
 * finalized release request": one repository's open request, qits-4011), moved onto
 * qits-ci-service; every other repository has none. qits-maintenance's adoption
 * ("released libraries, some adopted") names other repositories: a test moves one onto a library.
 * qits-release's parity ("a project whose mirrored apps released parity reports": contract-suite-app
 * with 2 unmatched) is moved onto qits-ci-service (qits-3721).
 */
function answeredFacts(): Facts {
  const loc = githostGoldenMaster('a repository with counted lines', 'listLoc');
  loc.entries[0].repository = 'qits-ci-service';
  const artifacts = maintenanceGoldenMaster('released artifacts, some behind', 'listArtifacts');
  for (const artifact of artifacts) {
    if (artifact.repository === 'contract-service') artifact.repository = 'qits-ci-service';
  }
  const applications = deploymentsGoldenMaster(
    'an application running in an environment',
    'listApplications',
  );
  Object.assign(applications.applications[0], {
    repositoryName: 'qits-ci-service',
    projectSlug: 'p',
  });
  const deployments = deploymentsGoldenMaster(
    'the deployments of an environment asked for by its name',
    'listDeployments',
  );
  const services = systemGoldenMaster('a single-node swarm', 'listSwarmServices');
  services[0].name = deployments.deployments[0].containerName;
  const releases = releaseGoldenMasters.body(
    'a project with a finalized release request',
    'listProjectLastReleases',
  ) as { requests: { repoName: string }[] };
  for (const request of releases.requests) request.repoName = 'qits-ci-service';
  const adoption = maintenanceGoldenMaster(
    'released libraries, some adopted',
    'listLatestAdoption',
  );
  const parity = releaseGoldenMasters.body(
    'a project whose mirrored apps released parity reports',
    'getProjectParity',
  ) as { repositories: { repoName: string }[] };
  for (const repository of parity.repositories) {
    if (repository.repoName === 'contract-suite-app') {
      repository.repoName = 'qits-ci-service';
    }
  }
  // nodes-control runs none of them, unless a test says so.
  const nodeServices: object[] = [];
  return {
    loc,
    artifacts,
    applications,
    deployments,
    services,
    nodeServices,
    releases,
    adoption,
    parity,
  };
}

describe('ProjectRepositoriesPage', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];

  beforeEach(() => {
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(maintenanceClient),
        provideHeyApiClient(deploymentsClient),
        provideHeyApiClient(systemClient),
        provideHeyApiClient(nodesClient),
        provideHeyApiClient(releaseClient),
        provideTestPlatformOrigins({ githost: ORIGIN }),
        // The page follows the wrapper's commits (qits-1270); a stream that never delivers.
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: SelectedProject,
          useValue: { project: signal({ slug: 'p' }), slug: signal('p'), url: signal('') },
        },
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  /** Answers `request` with `answer`: a body, or an error status. */
  function reply(url: string, answer: object | number) {
    const request = http.expectOne((r) => r.url.split('?')[0] === url);
    if (typeof answer === 'number') {
      request.flush(null, { status: answer, statusText: String(answer) });
    } else {
      request.flush(answer);
    }
  }

  /** The page's one read of the repositories' last releases (qits-4011). */
  const LAST_RELEASES = `/release/api/projects/p/last-releases`;

  /** The page's one read of the project's feature parity (qits-3721). */
  const PARITY = `/release/api/projects/p/parity`;

  /** Answers the facts' reads, the tiers' deployments once the applications named their tier. */
  async function answerFacts(facts: Facts) {
    TestBed.tick();
    await settle();
    reply('/githost/api/loc', facts.loc);
    reply('/maintenance/api/artifacts', facts.artifacts);
    reply('/system/api/swarm/services', facts.services);
    reply('/nodes/api/services', facts.nodeServices);
    reply('/maintenance/api/adoption/latest', facts.adoption);
    reply('/deployments/api/applications', facts.applications);
    await settle();
    TestBed.tick();
    await settle();
    if (typeof facts.applications !== 'number')
      reply('/deployments/api/deployments', facts.deployments);
    reply(PARITY, facts.parity);
    if (facts.releases !== 'pending') reply(LAST_RELEASES, facts.releases);
    await settle();
  }

  async function render(answer: Answer, facts: Facts = refusedFacts()) {
    const fixture = TestBed.createComponent(ProjectRepositoriesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(answer);
    await answerFacts(facts);
    await settle();
    // A read left open keeps the fixture from stabilising.
    if (facts.releases !== 'pending') await fixture.whenStable();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    return {
      fixture,
      element,
      alert: () => element.querySelector('[role="alert"]'),
      button,
      text: () => element.textContent?.replace(/\s+/g, ' ') ?? '',
    };
  }

  it('links the repository’s pages from its page, not from its tile (qits-3653)', async () => {
    const { element } = await render(recorded());
    const card = element.querySelector('app-repository-card');
    expect(card).not.toBeNull();
    for (const page of ['ui-builder', 'contracts', 'entities', 'docs']) {
      expect(element.querySelector(`app-repository-card a[href$="/${page}"]`)).toBeNull();
    }
    expect(card?.querySelector('.archetype')).toBeNull();
  });

  it('alerts with the sign-in when a repository’s backup is AUTH_REQUIRED', async () => {
    const { alert, button } = await render(recorded());
    expect(alert()?.textContent).toContain('refused the platform’s credentials');
    expect(alert()?.contains(button('Sign in to backup remote')!)).toBe(true);
  });

  it('offers the sign-in only in the header when no backup asks for it', async () => {
    const { alert, button } = await render(withoutAuthRequired(withWrapperTwin(recorded())));
    expect(alert()).toBeNull();
    expect(button('Sign in to backup remote')).toBeDefined();
  });

  it('offers no sign-in when no repository has a backup remote', async () => {
    const answer = recorded();
    const bare = {
      ...answer,
      entries: answer.entries.filter((entry) => !entry.repository?.backupUrl),
    };
    const { alert, button } = await render(bare);
    expect(alert()).toBeNull();
    expect(button('Sign in to backup remote')).toBeUndefined();
  });

  /** The recording with the wrapper's backup remote on GitHub, in organisation `acme` (qits-3838). */
  function withGithubWrapper(answer: Answer): Answer {
    return {
      ...answer,
      entries: answer.entries.map((entry) =>
        entry.repository?.name === answer.wrapper.repositoryName
          ? {
              ...entry,
              repository: { ...entry.repository, backupUrl: 'https://github.com/acme/w.git' },
            }
          : entry,
      ),
    };
  }

  it('links the prefilled GitHub token form and Egress secrets page when a backup is AUTH_REQUIRED (qits-3838, qits-5777)', async () => {
    const { alert } = await render(withGithubWrapper(recorded()));
    const link = alert()?.querySelector<HTMLAnchorElement>('.backup-token a[target="_blank"]');
    expect(link?.textContent).toContain('Create the prefilled token on GitHub');
    expect(link?.title).toBe('A fine-grained token owned by acme');
    const params = new URL(link!.href).searchParams;
    expect(link!.href).toMatch(/^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?/);
    expect(params.get('name')).toBe('qits-backup-acme');
    expect(params.get('description')).toBe(
      'qits-egress backup git push and archive twin rename for project p',
    );
    expect(params.get('target_name')).toBe('acme');
    expect(params.get('contents')).toBe('write');
    expect(params.get('administration')).toBe('write');
    const egressLink = alert()?.querySelector<HTMLAnchorElement>('[data-egress-secrets-link]');
    expect(egressLink?.textContent).toContain('Open in Egress secrets');
    expect(egressLink?.getAttribute('href')).toBe('/system/egress/secrets#PROJECT_P_GITHUB_BACKUP');
    expect(egressLink?.getAttribute('data-qits-outcome')).toBe('open-backup-token-secret:secret');
    expect(alert()?.querySelector('.backup-token code')?.textContent).toBe(
      'qits egress secrets set GITHUB_BACKUP --project p',
    );
    expect(alert()?.textContent).toContain('All repositories');
    expect(alert()?.textContent).not.toContain('store it and redeploy');
  });

  it('alerts with the token form alone when the egress secret is missing (qits-3838)', async () => {
    const answer = withGithubWrapper(withoutAuthRequired(recorded()));
    const missing = {
      ...answer,
      entries: answer.entries.map((entry) =>
        entry.repository?.name === 'contract-old-service'
          ? {
              ...entry,
              repository: {
                ...entry.repository,
                lastBackup: {
                  outcome: 'FAILED' as const,
                  detail: 'fatal: unable to access: The requested URL returned error: 502',
                },
              },
            }
          : entry,
      ),
    } as Answer;
    const { alert } = await render(missing);
    expect(alert()?.textContent).not.toContain('refused the platform’s credentials');
    expect(alert()?.querySelector('.backup-token a')).not.toBeNull();
  });

  it('shows no token form while every backup is fine (qits-3838)', async () => {
    const { element } = await render(withoutAuthRequired(withGithubWrapper(recorded())));
    expect(element.querySelector('.backup-token')).toBeNull();
  });

  it('opens the sign-in terminal on the project repository’s remote-login socket', async () => {
    const answer = withWrapperTwin(recorded());
    const { fixture, button, text } = await render(answer);
    button('Sign in to backup remote')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(sockets.map((s) => s.url)).toEqual([
      `wss://githost.qits.example/githost/api/repositories/${answer.wrapper.repositoryName}/remote-login?project=contract`,
    ]);
    sockets[0].open();
    sockets[0].deliver('Username for https://forge.example.test: ');
    fixture.detectChanges();
    expect(text()).toContain('Attached.');
    expect(text()).toContain('Username for https://forge.example.test:');
    expect(sockets[0].sent).toEqual([JSON.stringify({ type: 'resize', cols: 100, rows: 30 })]);
  });

  /** Opens the sign-in terminal and attaches it. */
  async function signIn(answer: Answer) {
    const rendered = await render(answer);
    rendered.button('Sign in to backup remote')!.click();
    rendered.fixture.detectChanges();
    await rendered.fixture.whenStable();
    sockets[0].open();
    return rendered;
  }

  /** The re-read and the sync the end of a session starts, answered. */
  async function answerEnd(sync: { status: number; body: object }, list = recorded()) {
    await settle();
    http.expectOne(LIST).flush(list);
    const request = http.expectOne(SYNC);
    expect(request.request.method).toBe('POST');
    request.flush(sync.body, { status: sync.status, statusText: String(sync.status) });
    await settle();
    await settle();
  }

  it('re-reads and nudges a sync when the session ends, with no timed re-read (qits-1270)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fixture, button, text } = await signIn(withWrapperTwin(recorded()));
    sockets[0].serverClose(1000);
    fixture.detectChanges();
    await answerEnd({ status: 202, body: SYNCED }, withWrapperTwin(recorded()));
    fixture.detectChanges();
    expect(text()).toContain('The sign-in has ended.');
    expect(text()).toContain(`Scheduled ${SYNCED.scheduled} backup`);
    vi.advanceTimersByTime(10_000);
    await settle();
    http.expectNone(LIST);
    // The pane stays until it is closed, so the exit note can be read; closing reads nothing more.
    button('Close')!.click();
    fixture.detectChanges();
    await settle();
    http.expectNone(LIST);
    http.expectNone(SYNC);
    expect(text()).not.toContain('The sign-in has ended.');
  });

  it('does the same when the terminal is closed mid-session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fixture, button } = await signIn(withWrapperTwin(recorded()));
    button('Close')!.click();
    fixture.detectChanges();
    expect(sockets[0].closed).toBe(true);
    await answerEnd({ status: 202, body: SYNCED });
    vi.advanceTimersByTime(10_000);
    await settle();
    http.expectNone(LIST);
  });

  it('says so quietly when the sync is refused, and reads nothing more', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fixture, text } = await signIn(withWrapperTwin(recorded()));
    sockets[0].serverClose(1000);
    fixture.detectChanges();
    await answerEnd({ status: 404, body: REFUSED });
    fixture.detectChanges();
    expect(text()).toContain('Could not schedule the backups now');
    vi.advanceTimersByTime(10_000);
    await settle();
    http.expectNone(LIST);
    // The re-read moved the fallback sign-in repository; the open terminal stays on its own.
    expect(sockets).toHaveLength(1);
    expect(text()).toContain('The sign-in has ended.');
  });

  /** The tile whose name is `name`. */
  const tile = (element: HTMLElement, name: string) =>
    [...element.querySelectorAll('app-repository-card')].find(
      (card) => card.querySelector('a.name')?.textContent?.trim() === name,
    ) as HTMLElement;

  it('opens the page in Nodes of a service that nodes-control runs, else the old one (qits-5769)', async () => {
    const name = 'contract-00000001-contract-app-00000001';
    const link = (element: HTMLElement) =>
      tile(element, 'qits-ci-service').querySelector('.deployment a')?.getAttribute('href');
    const service = nodesGoldenMaster(
      'a service that was taken over, asked by an admin',
      'listServices',
    )[0];
    // Derived: the recorded service has another name than the recorded deployment.
    const moved = await render(recorded(), {
      ...answeredFacts(),
      nodeServices: [{ ...service, name }],
    });
    expect(link(moved.element)).toBe(`/nodes/-/services/${service.id}`);
  });

  it('opens the old page of a service while nodes-control does not answer (qits-5769)', async () => {
    const { element } = await render(recorded(), { ...answeredFacts(), nodeServices: 503 });
    expect(
      tile(element, 'qits-ci-service').querySelector('.deployment a')?.getAttribute('href'),
    ).toBe('/system/swarm/services/contract-00000001-contract-app-00000001');
  });

  it('shows a tile’s corner badges, release, deployment and artifacts (qits-3653)', async () => {
    const { fixture, element } = await render(recorded(), answeredFacts());
    fixture.detectChanges();
    const ci = tile(element, 'qits-ci-service');
    const artifacts = ci.querySelector<HTMLAnchorElement>('a.artifacts');
    expect(artifacts?.textContent?.trim()).toBe('Artifacts 2 →');
    expect(artifacts?.getAttribute('href')).toBe(
      '/projects/p/components/qits-ci-service/artifacts',
    );
    // Java 3 + TypeScript 4 main lines, 2 + 1 test lines: always whole thousands.
    expect(ci.querySelector('.loc')?.textContent?.trim()).toBe('loc: 0k, test: 0k');
    // Its parity: 2 unmatched (ignored ones not counted), opening its Feature parity page.
    const unmatched = ci.querySelector<HTMLAnchorElement>('a.unmatched');
    expect(unmatched?.textContent?.trim()).toBe('2 unmatched');
    expect(unmatched?.getAttribute('href')).toBe('/projects/p/components/qits-ci-service/parity');
    const deployment = ci.querySelector<HTMLAnchorElement>('.deployment a');
    expect(deployment?.textContent?.trim()).toBe('Running');
    expect(deployment?.getAttribute('href')).toBe(
      '/system/swarm/services/contract-00000001-contract-app-00000001',
    );
    // The recording's open request, by its short id (it has no version yet), in the waiting colour.
    const release = ci.querySelector<HTMLAnchorElement>('.release a');
    expect(release?.textContent?.trim()).toMatch(/^rr-\d+$/);
    expect(release?.classList).toContain('text-warning-strong');
    expect(release?.getAttribute('href')).toBe(
      '/projects/p/components/qits-ci-service/release-requests',
    );
    // Another tile: no artifacts is a count, no service a dash, and no release says so.
    const other = tile(element, 'contract-old-service');
    expect(other.querySelector('a.artifacts')?.textContent?.trim()).toBe('Artifacts 0 →');
    expect(other.querySelector('.deployment dd')?.textContent?.trim()).toBe('–');
    expect(other.querySelector('.release dd')?.textContent?.trim()).toBe('No release');
    // Not a mirrored app: no parity badge.
    expect(other.querySelector('.unmatched')).toBeNull();
  });

  it('shows a tile’s release loading until the last releases are read (qits-4011)', async () => {
    const { fixture, element } = await render(recorded(), {
      ...answeredFacts(),
      releases: 'pending',
    });
    // One read for every tile, of each repository's last release only: not the whole history.
    const reads = http.match((r) => r.url.startsWith('/release/api/'));
    expect(reads.map((r) => r.request.urlWithParams)).toEqual([LAST_RELEASES]);
    const release = (name: string) => tile(element, name).querySelector('.release')!;
    for (const name of ['qits-ci-service', 'contract-old-service']) {
      expect(release(name).querySelector('ui-spinner')?.getAttribute('aria-busy')).toBe('true');
      expect(release(name).querySelector('dd')?.textContent?.trim()).toBe('');
    }
    // Answered: qits-ci-service's open request, and contract-old-service has none.
    reads[0].flush(answeredFacts().releases);
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    for (const name of ['qits-ci-service', 'contract-old-service']) {
      expect(release(name).querySelector('ui-spinner')?.getAttribute('aria-busy')).toBe('false');
    }
    expect(release('qits-ci-service').querySelector('a')?.textContent?.trim()).toMatch(/^rr-\d+$/);
    expect(release('contract-old-service').querySelector('dd')?.textContent?.trim()).toBe(
      'No release',
    );
  });

  it('says nothing of a release whose read was refused: a dash, not "No release"', async () => {
    const { fixture, element } = await render(recorded());
    fixture.detectChanges();
    const release = tile(element, 'contract-old-service').querySelector('.release')!;
    expect(release.querySelector('ui-spinner')?.getAttribute('aria-busy')).toBe('false');
    expect(release.querySelector('dd')?.textContent?.trim()).toBe('–');
  });

  it('counts a library’s adoption where another tile shows its deployment (qits-3653)', async () => {
    const OLD = 'contract-old-service';
    const answer = recorded();
    const old = answer.entries.find((entry) => entry.repository?.name === OLD)!;
    old.repository = { ...old.repository, archetype: 'LIBRARY' };
    const facts = answeredFacts();
    const adoption = facts.adoption as {
      repositories: { repository?: string; version?: string }[];
    };
    // contract-ui-jslib's entry (1 of 2 adopted), given the library's name.
    const entry = adoption.repositories.find((row) => row.repository === 'contract-ui-jslib')!;
    entry.repository = OLD;
    const { fixture, element } = await render(answer, facts);
    fixture.detectChanges();
    const library = tile(element, OLD);
    expect(library.querySelector('.deployment')).toBeNull();
    const adopted = library.querySelector<HTMLAnchorElement>('.adoption a');
    expect(adopted?.textContent?.trim()).toBe('1/2');
    expect(adopted?.getAttribute('href')).toBe(
      `/projects/p/components/${OLD}/adoption/${entry.version}`,
    );
    // A service still shows its deployment, and no adoption.
    expect(tile(element, 'qits-ci-service').querySelector('.adoption')).toBeNull();
  });

  it('says a library nobody consumes has no adoption count', async () => {
    const answer = recorded();
    const old = answer.entries.find((entry) => entry.repository?.name === 'contract-old-service')!;
    old.repository = { ...old.repository, archetype: 'LIBRARY' };
    const facts = answeredFacts();
    const { fixture, element } = await render(answer, facts);
    fixture.detectChanges();
    const library = tile(element, 'contract-old-service');
    expect(library.querySelector('.adoption dd')?.textContent?.trim()).toBe('–');
  });

  it('says when a backup last succeeded, and how many commits a failed one left behind', async () => {
    const answer = githostGoldenMaster<Answer>(
      'a project whose components back up to twins, asked for by its slug',
      'listProjectRepositoryRecords',
    );
    const { fixture, element } = await render(answer);
    fixture.detectChanges();
    const backup = (name: string) => tile(element, name).querySelector<HTMLElement>('.backup');
    // The recording freezes every instant to 2026-01-01: more than 30 days ago, so a date.
    expect(backup('qits-ci-service')?.textContent?.trim()).toBe('Backup 1 Jan 2026');
    expect(backup('qits-ci-service')?.classList).toContain('text-success');
    expect(backup('qits-release-service')?.textContent?.trim()).toBe('Backup 3 unsynced');
    expect(backup('qits-release-service')?.classList).toContain('text-danger');
    expect(backup('qits-release-service')?.title).toContain('unreachable');
    expect(backup('contract-qits')?.textContent?.trim()).toBe('No twin');
  });

  it('names a failed backup nothing counted, and one that never ran', async () => {
    const { fixture, element } = await render(recorded());
    fixture.detectChanges();
    // contract-old-service: AUTH_REQUIRED with no count; the wrapper has no twin.
    const backup = (name: string) => tile(element, name).querySelector('.backup')?.textContent;
    expect(backup('contract-old-service')?.trim()).toBe('Backup needs auth');
    const { fixture: never, element: neverElement } = await render(withoutAuthRequired(recorded()));
    never.detectChanges();
    expect(
      tile(neverElement, 'contract-old-service').querySelector('.backup')?.textContent?.trim(),
    ).toBe('Backup never');
  });

  it('lists a tile’s lines of code per language in its expandable section', async () => {
    const { fixture, element } = await render(recorded(), answeredFacts());
    fixture.detectChanges();
    const rows = [
      ...tile(element, 'qits-ci-service').querySelectorAll('app-language-lines tbody tr'),
    ];
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Java 3 2',
      'TypeScript 4 1',
    ]);
  });

  it('hides only the part of a tile whose read was refused', async () => {
    const facts = { ...answeredFacts(), artifacts: 403, services: 503 };
    const { fixture, element } = await render(recorded(), facts);
    fixture.detectChanges();
    const ci = tile(element, 'qits-ci-service');
    expect(ci.querySelector('a.artifacts')).toBeNull();
    expect(ci.querySelector('.deployment dd')?.textContent?.trim()).toBe('–');
    expect(ci.querySelector('.loc')?.textContent?.trim()).toBe('loc: 0k, test: 0k');
    expect(ci.querySelector('.release a')).not.toBeNull();
  });
});
