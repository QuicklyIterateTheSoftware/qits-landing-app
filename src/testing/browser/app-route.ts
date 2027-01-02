/**
 * Opens a page of the app the way a person sees it, for the page and layout screenshot specs
 * (ticket qits-1997): through the app's own route tree (`app.routes.ts`), at the page's URL, so the
 * shell (`ShellLayout`: top bar, sidebar, breadcrumb, menus) and every layout above the page render
 * around it, and each freeze names the real route.
 *
 * `provideAppRoute()` gives what the frame needs: the real routes, `HttpTestingController`, every
 * generated client the shell and the pages call, fixed platform origins, an event stream that never
 * connects, and a signed-in session, so `qitsSignedInGuard` lets the navigation through. A spec adds
 * its own providers after it (a later provider wins).
 *
 * `openRoute(url, reads)` navigates there and answers the frame's own reads from golden masters
 * (`FrameReads`), and nothing else: a page spec answers only its page's reads. Where a page reads
 * the same thing as the frame (the project list, the project's release requests, its ACTIVE agents,
 * its work, the open issues, the open workspaces), the helper answers every request for that URL (the page's and the frame's
 * may be two) in the state the spec names, or leaves them all to the spec (`'unanswered'`, which
 * then answers each, `http.match`). The shell is shown in one settled state: the
 * viewport the spec sets, its menus closed. Its own states are `shell.layout.browser.spec.ts`'s.
 */
import {
  EnvironmentProviders,
  inject,
  Injectable,
  Provider,
  reflectComponentType,
  Type,
} from '@angular/core';
import { provideHttpClient, withInterceptors, type HttpInterceptorFn } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, QitsSession } from '@qits/angular';
import { routes } from '../../app/app.routes';
import { client as artifactsClient } from '../../app/api/artifacts/client.gen';
import { client as deploymentsClient } from '../../app/api/deployments/client.gen';
import { client as egressClient } from '../../app/api/egress/client.gen';
import { client as eventsClient } from '../../app/api/events/client.gen';
import { client as githostClient } from '../../app/api/githost/client.gen';
import { client as idpClient } from '../../app/api/idp/client.gen';
import { client as maintenanceClient } from '../../app/api/maintenance/client.gen';
import { client as nodesClient } from '../../app/api/nodes/client.gen';
import { client as observabilityClient } from '../../app/api/observability/client.gen';
import { client as orchestratorClient } from '../../app/api/orchestrator/client.gen';
import { client as projectsClient } from '../../app/api/projects/client.gen';
import { client as releaseClient } from '../../app/api/release/client.gen';
import { client as searchClient } from '../../app/api/search/client.gen';
import { client as togglesClient } from '../../app/api/toggles/client.gen';
import { provideHeyApiClient } from '../../app/api/projects/client/client.gen';
import { client as workspaceDaemonClient } from '../../app/api/workspace-daemon/client.gen';
import { client as workspacesClient } from '../../app/api/workspaces/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { provideTestPlatformOrigins } from '../platform-origins';
import { testWorkLink } from '../work-link';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { finalize } from 'rxjs';
import { beforeAll } from 'vitest';
import { goldenMaster } from './golden-master';
import {
  isReleaseRequestList,
  projectReleaseRequests,
  type ReleaseRequestList,
} from './release-requests';
import { isWorkListUrl, workGoldenMaster } from './work-reads';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Loads the code of every route, once in each browser page and before its first test (the modules
 * stay for the files after it). Else the first test of a spec loads its page's code itself: up to
 * 70 files, one import waiting for another, which took 0.2 s on a quiet machine and most of a
 * second on a busy one (qits-5204).
 */
beforeAll(() => loadCode(routes));

async function loadCode(of: Routes): Promise<void> {
  await Promise.all(
    of.map(async (route) => {
      const [children] = await Promise.all([route.loadChildren?.(), route.loadComponent?.()]);
      const loaded =
        children && 'default' in (children as object)
          ? (children as { default: unknown }).default
          : children;
      await loadCode([
        ...(route.children ?? []),
        ...(Array.isArray(loaded) ? (loaded as Routes) : []),
      ]);
    }),
  );
}

/** How many requests are sent and not answered yet: the frame's, the page's, any. */
@Injectable()
class OpenRequests {
  count = 0;
}

/** Counts each request as open from its sending until its answer (or its cancelling). */
const countOpenRequests: HttpInterceptorFn = (request, next) => {
  const open = inject(OpenRequests);
  open.count++;
  return next(request).pipe(finalize(() => open.count--));
};

/**
 * The providers a spec opening the app's routes needs, before its own. Configuration only: every
 * backend answer still comes from a golden master.
 */
