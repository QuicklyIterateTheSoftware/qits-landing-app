import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, qitsAuthCallbackRoute } from '@qits/angular';
import { routes } from './app.routes';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { WorkAcceptancePage } from './routes/projects/[slug]/work/acceptance/work-acceptance.page';
import { WorkOrphanedPage } from './routes/projects/[slug]/work/orphaned/work-orphaned.page';
import { WorkWorkersPage } from './routes/projects/[slug]/work/workers/work-workers.page';
import { WorkArchivePage } from './routes/projects/[slug]/work/archive/work-archive.page';
import { WorkItemPage } from './routes/projects/[slug]/work/detail/[id]/work-item.page';
import { WorkInProgressPage } from './routes/projects/[slug]/work/in-progress/work-in-progress.page';
import { WorkRefinementPage } from './routes/projects/[slug]/work/refinement/work-refinement.page';
import { WorkLayout } from './routes/projects/[slug]/work/work.layout';
import { AgentChatPage } from './routes/agents/[agentId]/chat/agent-chat.page';
import { AgentFilesPage } from './routes/agents/[agentId]/files/agent-files.page';
import { AgentLayout } from './routes/agents/[agentId]/agent.layout';
import { AgentTerminalPage } from './routes/agents/[agentId]/terminal/agent-terminal.page';
import { AgentsPage } from './routes/agents/agents.page';
import { ProjectBuildsPage } from './routes/projects/[slug]/releases/builds/project-builds.page';
import { FlakyTestsPage } from './routes/projects/[slug]/releases/flaky-tests/flaky-tests.page';
import { BuildStepPage } from './routes/projects/[slug]/releases/builds/[stepRunId]/build-step.page';
import { WorkAgentLayout } from './routes/projects/[slug]/work/detail/[id]/agent/work-agent.layout';
import { WorkspaceSlotPage } from './routes/workspaces/[slotId]/workspace-slot.page';
import { ProjectPickerPage } from './routes/projects/project-picker.page';
import { WorkCreatePage } from './routes/projects/[slug]/work/create/work-create.page';
import { ProjectIdeasPage } from './routes/projects/[slug]/ideas/project-ideas.page';
import { IdeaCreatePage } from './routes/projects/[slug]/ideas/create/idea-create.page';
import { IdeaPage } from './routes/projects/[slug]/ideas/detail/[ideaId]/idea.page';
import { IdeaEditPage } from './routes/projects/[slug]/ideas/detail/[ideaId]/edit/idea-edit.page';
import { NetworkAccessPage } from './routes/network-access/network-access.page';
import { DocsReadRedirectPage } from './routes/projects/[slug]/docs/read/[site]/docs-read-redirect.page';
import { RepositoryDependsOnPage } from './routes/projects/[slug]/components/[repo]/depends-on/repository-depends-on.page';
import { RepositoryDependentsPage } from './routes/projects/[slug]/components/[repo]/dependents/repository-dependents.page';
import { RepositoryParityPage } from './routes/projects/[slug]/components/[repo]/parity/repository-parity.page';
import { UserflowTracesPage } from './routes/projects/[slug]/components/[repo]/userflows/traces/userflow-traces.page';
import { RepositoryAdoptionPage } from './routes/projects/[slug]/components/[repo]/adoption/[version]/repository-adoption.page';
import { DocsReaderPage } from './routes/projects/[slug]/components/[repo]/docs/[site]/docs-reader.page';
import { RepositoryDocsPage } from './routes/projects/[slug]/components/[repo]/docs/repository-docs.page';
import { ArtifactsImagePage } from './routes/projects/[slug]/components/[repo]/artifacts/[store]/images/[image]/artifacts-image.page';
import { ArtifactsMavenPackagePage } from './routes/projects/[slug]/components/[repo]/artifacts/[store]/maven-packages/[coordinate]/artifacts-maven-package.page';
import { ArtifactsDaemonPage } from './routes/projects/[slug]/components/[repo]/artifacts/[store]/daemons/[daemon]/artifacts-daemon.page';
import { ArtifactsDocsSitePage } from './routes/projects/[slug]/components/[repo]/artifacts/[store]/docs/[site]/artifacts-docs-site.page';
import { ArtifactsNpmPackagePage } from './routes/projects/[slug]/components/[repo]/artifacts/[store]/packages/[package]/artifacts-npm-package.page';
import { SwarmServicesPage } from './routes/system/swarm/services/swarm-services.page';
import { MirrorRepositoryPage } from './routes/mirror/repositories/[repository]/mirror-repository.page';
import { MirrorRepositoriesPage } from './routes/mirror/repositories/mirror-repositories.page';
import { MirrorUpstreamsPage } from './routes/mirror/upstreams/mirror-upstreams.page';
import { OrchestratorProcessPage } from './routes/orchestrator/processes/[kind]/orchestrator-process.page';
import { IdpClientsPage } from './routes/idp/clients/idp-clients.page';
import { IdpUsersPage } from './routes/idp/users/idp-users.page';
import { IdpDevicesPage } from './routes/idp/devices/idp-devices.page';
import { SwarmServicePage } from './routes/system/swarm/services/[id]/swarm-service.page';
import { SwarmNodesPage } from './routes/system/swarm/nodes/swarm-nodes.page';
import { SwarmNodeLayout } from './routes/system/swarm/nodes/[id]/swarm-node.layout';
import { SwarmNodeContainersPage } from './routes/system/swarm/nodes/[id]/containers/swarm-node-containers.page';
import { SwarmNodeImagesPage } from './routes/system/swarm/nodes/[id]/images/swarm-node-images.page';
import { SwarmNodeVolumesPage } from './routes/system/swarm/nodes/[id]/volumes/swarm-node-volumes.page';
import { SwarmNodeNetworksPage } from './routes/system/swarm/nodes/[id]/networks/swarm-node-networks.page';
import { SwarmConfigsPage } from './routes/system/swarm/configs/swarm-configs.page';
import { SwarmConfigPage } from './routes/system/swarm/configs/[id]/swarm-config.page';
import { SwarmSecretsPage } from './routes/system/swarm/secrets/swarm-secrets.page';
import { SystemTargetsPage } from './routes/system/targets/system-targets.page';
import { SystemSigningKeysPage } from './routes/system/signing-keys/system-signing-keys.page';
import { SystemEgressSecretsPage } from './routes/system/egress/secrets/system-egress-secrets.page';
import { SystemTerminalPage } from './routes/system/terminals/[id]/system-terminal.page';

