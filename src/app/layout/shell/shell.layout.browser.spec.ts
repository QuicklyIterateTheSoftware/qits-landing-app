import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  afterNextRender,
  Component,
  DestroyRef,
  inject,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS, QITS_LEAVE_APP } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { client as githostClient } from '../../api/githost/client.gen';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { client as releaseClient } from '../../api/release/client.gen';
import { client as searchClient } from '../../api/search/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { client as maintenanceClient } from '../../api/maintenance/client.gen';
import { client as eventsClient } from '../../api/events/client.gen';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { hostOrigin } from '$core/platform/platform-origins';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ENTITY_SEARCH_DEBOUNCE_MS } from '$patterns/shell/entity-search/entity-search';
import { Board } from '$ui/components/board/board';
import { BoardCard } from '$ui/components/board/board-card';
import { uiAt } from './platform-uis';
import { ShellLayout } from './shell.layout';
import { SidebarOutlet } from './sidebar-outlet';
import { movableClock } from '../../../testing/browser/clock';
import { goldenMaster } from '../../../testing/browser/golden-master';
import {
  projectReleaseRequests,
  type ReleaseRequestList,
} from '../../../testing/browser/release-requests';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { readsWorkList } from '../../../testing/browser/work-reads';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** An event stream as the app opens it (`EVENT_SOURCE`): a case sends a frame through `onmessage`. */
interface Stream {
  onmessage: ((message: { data: string }) => void) | null;
  onerror: null;
  readyState: number;
  close: () => void;
}

/** A page with fixed text, so the screenshots show the layout and nothing that loads. */
@Component({ selector: 'app-test-page', template: `<p>Page content</p>` })
class TestPage {}

/**
 * A page with navigation of its own (qits-2493), as the UI builder's: once rendered it holds a
 * template in `SidebarOutlet`, one choice that asks the shell to close the burger's navigation, and
 * lets go of it on destroy. Fixed text, as `TestPage`.
 */
@Component({
  selector: 'app-nav-holding-page',
  template: `
    <p>Page content</p>
    <ng-template #nav>
      <ul class="m-0 list-none p-0" aria-label="Page navigation">
        <li><button type="button" (click)="outlet.close()">A choice</button></li>
      </ul>
    </ng-template>
  `,
})
class NavHoldingPage {
  protected readonly outlet = inject(SidebarOutlet);
  private readonly nav = viewChild.required<TemplateRef<unknown>>('nav');

  constructor() {
    let held: TemplateRef<unknown> | null = null;
    afterNextRender(() => {
      held = this.nav();
      this.outlet.show(held);
    });
    inject(DestroyRef).onDestroy(() => {
      if (held) this.outlet.clear(held);
    });
  }
}

/** A long page: actions, then a tall board, then more content; inline UI data. */
@Component({
  selector: 'app-tall-page',
  imports: [PageLayoutComponent, Board, BoardCard],
  template: `
    <app-page-layout title="Tall page" [actions]="actions">
      <ui-board [columns]="columns" gutter>
        @for (card of cards; track card) {
          <ui-board-card [column]="card % 2" [code]="'qits-' + card" title="A card" kind="task" />
        }
      </ui-board>
      <div class="h-[60rem]"></div>
    </app-page-layout>
  `,
})
class TallPage {
  readonly actions = [{ label: 'Act', variant: 'muted' as const, callback: () => undefined }];
  readonly columns = [
    { label: 'Left', body: 'bg-accent-soft', header: 'bg-accent-line text-fg' },
    { label: 'Right', body: 'bg-success-soft', header: 'bg-success-line text-fg' },
  ];
  readonly cards = Array.from({ length: 12 }, (_, i) => i + 1);
}

/**
 * A page with raised content, as the work section's is (qits-2224): a bar pinned below the shell's
 * top bar at the work tabs' `z-45`, then a raised link (`z-10`) and a raised button (`z-20`), as a
 * list row's drag handle and tags are. Fixed text, as `TestPage`.
 */
@Component({
  selector: 'app-pinned-page',
  template: `
    <div class="sticky top-[var(--app-pin-top,0px)] z-45 h-12 bg-surface">Pinned</div>
    <div class="relative">
      <a class="relative z-10 block h-64 bg-accent-soft" href="#">Raised link</a>
      <button class="absolute inset-x-0 top-64 z-20 h-64 bg-success-soft" type="button">
        Raised button
      </button>
    </div>
  `,
})
class PinnedPage {}

/**
 * Screenshots of the layout in a real browser: the wide sidebar, and the narrow burger closed and
 * open, with no project open; and the sidebar of an open project. The open project is qits-projects'
 * recorded one ("a project exists"), named by the URL; its release requests (the lightning menu and
 * the sidebar's Releases entry) are none, or one in each state where a case says so
 * (`release-requests.ts`). The event stream never connects.
 * Each top-bar menu, and the sidebar's agents menu (qits-2792), is also opened on a phone and on a
 * wide screen, its reads answered with the golden masters its own browser spec uses, to show where
 * its panel lies. The top bar holds the same five menus at every width (the nodes, bumps,
 * notifications, release requests, the desk icon); the agents menu (on every page, qits-5418) and Settings sit at the sidebar's foot; the
 * theme radios are the root sidebar's, below Network access (with a project open, the Setup
 * page's).
 *
 * The shell's navigation is declared in the layout (epic qits-2000), and each exit is followed once
 * to a stand-in route: the sidebar's sections (`open-sidebar-section`), Work and Releases of all
 * projects (`open-sidebar-all-projects`, qits-5892) and their pages (`open-sidebar-work-page`,
 * `open-sidebar-releases-page`), the sidebar's Settings (`open-project-settings`), the desk icon
 * (`open-project-desk`), and the trail's brand and crumbs
 * (`follow-breadcrumb`: home, the project, the repository). The trail names the sidebar's layers
 * (qits-2570): one table per layer holds what it reads on each page of it, and which entry the
 * sidebar highlights there instead. The agents and release menus' own exits are followed in their own specs.
 * The global sections shown with no project open open a section of this app (Agents,
 * `open-sidebar-agents`, qits-5418, System,
 * `open-sidebar-system`, qits-2344, Mirror,
 * `open-sidebar-mirror`, qits-2357, and Orchestrator, `open-sidebar-orchestrator`, qits-2359, each
 * to a stand-in route, with System's own pages below it
 * while it is open, `open-sidebar-system-page`, qits-2346, Mirror's, `open-sidebar-mirror-page`,
 * qits-2479, and IdP admin, `open-sidebar-idp`, qits-2481, with its pages,
 * `open-sidebar-idp-page`), and Network access, `open-sidebar-network-access`, qits-2262, shown with
 * no project open only (qits-2485), to a stand-in route for this app's page (qits-3060), and Agent
 * configuration below it, `open-sidebar-agent-configuration`, qits-3054. A page's own navigation (qits-2493) is a
 * stand-in page holding a template (`NavHoldingPage`), shown in the repository sidebar's place and
 * followed back once (`leave-sidebar-ui-builder`). The
 * page origins are under `PLATFORM_DOMAIN`, and `QITS_LEAVE_APP` is a spy, so the tab stays.
 */
/** The desk badge's read (`AllOpenIssues`, qits-5417), and the states it is answered from. */
const OPEN_ISSUES_READ = '/projects/api/work?archetype=ISSUE&status=OPEN';
const NO_OPEN_ISSUE = 'a project with no work';
const TWO_OPEN_ISSUES = 'two projects with open issues';
const CUT_OPEN_ISSUES = 'more open issues than the limit of a list';