export function provideAppRoute(): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter(routes),
    OpenRequests,
    provideHttpClient(withInterceptors([countOpenRequests])),
    provideHttpClientTesting(),
    provideHeyApiClient(projectsClient),
    provideHeyApiClient(githostClient),
    provideHeyApiClient(eventsClient),
    provideHeyApiClient(maintenanceClient),
    provideHeyApiClient(workspacesClient),
    provideHeyApiClient(workspaceDaemonClient),
    provideHeyApiClient(artifactsClient),
    provideHeyApiClient(observabilityClient),
    provideHeyApiClient(deploymentsClient),
    provideHeyApiClient(egressClient),
    provideHeyApiClient(orchestratorClient),
    provideHeyApiClient(releaseClient),
    provideHeyApiClient(searchClient),
    provideHeyApiClient(togglesClient),
    provideHeyApiClient(idpClient),
    provideHeyApiClient(nodesClient),
    // The idp's page origin, so the IdP admin section's frames (qits-2481) have an address, as
    // they do deployed; the old artifacts explorer's, so the store
    // repository page's rows link their detail pages there (qits-2316).
    provideTestPlatformOrigins(
      {},
      {
        idp: 'https://idp.qits.example.test',
        artifacts: 'https://registry.qits.example.test',
      },
    ),
    // Work references: no briefs, links to the bare path. The library's defaults need platform
    // origins, which this app does not provide (`app.config.ts` replaces them as well).
    testWorkLink,
    provideQitsWorkBriefs(async () => []),
    // The live stream never connects: no event reaches a screenshot.
    {
      provide: EVENT_SOURCE,
      useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
    },
    // A page's `qitsResource` follows the same stream, as `app.config.ts` provides it.
    { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
    // Signed in, so `qitsSignedInGuard` passes; no sign-in ever starts.
    { provide: QitsSession, useValue: { ensure: async () => true } },
  ];
}

/**
 * The state each of the frame's reads is answered in: a recorded state of the provider, or
 * `'unanswered'`, which leaves the request to the spec (`'refused'` answers 403 where named).
 */
export interface FrameReads {
  /**
   * qits-projects' `listProjects` (`SelectedProject`, once the URL names a project; the picker
   * reads its own); default `'a project exists'`.
   */
  readonly projects?: string;
  /**
   * qits-release's `listReleaseRequests` of the page's projects, answered with a project's: the shell's one read
   * (`ProjectReleaseRequests`: the sidebar's Releases line, the agents' waits,
   * the lightning menu and the Release Requests page; qits-2146), as `release-requests.ts` names
   * the lists; default `'none'`.
   */
  readonly releaseRequests?: ReleaseRequestList | 'unanswered';
  /**
   * qits-workspaces' `listAgents` of the ACTIVE agents (`ActiveAgents`: the
   * agents menu; the agent layout reads the same), or `'refused'` (403). Default
   * `'a work item with no workspaces'`, the recorded empty list (`NO_ACTIVE_AGENTS`): the closed
   * menu shows its icon alone, the open one "No active agents" (qits-2719), never a failed read.
   */
  readonly agents?: string;
  /**
   * qits-workspaces' `listOpenWorkspaces` (`WorkLayout`'s Workspace links); default
   * `'a project with workspaces bound to work items'`.
   */
  readonly workspaces?: string;
  /**
   * qits-projects' `listWork` of the page's projects, answered with a project's, each read `isWorkListUrl` names, all
   * with this one recording: `SelectedWork`'s reads for the work pages and the agent pages' needs
   * (qits-2494). Default `'a project with no work'`. A spec that answers them itself (the work
   * section's) passes `'unanswered'` (`workListReads`).
   */
  readonly work?: string;
  /**
   * qits-projects' `listAllOrphanedWork` of the page's projects, answered with a project's: whose holder is gone, for the work
   * section's filter (`AssigneeFilter`, qits-5498). The Orphaned page's own spec passes
   * `'unanswered'`. Default `'a project with orphaned work'`: none of it is in the work above.
   */
  readonly orphans?: string;
  /**
   * qits-projects' `listWork` of the OPEN issues of all projects: the shell's desk badge on every
   * page (`AllOpenIssues`, qits-5417), and the Desk's own list. Default `'a project with no work'`:
   * no badge.
   */
  readonly openIssues?: string;
  /**
   * nodes-control's `listNodeResources` (the top bar's nodes menu, qits-3963, qits-5959: its ring
   * shows the busiest machine's CPU). Default `'the resources of nodes, asked by an agent of the
   * platform'`. The Nodes pages read the same.
   */
  readonly nodes?: string;
  /**
   * nodes-control's `listNodes` (`ActiveSwarmNodes`, qits-6098: per-node submenus below Services
   * in the Nodes sidebar, read once in the Nodes UI). Default `'nodes, asked by an admin'`, whose
   * nodes are in no swarm so existing Nodes screenshots stay unchanged.
   */
  readonly nodeList?: string;
}