/** The work section's own routes, under the layout, without its session guard. */
const work = routes.find((route) => route.path === '')?.children ?? [];

/**
 * Navigates to `url` and answers the components it renders, outermost first; a parent with no
 * component of its own (a section such as Releases) renders none.
 */
async function opened(url: string): Promise<unknown[]> {
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const components: unknown[] = [];
  for (let r = TestBed.inject(Router).routerState.snapshot.root.firstChild; r; r = r.firstChild) {
    if (r.component) components.push(r.component);
  }
  return components;
}

describe('work routes', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter(work),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The work item page's resources follow the app's one stream (qits-2146).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    }),
  );

  it('opens In Progress at work', async () => {
    expect(await opened('/projects/qits/work')).toEqual([WorkLayout, WorkInProgressPage]);
    expect(TestBed.inject(Router).url).toBe('/projects/qits/work/in-progress');
  });

  it.each([
    ['refinement', WorkRefinementPage],
    ['in-progress', WorkInProgressPage],
    ['acceptance', WorkAcceptancePage],
    ['archive', WorkArchivePage],
    ['orphaned', WorkOrphanedPage],
    ['workers', WorkWorkersPage],
  ])('opens work/%s in the work layout', async (tab, page) => {
    expect(await opened(`/projects/qits/work/${tab}`)).toEqual([WorkLayout, page]);
  });

  // Campaigns and milestones are retired (epic qits-1899): their old tabs are no route of the work
  // section, so they fall through to the catch-all, which is what any unknown address renders.
  it.each(['campaigns', 'milestones', 'milestones/00000000-0000-4000-8000-000000000002'])(
    'falls work/%s through to the catch-all',
    async (tab) => {
      expect(await opened(`/projects/qits/work/${tab}`)).toEqual([ProjectPickerPage]);
    },
  );

  it('opens an item’s page at work/detail/<qualified id>, without the tabs', async () => {
    expect(await opened('/projects/qits/work/detail/qits-112')).toEqual([WorkItemPage]);
  });

  it('opens the create form at work/create, without the tabs', async () => {
    expect(await opened('/projects/qits/work/create?archetype=EPIC')).toEqual([WorkCreatePage]);
  });

  it('has no archive at work-archive any more: the catch-all answers it', async () => {
    expect(await opened('/projects/qits/work-archive')).toEqual([ProjectPickerPage]);
  });
});