describe('ShellLayout (screenshots)', () => {
  const PLATFORM_DOMAIN = 'qits.example.test';
  let http: HttpTestingController;
  let leave: ReturnType<typeof vi.fn>;
  /** The event streams the app opened (`EVENT_SOURCE`), newest last; none ever connects. */
  let streams: Stream[];

  beforeEach(() => {
    leave = vi.fn();
    streams = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: TestPage },
          { path: 'system', component: TestPage },
          { path: 'system/signing-keys', component: TestPage },
          { path: 'system/egress/secrets', component: TestPage },
          { path: 'system/backups', component: TestPage },
          { path: 'mirror', component: TestPage },
          { path: 'network-access', component: TestPage },
          { path: 'agent-configuration', component: TestPage },
          { path: 'nodes', component: TestPage },
          { path: 'nodes/-/add', component: TestPage },
          { path: 'nodes/-/orphans', component: TestPage },
          { path: 'nodes/-/services', component: TestPage },
          { path: 'nodes/-/services/:service', component: TestPage },
          { path: 'nodes/-/terminals/:terminal', component: TestPage },
          { path: 'nodes/:node', component: TestPage },
          { path: 'public', component: TestPage },
          { path: 'mirror/repositories', component: TestPage },
          { path: 'mirror/repositories/:repository', component: TestPage },
          { path: 'mirror/upstreams', component: TestPage },
          { path: 'orchestrator', component: TestPage },
          { path: 'idp', component: TestPage },
          { path: 'toggles', component: TestPage },
          { path: 'toggles/:slug', component: TestPage },
          { path: 'idp/clients', component: TestPage },
          { path: 'idp/users', component: TestPage },
          { path: 'idp/devices', component: TestPage },
          { path: 'orchestrator/processes/:kind', component: TestPage },
          { path: 'projects', component: TestPage },
          { path: 'events', component: TestPage },
          { path: 'projects/:slug', component: TestPage },
          { path: 'work', component: TestPage },
          { path: 'work/ideas', component: TestPage },
          { path: 'work/ideas/detail/:ideaId', component: TestPage },
          { path: 'work/ideas/detail/:ideaId/edit', component: TestPage },
          { path: 'work/refinement', component: PinnedPage },
          { path: 'work/schedule', component: TestPage },
          { path: 'work/in-progress', component: TallPage },
          { path: 'work/acceptance', component: TestPage },
          { path: 'work/archive', component: TestPage },
          { path: 'work/orphaned', component: TestPage },
          { path: 'work/detail/:item', component: TestPage },
          { path: 'releases', component: TestPage },
          { path: 'agents', component: TestPage },
          { path: 'agents/archive', component: TestPage },
          { path: 'agents/workers', component: TestPage },
          { path: 'agents/:agentId', component: TestPage },
          { path: 'releases/requests', component: TestPage },
          { path: 'releases/requests/:requestId', component: TestPage },
          { path: 'releases/builds', component: TestPage },
          { path: 'releases/builds/:stepRunId', component: TestPage },
          { path: 'releases/flaky-tests', component: TestPage },
          { path: 'desk', component: TestPage },
          { path: 'projects/:slug/components', component: TestPage },
          { path: 'projects/:slug/components/:repo', component: TestPage },
          { path: 'projects/:slug/components/:repo/contracts', component: TestPage },
          { path: 'projects/:slug/components/:repo/contracts/:state', component: TestPage },
          { path: 'projects/:slug/components/:repo/ui-builder', component: NavHoldingPage },
          { path: 'projects/:slug/deployments', component: TestPage },
          { path: 'projects/:slug/deployments/requests', component: TestPage },
          { path: 'projects/:slug/observability', component: TestPage },
          { path: 'projects/:slug/observability/logs', component: TestPage },
          { path: 'projects/:slug/observability/errors', component: TestPage },
          { path: 'projects/:slug/observability/metrics', component: TestPage },
          { path: 'projects/:slug/observability/memory', component: TestPage },
          { path: 'projects/:slug/observability/traces', component: TestPage },
          { path: 'projects/:slug/observability/rules', component: TestPage },
          { path: 'projects/:slug/docs', component: TestPage },
          { path: 'projects/:slug/events', component: TestPage },
          { path: 'projects/:slug/setup', component: TestPage },
          { path: 'workspaces/:slotId', component: TestPage },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(searchClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(workspacesClient),
        provideHeyApiClient(maintenanceClient),
        provideHeyApiClient(eventsClient),
        provideHeyApiClient(nodesClient),
        provideTestPlatformOrigins(
          {},
          {
            idp: hostOrigin('idp', PLATFORM_DOMAIN),
          },
        ),
        { provide: QITS_LEAVE_APP, useValue: leave },
        // Never connects; each stream opened is kept, so a case can send a frame on it (`emit`).
        {
          provide: EVENT_SOURCE,
          useValue: () => {
            const source: Stream = {
              onmessage: null,
              onerror: null,
              readyState: 0,
              close: () => {},
            };
            streams.push(source);
            return source;
          },
        },
        // The shell's resources follow that stream, as `app.config.ts` provides it (qits-2146).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    // The machines menu reads them again every 15 s: a slow test may leave one open.
    http.match(({ url }) => url === '/nodes/api/resources');
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * The nodes menu's read (qits-3963), from the start on every route: answered as
   * nodes-control recorded it, so the nodes icon shows its ring.
   */
  async function answerNodes() {
    const usage = await goldenMaster(
      'the resources of nodes, asked by an agent of the platform',
      'listNodeResources',
      'nodes-control',
    );
    for (const read of http.match('/nodes/api/resources')) read.flush(usage);
  }

  /** The desk badge's read, from the start on every route (qits-5417), answered as `state` records. */
  async function answerOpenIssues(state = NO_OPEN_ISSUE) {
    const issues = await goldenMaster(state, 'listWork');
    for (const read of http.match(OPEN_ISSUES_READ)) read.flush(issues);
  }

  /**
   * The agents menu's read, from the start on every route (qits-5418), refused: its own browser spec
   * draws agents; here its badge stays hidden and the row shows its name alone.
   */
  function refuseAgents() {
    http
      .expectOne('/workspaces/api/agents?state=ACTIVE')
      .flush(null, { status: 403, statusText: 'Forbidden' });
  }

  /**
   * The active-swarm nodes read (`ActiveSwarmNodes`, qits-6098), made only inside the Nodes UI.
   */
  async function answerNodeList(state = 'nodes, asked by an admin') {
    const nodes = await goldenMaster(state, 'listNodes', 'nodes-control');
    for (const read of http.match('/nodes/api/nodes')) read.flush(nodes);
  }

  /**
   * The layout at the root, with no project open: the nodes, the active agents, the open issues,
   * and the release requests of all projects (qits-6087) are read (`SelectedProject` reads the
   * project list once a URL names a project, qits-2146), the issues as `openIssues` records them
   * and the release requests as `requests` names them.
   */
  async function render(
    url = '/',
    openIssues = NO_OPEN_ISSUE,
    requests: ReleaseRequestList = 'none',
    nodeList = 'nodes, asked by an admin',
  ) {
    const answer = await projectReleaseRequests(requests);
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(ShellLayout);
    fixture.detectChanges();
    await settle();
    http.expectNone('/projects/api/projects');
    http.expectOne('/release/api/release-requests').flush(answer);
    refuseAgents();
    await answerNodes();
    if (uiAt(url) === 'nodes') {
      await answerNodeList(nodeList);
    } else {
      http.expectNone('/nodes/api/nodes');
    }
    await answerOpenIssues(openIssues);
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, layout: page.elementLocator(fixture.nativeElement) };
  }

  it('shows the sidebar beside the page on a wide screen', async () => {
    const { layout } = await render();
    await expect.element(layout).toMatchTextContent('Page content');
    // No project open: the theme's radios sit in the sidebar below Network access, at every width
    // (qits-2792); the top bar has no theme menu any more.
    await expect
      .element(page.getByRole('button', { name: 'Theme', exact: true, includeHidden: true }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('navigation', { name: 'qits' }).getByRole('group', { name: 'Theme' }))
      .toBeVisible();
    await expect.element(layout).toMatchScreenshot('wide', { kind: 'DATA' });
  });

  it('hides the sidebar behind the burger on a narrow screen', async () => {
    await page.viewport(400, 600);
    const { layout } = await render();
    await expect.element(layout).toMatchScreenshot('narrow', { kind: 'DATA' });
  });

  it('opens the sidebar from the burger on a narrow screen', async () => {
    await page.viewport(400, 800);
    const { fixture, layout } = await render();
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    await expect.element(page.getByRole('navigation', { name: 'qits' })).toBeVisible();
    // At the root the navigation holds no project's sections: Projects (qits-2532), Events (the events
    // across every project, qits-2906), the global sections (System,
    // qits-2344; Mirror, qits-2357; Orchestrator, qits-2359; IdP admin,
    // qits-2481; Toggles, qits-2704), then Network access, the phone's way there (qits-2262); the
    // "qits" brand leads home.
    const links = page.getByRole('navigation', { name: 'qits' }).getByRole('link');
    expect(links.elements().map((link) => link.textContent?.trim())).toEqual([
      'Projects',
      'Work',
      'Releases',
      'Events',
      'Agents',
      'System',
      'Mirror',
      'Orchestrator',
      'IdP admin',
      'Toggles',
      'Network access',
      'Agent configuration',
    ]);
    await expect.element(links.first()).toBeVisible();
    // The theme's radios sit below Network access, as from 768px up (qits-2792), so System, Light
    // and Dark are reachable at every width with no project open.
    await expect
      .element(page.getByRole('button', { name: 'Theme', exact: true, includeHidden: true }))
      .not.toBeInTheDocument();
    const theme = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('group', { name: 'Theme' });
    await expect.element(theme).toBeVisible();
    await expect.element(theme.getByRole('radio', { name: 'System' })).toBeChecked();
    await userEvent.click(theme.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    await userEvent.click(theme.getByRole('radio', { name: 'System' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    await expect.element(layout).toMatchScreenshot('narrow-open', { kind: 'DATA' });
  });

  /**
   * The layout at `path` below the recorded project, which is open; its menus answered, the
   * release requests the list `requests` names, the agents menu's read refused, and the
   * open issues of all projects (the desk icon's, qits-2976, qits-5417) from the recorded
   * `openIssues` state: none by default, so the desk icon shows no badge.
   */
  async function renderProject(
    path: string,
    requests: ReleaseRequestList = 'none',
    openIssues = NO_OPEN_ISSUE,
  ) {
    const list = await goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    await TestBed.inject(Router).navigateByUrl(`/projects/${project.slug}${path}`);
    const fixture = TestBed.createComponent(ShellLayout);
    fixture.detectChanges();
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await settle();
    TestBed.tick();
    await settle();
    // Read once (qits-2146), by `ProjectReleaseRequests`, for the sidebar, the trail and the
    // lightning menu; the rounds let its read start and settle.
    const answer = await projectReleaseRequests(requests);
    const workAnswer = await goldenMaster('a project with no work', 'listWork');
    for (let round = 0; round < 2; round++) {
      for (const read of http.match(`/release/api/release-requests?project=${project.slug}`)) {
        read.flush(answer);
      }
      // A page's own work reads (qits-5108).
      for (const read of http.match(readsWorkList(project.slug))) {
        read.flush(workAnswer);
      }
      await settle();
      TestBed.tick();
      await settle();
    }
    refuseAgents();
    await answerNodes();
    await answerOpenIssues(openIssues);
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, project, layout: page.elementLocator(fixture.nativeElement) };
  }

  /**
   * The layout on a page of Work or Releases (qits-5892), `path` with its query: no project is open,
   * and the release requests of the projects the query names, or of all, are read once, as
   * `requests` names them.
   */
  async function renderAll(
    path: string | ((slug: string) => string),
    requests: ReleaseRequestList = 'none',
  ) {
    const list = await goldenMaster('a project exists', 'listProjects');
    const answer = await projectReleaseRequests(requests);
    const slug = list.entries[0].project.slug as string;
    const url = typeof path === 'string' ? path : path(slug);
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(ShellLayout);
    fixture.detectChanges();
    const reads: string[] = [];
    for (let round = 0; round < 3; round++) {
      await settle();
      TestBed.tick();
      for (const read of http.match('/projects/api/projects')) read.flush(list);
      for (const read of http.match(
        ({ url }) => url.split('?')[0] === '/release/api/release-requests',
      )) {
        reads.push(read.request.urlWithParams);
        read.flush(answer);
      }
    }
    refuseAgents();
    await answerNodes();
    await answerOpenIssues();
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, reads, slug, layout: page.elementLocator(fixture.nativeElement) };
  }

  it('lists the open project’s sections and marks the current one', async () => {
    const { project, layout } = await renderProject('/events');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(navigation.getByRole('link', { name: 'Events', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    // Work, Ideas and Releases are of all projects: no section of one (qits-5892, qits-6072).
    for (const name of ['Work', 'Ideas', 'Releases']) {
      await expect
        .element(navigation.getByRole('link', { name, exact: true, includeHidden: true }))
        .not.toBeInTheDocument();
    }
    await expect.element(navigation.getByRole('link', { name: 'Components' })).toBeVisible();
    await expect
      .element(page.getByRole('navigation', { name: 'Breadcrumb' }))
      .toMatchTextContent(project.name);
    await expect.element(layout).toMatchScreenshot('project', { kind: 'DATA' });
  });

  it('lists the work section’s pages below Work and marks the current one', async () => {
    const { layout } = await renderAll('/work/acceptance');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    // Work holds the current page; the page itself is the current link.
    await expect
      .element(navigation.getByRole('link', { name: 'Work', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    for (const label of ['Refinement', 'In Progress', 'Archive']) {
      await expect.element(navigation.getByRole('link', { name: label })).toBeVisible();
    }
    await expect
      .element(navigation.getByRole('link', { name: 'Acceptance' }))
      .toHaveAttribute('aria-current', 'page');
    // The trail names the root's layer only (qits-2570): no Work, no Acceptance.
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.element(breadcrumb.getByRole('link', { name: 'Work' })).not.toBeInTheDocument();
    await expect.element(breadcrumb).not.toMatchTextContent('Acceptance');
    await expect.element(layout).toMatchScreenshot('work-tab', { kind: 'DATA' });
  });

  it('lists Ideas first of the work pages below Work, no Campaigns or Milestones, and marks it when open', async () => {
    await renderAll('/work/refinement');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(navigation.getByRole('link', { name: 'Work', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    const refinement = navigation.getByRole('link', { name: 'Refinement' });
    await expect.element(refinement).toBeVisible();
    await expect.element(refinement).toHaveAttribute('aria-current', 'page');
    // First of the work section's pages, below Work (epic qits-1899: no Campaigns;
    // qits-6072: Ideas leads Work).
    const labels = navigation
      .getByRole('link')
      .elements()
      .map((a) => a.textContent?.trim());
    expect(labels.slice(labels.indexOf('Work'), labels.indexOf('Work') + 4)).toEqual([
      'Work',
      'Ideas',
      'Refinement',
      'Schedule',
    ]);
    expect(labels).not.toContain('Campaigns');
    expect(labels).not.toContain('Milestones');
    await expect
      .element(page.getByRole('navigation', { name: 'Breadcrumb' }))
      .not.toMatchTextContent('Refinement');
  });

  it('shows the newest release request below Releases, with its pages below it', async () => {
    const { fixture, reads, layout } = await renderAll('/releases/requests', 'one in each state');
    // One read for all projects (qits-5892).
    expect(reads).toEqual(['/release/api/release-requests']);
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const entry = navigation.getByRole('link', { name: /^Releases/ });
    await expect.element(entry).toHaveAttribute('aria-current', 'true');
    await expect
      .element(navigation.getByRole('link', { name: 'Requests', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    // Every request changed at the same instant, so the first listed is the newest.
    await expect.element(entry).toMatchTextContent('contract-suite-app');
    await expect.element(entry).toMatchTextContent('pending');
    const labels = navigation
      .getByRole('link')
      .elements()
      // Each entry's own text, not its line below (Releases) or its icon (Settings).
      .map((a) =>
        [...a.childNodes]
          .find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
          ?.textContent?.trim(),
      );
    expect(labels.slice(0, 7)).toEqual([
      'Projects',
      'Work',
      'Releases',
      // Its pages, while it is open (qits-2482).
      'Requests',
      'Builds',
      'Flaky tests',
      'Events',
    ]);
    expect(trailOf(fixture)).toEqual({ labels: ['Qits'], links: [], current: 'location' });
    await expect.element(layout).toMatchScreenshot('release-requests', { kind: 'DATA' });
  });

  it('shows no line below Releases without any request', async () => {
    await renderAll('/work');
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Releases' });
    await expect.element(entry).toMatchTextContent(/^Releases$/);
  });

  it('shows a work item’s trail on a wide screen: the brand and the item', async () => {
    const { layout } = await renderAll('/work/detail/qits-112');
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.element(breadcrumb.getByRole('link', { name: 'Qits', exact: true })).toBeVisible();
    // The item is the last crumb: the page is no project's (qits-5892), and its id names it.
    const current = breadcrumb.getByText('qits-112', { exact: true }).last();
    await expect.element(current).toBeVisible();
    await expect.element(current).toHaveAttribute('aria-current', 'page');
    await expect
      .element(breadcrumb.getByRole('button', { name: /^Show the full path/, includeHidden: true }))
      .not.toBeVisible();
    await expect.element(layout).toMatchScreenshot('work-item-wide', { kind: 'DATA' });
  });

  /** True when `element`'s box lies within the window, left to right. */
  function inWindow(element: Element): boolean {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= window.innerWidth;
  }

  it('collapses the UI builder’s breadcrumbs to the …, the parent and the last crumb on a phone', async () => {
    await page.viewport(390, 844);
    const { fixture, project, layout } = await renderPageNav();
    const root = fixture.nativeElement as HTMLElement;
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    const ellipsis = breadcrumb.getByRole('button', {
      name: `Show the full path: Qits › ${project.name} › contract-service`,
    });
    await expect.element(ellipsis).toBeVisible();
    await expect.element(ellipsis).toHaveAttribute('aria-haspopup', 'true');
    await expect.element(ellipsis).toHaveAttribute('aria-expanded', 'false');
    // Only the parent and the current page show after the "…"; the panel is closed.
    const trail = root.querySelector('nav[aria-label="Breadcrumb"] > ol')!;
    // The parent a link, the current page its text.
    const visible = [...trail.querySelectorAll<HTMLElement>('a, [aria-current=page]')].filter(
      (link) => link.getBoundingClientRect().width > 0,
    );
    expect(visible.map((link) => link.textContent?.trim())).toEqual([
      'contract-service',
      'UI Builder',
    ]);
    await expect
      .element(page.getByRole('region', { name: 'Full path', includeHidden: true }))
      .not.toBeVisible();
    await expect.element(layout).toMatchScreenshot('ui-builder-narrow', { kind: 'DATA' });
  });

  it('opens the whole path from the … on a phone, and closes it', async () => {
    await page.viewport(390, 844);
    const { fixture, project, layout } = await renderPageNav();
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    const ellipsis = breadcrumb.getByRole('button', { name: /^Show the full path/ });
    const panel = page.getByRole('region', { name: 'Full path', includeHidden: true });
    const open = async () => {
      await userEvent.click(ellipsis);
      fixture.detectChanges();
      await expect.element(panel).toBeVisible();
      await expect.element(ellipsis).toHaveAttribute('aria-expanded', 'true');
    };

    await open();
    // The brand first: the project may share its name.
    for (const name of ['Qits', project.name, 'contract-service']) {
      const link = panel.getByRole('link', { name, exact: true }).first();
      await expect.element(link).toBeVisible();
      expect(inWindow(link.element())).toBe(true);
    }
    // The last crumb, the UI builder's own layer on its landing page: not a link, whole.
    const current = panel.getByText('UI Builder', { exact: true });
    await expect.element(current).toHaveAttribute('aria-current', 'page');
    expect(current.element().tagName).toBe('SPAN');
    expect(current.element().scrollWidth).toBeLessThanOrEqual(current.element().clientWidth);
    expect(inWindow(current.element())).toBe(true);
    expect(inWindow(panel.element())).toBe(true);
    await expect.element(layout).toMatchScreenshot('ui-builder-narrow-expanded', { kind: 'DATA' });

    // Escape closes it and gives the focus back to the "…".
    await userEvent.keyboard('{Escape}');
    fixture.detectChanges();
    await expect.element(panel).not.toBeVisible();
    await expect.element(ellipsis).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(ellipsis.element());

    // A click outside closes it: on the page below the sheet, which covers the page's top.
    await open();
    await userEvent.click(page.elementLocator(fixture.nativeElement.querySelector('main')!), {
      position: { x: 20, y: 600 },
    });
    fixture.detectChanges();
    await expect.element(panel).not.toBeVisible();

    // Following a link in it navigates and closes it.
    await open();
    await userEvent.click(panel.getByRole('link', { name: 'contract-service', exact: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${project.slug}/components/contract-service`,
    );
    expect(reached()).toEqual(['follow-breadcrumb:repository']);
    await expect.element(panel).not.toBeVisible();
    await expect.element(ellipsis).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps a work item’s page within a phone’s width', async () => {
    await page.viewport(390, 844);
    const { fixture } = await renderAll('/work/detail/qits-112');
    const root = fixture.nativeElement as HTMLElement;
    const main = root.querySelector('main')!;
    const menus = root.querySelector('header')!.lastElementChild!;
    // The top bar's trail and menus do not widen the page: nothing scrolls sideways.
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(main.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(menus.lastElementChild!.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth,
    );
    // The parent gives way first: the current page stays on screen and in the trail.
    const trail = root.querySelector('ui-breadcrumbs')!.getBoundingClientRect();
    const current = root
      .querySelector('nav[aria-label="Breadcrumb"] > ol > li > [aria-current]')!
      .getBoundingClientRect();
    expect(current.left).toBeGreaterThanOrEqual(0);
    expect(current.right).toBeLessThanOrEqual(window.innerWidth);
    expect(
      Math.min(current.right, trail.right) - Math.max(current.left, trail.left),
    ).toBeGreaterThan(0);
  });

  it('shows the UI Builder crumb whole beside all five menus on a phone', async () => {
    await page.viewport(390, 844);
    const { fixture } = await renderPageNav();
    const root = fixture.nativeElement as HTMLElement;
    const menus = root.querySelector('header')!.lastElementChild!;
    // All five menus show: the project is open (the nodes, qits-3963; bumps, notifications,
    // release requests, the desk; qits-2792).
    expect(
      [...menus.children].filter((menu) => menu.getBoundingClientRect().width > 0),
    ).toHaveLength(5);
    const current = root.querySelector<HTMLElement>(
      'nav[aria-label="Breadcrumb"] > ol > li > [aria-current]',
    )!;
    expect(current.textContent?.trim()).toBe('UI Builder');
    expect(current.scrollWidth).toBeLessThanOrEqual(current.clientWidth);
    // The parent shows whole on the trail's line or not at all: never a clipped sliver.
    const trail = current.closest('ol')!;
    const parent = trail.children[trail.children.length - 2] as HTMLElement;
    if (parent.getBoundingClientRect().top < trail.getBoundingClientRect().bottom) {
      expect(parent.scrollWidth).toBeLessThanOrEqual(parent.clientWidth);
    }
    expect(inWindow(current)).toBe(true);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('truncates a project’s name wider than the trail within the window on a phone', async () => {
    await page.viewport(390, 844);
    const { fixture, project } = await renderProject('/events');
    const root = fixture.nativeElement as HTMLElement;
    const current = root.querySelector<HTMLElement>(
      'nav[aria-label="Breadcrumb"] > ol > li > [aria-current]',
    )!;
    expect(current.textContent?.trim()).toBe(project.name);
    expect(getComputedStyle(current).textOverflow).toBe('ellipsis');
    expect(inWindow(current)).toBe(true);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('opens the sidebar over the page’s pinned content on a phone', async () => {
    await page.viewport(390, 1080);
    const { fixture, layout } = await renderAll('/work/refinement');
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const nav = root.querySelector<HTMLElement>('#layout-nav')!;
    await expect.element(page.getByRole('navigation', { name: 'qits' })).toBeVisible();
    /** What the browser hits at the centre of `element`. */
    const atCentre = (element: Element) => {
      const box = element.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    };
    // Work lies where the page's pinned bar (z-45) pins, Refinement, Events and Toggles over its
    // raised content: the sidebar is drawn over all of it (qits-2224).
    const links = [...nav.querySelectorAll('a')];
    for (const label of ['Work', 'Refinement', 'Events', 'Toggles']) {
      const link = links.find((a) => a.textContent?.trim() === label)!;
      expect(link, label).toBeDefined();
      expect(nav.contains(atCentre(link)), label).toBe(true);
    }
    // The top bar stays above the sidebar: the burger closes it.
    const burger = root.querySelector<HTMLElement>('button[aria-controls="layout-nav"]')!;
    expect(burger.contains(atCentre(burger))).toBe(true);
    await expect.element(layout).toMatchScreenshot('narrow-open-over-page', { kind: 'DATA' });
  });

  /** The outcomes the test reached, as `<interaction>:<outcome>`. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /**
   * The trail as it reads from 768px up: the brand and each crumb's label, the labels that are
   * links, and the last one's `aria-current` (qits-2570).
   */
  function trailOf(fixture: { nativeElement: unknown }) {
    const root = fixture.nativeElement as HTMLElement;
    // Without the menu of applications beside the brand (qits-5015).
    const items = [
      ...root.querySelectorAll<HTMLElement>('nav[aria-label="Breadcrumb"] > ol > li'),
    ].map((item) => {
      const crumb = item.cloneNode(true) as HTMLElement;
      crumb.querySelector('[data-ui-menu]')?.remove();
      return crumb;
    });
    const label = (item: HTMLElement) => item.textContent?.replaceAll('›', '').trim() ?? '';
    return {
      labels: items.map(label),
      links: items.filter((item) => item.querySelector('a')).map(label),
      current: items.at(-1)?.querySelector('[aria-current]')?.getAttribute('aria-current'),
    };
  }

  /**
   * What the sidebar and the top bar's menus mark as the current page (`aria-current="page"`): the
   * entries' labels, or their names (the desk is an icon).
   */
  function markedOf(fixture: { nativeElement: unknown }): string[] {
    const root = fixture.nativeElement as HTMLElement;
    return [
      ...root.querySelectorAll<HTMLElement>(
        '#layout-nav a[aria-current=page], header > div a[aria-current=page]',
      ),
    ].map((a) => a.getAttribute('aria-label') ?? a.textContent?.trim() ?? '');
  }

  /** Clicks `link`, lets the navigation end, and gives the router's URL. */
  async function follow(
    fixture: { detectChanges(): void; whenStable(): Promise<unknown> },
    link: ReturnType<typeof page.getByRole>,
  ) {
    await userEvent.click(link);
    await settle();
    await settle();
    // Leaving a project for a root page switches `ProjectReleaseRequests` to all projects (qits-6087).
    for (const read of http.match('/release/api/release-requests')) {
      read.flush(await projectReleaseRequests('none'));
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return TestBed.inject(Router).url;
  }

  /** The sidebar's sections, by label, with their segment below the project and their outcome. */
  const SECTIONS = [
    { label: 'Components', segment: 'components', outcome: 'components' },
    { label: 'Deployments', segment: 'deployments', outcome: 'deployments' },
    { label: 'Observability', segment: 'observability', outcome: 'observability' },
    { label: 'Events', segment: 'events', outcome: 'events' },
  ] as const;

  for (const section of SECTIONS) {
    it(`open-sidebar-section ${section.outcome}: the sidebar's ${section.segment} opens it`, async () => {
      const { fixture, project } = await renderProject('/setup');
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: section.label, exact: true });
      expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/${section.segment}`);
      expect(reached()).toEqual([`open-sidebar-section:${section.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
    });
  }

  /** Work and Releases of the root sidebar (qits-5892), and what each opens. */
  for (const section of ['work', 'releases'] as const) {
    it(`open-sidebar-all-projects ${section}: the sidebar's ${section} opens it, with the chosen projects`, async () => {
      const from = section === 'work' ? '/releases/builds' : '/work/archive';
      const { fixture, reads, slug } = await renderAll((of) => `${from}?project=${of}`);
      const link = page
        .getByRole('navigation', { name: 'qits' })
        .getByRole('link', { name: section === 'work' ? /^Work$/ : /^Releases/ });
      expect(await follow(fixture, link)).toBe(`/${section}?project=${slug}`);
      expect(reached()).toEqual([`open-sidebar-all-projects:${section}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      // The same projects: nothing is read again.
      expect(reads).toEqual([`/release/api/release-requests?project=${slug}`]);
    });
  }

  /** The work pages below Work in the sidebar, by label, with their segment and their outcome. */
  const WORK_PAGES = [
    { label: 'Ideas', segment: 'ideas', outcome: 'ideas' },
    { label: 'Refinement', segment: 'refinement', outcome: 'refinement' },
    { label: 'Schedule', segment: 'schedule', outcome: 'schedule' },
    { label: 'In Progress', segment: 'in-progress', outcome: 'inProgress' },
    { label: 'Acceptance', segment: 'acceptance', outcome: 'acceptance' },
    { label: 'Archive', segment: 'archive', outcome: 'archive' },
    { label: 'Orphaned', segment: 'orphaned', outcome: 'orphaned' },
  ] as const;

  for (const work of WORK_PAGES) {
    it(`open-sidebar-work-page ${work.outcome}: ${work.label} below Work opens it`, async () => {
      // On a work page already, so the work pages show below Work.
      const from = work.segment === 'archive' ? '/work/acceptance' : '/work/archive';
      const { fixture } = await renderAll(from);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: work.label, exact: true });
      expect(await follow(fixture, link)).toBe(`/work/${work.segment}`);
      expect(reached()).toEqual([`open-sidebar-work-page:${work.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      await expect
        .element(navigation.getByRole('link', { name: 'Work', exact: true }))
        .toHaveAttribute('aria-current', 'true');
    });
  }

  /** The Releases pages below Releases in the sidebar (qits-2482), with their segment and outcome. */
  const RELEASES_PAGES = [
    { label: 'Requests', segment: 'requests', from: '/releases/builds' },
    { label: 'Builds', segment: 'builds', from: '/releases/requests' },
    { label: 'Flaky tests', segment: 'flaky-tests', from: '/releases/requests' },
  ] as const;

  for (const releases of RELEASES_PAGES) {
    it(`open-sidebar-releases-page ${releases.segment}: ${releases.label} below Releases opens it`, async () => {
      // On a Releases page already, so its pages show below Releases.
      const { fixture } = await renderAll(releases.from);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: releases.label, exact: true });
      expect(await follow(fixture, link)).toBe(`/releases/${releases.segment}`);
      expect(reached()).toEqual([`open-sidebar-releases-page:${releases.segment}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      await expect
        .element(navigation.getByRole('link', { name: /^Releases/ }))
        .toHaveAttribute('aria-current', 'true');
    });
  }

  /** The Components section open, its search's repositories read once the field is focused. */
  async function openSearch() {
    const rendered = await renderProject('/components');
    const field = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('combobox', { name: 'Search components' });
    await userEvent.click(field);
    await settle();
    const repositories = await goldenMaster(
      'a project with a wrapper repository, asked for by its slug',
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    http
      .expectOne(`/githost/api/projects/${rendered.project.slug}/repositories`)
      .flush(repositories);
    await settle();
    rendered.fixture.detectChanges();
    const entries = (repositories as { entries?: { repository?: { name?: string } }[] }).entries;
    const names = (entries ?? []).map((entry) => entry.repository?.name ?? '');
    return { ...rendered, field, names };
  }

  it('lists Search first below Components while it is open, and reads nothing before (qits-2491)', async () => {
    await renderProject('/components');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(navigation.getByRole('combobox', { name: 'Search components' }))
      .toBeVisible();
    http.expectNone((request) => request.url.endsWith('/repositories'));
    await expect
      .element(navigation.getByRole('link', { name: 'Components', exact: true }))
      .toHaveAttribute('aria-current', 'page');
  });

  it('shows no Search while Components is closed', async () => {
    await renderProject('/events');
    await expect
      .element(page.getByRole('combobox', { name: 'Search components', includeHidden: true }))
      .not.toBeInTheDocument();
  });

  it('open-component-search opened: typing part of a name lists the matching repositories, Enter opens the highlighted one', async () => {
    const { fixture, project, field, names, layout } = await openSearch();
    const name = names[0];
    // Part of the name, in other case: the match ignores case.
    const part = name.slice(1, 5).toUpperCase();
    await userEvent.type(field, part);
    fixture.detectChanges();
    const list = page.getByRole('listbox', { name: 'Matching components' });
    await expect.element(list).toBeVisible();
    const options = list.getByRole('option').elements();
    expect(options.map((option) => option.textContent?.trim())).toEqual(
      names.filter((other: string) => other.toLowerCase().includes(part.toLowerCase())),
    );
    await expect.element(field).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    // The matches listed below the field, the first highlighted.
    await expect.element(layout).toMatchScreenshot('component-search', { kind: 'DATA' });
    await userEvent.keyboard('{Enter}');
    await settle();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${project.slug}/components/${encodeURIComponent(name)}`,
    );
    expect(reached()).toEqual(['open-component-search:opened']);
  });

  it('open-component-search opened: a click on a match opens it; Escape closes the list', async () => {
    const { fixture, project, field, names } = await openSearch();
    await userEvent.type(field, names[1]);
    fixture.detectChanges();
    const list = page.getByRole('listbox', { name: 'Matching components' });
    await expect.element(list).toBeVisible();
    await userEvent.keyboard('{Escape}');
    fixture.detectChanges();
    await expect
      .element(page.getByRole('listbox', { name: 'Matching components', includeHidden: true }))
      .not.toBeVisible();
    await expect.element(field).toHaveAttribute('aria-expanded', 'false');
    await userEvent.type(field, '{ArrowDown}');
    fixture.detectChanges();
    const option = list.getByRole('option', { name: names[1], exact: true });
    expect(await follow(fixture, option)).toBe(
      `/projects/${project.slug}/components/${encodeURIComponent(names[1])}`,
    );
    expect(reached()).toEqual(['open-component-search:opened']);
  });

  it('says when no component matches', async () => {
    const { fixture, field } = await openSearch();
    await userEvent.type(field, 'no-such-component');
    fixture.detectChanges();
    await expect
      .element(page.getByRole('listbox', { name: 'Matching components' }))
      .toMatchTextContent('No component matches.');
  });

  /** The page that holds its own navigation (`NavHoldingPage`), below `contract-service`. */
  async function renderPageNav() {
    const rendered = await renderProject('/components/contract-service/ui-builder');
    await settle();
    rendered.fixture.detectChanges();
    await rendered.fixture.whenStable();
    return rendered;
  }

  it('shows a page’s own navigation in the repository sidebar’s place, below “← <repo>” (qits-2493)', async () => {
    const { fixture, project, layout } = await renderPageNav();
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect.element(navigation.getByRole('list', { name: 'Page navigation' })).toBeVisible();
    const back = navigation.getByRole('link', { name: '← contract-service' });
    await expect.element(back).toBeVisible();
    await expect
      .element(back)
      .toHaveAttribute('href', `/projects/${project.slug}/components/contract-service`);
    // The repository sidebar and the project's sections are not rendered meanwhile.
    expect(navigation.getByRole('list', { name: 'Repository' }).query()).toBeNull();
    expect(navigation.getByRole('link', { name: 'Events', exact: true }).query()).toBeNull();
    await expect.element(layout).toMatchScreenshot('page-nav', { kind: 'DATA' });

    // Let go of, the repository sidebar is back.
    const outlet = TestBed.inject(SidebarOutlet);
    outlet.clear(outlet.template()!);
    fixture.detectChanges();
    await expect.element(navigation.getByRole('list', { name: 'Repository' })).toBeVisible();
    await expect.element(navigation.getByRole('link', { name: '← Components' })).toBeVisible();
    expect(navigation.getByRole('list', { name: 'Page navigation' }).query()).toBeNull();
  });

  it('leave-sidebar-ui-builder overview: “← <repo>” goes back to the repository’s page and its sidebar (qits-2493)', async () => {
    const { fixture, project } = await renderPageNav();
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const back = navigation.getByRole('link', { name: '← contract-service' });
    expect(await follow(fixture, back)).toBe(
      `/projects/${project.slug}/components/contract-service`,
    );
    expect(reached()).toEqual(['leave-sidebar-ui-builder:overview']);
    fixture.detectChanges();
    // The page let go of its navigation: the repository's sidebar, Overview current.
    await expect
      .element(navigation.getByRole('link', { name: 'Overview' }))
      .toHaveAttribute('aria-current', 'page');
    expect(navigation.getByRole('list', { name: 'Page navigation' }).query()).toBeNull();
  });

  it('closes the burger’s navigation on a choice in a page’s own navigation (qits-2493)', async () => {
    await page.viewport(390, 844);
    const { fixture } = await renderPageNav();
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect.element(navigation).toBeVisible();
    await userEvent.click(navigation.getByRole('button', { name: 'A choice' }));
    fixture.detectChanges();
    await expect
      .element(page.getByRole('navigation', { name: 'qits', includeHidden: true }))
      .not.toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Navigation' }))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('open-sidebar-deployments-page requests: Requests below Deployments opens it', async () => {
    // On the section's page already, so its pages show below Deployments.
    const { fixture, project } = await renderProject('/deployments');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Requests', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/deployments/requests`);
    expect(reached()).toEqual(['open-sidebar-deployments-page:requests']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Deployments', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page logs: Logs below Observability opens it', async () => {
    // On the section's page already, so its pages show below Observability.
    const { fixture, project } = await renderProject('/observability');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Logs', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/logs`);
    expect(reached()).toEqual(['open-sidebar-observability-page:logs']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page errors: Errors below Observability opens it', async () => {
    const { fixture, project } = await renderProject('/observability/logs');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Errors', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/errors`);
    expect(reached()).toEqual(['open-sidebar-observability-page:errors']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page metrics: Metrics below Observability opens it', async () => {
    const { fixture, project } = await renderProject('/observability/logs');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Metrics', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/metrics`);
    expect(reached()).toEqual(['open-sidebar-observability-page:metrics']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page memory: Memory below Observability opens it', async () => {
    const { fixture, project } = await renderProject('/observability/logs');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Memory', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/memory`);
    expect(reached()).toEqual(['open-sidebar-observability-page:memory']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page traces: Traces below Observability opens it', async () => {
    const { fixture, project } = await renderProject('/observability/logs');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Traces', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/traces`);
    expect(reached()).toEqual(['open-sidebar-observability-page:traces']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-observability-page rules: Rules below Observability opens it', async () => {
    const { fixture, project } = await renderProject('/observability/logs');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Rules', exact: true });
    expect(await follow(fixture, link)).toBe(`/projects/${project.slug}/observability/rules`);
    expect(reached()).toEqual(['open-sidebar-observability-page:rules']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Observability', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-project-settings open: the sidebar’s Settings opens the project’s settings, marked current there', async () => {
    const { fixture, project } = await renderProject('/events');
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Settings' });
    await expect.element(entry).not.toHaveAttribute('aria-current');
    // Not the top bar's any more (qits-2792).
    await expect
      .element(
        page.getByRole('banner').getByRole('link', { name: 'Settings', includeHidden: true }),
      )
      .not.toBeInTheDocument();
    expect(await follow(fixture, entry)).toBe(`/projects/${project.slug}/setup`);
    expect(reached()).toEqual(['open-project-settings:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
    expect(trailOf(fixture).labels).toEqual(['Qits', project.name]);
  });

  it('open-project-settings open: on a phone the burger’s Settings opens the settings and closes the navigation', async () => {
    await page.viewport(390, 844);
    const { fixture, project } = await renderProject('/events');
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Settings' });
    await expect.element(entry).toBeVisible();
    expect(await follow(fixture, entry)).toBe(`/projects/${project.slug}/setup`);
    expect(reached()).toEqual(['open-project-settings:open']);
    await expect
      .element(page.getByRole('button', { name: 'Navigation' }))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('open-project-desk open: the desk icon opens the Desk, marked current there', async () => {
    const { fixture } = await renderProject('/events');
    const icon = page.getByRole('banner').getByRole('link', { name: 'Desk' });
    await expect.element(icon).toHaveAttribute('title', 'Desk');
    await expect.element(icon).not.toHaveAttribute('aria-current');
    // No sidebar entry of its own (qits-2484, qits-2792).
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Desk', includeHidden: true }),
      )
      .not.toBeInTheDocument();
    expect(await follow(fixture, icon)).toBe('/desk');
    expect(reached()).toEqual(['open-project-desk:open']);
    await expect.element(icon).toHaveAttribute('aria-current', 'page');
    // The Desk is no project's: the project is left.
    expect(trailOf(fixture).labels).toEqual(['Qits']);
  });

  it('open-project-desk open: on a phone the top bar’s desk icon opens the Desk', async () => {
    await page.viewport(390, 844);
    const { fixture } = await renderProject('/events');
    // The icon shows on a phone too (qits-2792); the burger lists no Desk entry.
    const icon = page.getByRole('banner').getByRole('link', { name: 'Desk' });
    await expect.element(icon).toBeVisible();
    expect(inWindow(icon.element() as HTMLElement)).toBe(true);
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    await expect
      .element(page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Desk' }))
      .not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    fixture.detectChanges();
    expect(await follow(fixture, icon)).toBe('/desk');
    expect(reached()).toEqual(['open-project-desk:open']);
  });

  /** The desk icon in the top bar, by its name (`Desk`, or `Desk, <n> open issue(s)`). */
  const deskIcon = (fixture: { nativeElement: unknown }) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'header a[aria-label^="Desk"]',
    )!;

  /**
   * Sends `name` with `payload` on the app's one stream (qits-1270) once the shell's subscribers
   * opened it.
   */
  async function emit(name: string, payload: object) {
    await vi.waitFor(() => expect(streams.at(-1)?.onmessage).toBeTruthy());
    streams.at(-1)!.onmessage!({
      data: JSON.stringify({ id: `${name}-1`, name, payload: JSON.stringify(payload) }),
    });
  }

  /** The desk badge's read of the OPEN issues again after an event, once its debounce ran out. */
  async function issuesReadAgain() {
    return vi.waitFor(
      () => {
        TestBed.tick();
        const [read] = http.match(OPEN_ISSUES_READ);
        if (!read) throw new Error('the open issues are not read again yet');
        return read;
      },
      { timeout: 4000, interval: 50 },
    );
  }

  it('shows the open issues of all projects as a red badge on the desk icon (qits-2976)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await renderProject('/events', undefined, TWO_OPEN_ISSUES);
    const icon = deskIcon(fixture);
    expect(icon.getAttribute('aria-label')).toBe('Desk, 2 open issues');
    expect(icon.getAttribute('title')).toBe('Desk, 2 open issues');
    const badge = icon.querySelector('span')!;
    expect(badge.textContent?.trim()).toBe('2');
    // The link's name carries the count; the badge is not read out a second time.
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    expect(badge.classList).toContain('bg-danger');
    await expect
      .element(
        page.getByRole('banner').getByRole('link', { name: 'Desk, 2 open issues', exact: true }),
      )
      .toBeVisible();
    await expect.element(layout).toMatchScreenshot('desk-open-issues', { kind: 'DATA' });
  });

  it('says on the desk icon that more issues are open than were listed (qits-5417)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await renderProject('/events', undefined, CUT_OPEN_ISSUES);
    const icon = deskIcon(fixture);
    expect(icon.getAttribute('aria-label')).toBe('Desk, 1+ open issues');
    expect(icon.querySelector('span')?.textContent?.trim()).toBe('1+');
    await expect.element(layout).toMatchScreenshot('desk-open-issues-cut', { kind: 'DATA' });
  });

  it('shows no badge on the desk icon with no open issue (qits-2976)', async () => {
    const { fixture } = await renderProject('/events');
    const icon = deskIcon(fixture);
    expect(icon.getAttribute('aria-label')).toBe('Desk');
    expect(icon.querySelector('span')).toBeNull();
  });

  it('raises the badge when an issue is created and lowers it when one is resolved, without a reload (qits-2976)', async () => {
    const { fixture } = await renderProject('/events');
    const pass = movableClock();
    expect(deskIcon(fixture).querySelector('span')).toBeNull();

    // A new item that is no issue reads nothing.
    await emit('EntityCreated', { projectId: 'another-project', archetype: 'TICKET' });
    await pass(REFRESH_DEBOUNCE_MS + 200);
    TestBed.tick();
    http.expectNone(OPEN_ISSUES_READ);

    // A new issue of another project: the issues are read again, and the badge counts it.
    await emit('EntityCreated', { projectId: 'another-project', archetype: 'ISSUE' });
    await pass(REFRESH_DEBOUNCE_MS);
    (await issuesReadAgain()).flush(await goldenMaster(TWO_OPEN_ISSUES, 'listWork'));
    await settle();
    fixture.detectChanges();
    expect(deskIcon(fixture).getAttribute('aria-label')).toBe('Desk, 2 open issues');
    expect(deskIcon(fixture).querySelector('span')?.textContent?.trim()).toBe('2');

    // They are resolved: the badge goes.
    await emit('EntityTransitioned', {
      entities: [{ projectId: 'another-project', archetype: 'ISSUE' }],
    });
    await pass(REFRESH_DEBOUNCE_MS);
    (await issuesReadAgain()).flush(await goldenMaster(NO_OPEN_ISSUE, 'listWork'));
    await settle();
    fixture.detectChanges();
    expect(deskIcon(fixture).getAttribute('aria-label')).toBe('Desk');
    expect(deskIcon(fixture).querySelector('span')).toBeNull();
  });

  it('says on the desk icon that the open issues could not be read (qits-5417)', async () => {
    const { fixture } = await renderProject('/events', undefined, TWO_OPEN_ISSUES);
    const pass = movableClock();
    await emit('EntityCreated', { projectId: 'another-project', archetype: 'ISSUE' });
    await pass(REFRESH_DEBOUNCE_MS);
    (await issuesReadAgain()).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    fixture.detectChanges();
    expect(deskIcon(fixture).getAttribute('aria-label')).toBe('Desk, open issues unknown');
    expect(deskIcon(fixture).title).toBe('Desk, open issues unknown');
    expect(deskIcon(fixture).querySelector('span')?.textContent?.trim()).toBe('?');
  });

  for (const width of [390, 1280]) {
    it(`keeps five menus in the top bar and puts agents and Settings at the sidebar’s foot, ${width}px wide (qits-2792)`, async () => {
      await page.viewport(width, 844);
      const { fixture } = await renderProject('/events');
      const root = fixture.nativeElement as HTMLElement;
      if (width < 768) {
        await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
        fixture.detectChanges();
      }
      const banner = page.getByRole('banner');
      for (const name of ['Machines', 'Version bumps', 'Notifications', 'Release requests']) {
        await expect.element(banner.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await expect.element(banner.getByRole('link', { name: 'Desk' })).toBeVisible();
      await expect
        .element(banner.getByRole('button', { name: 'Agents', includeHidden: true }))
        .not.toBeInTheDocument();
      await expect
        .element(banner.getByRole('button', { name: 'Theme', includeHidden: true }))
        .not.toBeInTheDocument();
      const navigation = page.getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('button', { name: 'Agents', exact: true }))
        .toBeVisible();
      await expect.element(navigation.getByRole('link', { name: 'Settings' })).toBeVisible();
      // The theme is the Setup page's with a project open, not the sidebar's.
      await expect
        .element(navigation.getByRole('group', { name: 'Theme', includeHidden: true }))
        .not.toBeInTheDocument();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      // Agents above Settings, below the project's sections.
      const foot = [
        ...root.querySelectorAll(
          '#layout-nav app-agents-menu, #layout-nav a:not(app-agents-menu a)',
        ),
      ]
        .map((el) => (el.tagName === 'A' ? el.textContent?.trim() : 'Agents'))
        .slice(-3);
      expect(foot).toEqual(['Events', 'Agents', 'Settings']);
    });
  }

  it('keeps agents and Settings at the sidebar’s foot in a repository’s layer', async () => {
    await page.viewport(1280, 800);
    await renderProject('/components/contract-service');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect.element(navigation.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect
      .element(navigation.getByRole('button', { name: 'Agents', exact: true }))
      .toBeVisible();
    await expect.element(navigation.getByRole('link', { name: 'Settings' })).toBeVisible();
  });

  for (const width of [390, 1280]) {
    it(`counts the open issues of all projects on the desk icon with no project open, ${width}px wide (qits-5417)`, async () => {
      await page.viewport(width, 844);
      await render('/', TWO_OPEN_ISSUES);
      const icon = page
        .getByRole('banner')
        .getByRole('link', { name: 'Desk, 2 open issues', exact: true });
      await expect.element(icon).toBeVisible();
      expect(inWindow(icon.element() as HTMLElement)).toBe(true);
      await expect.element(icon).toHaveAttribute('href', '/desk');
    });
  }

  for (const width of [390, 1280]) {
    it(`keeps all five top-bar menus visible across root qits, nodes, and public pages, ${width}px wide (qits-6087)`, async () => {
      await page.viewport(width, 844);
      const { fixture } = await render('/');
      const router = TestBed.inject(Router);
      const banner = page.getByRole('banner');
      for (const url of [
        '/',
        '/projects',
        '/agents',
        '/desk',
        '/events',
        '/system/signing-keys',
        '/nodes',
        '/public',
      ]) {
        if (url !== '/') {
          await router.navigateByUrl(url);
          await settle();
          // Entering `/desk` triggers `SelectedProject` to load the project list once.
          for (const read of http.match('/projects/api/projects')) {
            read.flush(await goldenMaster('a project exists', 'listProjects'));
          }
          // Entering `/nodes` triggers `ActiveSwarmNodes` to read the node list once.
          if (uiAt(url) === 'nodes') {
            await answerNodeList();
          }
          await settle();
          await fixture.whenStable();
          fixture.detectChanges();
        }
        for (const name of ['Machines', 'Version bumps', 'Notifications', 'Release requests']) {
          const button = banner.getByRole('button', { name, exact: true });
          await expect.element(button).toBeVisible();
          expect(inWindow(button.element())).toBe(true);
        }
        const desk = banner.getByRole('link', { name: 'Desk' });
        await expect.element(desk).toBeVisible();
        expect(inWindow(desk.element())).toBe(true);
      }
      // All root pages share the single all-projects read without refetching.
      http.expectNone('/release/api/release-requests');
    });
  }

  it('opens the lightning menu at root scope, navigates to a request, and closes without duplicate requests (qits-6087)', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render('/projects', NO_OPEN_ISSUE, 'one in each state');
    const button = page.getByRole('banner').getByRole('button', { name: 'Release requests' });
    await expect.element(button).toBeVisible();
    expect(button.element().textContent?.trim()).toBe('2');

    await userEvent.click(button);
    fixture.detectChanges();
    const panel = page.getByRole('region', { name: 'Pending release requests', exact: true });
    await expect.element(panel).toBeVisible();
    expect(panel.getByRole('listitem').elements()).toHaveLength(5);

    const link = panel.getByRole('link').first();
    const href = link.element().getAttribute('href')!;
    expect(href).toMatch(/^\/releases\/requests\/.+/);
    await userEvent.click(link);
    await settle();
    await settle();
    // Entering `/releases/requests/...` triggers `SelectedProject` to load the project list.
    http
      .expectOne('/projects/api/projects')
      .flush(await goldenMaster('a project exists', 'listProjects'));
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(TestBed.inject(Router).url).toBe(href);
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    http.expectNone('/release/api/release-requests');
  });

  for (const url of ['/', '/nodes', '/public']) {
    it(`keeps the agents menu, and no Settings, at the sidebar’s foot with no project open, on ${url} (qits-5418)`, async () => {
      await page.viewport(1280, 800);
      await render(url);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('button', { name: 'Agents', exact: true }))
        .toBeVisible();
      await expect
        .element(page.getByRole('link', { name: 'Settings', includeHidden: true }))
        .not.toBeInTheDocument();
    });
  }

  it('chooses the theme in the root sidebar, below Network access (qits-2792)', async () => {
    await page.viewport(1280, 800);
    await render();
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const theme = navigation.getByRole('group', { name: 'Theme' });
    await expect.element(theme).toBeVisible();
    const access = navigation.getByRole('link', { name: 'Network access' }).element();
    expect(
      access.compareDocumentPosition(theme.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(theme.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset['theme']).toBe('light');
    await userEvent.click(theme.getByRole('radio', { name: 'System' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('open-sidebar-network-access networkAccess: the sidebar’s Network access opens its page with no project open, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Network access' });
    await expect.element(entry).toHaveAttribute('href', '/network-access');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/network-access');
    expect(leave).not.toHaveBeenCalled();
    expect(reached()).toEqual(['open-sidebar-network-access:networkAccess']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  /** The menu of applications: its button and its links (qits-5015). */
  const applications = () => ({
    button: page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('button', { name: 'Switch application' }),
    menu: page.getByRole('region', { name: 'Applications', includeHidden: true }),
  });

  it('switch-ui nodes: the menu beside the brand leads to Nodes, by keyboard too, and back (qits-5015)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render();
    const { button, menu } = applications();
    (button.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(menu).toBeVisible();
    await expect
      .element(menu.getByRole('link', { name: 'Qits' }))
      .toHaveAttribute('aria-current', 'true');
    await expect.element(layout).toMatchScreenshot('applications', { kind: 'DATA' });
    await userEvent.keyboard('{Tab}{Tab}{Enter}');
    await settle();
    await answerNodeList();
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/nodes');
    expect(reached()).toEqual(['switch-ui:nodes']);
    await expect.element(menu).not.toBeVisible();
    expect(trailOf(fixture)).toEqual({ labels: ['Nodes'], links: [], current: 'page' });
    // Only the pages of Nodes, and the theme.
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    expect(
      sidebar
        .getByRole('link')
        .elements()
        .map((link) => link.textContent?.trim()),
    ).toEqual(['Overview', 'Services', 'Orphans', 'Add a node']);
    await expect.element(sidebar.getByRole('group', { name: 'Theme' })).toBeVisible();
    await userEvent.click(button);
    fixture.detectChanges();
    expect(await follow(fixture, menu.getByRole('link', { name: 'Qits' }))).toBe('/');
    expect(reached()).toEqual(['switch-ui:nodes', 'switch-ui:qits']);
  });

  it('open-sidebar-nodes-page: Overview, Services, Orphans and Add a node, the open one marked current (qits-5015)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render('/nodes');
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    expect(markedOf(fixture)).toEqual(['Overview']);
    expect(await follow(fixture, sidebar.getByRole('link', { name: 'Add a node' }))).toBe(
      '/nodes/-/add',
    );
    expect(markedOf(fixture)).toEqual(['Add a node']);
    await expect.element(layout).toMatchScreenshot('nodes-add', { kind: 'DATA' });
    expect(await follow(fixture, sidebar.getByRole('link', { name: 'Orphans' }))).toBe(
      '/nodes/-/orphans',
    );
    expect(markedOf(fixture)).toEqual(['Orphans']);
    expect(await follow(fixture, sidebar.getByRole('link', { name: 'Services' }))).toBe(
      '/nodes/-/services',
    );
    expect(markedOf(fixture)).toEqual(['Services']);
    expect(await follow(fixture, sidebar.getByRole('link', { name: 'Overview' }))).toBe('/nodes');
    expect(reached()).toEqual([
      'open-sidebar-nodes-page:add',
      'open-sidebar-nodes-page:orphans',
      'open-sidebar-nodes-page:services',
      'open-sidebar-nodes-page:overview',
    ]);
  });

  it('keeps Services current on the page of a service (qits-5769)', async () => {
    await page.viewport(1280, 800);
    await render('/nodes/-/services/a-service');
    // The rule of every section: `page` on its own page, `true` on a page below it.
    await expect
      .element(
        page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Services' }),
      )
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-nodes-page serviceNode: lists active-swarm nodes below Services with aria-current states (qits-6098)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render(
      '/nodes',
      NO_OPEN_ISSUE,
      'none',
      'a node in maintenance, asked by an admin',
    );
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    // `laptop` has dockerSwarm: "worker"; `platform` and `spare` have "none" and are omitted.
    expect(
      sidebar
        .getByRole('link')
        .elements()
        .map((link) => link.textContent?.trim()),
    ).toEqual(['Overview', 'Services', 'laptop', 'Orphans', 'Add a node']);

    const services = sidebar.getByRole('link', { name: 'Services', exact: true });
    const laptop = sidebar.getByRole('link', { name: 'laptop', exact: true });
    await expect.element(services).not.toHaveAttribute('aria-current');
    await expect.element(laptop).not.toHaveAttribute('aria-current');

    // Clicking the node submenu opens /nodes/-/services?node=laptop with aria-current="page" on
    // the node and aria-current="true" on Services.
    expect(await follow(fixture, laptop)).toBe('/nodes/-/services?node=laptop');
    expect(reached()).toEqual(['open-sidebar-nodes-page:serviceNode']);
    await expect.element(laptop).toHaveAttribute('aria-current', 'page');
    await expect.element(services).toHaveAttribute('aria-current', 'true');
    await expect.element(layout).toMatchScreenshot('nodes-services-node', { kind: 'DATA' });

    // Clicking top-level Services returns to unfiltered /nodes/-/services with aria-current="page".
    expect(await follow(fixture, services)).toBe('/nodes/-/services');
    expect(reached()).toEqual([
      'open-sidebar-nodes-page:serviceNode',
      'open-sidebar-nodes-page:services',
    ]);
    await expect.element(services).toHaveAttribute('aria-current', 'page');
    await expect.element(laptop).not.toHaveAttribute('aria-current');

    // On a service detail page, Services carries aria-current="true" and node children carry none.
    await TestBed.inject(Router).navigateByUrl('/nodes/-/services/a-service');
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    await expect.element(services).toHaveAttribute('aria-current', 'true');
    await expect.element(laptop).not.toHaveAttribute('aria-current');
  });

  it('switch-ui public: the menu leads to Public, whose sidebar has its Overview (qits-5261)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render();
    const { button, menu } = applications();
    await userEvent.click(button);
    fixture.detectChanges();
    expect(await follow(fixture, menu.getByRole('link', { name: 'Public' }))).toBe('/public');
    expect(trailOf(fixture)).toEqual({ labels: ['Public'], links: [], current: 'page' });
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    expect(
      sidebar
        .getByRole('link')
        .elements()
        .map((link) => link.textContent?.trim()),
    ).toEqual(['Overview']);
    expect(markedOf(fixture)).toEqual(['Overview']);
    await expect.element(layout).toMatchScreenshot('public', { kind: 'DATA' });
    expect(await follow(fixture, sidebar.getByRole('link', { name: 'Overview' }))).toBe('/public');
    expect(reached()).toEqual(['switch-ui:public', 'open-sidebar-public-page:overview']);
  });

  it('follow-breadcrumb nodes: a node’s page reads “Nodes › laptop”, and the brand leads to the overview (qits-5015)', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render('/nodes/laptop');
    expect(trailOf(fixture)).toEqual({
      labels: ['Nodes', 'laptop'],
      links: ['Nodes'],
      current: 'page',
    });
    await expect.element(layout).toMatchScreenshot('node', { kind: 'DATA' });
    const brand = page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: 'Nodes', exact: true });
    expect(await follow(fixture, brand)).toBe('/nodes');
    expect(reached()).toEqual(['follow-breadcrumb:nodes']);
  });

  it('switch-ui qits: on a phone the applications are in the “…” menu, below the path (qits-5015)', async () => {
    await page.viewport(390, 844);
    const { fixture, layout } = await render('/nodes/laptop');
    const ellipsis = page.getByRole('button', { name: 'Show the full path: Nodes', exact: true });
    await expect
      .element(page.getByRole('button', { name: 'Switch application', includeHidden: true }))
      .not.toBeVisible();
    await userEvent.click(ellipsis);
    fixture.detectChanges();
    const panel = page.getByRole('region', { name: 'Full path' });
    await expect.element(panel.getByRole('list', { name: 'Applications' })).toBeVisible();
    await expect.element(layout).toMatchScreenshot('applications-narrow', { kind: 'DATA' });
    expect(await follow(fixture, panel.getByRole('link', { name: 'Qits' }))).toBe('/');
    expect(reached()).toEqual(['switch-ui:qits']);
  });

  it('open-sidebar-agent-configuration open: the sidebar’s Agent configuration opens its page with no project open, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Agent configuration' });
    await expect.element(entry).toHaveAttribute('href', '/agent-configuration');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/agent-configuration');
    expect(reached()).toEqual(['open-sidebar-agent-configuration:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  it('lists the global sections, then Network access and Agent configuration, with no project open', async () => {
    const { layout } = await render();
    const labels = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      'Projects',
      'Work',
      'Releases',
      'Events',
      'Agents',
      'System',
      'Mirror',
      'Orchestrator',
      'IdP admin',
      'Toggles',
      'Network access',
      'Agent configuration',
    ]);
    await expect.element(layout).toMatchScreenshot('root-sidebar', { kind: 'DATA' });
  });

  it('open-sidebar-projects open: the sidebar’s Projects opens the project picker, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render('/system/signing-keys');
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Projects', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/projects');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/projects');
    expect(reached()).toEqual(['open-sidebar-projects:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  it('open-sidebar-events open: the sidebar’s Events opens the events across every project, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Events', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/events');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/events');
    expect(reached()).toEqual(['open-sidebar-events:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  it('open-sidebar-agents open: the sidebar’s Agents opens the agents of all projects, marked current there and on a slot’s page', async () => {
    await page.viewport(1280, 800);
    const { fixture, layout } = await render('/workspaces/3');
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Agents', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/agents');
    // A slot's page is reached from the Agents page alone (qits-5418).
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
    await expect.element(layout).toMatchScreenshot('slot', { kind: 'DATA' });
    expect(await follow(fixture, entry)).toBe('/agents');
    expect(reached()).toEqual(['open-sidebar-agents:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-agents-page active & archive: Active and Archive below Agents open their pages (qits-6022)', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render('/agents');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const archive = navigation.getByRole('link', { name: 'Archive', exact: true });
    expect(await follow(fixture, archive)).toBe('/agents/archive');
    expect(reached()).toEqual(['open-sidebar-agents-page:archive']);
    await expect.element(archive).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Agents', exact: true }))
      .toHaveAttribute('aria-current', 'true');

    const active = navigation.getByRole('link', { name: 'Active', exact: true });
    expect(await follow(fixture, active)).toBe('/agents');
    expect(reached().at(-1)).toBe('open-sidebar-agents-page:active');
    await expect.element(active).toHaveAttribute('aria-current', 'page');
    await expect.element(archive).not.toHaveAttribute('aria-current');
  });

  it('open-sidebar-agents-page workers: Workers below Agents opens the Workers page (qits-6016)', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render('/agents');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const link = navigation.getByRole('link', { name: 'Workers', exact: true });
    expect(await follow(fixture, link)).toBe('/agents/workers');
    expect(reached()).toEqual(['open-sidebar-agents-page:workers']);
    await expect.element(link).toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'Agents', exact: true }))
      .toHaveAttribute('aria-current', 'true');
  });

  it('open-sidebar-system open: the sidebar’s System opens the System section, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'System', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/system');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/system');
    expect(reached()).toEqual(['open-sidebar-system:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  it('open-sidebar-mirror open: the sidebar’s Mirror opens the Mirror section, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Mirror', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/mirror');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/mirror');
    expect(reached()).toEqual(['open-sidebar-mirror:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  it('open-sidebar-orchestrator open: the sidebar’s Orchestrator opens the Orchestrator section, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Orchestrator', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/orchestrator');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/orchestrator');
    expect(reached()).toEqual(['open-sidebar-orchestrator:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
  });

  /**
   * The Orchestrator section's processes below Orchestrator in the sidebar, in this order:
   * Garbage collection (qits-2480), Manifest scan and SBOM check (qits-2490).
   */
  const ORCHESTRATOR_PAGES = [
    { label: 'Garbage collection', path: '/orchestrator/processes/gc', outcome: 'gc' },
    { label: 'Manifest scan', path: '/orchestrator/processes/scan', outcome: 'scan' },
    { label: 'SBOM check', path: '/orchestrator/processes/sbom-check', outcome: 'sbomCheck' },
  ] as const;

  it('lists the Orchestrator section’s processes below Orchestrator while it is open', async () => {
    await page.viewport(1280, 800);
    await render('/orchestrator');
    const labels = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    const at = labels.indexOf('Orchestrator');
    expect(labels.slice(at, at + 1 + ORCHESTRATOR_PAGES.length)).toEqual([
      'Orchestrator',
      ...ORCHESTRATOR_PAGES.map((process) => process.label),
    ]);
  });

  for (const process of ORCHESTRATOR_PAGES) {
    it(`open-sidebar-orchestrator-page ${process.outcome}: ${process.label} below Orchestrator opens its process (qits-2480, qits-2490)`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render('/orchestrator');
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: process.label, exact: true });
      await expect.element(link).toHaveAttribute('href', process.path);
      expect(await follow(fixture, link)).toBe(process.path);
      expect(reached()).toEqual([`open-sidebar-orchestrator-page:${process.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      await expect
        .element(navigation.getByRole('link', { name: 'Orchestrator', exact: true }))
        .toHaveAttribute('aria-current', 'true');
    });
  }

  it('lists the System section’s pages below System while it is open, and marks the current one', async () => {
    await page.viewport(1280, 800);
    await render('/system/signing-keys');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const labels = navigation
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      'Projects',
      'Work',
      'Releases',
      'Events',
      'Agents',
      'System',
      'Signing keys',
      'Egress secrets',
      'Backups',
      'Mirror',
      'Orchestrator',
      'IdP admin',
      'Toggles',
      'Network access',
      'Agent configuration',
    ]);
    await expect
      .element(navigation.getByRole('link', { name: 'System', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    await expect
      .element(navigation.getByRole('link', { name: 'Signing keys', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    for (const label of ['Egress secrets', 'Backups']) {
      await expect
        .element(navigation.getByRole('link', { name: label, exact: true }))
        .not.toHaveAttribute('aria-current');
    }
    await expect
      .element(navigation.getByRole('link', { name: 'Mirror', exact: true }))
      .not.toHaveAttribute('aria-current');
  });

  /** The System section's pages below System in the sidebar, each from another. */
  const SYSTEM_PAGES = [
    {
      label: 'Signing keys',
      path: '/system/signing-keys',
      from: '/system/backups',
      outcome: 'signingKeys',
    },
    {
      label: 'Egress secrets',
      path: '/system/egress/secrets',
      from: '/system/signing-keys',
      outcome: 'egressSecrets',
    },
    {
      label: 'Backups',
      path: '/system/backups',
      from: '/system/signing-keys',
      outcome: 'backups',
    },
  ] as const;

  for (const system of SYSTEM_PAGES) {
    it(`open-sidebar-system-page ${system.outcome}: ${system.label} below System opens it`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render(system.from);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: system.label, exact: true });
      await expect.element(link).toHaveAttribute('href', system.path);
      expect(await follow(fixture, link)).toBe(system.path);
      expect(reached()).toEqual([`open-sidebar-system-page:${system.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
    });
  }

  it('lists the Mirror section’s pages below Mirror while it is open, and marks the current one (qits-2479)', async () => {
    await page.viewport(1280, 800);
    await render('/mirror/repositories');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const labels = navigation
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      'Projects',
      'Work',
      'Releases',
      'Events',
      'Agents',
      'System',
      'Mirror',
      'Caches',
      'OCI upstreams',
      'Orchestrator',
      'IdP admin',
      'Toggles',
      'Network access',
      'Agent configuration',
    ]);
    await expect
      .element(navigation.getByRole('link', { name: 'Mirror', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    await expect
      .element(navigation.getByRole('link', { name: 'Caches', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(navigation.getByRole('link', { name: 'OCI upstreams', exact: true }))
      .not.toHaveAttribute('aria-current');
  });

  /** The Mirror section's pages below Mirror in the sidebar (qits-2479), each from the other. */
  const MIRROR_PAGES = [
    {
      label: 'Caches',
      path: '/mirror/repositories',
      from: '/mirror/upstreams',
      outcome: 'caches',
    },
    {
      label: 'OCI upstreams',
      path: '/mirror/upstreams',
      from: '/mirror/repositories',
      outcome: 'upstreams',
    },
  ] as const;

  for (const mirror of MIRROR_PAGES) {
    it(`open-sidebar-mirror-page ${mirror.outcome}: ${mirror.label} below Mirror opens it`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render(mirror.from);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: mirror.label, exact: true });
      await expect.element(link).toHaveAttribute('href', mirror.path);
      expect(await follow(fixture, link)).toBe(mirror.path);
      expect(reached()).toEqual([`open-sidebar-mirror-page:${mirror.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
      await expect
        .element(navigation.getByRole('link', { name: 'Mirror', exact: true }))
        .toHaveAttribute('aria-current', 'true');
    });
  }

  it('renders no System page outside the System section', async () => {
    await render('/orchestrator');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(navigation.getByRole('link', { name: 'System', exact: true }))
      .not.toHaveAttribute('aria-current');
    for (const label of [
      'Services',
      'Nodes',
      'Configs',
      'Secrets',
      'Targets',
      'Signing keys',
      'Caches',
      'OCI upstreams',
    ]) {
      await expect
        .element(navigation.getByRole('link', { name: label, exact: true, includeHidden: true }))
        .not.toBeInTheDocument();
    }
  });

  it('open-sidebar-idp open: the sidebar’s IdP admin opens the IdP admin section, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'IdP admin', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/idp');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/idp');
    expect(reached()).toEqual(['open-sidebar-idp:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
    expect(leave).not.toHaveBeenCalled();
  });

  it('open-sidebar-toggles open: the sidebar’s Toggles opens the Toggles section, marked current there', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render();
    const entry = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link', { name: 'Toggles', exact: true });
    await expect.element(entry).toHaveAttribute('href', '/toggles');
    await expect.element(entry).not.toHaveAttribute('aria-current');
    expect(await follow(fixture, entry)).toBe('/toggles');
    expect(reached()).toEqual(['open-sidebar-toggles:open']);
    await expect.element(entry).toHaveAttribute('aria-current', 'page');
    expect(leave).not.toHaveBeenCalled();
  });

  it('lists the IdP admin section’s pages below IdP admin while it is open (qits-2481)', async () => {
    await page.viewport(1280, 800);
    const { layout } = await render('/idp/users');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    const labels = navigation
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      'Projects',
      'Work',
      'Releases',
      'Events',
      'Agents',
      'System',
      'Mirror',
      'Orchestrator',
      'IdP admin',
      'Clients',
      'Users',
      'Signed-in devices',
      'Toggles',
      'Network access',
      'Agent configuration',
    ]);
    await expect
      .element(navigation.getByRole('link', { name: 'IdP admin', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    await expect
      .element(navigation.getByRole('link', { name: 'Users', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect.element(layout).toMatchScreenshot('idp-sidebar', { kind: 'DATA' });
  });

  /** The IdP admin section's pages below IdP admin in the sidebar (qits-2481), each from another. */
  const IDP_PAGES = [
    { label: 'Clients', path: '/idp/clients', from: '/idp/users', outcome: 'clients' },
    { label: 'Users', path: '/idp/users', from: '/idp/clients', outcome: 'users' },
    {
      label: 'Signed-in devices',
      path: '/idp/devices',
      from: '/idp/clients',
      outcome: 'devices',
    },
  ] as const;

  for (const idp of IDP_PAGES) {
    it(`open-sidebar-idp-page ${idp.outcome}: ${idp.label} below IdP admin opens it`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render(idp.from);
      const navigation = page.getByRole('navigation', { name: 'qits' });
      const link = navigation.getByRole('link', { name: idp.label, exact: true });
      await expect.element(link).toHaveAttribute('href', idp.path);
      expect(await follow(fixture, link)).toBe(idp.path);
      expect(reached()).toEqual([`open-sidebar-idp-page:${idp.outcome}`]);
      await expect.element(link).toHaveAttribute('aria-current', 'page');
    });
  }

  it('shows no global sections with a project open', async () => {
    await renderProject('/events');
    const navigation = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(navigation.getByRole('link', { name: 'Events', exact: true }))
      .toBeVisible();
    await expect
      .element(navigation.getByRole('link', { name: 'IdP admin', includeHidden: true }))
      .not.toBeInTheDocument();
    await expect
      .element(navigation.getByRole('link', { name: 'Artifacts', includeHidden: true }))
      .not.toBeInTheDocument();
    await expect
      .element(navigation.getByRole('link', { name: 'System', exact: true, includeHidden: true }))
      .not.toBeInTheDocument();
    await expect
      .element(navigation.getByRole('link', { name: 'Mirror', exact: true, includeHidden: true }))
      .not.toBeInTheDocument();
    await expect
      .element(
        navigation.getByRole('link', { name: 'Orchestrator', exact: true, includeHidden: true }),
      )
      .not.toBeInTheDocument();
    for (const label of ['Services', 'Nodes', 'Configs', 'Secrets', 'Targets', 'Signing keys']) {
      await expect
        .element(navigation.getByRole('link', { name: label, exact: true, includeHidden: true }))
        .not.toBeInTheDocument();
    }
  });

  it('links no Network access with a project open, in the top bar or the sidebar (qits-2485)', async () => {
    await page.viewport(1280, 800);
    await renderProject('/events');
    await expect
      .element(page.getByRole('link', { name: 'Network access', includeHidden: true }))
      .not.toBeInTheDocument();
    const labels = page
      .getByRole('navigation', { name: 'qits' })
      .getByRole('link')
      .elements()
      .map((link) => link.textContent?.trim());
    // The project's sections end with Events; Settings is the sidebar's foot (qits-2792).
    expect(labels.slice(-2)).toEqual(['Events', 'Settings']);
  });

  it('keeps Releases › Requests current on a release request’s page, the trail naming the request', async () => {
    const { fixture, layout } = await renderAll('/releases/requests/csa-rr-1', 'one in each state');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Requests', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
    expect(trailOf(fixture).labels).toEqual(['Qits', 'csa-rr-1']);
    await expect.element(layout).toMatchScreenshot('release-request', { kind: 'DATA' });
  });

  /**
   * The root layer (qits-2570): with no project open the trail is the brand alone, where the user
   * is, never a link; `page` on the project picker, the root's landing page, `location` on every
   * other page of the layer, which the sidebar highlights instead (`marked`).
   */
  const ROOT_LAYER = [
    { url: '/projects', marked: 'Projects', current: 'page' },
    { url: '/system/signing-keys', marked: 'Signing keys', current: 'location' },
    { url: '/system/egress/secrets', marked: 'Egress secrets', current: 'location' },
    { url: '/system/backups', marked: 'Backups', current: 'location' },
    { url: '/mirror/repositories', marked: 'Caches', current: 'location' },
    { url: '/mirror/upstreams', marked: 'OCI upstreams', current: 'location' },
    { url: '/orchestrator/processes/gc', marked: 'Garbage collection', current: 'location' },
    { url: '/orchestrator/processes/sbom-check', marked: 'SBOM check', current: 'location' },
    { url: '/idp', marked: 'IdP admin', current: 'location' },
    { url: '/idp/users', marked: 'Users', current: 'location' },
  ] as const;

  for (const root of ROOT_LAYER) {
    it(`names the root layer alone, the brand, on ${root.url}`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render(root.url);
      expect(trailOf(fixture)).toEqual({ labels: ['Qits'], links: [], current: root.current });
      expect(markedOf(fixture)).toContain(root.marked);
      // The brand alone is the whole path: no "…".
      await expect
        .element(
          page
            .getByRole('navigation', { name: 'Breadcrumb' })
            .getByRole('button', { name: /^Show the full path/, includeHidden: true }),
        )
        .not.toBeInTheDocument();
    });
  }

  it('shows the brand alone below 768px too, as where the user is', async () => {
    await page.viewport(390, 844);
    const { fixture } = await render('/projects');
    const brand = page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByText('Qits', { exact: true })
      .first();
    await expect.element(brand).toBeVisible();
    await expect.element(brand).toHaveAttribute('aria-current', 'page');
    expect(trailOf(fixture).links).toEqual([]);
  });

  /**
   * A page below a global section's page (qits-2533): one crumb after the brand, naming its thing
   * by its decoded id, and no section crumb; `page` on the thing's own page, `location` on its tabs.
   */
  const ROOT_THINGS = [
    {
      url: '/mirror/repositories/docker-hub',
      thing: 'docker-hub',
      marked: 'Caches',
      current: 'page',
    },
  ] as const;

  for (const thing of ROOT_THINGS) {
    it(`names the thing below a global section's page, after the brand, on ${thing.url}`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await render(thing.url);
      expect(trailOf(fixture)).toEqual({
        labels: ['Qits', thing.thing],
        links: ['Qits'],
        current: thing.current,
      });
      expect(markedOf(fixture)).toContain(thing.marked);
    });
  }

  /**
   * The project's layer (qits-2570): every page of the open project outside a repository reads
   * `Qits › <project>`, `page` on the project's own page and `location` elsewhere, where the sidebar
   * highlights the page instead (`marked`; none on the project's
   * page, which no entry names).
   */
  const PROJECT_LAYER = [
    { path: '', current: 'page' },
    { path: '/components', marked: 'Components', current: 'location' },
    { path: '/deployments/requests', marked: 'Requests', current: 'location' },
    { path: '/observability/logs', marked: 'Logs', current: 'location' },
    { path: '/events', marked: 'Events', current: 'location' },
    { path: '/setup', marked: 'Settings', current: 'location' },
  ] as const;

  /**
   * Work and Releases (qits-5892, qits-6072): the root's layer, `marked` the sidebar's entry. One
   * item's, idea's and request's page end with its id; a build step's number is no name.
   */
  const ALL_PROJECTS = [
    { path: '/work', thing: undefined, marked: 'Work', current: 'location' },
    { path: '/work/ideas', thing: undefined, marked: 'Ideas', current: 'location' },
    { path: '/work/ideas/detail/qits-i-1', thing: 'qits-i-1', marked: 'Ideas', current: 'page' },
    {
      path: '/work/ideas/detail/qits-i-1/edit',
      thing: 'qits-i-1',
      marked: 'Ideas',
      current: 'location',
    },
    { path: '/work/acceptance', thing: undefined, marked: 'Acceptance', current: 'location' },
    { path: '/work/detail/qits-112', thing: 'qits-112', marked: undefined, current: 'page' },
    { path: '/releases/requests', thing: undefined, marked: 'Requests', current: 'location' },
    { path: '/releases/requests/csa-rr-1', thing: 'csa-rr-1', marked: 'Requests', current: 'page' },
    { path: '/releases/builds', thing: undefined, marked: 'Builds', current: 'location' },
    { path: '/releases/builds/322', thing: undefined, marked: 'Builds', current: 'location' },
    { path: '/releases/flaky-tests', thing: undefined, marked: 'Flaky tests', current: 'location' },
  ] as const;

  for (const at of ALL_PROJECTS) {
    it(`names no project on ${at.path}`, async () => {
      await page.viewport(1280, 800);
      const { fixture } = await renderAll(at.path);
      expect(trailOf(fixture)).toEqual({
        labels: at.thing ? ['Qits', at.thing] : ['Qits'],
        links: at.thing ? ['Qits'] : [],
        current: at.current,
      });
      if (at.marked) expect(markedOf(fixture)).toContain(at.marked);
    });
  }

  for (const at of PROJECT_LAYER) {
    it(`names the project's layer, qits › <project>, on /projects/<slug>${at.path}`, async () => {
      await page.viewport(1280, 800);
      const { fixture, project } = await renderProject(at.path);
      expect(trailOf(fixture)).toEqual({
        labels: ['Qits', project.name],
        links: ['Qits'],
        current: at.current,
      });
      if ('marked' in at) expect(markedOf(fixture)).toContain(at.marked);
    });
  }

  /**
   * A repository's layer (qits-2492, qits-2570): `Qits › <project> › <repo>`, the project a link,
   * `page` on the repository's Overview and `location` on its other pages, which its sidebar
   * highlights instead.
   */
  const REPOSITORY_LAYER = [
    { path: '/components/contract-service', marked: 'Overview', current: 'page' },
    { path: '/components/contract-service/contracts', marked: 'Contracts', current: 'location' },
    {
      path: '/components/contract-service/contracts/a-state',
      marked: 'Contracts',
      current: 'location',
    },
  ] as const;

  for (const at of REPOSITORY_LAYER) {
    it(`names the repository's layer, qits › <project> › <repo>, on /projects/<slug>${at.path}`, async () => {
      await page.viewport(1280, 800);
      const { fixture, project } = await renderProject(at.path);
      expect(trailOf(fixture)).toEqual({
        labels: ['Qits', project.name, 'contract-service'],
        links: ['Qits', project.name],
        current: at.current,
      });
      expect(markedOf(fixture)).toContain(at.marked);
    });
  }

  it('names the UI builder’s own layer last: Qits › <project> › <repo> › UI Builder (qits-2493)', async () => {
    await page.viewport(1280, 800);
    const { fixture, project } = await renderPageNav();
    expect(trailOf(fixture)).toEqual({
      labels: ['Qits', project.name, 'contract-service', 'UI Builder'],
      links: ['Qits', project.name, 'contract-service'],
      current: 'page',
    });
  });

  it('names the UI Builder crumb from the route, whether or not its page holds its navigation', async () => {
    await page.viewport(1280, 800);
    const { fixture, project } = await renderPageNav();
    const outlet = TestBed.inject(SidebarOutlet);
    outlet.clear(outlet.template()!);
    fixture.detectChanges();
    expect(trailOf(fixture).labels).toEqual([
      'Qits',
      project.name,
      'contract-service',
      'UI Builder',
    ]);
  });

  /** A crumb before the last: where it is shown, its name, where it leads, its outcome. */
  const CRUMBS = [
    { from: '/events', name: 'Qits', to: () => '/', outcome: 'home' },
    {
      from: '/components/contract-service/contracts',
      name: 'project',
      to: (slug: string) => `/projects/${slug}`,
      outcome: 'project',
    },
    {
      from: '/components/contract-service/ui-builder',
      name: 'contract-service',
      to: (slug: string) => `/projects/${slug}/components/contract-service`,
      outcome: 'repository',
    },
  ] as const;

  for (const crumb of CRUMBS) {
    it(`follow-breadcrumb ${crumb.outcome}: the trail's ${crumb.name} opens its layer's landing page`, async () => {
      await page.viewport(1280, 800);
      const { fixture, project } = await renderProject(crumb.from);
      await settle();
      fixture.detectChanges();
      const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
      const name = crumb.name === 'project' ? project.name : crumb.name;
      // The brand comes first: the project may share its name.
      const link = breadcrumb.getByRole('link', { name, exact: true }).first();
      // Only the last crumb is marked current: no crumb before it.
      await expect.element(link).not.toHaveAttribute('aria-current');
      expect(await follow(fixture, link)).toBe(crumb.to(project.slug));
      expect(reached()).toEqual([`follow-breadcrumb:${crumb.outcome}`]);
    });
  }

  it('follow-breadcrumb home: the brand leads home from a thing below a global section', async () => {
    await page.viewport(1280, 800);
    const { fixture } = await render('/mirror/repositories/docker-hub');
    const brand = page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: 'Qits', exact: true });
    expect(await follow(fixture, brand)).toBe('/');
    expect(reached()).toEqual(['follow-breadcrumb:home']);
  });

  /** A shell menu: its button, its panel's name, its screenshots' stem and its reads on opening. */
  interface Menu {
    readonly button: string | RegExp;
    /** In the sidebar (the agents menu, qits-2792): on a phone the burger opens it first. */
    readonly sidebar?: boolean;
    readonly panel: string;
    readonly shot: string;
    /** The release requests the project opens with: what the release menu lists. */
    readonly requests?: ReleaseRequestList;
    /** Answers the reads its opening fires, as its own browser spec does. */
    readonly answer: (projectSlug: string) => Promise<void>;
    /** The open panel's width from 768px up, when not the menus' 320px. */
    readonly width?: number;
  }

  /** The "…" of a work item's trail, shown only below 768px; it reads nothing. */
  const PATH: Menu = {
    button: /^Show the full path/,
    panel: 'Full path',
    shot: 'path',
    answer: async () => undefined,
  };

  /**
   * The sidebar's agents menu (qits-2792; the top bar's before): each opening reads the agents
   * again; the first read (`refuseAgents`) was refused.
   */
  const AGENTS: Menu = {
    button: 'Agents',
    sidebar: true,
    panel: 'Active agents',
    shot: 'agents',
    answer: async () => {
      http
        .expectOne(`/workspaces/api/agents?state=ACTIVE`)
        .flush(
          await goldenMaster(
            'a project with agents needing attention',
            'listAgents',
            'qits-workspaces',
          ),
        );
    },
  };

  /** The top bar's menus at the right end: the recorded answers of their own browser specs. */
  const MENUS: readonly Menu[] = [
    {
      // The nodes (qits-3963): their use is read from the start (`answerNodes`).
      button: 'Machines',
      panel: 'Machines and their use',
      shot: 'nodes',
      width: 416,
      answer: async () => {
        await expect.element(page.getByRole('meter', { name: 'laptop CPU' })).toBeInTheDocument();
      },
    },
    {
      button: 'Version bumps',
      panel: 'Owed version bumps',
      shot: 'bumps',
      answer: async () => {
        http
          .expectOne('/maintenance/api/bumps/standing')
          .flush(
            await goldenMaster('bumps held and blocked', 'getBumpStanding', 'qits-maintenance'),
          );
      },
    },
    {
      button: 'Notifications',
      panel: 'Recent domain events',
      shot: 'notifications',
      // Inside a project, its own events only: the Events page's first page (qits-2906), read by
      // the project's slug (qits-2948).
      answer: async (projectSlug) => {
        http
          .expectOne(
            (req) =>
              req.urlWithParams.startsWith('/events/api/events?') &&
              new URLSearchParams(req.urlWithParams.split('?')[1]).get('attr') ===
                `projectid=${projectSlug}`,
          )
          .flush(await goldenMaster('a project with recent events', 'listEvents', 'qits-events'));
      },
    },
    {
      button: 'Release requests',
      panel: 'Pending release requests',
      shot: 'release',
      requests: 'one in each state',
      answer: async () => undefined,
    },
  ];

  /** A project's page with `menu` opened from its button, and its reads answered. */
  async function openMenu(menu: Menu) {
    const rendered = await renderProject('/events', menu.requests);
    return { ...rendered, ...(await opened(menu, rendered.fixture, rendered.project.slug)) };
  }

  /** Opens `menu` from its button in the rendered layout, and answers its reads. */
  async function opened(menu: Menu, fixture: ComponentFixture<ShellLayout>, projectSlug = '') {
    if (menu.sidebar && window.innerWidth < 768) {
      await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
      fixture.detectChanges();
    }
    const button = page.getByRole('button', { name: menu.button, exact: true });
    await userEvent.click(button);
    fixture.detectChanges();
    await settle();
    await menu.answer(projectSlug);
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    const panel = page.getByRole('region', { name: menu.panel, exact: true });
    await expect.element(panel).toBeVisible();
    const header = (fixture.nativeElement as HTMLElement).querySelector('header')!;
    return { button: button.element(), panel: panel.element(), header };
  }

  for (const menu of [PATH, ...MENUS, AGENTS]) {
    it(`opens the ${menu.shot} menu as a sheet under the top bar on a phone`, async () => {
      await page.viewport(390, 844);
      const { layout, panel, header } = await openMenu(menu);
      // Full width, right below the bar: `position: fixed` resolves against the window, since
      // nothing above the panel (the sticky bar included) is transformed or filtered.
      const box = panel.getBoundingClientRect();
      expect(box.left).toBe(0);
      expect(box.right).toBe(window.innerWidth);
      expect(box.top).toBe(header.getBoundingClientRect().bottom);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      // No taller than the rest of the window, and scrolling within itself.
      const style = getComputedStyle(panel);
      expect(style.overflowY).toBe('auto');
      expect(style.maxHeight).toBe(`${window.innerHeight - 56}px`);
      await expect.element(layout).toMatchScreenshot(`menu-${menu.shot}-phone`, { kind: 'DATA' });
    });
  }

  for (const menu of MENUS) {
    it(`hangs the ${menu.shot} menu from its button’s right edge on a wide screen`, async () => {
      await page.viewport(1280, 800);
      const { layout, button, panel } = await openMenu(menu);
      const box = panel.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      expect(box.width).toBe(menu.width ?? 320);
      expect(box.right).toBe(button.getBoundingClientRect().right);
      await expect.element(layout).toMatchScreenshot(`menu-${menu.shot}-desktop`, { kind: 'DATA' });
    });
  }

  it('hangs the agents menu from its row’s left edge, over the page, on a wide screen', async () => {
    await page.viewport(1280, 800);
    const { layout, button, panel } = await openMenu(AGENTS);
    const box = panel.getBoundingClientRect();
    expect(box.width).toBe(320);
    expect(box.left).toBe(button.getBoundingClientRect().left);
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    // Over the page beside the sidebar: what lies at its middle is the panel, not the page.
    const middle = document.elementFromPoint(box.right - 16, box.top + 16);
    expect(panel.contains(middle)).toBe(true);
    await expect.element(layout).toMatchScreenshot('menu-agents-desktop', { kind: 'DATA' });
  });

  for (const [name, width, url] of [
    ['root', 1280, '/'],
    ['root-phone', 390, '/'],
    ['nodes', 1280, '/nodes'],
    ['public', 1280, '/public'],
  ] as const) {
    it(`opens the agents menu whole within the window with no project open (${name}, qits-5418)`, async () => {
      await page.viewport(width, 800);
      const { fixture, layout } = await render(url);
      const { panel } = await opened(AGENTS, fixture);
      const box = panel.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      expect(panel.querySelectorAll('li a[href^="/agents/"]').length).toBeGreaterThan(0);
      await expect.element(layout).toMatchScreenshot(`menu-agents-${name}`, { kind: 'DATA' });
    });
  }

  it('closes the burger’s navigation on a choice in the agents menu, as a sidebar link does (qits-2792)', async () => {
    await page.viewport(390, 844);
    const { fixture, panel } = await openMenu(AGENTS);
    const agent = panel.querySelector<HTMLAnchorElement>('li a')!;
    expect(agent).not.toBeNull();
    const target = agent.getAttribute('href')!;
    expect(target).toMatch(/^\/agents\//);
    await userEvent.click(agent);
    await settle();
    await settle();
    http.expectOne('/release/api/release-requests').flush(await projectReleaseRequests('none'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe(target);
    expect(panel.classList.contains('hidden')).toBe(true);
    await expect
      .element(page.getByRole('button', { name: 'Navigation' }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector('#layout-nav')!
        .classList.contains('hidden'),
    ).toBe(true);
  });

  it('shows no … on a wide screen', async () => {
    await page.viewport(1280, 800);
    await renderProject('/events');
    await expect
      .element(page.getByRole('button', { name: PATH.button, includeHidden: true }))
      .not.toBeVisible();
  });

  it('scrolls a panel taller than a short phone’s window within itself', async () => {
    await page.viewport(390, 300);
    const { panel } = await openMenu(AGENTS);
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('pins the top bar, the page’s actions below it and the board’s headings below those', async () => {
    // 800px wide: the page scrolls in <main>, below the bar, and the window does not scroll.
    const { fixture } = await renderAll('/work/in-progress');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const header = root.querySelector('header')!;
    const main = root.querySelector('main')!;
    const actions = root.querySelector<HTMLElement>('[data-page-actions]')!;
    const headings = root.querySelector<HTMLElement>('[data-board-headings]')!;
    main.scrollTop = 400;
    expect(main.scrollTop).toBe(400);
    expect(header.getBoundingClientRect().top).toBe(0);
    expect(header.getBoundingClientRect().height).toBe(56);
    // At the top of <main>, which starts right below the bar: not the bar's height further down.
    expect(Math.round(main.getBoundingClientRect().top)).toBe(56);
    expect(Math.round(actions.getBoundingClientRect().top)).toBe(56);
    await expect
      .poll(() => Math.round(headings.getBoundingClientRect().top))
      .toBe(Math.round(actions.getBoundingClientRect().bottom));
    // Nothing of the page shows above the bar: the bar is drawn over it.
    const atBar = document.elementFromPoint(400, 28);
    expect(header.contains(atBar)).toBe(true);
    expect(document.scrollingElement!.scrollTop).toBe(0);
    // No screenshot: an element screenshot scrolls the element into view, undoing the scroll.
    // The board's and the page layout's specs shoot the pinned states in a scroller instead.
  });

  /** The shell's scrolling parts on `/work/in-progress` (the tall page). */
  async function renderTall() {
    const { fixture } = await renderAll('/work/in-progress');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return {
      root,
      main: root.querySelector('main')!,
      nav: root.querySelector<HTMLElement>('#layout-nav')!,
      actions: root.querySelector<HTMLElement>('[data-page-actions]')!,
    };
  }

  it('keeps the window still on a wide screen: the sidebar and the page scroll each on their own', async () => {
    // Short enough that the sidebar overflows too.
    await page.viewport(1280, 300);
    try {
      const { main, nav, actions } = await renderTall();
      // The shell is the window's height; nothing is left for the window to scroll.
      expect(document.scrollingElement!.scrollHeight).toBe(window.innerHeight);
      expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
      expect(nav.scrollHeight).toBeGreaterThan(nav.clientHeight);
      window.scrollTo(0, 400);
      expect(document.scrollingElement!.scrollTop).toBe(0);

      main.scrollTop = 300;
      expect(main.scrollTop).toBe(300);
      expect(nav.scrollTop).toBe(0);
      expect(document.scrollingElement!.scrollTop).toBe(0);
      // The page's actions stay at the top of <main>, right below the bar.
      expect(Math.round(actions.getBoundingClientRect().top)).toBe(
        Math.round(main.getBoundingClientRect().top),
      );

      nav.scrollTop = 100;
      expect(nav.scrollTop).toBeGreaterThan(0);
      expect(main.scrollTop).toBe(300);
      expect(document.scrollingElement!.scrollTop).toBe(0);
    } finally {
      window.scrollTo(0, 0);
    }
  });

  it('scrolls the document on a phone, with the bar and the page’s actions pinned below it', async () => {
    await page.viewport(390, 600);
    try {
      const { root, main, actions } = await renderTall();
      expect(document.scrollingElement!.scrollHeight).toBeGreaterThan(window.innerHeight);
      window.scrollTo(0, 400);
      expect(document.scrollingElement!.scrollTop).toBe(400);
      // <main> does not scroll on its own below 768px: the document does.
      expect(main.scrollTop).toBe(0);
      expect(main.scrollHeight).toBe(main.clientHeight);
      expect(root.querySelector('header')!.getBoundingClientRect().top).toBe(0);
      // Pinned below the bar (`--app-pin-top` is the bar's height here), not behind it.
      expect(Math.round(actions.getBoundingClientRect().top)).toBe(56);
    } finally {
      window.scrollTo(0, 0);
    }
  });

  it('shows compact global logical-ID search in desktop header (>= 768px) with single API call and unique DOM IDs (qits-6187)', async () => {
    const advance = movableClock();
    await page.viewport(1280, 800);
    const { fixture, layout } = await render();
    const root = fixture.nativeElement as HTMLElement;

    const headerInput = root.querySelector<HTMLInputElement>(
      'header input[role="combobox"][aria-controls="header-entity-search-list"]',
    );
    const navInput = root.querySelector<HTMLInputElement>(
      '#layout-nav input[role="combobox"][aria-controls="nav-entity-search-list"]',
    );
    expect(headerInput).not.toBeNull();
    expect(navInput).not.toBeNull();
    await expect.element(page.elementLocator(headerInput!)).toBeVisible();
    await expect.element(page.elementLocator(navInput!)).not.toBeVisible();

    // No duplicate IDs anywhere in the rendered shell (axe-core requirement).
    const ids = [...root.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);

    const field = page.elementLocator(headerInput!);
    await userEvent.type(field, 'qits');
    await advance(ENTITY_SEARCH_DEBOUNCE_MS + 20);
    await settle();
    const req = http.expectOne('/search/api/entities?q=qits');
    req.flush(
      await goldenMaster('indexed platform entities exist', 'searchEntities', 'qits-search'),
    );
    await settle();
    fixture.detectChanges();

    const list = page.elementLocator(
      root.querySelector<HTMLElement>('#header-entity-search-list')!,
    );
    await expect.element(list).toBeVisible();
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(field).toHaveAttribute('aria-expanded', 'true');
    await expect.element(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect.element(layout).toMatchScreenshot('entity-search-desktop', { kind: 'DATA' });

    const ticketOption = list
      .getByRole('option')
      .elements()
      .find((el) => el.querySelector('[data-hit-id]')?.textContent?.trim() === 'qits-1337');
    expect(ticketOption).toBeDefined();
    await userEvent.click(page.elementLocator(ticketOption!));
    await settle();
    for (const read of http.match('/projects/api/projects')) {
      read.flush(await goldenMaster('a project exists', 'listProjects'));
    }
    await settle();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/work/detail/qits-1337');
  });

  it('places global logical-ID search inside mobile burger menu (< 768px) and closes menu on selection (qits-6187)', async () => {
    const advance = movableClock();
    await page.viewport(400, 800);
    const { fixture, layout } = await render();
    const root = fixture.nativeElement as HTMLElement;

    const headerInput = root.querySelector<HTMLInputElement>(
      'header input[role="combobox"][aria-controls="header-entity-search-list"]',
    );
    expect(headerInput).not.toBeNull();
    await expect.element(page.elementLocator(headerInput!)).not.toBeVisible();

    const burger = page.getByRole('button', { name: 'Navigation', exact: true });
    await userEvent.click(burger);
    fixture.detectChanges();
    await expect.element(burger).toHaveAttribute('aria-expanded', 'true');

    const navInput = root.querySelector<HTMLInputElement>(
      '#layout-nav input[role="combobox"][aria-controls="nav-entity-search-list"]',
    );
    expect(navInput).not.toBeNull();
    const field = page.elementLocator(navInput!);
    await expect.element(field).toBeVisible();

    await userEvent.type(field, 'qits');
    await advance(ENTITY_SEARCH_DEBOUNCE_MS + 20);
    await settle();
    const req = http.expectOne('/search/api/entities?q=qits');
    req.flush(
      await goldenMaster('indexed platform entities exist', 'searchEntities', 'qits-search'),
    );
    await settle();
    fixture.detectChanges();

    const list = page.elementLocator(root.querySelector<HTMLElement>('#nav-entity-search-list')!);
    await expect.element(list).toBeVisible();
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(field).toHaveAttribute('aria-expanded', 'true');
    await expect.element(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect.element(layout).toMatchScreenshot('entity-search-mobile', { kind: 'DATA' });

    const ticketOption = list
      .getByRole('option')
      .elements()
      .find((el) => el.querySelector('[data-hit-id]')?.textContent?.trim() === 'qits-1337');
    expect(ticketOption).toBeDefined();
    await userEvent.click(page.elementLocator(ticketOption!));
    await settle();
    for (const read of http.match('/projects/api/projects')) {
      read.flush(await goldenMaster('a project exists', 'listProjects'));
    }
    await settle();
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/work/detail/qits-1337');
    await expect.element(burger).toHaveAttribute('aria-expanded', 'false');
    expect(root.querySelector('#layout-nav')!.classList.contains('hidden')).toBe(true);
  });
});