/** A frame read: which request it is, and how a state answers it. */
interface FrameRead {
  readonly key: keyof FrameReads;
  readonly fallback: string;
  readonly matches: (url: string) => boolean;
  readonly answer: (state: string) => Promise<object>;
}

/**
 * The recorded empty `listAgents`: qits-workspaces records no state whose ACTIVE agents are none,
 * so the agents frame read is answered with the empty list it records for a work item with no
 * workspaces (`{ "agents": [] }`), as the work item spec did first (qits-2708). A 403 default drew
 * the open agents menu's "Failed to load" into every `shootShellMenus` shot (qits-2719).
 */
const NO_ACTIVE_AGENTS = 'a work item with no workspaces';

const FRAME_READS: readonly FrameRead[] = [
  {
    key: 'projects',
    fallback: 'a project exists',
    matches: (url) => url === '/projects/api/projects',
    answer: (state) => goldenMaster(state, 'listProjects'),
  },
  {
    key: 'releaseRequests',
    fallback: 'none',
    matches: (url) =>
      /^\/release\/api\/release-requests(\?project=[^&]+(&project=[^&]+)*)?$/.test(url),
    answer: (name) => {
      if (!isReleaseRequestList(name)) throw new Error(`openRoute: no list of requests "${name}"`);
      return projectReleaseRequests(name);
    },
  },
  {
    key: 'agents',
    fallback: NO_ACTIVE_AGENTS,
    matches: (url) => url === '/workspaces/api/agents?state=ACTIVE',
    answer: (state) => goldenMaster(state, 'listAgents', 'qits-workspaces'),
  },
  {
    key: 'workspaces',
    fallback: 'a project with workspaces bound to work items',
    matches: (url) => url === '/workspaces/api/work/workspaces',
    answer: (state) => goldenMaster(state, 'listOpenWorkspaces', 'qits-workspaces'),
  },
  {
    key: 'work',
    fallback: 'a project with no work',
    // The work pages' reads, one recording for each (qits-5108, `isWorkListUrl`).
    matches: (url) => isWorkListUrl(url),
    answer: (state) => workGoldenMaster(state),
  },
  {
    key: 'orphans',
    fallback: 'a project with orphaned work',
    matches: (url) => /^\/projects\/api\/work\/orphaned(\?|$)/.test(url),
    answer: (state) => goldenMaster(state, 'listAllOrphanedWork'),
  },
  {
    key: 'openIssues',
    fallback: 'a project with no work',
    matches: (url) => url === '/projects/api/work?archetype=ISSUE&status=OPEN',
    answer: (state) => goldenMaster(state, 'listWork'),
  },
  {
    key: 'nodes',
    fallback: 'the resources of nodes, asked by an agent of the platform',
    matches: (url) => url === '/nodes/api/resources',
    answer: (state) => goldenMaster(state, 'listNodeResources', 'nodes-control'),
  },
  {
    key: 'nodeList',
    fallback: 'nodes, asked by an admin',
    matches: (url) => url === '/nodes/api/nodes',
    answer: (state) => goldenMaster(state, 'listNodes', 'nodes-control'),
  },
];

/** A page opened through the app's routes. */
export interface OpenedRoute {
  readonly harness: RouterTestingHarness;
  readonly http: HttpTestingController;
  /** The recorded project (`listProjects`' first entry), whose slug `url` may use. */
  readonly project: RecordedProject;
  /** The shell's host element: what a screenshot of the page shows. */
  readonly frame: HTMLElement;
  /** The routed page's element (the innermost outlet's), for assertions scoped to the page. */
  readonly page: HTMLElement;
  /**
   * Lets the app run, answers every frame read that is open (those its `reads` leave to the spec
   * excepted), and draws. Call it again after answering a read the frame waits on.
   */
  settled(): Promise<void>;
  /**
   * Lets the app run and draws, exactly as `settled()` does, but answers no frame read. For a spec
   * that has already left its page (`leftFor`): the page it left for is not this spec's, so its
   * frame reads (the destination's `WorkLayout`, say) must not be answered from a golden master and
   * noted into the route ledger under this spec's section — they get `leftFor`'s 404 like every
   * other open request (qits-2056).
   */
  idle(): Promise<void>;
}

/** The project a recording names, as far as a spec builds a URL from it. */
export type RecordedProject = {
  readonly id: string;
  readonly slug: string;
  readonly name?: string;
};

/**
 * Navigates the app's routes to `url` (or to what `url` makes of the recorded project), answers
 * the frame's reads (`reads`), and gives the page. Call `provideAppRoute()` in the spec's
 * `TestBed.configureTestingModule` first.
 */