describe('agents and workspaces routes', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter(work),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The Agents page's resources follow the app's one stream, as `app.config.ts` provides it.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    }),
  );

  it.each([
    // qits-5418: the agents and their workspaces are no project's.
    ['/projects/qits/releases/agents?y=1#c', '/agents?y=1#c'],
    ['/projects/qits/releases/agents/a-1?y=1#c', '/agents/a-1?y=1#c'],
    ['/projects/qits/releases/agents/a-1/files?path=a%2Fb#c', '/agents/a-1/files?path=a%2Fb#c'],
    ['/projects/qits/agents?y=1#c', '/agents?y=1#c'],
    ['/projects/qits/agents/a-1?y=1#c', '/agents/a-1?y=1#c'],
    ['/projects/qits/agents/a-1/chat?y=1#c', '/agents/a-1/chat?y=1#c'],
    ['/projects/qits/workspaces/7?y=1#c', '/workspaces/7?y=1#c'],
    ['/projects/qits/release-requests', '/projects/qits/releases/requests'],
    ['/projects/qits/release-requests/qits-rr-1#c', '/projects/qits/releases/requests/qits-rr-1#c'],
    ['/projects/qits/releases', '/projects/qits/releases/requests'],
    ['/projects/qits/workspaces?y=1#c', '/agents?y=1#c'],
    ['/projects/qits/docs', '/projects/qits/components'],
    ['/projects/qits/docs/repositories/r#a', '/projects/qits/components/r/docs#a'],
    // qits-2491: Repositories became Components.
    ['/projects/qits/repositories', '/projects/qits/components'],
    [
      '/projects/qits/repositories/qits-ci-service?y=1',
      '/projects/qits/components/qits-ci-service?y=1',
    ],
    [
      '/projects/qits/repositories/qits-ci-service/contracts/a',
      '/projects/qits/components/qits-ci-service/contracts/a',
    ],
    [
      '/projects/qits/repositories/qits-ci-service/ui-builder',
      '/projects/qits/components/qits-ci-service/ui-builder',
    ],
    // qits-2489: the Maintenance section folded into the repository.
    [
      '/projects/qits/maintenance/repositories/qits-ci-service?y=1',
      '/projects/qits/components/qits-ci-service/depends-on?y=1',
    ],
    [
      '/projects/qits/maintenance/adoption/qits-ci-service/2026.1.1',
      '/projects/qits/components/qits-ci-service/adoption/2026.1.1',
    ],
  ])(
    'redirects %s to %s (qits-2482, qits-2491, qits-2567), keeping the query',
    async (from, to) => {
      await opened(from);
      expect(TestBed.inject(Router).url).toBe(to);
    },
  );

  it.each([
    ['', '?threshold=500&sort=duration'],
    [
      '?source=_service%2Fqits-ci&since=60&service=qits-ci&threshold=10',
      '?threshold=500&sort=duration&source=_service%2Fqits-ci&service=qits-ci&since=60',
    ],
  ])('redirects the old Slow spans page%s to Traces with its floor (qits-2536)', async (q, to) => {
    await opened(`/projects/x/observability/slow-spans${q}`);
    expect(TestBed.inject(Router).url).toBe(`/projects/x/observability/traces${to}`);
  });

  it.each([
    ['', '/projects/x/observability/rules'],
    ['?y=1', '/projects/x/observability/rules?y=1'],
    ['?source=_service%2Fqits-ci', '/projects/x/observability/logs?source=_service%2Fqits-ci'],
    ['?level=ERROR&fingerprint=f', '/projects/x/observability/logs?level=ERROR&fingerprint=f'],
  ])(
    'opens the Observability section%s at %s: Rules, or Logs for a link narrowing the logs (qits-3215)',
    async (q, to) => {
      await opened(`/projects/x/observability${q}`);
      expect(TestBed.inject(Router).url).toBe(to);
    },
  );

  it.each([
    '/projects/x/maintenance',
    '/projects/x/maintenance?behind=true',
    '/projects/x/maintenance/dependencies?behind=true&name=a*',
    '/projects/x/maintenance/artifacts?ecosystem=maven&name=a',
  ])(
    'redirects the old Maintenance listing %s to the Components, the query dropped (qits-2489)',
    async (from) => {
      await opened(from);
      expect(TestBed.inject(Router).url).toBe('/projects/x/components');
    },
  );

  it('leads the old Onboarding page to Network access, the query dropped (qits-5483)', async () => {
    expect(await opened('/onboarding?state=ACTIVE')).toEqual([NetworkAccessPage]);
    expect(TestBed.inject(Router).url).toBe('/network-access');
  });

  it.each([
    ['depends-on', RepositoryDependsOnPage],
    ['dependents', RepositoryDependentsPage],
    ['adoption/2026.1.1', RepositoryAdoptionPage],
  ])('opens a repository’s %s (qits-2489)', async (rest, page) => {
    expect(await opened(`/projects/x/components/r/${rest}`)).toEqual([page]);
  });

  it('opens a repository’s feature parity (qits-3721)', async () => {
    expect(await opened('/projects/x/components/r/parity')).toEqual([RepositoryParityPage]);
  });

  it('opens a repository’s userflow traces, ?interaction= kept (qits-3318)', async () => {
    expect(await opened('/projects/x/components/r/userflows/traces?interaction=show-run')).toEqual([
      UserflowTracesPage,
    ]);
    expect(TestBed.inject(Router).url).toBe(
      '/projects/x/components/r/userflows/traces?interaction=show-run',
    );
  });

  it('opens the project’s builds (qits-3953)', async () => {
    expect(await opened('/projects/x/releases/builds?state=NEXT')).toEqual([ProjectBuildsPage]);
  });

  it('opens the project’s flaky tests (qits-4741)', async () => {
    expect(await opened('/projects/x/releases/flaky-tests')).toEqual([FlakyTestsPage]);
  });

  it('opens one build step (qits-3953)', async () => {
    expect(await opened('/projects/x/releases/builds/322')).toEqual([BuildStepPage]);
  });

  it('opens the agents at agents', async () => {
    expect(await opened('/agents')).toEqual([AgentsPage]);
  });

  it('redirects the project’s old Docs page to its Components (qits-2486, qits-2491)', async () => {
    await opened('/projects/x/docs');
    expect(TestBed.inject(Router).url).toBe('/projects/x/components');
  });

  it('redirects a repository’s old Docs page under the repository, keeping the query (qits-2486)', async () => {
    expect(await opened('/projects/x/docs/repositories/r?section=apidocs')).toEqual([
      RepositoryDocsPage,
    ]);
    expect(TestBed.inject(Router).url).toBe('/projects/x/components/r/docs?section=apidocs');
  });

  it.each(['/@apidocs%2Fx', '/@apidocs%2Fx/-/1', '/@apidocs/x/-/1'])(
    'opens the reader’s old address read%s on the page that moves it (qits-2486)',
    async (rest) => {
      expect(await opened(`/projects/x/docs/read${rest}`)).toEqual([DocsReadRedirectPage]);
    },
  );

  it.each(['/@apidocs%2Fx', '/@apidocs%2Fx/-/1', '/@apidocs/x/-/1'])(
    'opens the reader under its repository at docs%s (qits-2486)',
    async (rest) => {
      expect(await opened(`/projects/x/components/r/docs${rest}`)).toEqual([DocsReaderPage]);
    },
  );

  it('opens an agent at agents/<agent id>', async () => {
    expect((await opened('/agents/a-1'))[0]).toBe(AgentLayout);
  });

  it.each([
    ['chat', AgentChatPage],
    ['files', AgentFilesPage],
    ['terminal', AgentTerminalPage],
  ])('opens its %s tab below it', async (tab, page) => {
    expect(await opened(`/agents/a-1/${tab}`)).toEqual([AgentLayout, page]);
  });

  it.each(['', '/chat', '/files', '/terminal'])(
    'opens the item’s old agent address work/detail/<id>/agent%s on the redirect',
    async (tab) => {
      expect((await opened(`/projects/x/work/detail/x-1/agent${tab}`))[0]).toBe(WorkAgentLayout);
    },
  );

  it('opens a slot at workspaces/<slot id>', async () => {
    expect(await opened('/workspaces/1')).toEqual([WorkspaceSlotPage]);
  });
});

describe('ideas routes', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter(work),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The ideas pages' resources follow the app's one stream (qits-2146).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    }),
  );

  it.each([
    ['ideas', ProjectIdeasPage],
    ['ideas/create', IdeaCreatePage],
    ['ideas/detail/i-1', IdeaPage],
    ['ideas/detail/i-1/edit', IdeaEditPage],
  ])('opens %s', async (path, page) => {
    expect(await opened(`/projects/x/${path}`)).toEqual([page]);
  });
});

describe('artifact routes (qits-2316, below the repository since qits-2477)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideRouter(work), provideHttpClient(), provideHttpClientTesting()],
    }),
  );

  /** The routed components below the section's parent, which has none of its own. */
  const pages = async (url: string) => (await opened(url)).filter(Boolean);

  it('opens an image at components/<repo>/artifacts/<store>/images/<image>, a slash as %2F (qits-2324)', async () => {
    expect(await pages('/projects/p/components/r/artifacts/qits/images/team%2Fapp')).toEqual([
      ArtifactsImagePage,
    ]);
    const router = TestBed.inject(Router);
    let leaf = router.routerState.snapshot.root;
    while (leaf.firstChild) leaf = leaf.firstChild;
    expect(leaf.paramMap.get('image')).toBe('team/app');
    expect(router.url).toBe('/projects/p/components/r/artifacts/qits/images/team%2Fapp');
  });

  it('opens a maven coordinate at components/<repo>/artifacts/<store>/maven-packages/<coordinate> (qits-2325)', async () => {
    expect(
      await pages(
        '/projects/p/components/r/artifacts/maven/maven-packages/eu.wohlben.qits%3Acontract-maven',
      ),
    ).toEqual([ArtifactsMavenPackagePage]);
    const router = TestBed.inject(Router);
    let leaf = router.routerState.snapshot.root;
    while (leaf.firstChild) leaf = leaf.firstChild;
    expect(leaf.paramMap.get('coordinate')).toBe('eu.wohlben.qits:contract-maven');
  });

  it('opens a daemon at components/<repo>/artifacts/<store>/daemons/<daemon> (qits-2327)', async () => {
    expect(
      await pages('/projects/p/components/r/artifacts/daemons/daemons/contract-daemon'),
    ).toEqual([ArtifactsDaemonPage]);
    const router = TestBed.inject(Router);
    let leaf = router.routerState.snapshot.root;
    while (leaf.firstChild) leaf = leaf.firstChild;
    expect(leaf.paramMap.get('store')).toBe('daemons');
    expect(leaf.paramMap.get('daemon')).toBe('contract-daemon');
  });

  it('opens a docs site at components/<repo>/artifacts/<store>/docs/<site>, the site one segment (qits-2328)', async () => {
    expect(
      await pages('/projects/p/components/r/artifacts/docs/docs/%40changelog%2Fqits-qits'),
    ).toEqual([ArtifactsDocsSitePage]);
    const router = TestBed.inject(Router);
    // The router writes `@` literal in a segment (it needs no escape there); the `/` stays `%2F`.
    expect(router.url).toBe('/projects/p/components/r/artifacts/docs/docs/@changelog%2Fqits-qits');
    let leaf = router.routerState.snapshot.root;
    while (leaf.firstChild) leaf = leaf.firstChild;
    expect(leaf.paramMap.get('store')).toBe('docs');
    expect(leaf.paramMap.get('site')).toBe('@changelog/qits-qits');
  });

  it('opens an npm package at components/<repo>/artifacts/<store>/packages/<package>, the name one segment (qits-2326)', async () => {
    expect(
      await pages('/projects/p/components/r/artifacts/npm/packages/%40contract%2Fcontract-scoped'),
    ).toEqual([ArtifactsNpmPackagePage]);
    const router = TestBed.inject(Router);
    // The router writes `@` literal in a segment (it needs no escape there); the `/` stays `%2F`.
    expect(router.url).toBe(
      '/projects/p/components/r/artifacts/npm/packages/@contract%2Fcontract-scoped',
    );
    let leaf = router.routerState.snapshot.root;
    while (leaf.firstChild) leaf = leaf.firstChild;
    expect(leaf.paramMap.get('store')).toBe('npm');
    expect(leaf.paramMap.get('package')).toBe('@contract/contract-scoped');
  });

  it.each([
    ['/artifacts/repositories/qits/images/team%2Fapp', ArtifactsImagePage],
    ['/artifacts/repositories/daemons/daemons/d', ArtifactsDaemonPage],
    ['/artifacts/repositories/maven/maven-packages/g%3Aa', ArtifactsMavenPackagePage],
    ['/artifacts/repositories/docs/docs/%40changelog%2Fx', ArtifactsDocsSitePage],
    ['/artifacts/repositories/npm/packages/%40s%2Fp', ArtifactsNpmPackagePage],
  ] as const)(
    'keeps the old address %s, which qits-artifacts-frontend hands off to',
    async (url, page) => {
      expect(await pages(url)).toEqual([page]);
    },
  );

  it.each(['/artifacts', '/artifacts/repositories/npm', '/artifacts/repositories/daemons/cleanup'])(
    'sends the retired address %s to the projects (qits-2477)',
    async (url) => {
      await opened(url);
      expect(TestBed.inject(Router).url).toBe('/projects');
    },
  );
});