export async function openRoute(
  url: string | ((project: RecordedProject) => string),
  reads: FrameReads = {},
): Promise<OpenedRoute> {
  const http = TestBed.inject(HttpTestingController);
  // The project the URL names: the recorded list's first, also when the spec answers the list.
  const listState =
    reads.projects === undefined || reads.projects === 'unanswered'
      ? 'a project exists'
      : reads.projects;
  const list = (await goldenMaster(listState, 'listProjects')) as {
    entries: { project: RecordedProject }[];
  };
  const project = list.entries[0].project;
  const harness = await RouterTestingHarness.create();
  const settled = () => runToStable(harness, () => answerFrameReads(http, reads));
  const idle = () => runToStable(harness, async () => false);
  await harness.navigateByUrl(typeof url === 'string' ? url : url(project));
  await settled();
  const root = harness.fixture.nativeElement as HTMLElement;
  return {
    harness,
    http,
    project,
    get frame() {
      const shell = root.querySelector<HTMLElement>('app-shell-layout');
      if (!shell) throw new Error('openRoute: the shell did not render');
      return shell;
    },
    get page() {
      return innermostRouted(root);
    },
    settled,
    idle,
  };
}

/**
 * Lets pending async work (request building, navigation) and change detection run, calling
 * `answerRound` each round so a caller can answer whatever reads it opens. A read may follow
 * another's answer (the open project's reads follow the list), so this answers in rounds until a
 * round answers nothing.
 */
async function runToStable(
  harness: RouterTestingHarness,
  answerRound: () => Promise<boolean>,
): Promise<void> {
  for (let round = 0; round < 20; round++) {
    await settle();
    TestBed.tick();
    await settle();
    if (!(await answerRound()) && round >= 2) break;
  }
  await stableOrAwaitingAnswers(harness);
  harness.fixture.detectChanges();
}

/**
 * Waits until the app is stable, or as stable as it gets while a request waits for the spec's
 * answer: a `qitsResource` that is loading is a pending task (Angular's `resource()`), so while its
 * request is open, stability never comes (qits-2143, the Agents page). With a request open, a few
 * turns of the event loop end the wait instead; the spec answers it and calls `settled()` again.
 * With none open, it waits for stability, as before (a lazy page's chunk, a navigation).
 */
async function stableOrAwaitingAnswers(harness: RouterTestingHarness): Promise<void> {
  const open = TestBed.inject(OpenRequests);
  let stable = false;
  const awaitingAnswers = async () => {
    for (let turn = 0; !stable; turn++) {
      await settle();
      if (turn >= 5 && open.count > 0) return;
    }
  };
  await Promise.race([harness.fixture.whenStable().then(() => (stable = true)), awaitingAnswers()]);
  stable = true;
}

/**
 * The element of the innermost routed component below `root`: the deepest activated route that
 * renders a component (a componentless child, `{ path: '', children: [] }`, renders none), found by
 * its selector.
 */
function innermostRouted(root: HTMLElement): HTMLElement {
  let route: ActivatedRoute | null = TestBed.inject(Router).routerState.root;
  let component: Type<unknown> | null = null;
  while (route) {
    if (route.component) component = route.component;
    route = route.firstChild;
  }
  const selector = component && reflectComponentType(component)?.selector;
  const routed = selector ? root.querySelector<HTMLElement>(selector) : null;
  if (!routed) throw new Error('openRoute: no routed component rendered');
  return routed;
}

/** The states of qits-observability that `app-container-use` is shown in. */
const WORKSPACE_USE = 'containers of a deployment, a workspace and nobody, one of them';
const DEPLOYMENT_USE = 'containers of a deployment in two versions, one of them not heard of';

/** Answers every open frame read its `reads` do not leave to the spec; true if it answered one. */
async function answerFrameReads(http: HttpTestingController, reads: FrameReads): Promise<boolean> {
  let answered = false;
  // What a page's containers use (`app-container-use`, nodes-146), in every page that has it: the
  // recorded workspace, or the recorded deployment.
  for (const request of http.match(
    (req) => req.urlWithParams.split('?')[0] === '/observability/api/memory/containers',
  )) {
    if (request.cancelled) continue;
    const state = request.request.urlWithParams.includes('kind=workspace')
      ? WORKSPACE_USE
      : DEPLOYMENT_USE;
    request.flush(await goldenMaster(state, 'getContainerUsage', 'qits-observability'));
    answered = true;
  }
  for (const read of FRAME_READS) {
    const state = reads[read.key] ?? read.fallback;
    if (state === 'unanswered') continue;
    const open: TestRequest[] = http.match(
      (req) => req.method === 'GET' && read.matches(req.urlWithParams),
    );
    for (const request of open) {
      if (request.cancelled) continue;
      if (state === 'refused') {
        request.flush(null, { status: 403, statusText: 'Forbidden' });
      } else {
        request.flush(await read.answer(state));
      }
      answered = true;
    }
  }
  return answered;
}