describe('system routes (qits-2344)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter(work),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The page's resource follows the app's one stream (its `refreshOn`).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    }),
  );

  /** The routed components below the section's parent, which has none of its own. */
  const pages = async (url: string) => (await opened(url)).filter(Boolean);

  it('opens the swarm services at system/swarm/services', async () => {
    expect(await pages('/system/swarm/services')).toEqual([SwarmServicesPage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/services');
  });

  it.each(['/system', '/system/swarm'])('opens the swarm services at %s', async (url) => {
    expect(await pages(url)).toEqual([SwarmServicesPage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/services');
  });

  it('opens one swarm service at system/swarm/services/:id (qits-2345)', async () => {
    expect(await pages('/system/swarm/services/dev-qits-artifacts')).toEqual([SwarmServicePage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/services/dev-qits-artifacts');
  });

  it('opens the swarm nodes at system/swarm/nodes (qits-2346)', async () => {
    expect(await pages('/system/swarm/nodes')).toEqual([SwarmNodesPage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/nodes');
  });

  it('opens one swarm node at system/swarm/nodes/:id (qits-2347)', async () => {
    expect(await pages('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh')).toEqual([SwarmNodeLayout]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh');
  });

  it('opens a swarm node’s Containers tab at system/swarm/nodes/:id/containers (qits-2352)', async () => {
    expect(await pages('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/containers')).toEqual([
      SwarmNodeLayout,
      SwarmNodeContainersPage,
    ]);
    expect(TestBed.inject(Router).url).toBe(
      '/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/containers',
    );
  });

  it('opens a swarm node’s Images tab at system/swarm/nodes/:id/images (qits-2353)', async () => {
    expect(await pages('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/images')).toEqual([
      SwarmNodeLayout,
      SwarmNodeImagesPage,
    ]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/images');
  });

  it('opens a swarm node’s Volumes tab at system/swarm/nodes/:id/volumes (qits-2355)', async () => {
    expect(await pages('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/volumes')).toEqual([
      SwarmNodeLayout,
      SwarmNodeVolumesPage,
    ]);
    expect(TestBed.inject(Router).url).toBe(
      '/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/volumes',
    );
  });

  it('opens a swarm node’s Networks tab at system/swarm/nodes/:id/networks (qits-2354)', async () => {
    expect(await pages('/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/networks')).toEqual([
      SwarmNodeLayout,
      SwarmNodeNetworksPage,
    ]);
    expect(TestBed.inject(Router).url).toBe(
      '/system/swarm/nodes/iwbwrdui2z0n62kqcjfo1erwh/networks',
    );
  });

  it('opens the swarm configs at system/swarm/configs (qits-2348)', async () => {
    expect(await pages('/system/swarm/configs')).toEqual([SwarmConfigsPage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/configs');
  });

  it('opens one swarm config at system/swarm/configs/:id (qits-2349)', async () => {
    expect(await pages('/system/swarm/configs/ktnbjxoalbkvbvedmg1urrz8h')).toEqual([
      SwarmConfigPage,
    ]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/configs/ktnbjxoalbkvbvedmg1urrz8h');
  });

  it('opens the swarm secrets at system/swarm/secrets (qits-2350)', async () => {
    expect(await pages('/system/swarm/secrets')).toEqual([SwarmSecretsPage]);
    expect(TestBed.inject(Router).url).toBe('/system/swarm/secrets');
  });

  it('opens the execution targets at system/targets (qits-2351)', async () => {
    expect(await pages('/system/targets')).toEqual([SystemTargetsPage]);
    expect(TestBed.inject(Router).url).toBe('/system/targets');
  });

  it('opens the signing keys at system/signing-keys (qits-4182)', async () => {
    expect(await pages('/system/signing-keys')).toEqual([SystemSigningKeysPage]);
    expect(TestBed.inject(Router).url).toBe('/system/signing-keys');
  });

  it('opens the egress secrets at system/egress/secrets, keeping its fragment (qits-5777)', async () => {
    expect(await pages('/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP')).toEqual([
      SystemEgressSecretsPage,
    ]);
    expect(TestBed.inject(Router).url).toBe('/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP');
  });

  it('opens one terminal at system/terminals/:id, its ?node= kept (qits-2356)', async () => {
    const url =
      '/system/terminals/00000000-0000-4000-8000-000000000003?node=iwbwrdui2z0n62kqcjfo1erwh';
    expect(await pages(url)).toEqual([SystemTerminalPage]);
    expect(TestBed.inject(Router).url).toBe(url);
  });
});

describe('mirror routes (qits-2357)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideRouter(work), provideHttpClient(), provideHttpClientTesting()],
    }),
  );

  /** The routed components below the section's parent, which has none of its own. */
  const pages = async (url: string) => (await opened(url)).filter(Boolean);

  it('opens the OCI upstreams at mirror/upstreams', async () => {
    expect(await pages('/mirror/upstreams')).toEqual([MirrorUpstreamsPage]);
    expect(TestBed.inject(Router).url).toBe('/mirror/upstreams');
  });

  it('opens every cache root at mirror (qits-2479)', async () => {
    expect(await pages('/mirror')).toEqual([MirrorRepositoriesPage]);
    expect(TestBed.inject(Router).url).toBe('/mirror/repositories');
  });

  it('opens every cache root at mirror/repositories (qits-2471)', async () => {
    expect(await pages('/mirror/repositories')).toEqual([MirrorRepositoriesPage]);
    expect(TestBed.inject(Router).url).toBe('/mirror/repositories');
  });

  it('opens a cache root’s page at mirror/repositories/:repository (qits-2358)', async () => {
    expect(await pages('/mirror/repositories/hub')).toEqual([MirrorRepositoryPage]);
    expect(TestBed.inject(Router).url).toBe('/mirror/repositories/hub');
  });
});

describe('orchestrator routes (qits-2359)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter(work),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The process page's resources follow the app's one stream (qits-2472).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    }),
  );

  /** The routed components below the section's parent, which has none of its own. */
  const pages = async (url: string) => (await opened(url)).filter(Boolean);

  it('opens a process at orchestrator/processes/<kind>', async () => {
    expect(await pages('/orchestrator/processes/gc')).toEqual([OrchestratorProcessPage]);
    expect(TestBed.inject(Router).url).toBe('/orchestrator/processes/gc');
  });

  it('opens the gc process at orchestrator', async () => {
    expect(await pages('/orchestrator')).toEqual([OrchestratorProcessPage]);
    expect(TestBed.inject(Router).url).toBe('/orchestrator/processes/gc');
  });

  it('opens the gc process at orchestrator/processes', async () => {
    expect(await pages('/orchestrator/processes')).toEqual([OrchestratorProcessPage]);
    expect(TestBed.inject(Router).url).toBe('/orchestrator/processes/gc');
  });
});

describe('idp routes (qits-2481)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideRouter(work), provideHttpClient(), provideHttpClientTesting()],
    }),
  );

  /** The routed components below the section's parent, which has none of its own. */
  const pages = async (url: string) => (await opened(url)).filter(Boolean);

  it('opens the clients at idp/clients', async () => {
    expect(await pages('/idp/clients')).toEqual([IdpClientsPage]);
  });

  it('opens the users at idp/users', async () => {
    expect(await pages('/idp/users')).toEqual([IdpUsersPage]);
  });

  it('opens the signed-in devices at idp/devices', async () => {
    expect(await pages('/idp/devices')).toEqual([IdpDevicesPage]);
  });

  it('opens the clients at idp', async () => {
    expect(await pages('/idp')).toEqual([IdpClientsPage]);
    expect(TestBed.inject(Router).url).toBe('/idp/clients');
  });
});

describe('entry points (qits-2049)', () => {
  /** The full paths of the routes whose data marks them an entry, as `describeRoutes` reads it. */
  function entries(list: typeof routes, parent = ''): string[] {
    return list.flatMap((route) => {
      const own = [parent, route.path ?? ''].filter(Boolean).join('/');
      return [
        ...(route.data?.['qitsEntry'] === true ? [own] : []),
        ...entries(route.children ?? [], own),
      ];
    });
  }

  it('marks the front door, the old agent address, the old section addresses, the docs reader’s split forms, the old Maintenance addresses, the System pages, the OCI upstreams, the cache roots, a cache root’s page and the orchestrator’s process, beside the library’s own', () => {
    // `qitsAuthCallbackRoute` is the library's to mark (its `auth/callback`), not this app's. The
    // old addresses of moved sections (Releases, the Desk (qits-5417), Components, the Docs reader, Observability's slow
    // spans) are reached only from bookmarks and outside links.
    // reader's `read/**` is where the docs app's redirect lands (qits-2337); the old Maintenance
    // addresses where qits-maintenance-frontend's `DependenciesRedirect` does (qits-2489); the swarm services,
    // nodes, configs and secrets, one service's page, one node's page, its Containers, Images,
    // Volumes and Networks tabs, one config's page, the targets and a terminal where
    // qits-system-frontend's old pages hand off (qits-2344, qits-2345, qits-2346, qits-2347,
    // qits-2348, qits-2349, qits-2350, qits-2351, qits-2352, qits-2353, qits-2354, qits-2355,
    // qits-2356), the OCI upstreams, the cache roots and a
    // cache root's page where
    // qits-mirror-frontend's do (qits-2357, qits-2471, qits-2358), a process where qits-orchestrator-frontend's
    // `''` and `processes/:kind` do (qits-2359), and the old Onboarding page (qits-5483).
    expect(entries(routes).filter((path) => path !== qitsAuthCallbackRoute.path)).toEqual([
      '',
      'projects/:slug/work/detail/:id/agent/:tab',
      'projects/:slug/release-requests',
      'projects/:slug/release-requests/:requestId',
      'projects/:slug/releases/agents',
      'projects/:slug/releases/agents/:agentId',
      'projects/:slug/releases/agents/:agentId/:tab',
      'projects/:slug/agents',
      'projects/:slug/agents/:agentId',
      'projects/:slug/agents/:agentId/:tab',
      'projects/:slug/workspaces',
      'projects/:slug/workspaces/:slotId',
      'projects/:slug/desk',
      'projects/:slug/components/:repo/docs/**',
      'projects/:slug/repositories',
      'projects/:slug/repositories/:repo',
      'projects/:slug/repositories/:repo/artifacts',
      'projects/:slug/repositories/:repo/docs',
      'projects/:slug/repositories/:repo/docs/:site',
      'projects/:slug/repositories/:repo/docs/:site/-/:version',
      'projects/:slug/repositories/:repo/release-requests',
      'projects/:slug/repositories/:repo/release-requests/:requestId',
      'projects/:slug/repositories/:repo/ui-builder',
      'projects/:slug/repositories/:repo/contracts',
      'projects/:slug/repositories/:repo/contracts/:state',
      'projects/:slug/repositories/:repo/entities',
      'projects/:slug/repositories/:repo/entities/:entity',
      'projects/:slug/observability/slow-spans',
      'projects/:slug/docs',
      'projects/:slug/docs/repositories/:repo',
      'projects/:slug/docs/read/:site',
      'projects/:slug/docs/read/:site/-/:version',
      'projects/:slug/docs/read/**',
      'projects/:slug/maintenance',
      'projects/:slug/maintenance/dependencies',
      'projects/:slug/maintenance/artifacts',
      'projects/:slug/maintenance/repositories/:name',
      'projects/:slug/maintenance/adoption/:repository/:version',
      'artifacts/repositories/:store/images/:image',
      'artifacts/repositories/:store/daemons/:daemon',
      'artifacts/repositories/:store/maven-packages/:coordinate',
      'artifacts/repositories/:store/docs/:site',
      'artifacts/repositories/:store/packages/:package',
      'system/swarm/services/:id',
      'system/swarm/services',
      'system/swarm/nodes',
      'system/swarm/nodes/:id',
      'system/swarm/nodes/:id/containers',
      'system/swarm/nodes/:id/images',
      'system/swarm/nodes/:id/volumes',
      'system/swarm/nodes/:id/networks',
      'system/swarm/configs',
      'system/swarm/configs/:id',
      'system/swarm/secrets',
      'system/targets',
      'system/egress/secrets',
      'system/terminals/:id',
      'mirror/upstreams',
      'mirror/repositories',
      'mirror/repositories/:repository',
      'orchestrator/processes/:kind',
      'onboarding',
    ]);
  });
});

describe('string redirects (qits-2567)', () => {
  /** Every route with a relative string `redirectTo`, as `<parent path> | <own path>`. */
  function stringRedirects(config: Routes, parent = ''): string[] {
    return config.flatMap((route) => [
      ...(typeof route.redirectTo === 'string' && !route.redirectTo.startsWith('/')
        ? [`${parent} | ${route.path ?? ''}`]
        : []),
      ...stringRedirects(route.children ?? [], [parent, route.path].filter(Boolean).join('/')),
    ]);
  }

  it('are relative only on a route of one segment with no parameter, the shape the server renderer resolves right', () => {
    // The server renderer joins a relative target to the route's parent and leaves `:param`s
    // unfilled; a longer path takes `movedTo`, or an absolute target with no parameter.
    const wrong = stringRedirects(routes).filter((entry) => {
      const own = entry.split(' | ')[1] ?? '';
      return own.includes('/') || own.includes(':');
    });
    expect(wrong).toEqual([]);
  });
});
