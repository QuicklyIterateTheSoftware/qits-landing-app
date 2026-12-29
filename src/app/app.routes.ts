import { inject } from '@angular/core';
import { RedirectFunction, Router, Routes } from '@angular/router';
import { qitsAuthCallbackRoute, qitsSignedInGuard } from '@qits/angular';
import { projectIdToSlug } from '$core/projects/project-id-redirect';
import { releaseRequestIdToQualifiedId } from '$core/release-requests/release-request-id-redirect';
import { repositoryIdToName } from '$core/repositories/repository-id-redirect';

/**
 * Routes live on the filesystem: `routes/` mirrors the URL. A route's full path (its parents'
 * paths joined, `''` skipped, `:param` as `[param]`) is the directory of its component's file
 * under `routes/`, so `projects/:slug/work` renders `routes/projects/[slug]/work/*.page.ts`. A
 * routed component is a page (`<name>.page.ts`, class `<Name>Page`), or a layout when it has
 * children (`<name>.layout.ts`, class `<Name>Layout`). A layout shared by many routes, such as
 * the shell, lives in `layout/` (the `$layout` alias) instead. Components that are not routed live
 * in `layout/`, `patterns/` and `ui/components/`. The `@qits/angular` lint rules `qits/page-location`,
 * `qits/page-suffix` and `qits/route-matches-directory` check this.
 *
 * Every route loads its component lazily (`loadComponent`), so no page is in the initial bundle
 * and each page is a chunk of its own.
 *
 * The root hands on to `projects` (`RootPage`, see there why not `redirectTo`), the project
 * list is at `projects`, one project's page at `projects/<slug>`, and a catch-all that is
 * load-bearing rather than tidy.
 *
 * `.config/qits/deployments.yml` declares `routes: /landing`, which is the prefix the edge
 * path-routes on EVERY vhost — so this application is asked for `/landing` as well as for `/` on
 * its own host. The catch-all is what makes both spellings RENDER the page.
 *
 * IT RENDERS AND MUST NOT REDIRECT. `{ path: '**', redirectTo: '' }` was the first shape and it is
 * wrong here, measured: it answers `/landing` with a 302 to `/`, and on a foreign vhost — which is
 * exactly where the `/landing` prefix is reached from — `/` is somebody else's application. The
 * browser would be sent from the landing page to qits-ci's SPA. Rendering the component leaves the
 * URL alone.
 *
 * It also makes this application indifferent to whether the edge forwards the prefix verbatim or
 * strips it, which is one fewer thing that has to be true for the front door to work.
 *
 * `ShellLayout` is the root route component, so the chrome survives navigation and only the outlet
 * beneath it changes. `qitsSignedInGuard` sends a visitor who holds no token to sign in (`@qits/angular`'s
 * bearer sign-in, `app.config.ts`), back to the page they asked for.
 *
 * The work section: `projects/<slug>/work` is `WorkLayout`, a row of tabs over its pages
 * (`refinement`, `schedule`, `in-progress`, `acceptance`, `archive`, `orphaned`, `workers`). An item's page is at
 * `work/detail/<qualified id>`, so an id can never be taken for a tab; it sits outside the layout,
 * with no tabs, and its refinement room at `work/detail/<qualified id>/refinement`
 * (`RefinementRoomPage`, qits-3086), its view in `?tab=`. `/work` opens `in-progress` by a `redirectTo`, not a page as at the root: the
 * redirect happens before the URL is written, so `/work` never enters the history and Back has
 * nothing to bounce on, and the server answers `/work` with a 302 instead of rendering an empty
 * page.
 *
 * A new epic or ticket is filed at `work/create` (`WorkCreatePage`, epic qits-888), its
 * query filling the form (an idea's Create epic / Create ticket names the idea as `inspiredBy`).
 *
 * A project's ideas (epic qits-888) are at `projects/<slug>/ideas` (`ProjectIdeasPage`), a new one
 * at `ideas/create` (`IdeaCreatePage`), one idea at `ideas/detail/<idea id>` (`IdeaPage`, in the
 * work section's `detail` scheme so an id can never be taken for `create`) and its edit at
 * `ideas/detail/<idea id>/edit` (`IdeaEditPage`).
 *
 * The Releases section (qits-2482): `projects/<slug>/releases` is a parent with no component, its
 * pages its children: Requests, Builds and Flaky tests. `/releases` opens `requests` by a relative
 * `redirectTo`. The old addresses (`release-requests/…`, `ci/…`) redirect to theirs below
 * `releases/`, one redirect per page (`movedTo`), so the child path and the query are kept.
 *
 * A project's release requests are at `projects/<slug>/releases/requests` (`ReleaseRequestsPage`),
 * one request at `releases/requests/<requestId>` (`ReleaseRequestPage`).
 *
 * A project's builds are at `projects/<slug>/releases/builds` (`ProjectBuildsPage`, qits-3953): every
 * step run of its release requests in the order they run, filtered by `?state=`, `?repository=` and
 * `?request=`; one step with its log at `releases/builds/<stepRunId>` (`BuildStepPage`).
 *
 * The open issues of all projects and the delivery desk's trigger messages are at `desk`
 * (`DeskPage`, epic qits-1604); the old `projects/<slug>/desk` redirects there (qits-5417).
 *
 * A repository's docs are at `projects/<slug>/repositories/<repo>/docs` (`RepositoryDocsPage`,
 * qits-2336, moved there by qits-2486, which removed the project's Docs section): the sites whose
 * newest version it published, narrowed by `?section=`. One site is read at
 * `repositories/<repo>/docs/<site>[/-/<version>]` (`DocsReaderPage`, qits-2337): the site spans
 * segments, so `docs/:site`, `docs/:site/-/:version` and `docs/**` all render it, and it parses the
 * site and the version off the URL. The old `docs/…` addresses redirect.
 *
 * A project's events are at `projects/<slug>/events` (`ProjectEventsPage`, qits-2312), one event
 * at `events/<event id>` (`ProjectEventPage`, qits-2338): its facts, its payload and its chain,
 * a detail page with no sidebar entry of its own.
 *
 * The Observability section (qits-2313): `projects/<slug>/observability` is a parent with no
 * component, its pages its children; `/observability` opens `rules` (`ObservabilityRulesPage`,
 * qits-3215: the project's metric rules, what is not OK first), unless its query narrows the logs
 * (an old `/observability?source=_service/qits-ci` link), which lands on `logs`
 * (`ObservabilityLogsPage`, the telemetry buffer's log lines, every source merged, qits-2534) with
 * the query kept (`observabilityLanding`). `rules/<repository>/<ruleId>`
 * (`ObservabilityRulePage`) is one rule, its repository by name; an older link's repository id is
 * replaced by the name (`repositoryIdToName`, qits-4893). The section answers a project's id in place of its slug
 * (`projectIdToSlug`): qits-observability links its ISSUEs to `/projects/<projectId>/observability/
 * rules/…`, and the guard replaces the id with the slug. `errors`
 * (`ObservabilityErrorsPage`, qits-2538) is the stored error issues, `errors/<fingerprint>`
 * (`ObservabilityErrorPage`) one of them;
 * `metrics` (`ObservabilityMetricsPage`, qits-2340) the latest value of each of its metric series;
 * `memory` (`ObservabilityMemoryPage`, qits-3830) each service's container memory against its limit;
 * `traces` (`ObservabilityTracesPage`, qits-2342) its traces, grouped by path.
 * `slow-spans` is no page any more (qits-2536): it redirects to `traces` with the floor the Slow
 * spans page opened on (`threshold=500`) slowest first (`sort=duration`), keeping `source`,
 * `service` and `since` (`slowSpansToTraces`).
 * `traces/<traceId>` (`ObservabilityTracePage`, qits-2343, `?source=`) one of its traces as a
 * waterfall, reached from a trace id on the Traces, Errors and Logs pages.
 *
 * The Deployments section (qits-2315): `projects/<slug>/deployments` is a parent with no
 * component, like Observability; `/deployments` opens `requests` (`DeploymentRequestsPage`, the
 * project's deployment requests, pending and completed) by a relative `redirectTo`.
 * `requests/by-release/<repository>/<version>` (`DeploymentRequestsByReleasePage`, qits-2323) is the
 * requests one release produced, its variants' included (the repository by name, an older link's id
 * replaced by it): one opens its page in its place, several
 * are a table, none says why. It is declared before `requests/<requestId>`
 * (`DeploymentRequestPage`, qits-2322, one request); the sidebar keeps Requests current below both.
 *
 * A repository's maintenance is two of its pages (qits-2489, which removed the project's
 * Maintenance section): `components/<repo>/depends-on` (`RepositoryDependsOnPage`, its pins) and
 * `components/<repo>/dependents` (`RepositoryDependentsPage`, who embeds what it publishes, what
 * is downstream of it and its releases). How far one release got is at `adoption/<version>`
 * (`RepositoryAdoptionPage`, qits-2333), a detail page below the two. The bump pages
 * (`bumps/<bumpId>` and its old address `maintenance/bumps/<bumpId>`) are gone (qits-4336): their
 * source, qits-maintenance's bump table, is no longer written. The old `maintenance/…` addresses
 * are entry points, where qits-maintenance-frontend's `DependenciesRedirect` hands off:
 * `maintenance`, `maintenance/dependencies` and `maintenance/artifacts` open the Components (the
 * query dropped), `maintenance/repositories/<name>` the repository's Depends on and
 * `maintenance/adoption/<repository>/<version>` its adoption page (`movedTo`).
 *
 * The agents of all projects (epic qits-1681; they are no project's since qits-5418): `agents`
 * lists the ACTIVE agents and, under a Workspaces heading, the slots (`AgentsPage`); `agents/<agent id>` is one agent (`AgentLayout`): a layout, whose
 * children are the agent's tabs (`chat`, `AgentChatPage`; `files`, `AgentFilesPage`; `terminal`,
 * `AgentTerminalPage`), with an empty default. `workspaces/<slot id>` is one slot
 * (`WorkspaceSlotPage`). Their old addresses below a project (`releases/agents/…`, `agents/…`,
 * `workspaces/…`) redirect. A work item's old agent
 * address, `work/detail/<qualified id>/agent[/<tab>]`, where the Workspace links on cards and on the
 * item's page still lead, is `WorkAgentLayout`: it finds the item's ACTIVE agent and goes to its
 * page on the same tab, or to the item. This app has no runners page of its own (epic qits-1481):
 * the execution targets a slot is placed on are qits-system's, listed on the System section's
 * Targets page (`system/targets`, qits-2351), which the Agents page's Targets link opens.
 *
 * The Network access page (epic qits-1977) is at `network-access` (`NetworkAccessPage`): the
 * platform's peers, nodes and private edge, and Add device, with no project open. qits-2361 moved
 * it to qits-network-access' own frontend; qits-3060 brought it back, as the platform is reached
 * from inside it, where this app answers (epic qits-3038). The old `onboarding` leads there (qits-5483).
 *
 * The Nodes pages (qits-5015, epic qits-4986) are a UI of their own in the heading's menu, with their
 * own sidebar: `nodes` (`NodesPage`) the private network's nodes and connections, `nodes/<node>`
 * (`NodePage`) one of them, `nodes/-/add` (`NodeAddPage`) the invite of a new one,
 * `nodes/-/services` (`NodeServicesPage`, qits-5769) the services in the Docker swarms of the nodes,
 * `nodes/-/services/<id>` (`NodeServicePage`) one of them and `nodes/-/orphans` (`NodeOrphansPage`,
 * qits-5341) the containers, volumes and services nobody has a placement for. `-` can be no node's name, and the routes are declared before `nodes/:node`.
 *
 * The Public page (qits-5261) is a UI of its own in the same menu: `public` (`PublicPage`), what the
 * platform's public ingress serves, by public host.
 *
 * An artifact's page is below the repository that publishes it (qits-2477, which removed the root
 * Artifacts section of qits-2316, its store pages and the cleanup page of qits-2329):
 * `projects/<slug>/repositories/<repo>/artifacts/<store>/<kind>/<name>`, `<store>` one of
 * qits-artifacts' store repositories and the name one segment (`%2F` for a slash): `images/<image>`
 * (`ArtifactsImagePage`, qits-2324), `daemons/<daemon>` (qits-2327), `maven-packages/<coordinate>`
 * (qits-2325, `groupId:artifactId`), `docs/<site>` (qits-2328) and `packages/<package>`
 * (qits-2326). The old `artifacts/repositories/<store>/<kind>/<name>` addresses, which
 * qits-artifacts-frontend still hands off to, stay entries of the same pages; every other old
 * `artifacts/…` address opens the front door.
 *
 * The System section (qits-2344) is at `system/swarm/services` (`SwarmServicesPage`): the services
 * of the one swarm qits-system runs on, with a state derived from their replicas, reached from the
 * root sidebar with no project open. `system` and `system/swarm` redirect to it by a relative
 * `redirectTo`; it is an entry point, where qits-system-frontend's old `swarm/services` hands off.
 * `system/swarm/nodes` (`SwarmNodesPage`, qits-2346) is the same swarm's nodes, an entry point too,
 * where the old `swarm/nodes` hands off. `system/swarm/configs` (`SwarmConfigsPage`, qits-2348) is
 * its configs, with their labels and docker's own created/updated text, an entry point too, where
 * the old `swarm/configs` hands off. `system/swarm/secrets` (`SwarmSecretsPage`, qits-2350) is
 * its secrets, never a value, each with the services whose spec references it, an entry point too,
 * where the old `swarm/secrets` hands off. `system/targets` (`SystemTargetsPage`, qits-2351) is
 * qits-system's execution targets, each with its slots, sign-ins, health and leases, and the
 * writes that declare, edit, commission and delete them; an entry point too, where the old
 * `targets` hands off. `system/signing-keys` (`SystemSigningKeysPage`, qits-4182) is qits-release's
 * Android signing key: its fingerprint, Generate while none exists, Export with a confirmation.
 * `system/egress/secrets` (`SystemEgressSecretsPage`, qits-5777) is qits-egress's declared secrets:
 * live status, open issue, prefilled token link, single-statement CLI command, and admin
 * stored-secret probe, with `#<SECRET>` highlighting its entry.
 * Below the root sidebar's System, its pages are listed while the section is
 * open (Services, Nodes, Configs, Secrets, Targets, Signing keys, Egress secrets); qits-2345…qits-2356 add the section's other
 * pages under `system/...`, qits-2347…qits-2356 each with its own entry there.
 * `system/swarm/services/<id>` (`SwarmServicePage`, qits-2345) is one service of that swarm, by
 * its name or id: its facts, rollout, environment keys, labels, mounts, networks and tasks; each
 * services row's name opens it, and it is an entry point too, where the old `swarm/services/:id`
 * hands off.
 * `system/swarm/nodes/<id>` (`SwarmNodeLayout`, qits-2347) is one node of that swarm, by its id:
 * its status, availability and manager status, facts, labels and the tasks swarm placed on it; each
 * nodes row's hostname opens it, the sidebar keeps Nodes current on it, and it is an entry point
 * too, where the old `swarm/nodes/:id` hands off. It is a layout (qits-2354): its four resource
 * tabs (`NODE_TABS`: containers, images, volumes, networks) come as its child routes
 * (qits-2352…qits-2355); the bare URL shows the node alone, with no redirect to a tab.
 * `system/swarm/nodes/<id>/containers` (`SwarmNodeContainersPage`, qits-2352) is its first tab:
 * the containers of the node qits-system runs on (none read for another node), Running by default,
 * with each one's log tail; an entry point, where the old `swarm/nodes/:id/containers` hands off.
 * `system/swarm/nodes/<id>/images` (`SwarmNodeImagesPage`, qits-2353) is that node's Images tab:
 * the images the node holds (local to the node qits-system runs on; another node shows a note and
 * is not read), with the containers using each and their total size; an entry point too, where the
 * old `swarm/nodes/:id/images` hands off.
 * `system/swarm/nodes/<id>/volumes` (`SwarmNodeVolumesPage`, qits-2355) is the node's Volumes tab:
 * the volumes of the node qits-system runs on, the unused ones marked, the anonymous ones hidden
 * unless `?anonymous=1`; an entry point too, where the old node volumes tab hands off.
 * `system/swarm/nodes/<id>/networks` (`SwarmNodeNetworksPage`, qits-2354) is the node's Networks
 * tab: the docker networks of the node qits-system runs on (another node is not read), an entry
 * point too, where the old `swarm/nodes/:id/networks` hands off.
 * `system/swarm/configs/<id>` (`SwarmConfigPage`, qits-2349) is one config of that swarm, by its
 * id or name: its id, exact created and updated instants, labels and its data verbatim (a note
 * for a binary or an empty config); each configs row's name opens it, the sidebar keeps Configs
 * current on it, and it is an entry point too, where the old `swarm/configs/:id` hands off.
 * `system/terminals/<id>` (`SystemTerminalPage`, qits-2356) is one exec terminal in a container of
 * the node qits-system runs on, opened by a running row's `bash`/`sh` on the Containers tab: its
 * screen on the terminal's socket, Terminate, and a note once the terminal is gone (a 404); the
 * back link leads to `?node=`'s containers, else the nodes, the sidebar keeps Nodes current on it,
 * and it is an entry point too, where the old `terminals/:id` hands off.
 *
 * The Mirror section (qits-2357) is reached from the root sidebar with no project open; `mirror`
 * redirects by a relative `redirectTo` to its Caches page (qits-2479, below). `mirror/upstreams`
 * (`MirrorUpstreamsPage`) is the image registries qits-mirror's pull-through cache fronts; it is
 * an entry point, where qits-mirror-frontend's old `upstreams` hands off. One cache root's contents are at
 * `mirror/repositories/:repository` (`MirrorRepositoryPage`, qits-2358), an entry point too, where
 * the old `repositories/:repository` hands off. Every cache root is listed at `mirror/repositories`
 * (`MirrorRepositoriesPage`, qits-2471), an entry point where the old root route hands off.
 *
 * The Orchestrator section (qits-2359) is at `orchestrator/processes/<kind>`
 * (`OrchestratorProcessPage`): one of qits-orchestrator's technical processes, its latest runs,
 * one run's steps by dependency depth and one step's call, reached from the root sidebar with no
 * project open. The shown run and the open step are the query (`?run=`, `?step=`), so a run is an
 * address. `orchestrator` and `orchestrator/processes` redirect to `processes/gc` (the first of
 * the sidebar's processes: gc, scan and sbom-check since qits-2490); it is an entry point, where qits-orchestrator-frontend's old `''` and `processes/:kind`
 * hand off.
 *
 * The Toggles section (qits-2704) is at `toggles` (`TogglesPage`): qits-toggles' declared feature
 * toggles, each with its ordered rules in brief, reached from the root sidebar with no project open.
 * One toggle's rule editor is at `toggles/:slug` (`TogglePage`), opened from the list
 * (`open-toggle`). Neither page creates a toggle: a toggle exists by its declaration in
 * qits-toggles-service's code.
 *
 * The IdP admin section (qits-2481) is at `idp/clients`, `idp/users` and `idp/devices`
 * (`IdpClientsPage`, `IdpUsersPage`, `IdpDevicesPage`): the idp's own admin pages
 * (qits-idp-frontend), each in a frame filling the main slot (`IdpFrame`), reached from the root
 * sidebar with no project open. `idp` redirects to `idp/clients`.
 *
 * `auth/callback` is where the sign-in comes back to (`@qits/angular`'s `qitsAuthCallbackRoute`, the
 * one callback page: `app.config.ts` passes `callbackRoute: false`); it sits first and outside the
 * shell, so the guard does not run on it and the catch-all never takes it.
 */
/**
 * A redirect to `path` from the app's root, each `:param` filled from the old address, the query
 * and fragment kept (qits-2567). A function, not a string: the server renderer resolves a string
 * `redirectTo` on its own, and for a route path of more than one segment it joins the target to
 * the route's parent and leaves its `:param`s as they are, so `projects/:slug/agents` answered
 * `/projects/qits/projects/:slug/releases/agents`. A function runs in the router on both sides.
 */
export function movedTo(path: string): RedirectFunction {
  return ({ params, queryParams, fragment }) =>
    inject(Router).createUrlTree(
      [
        '/',
        ...path
          .split('/')
          .map((part) => (part.startsWith(':') ? String(params[part.slice(1)]) : part)),
      ],
      { queryParams, fragment: fragment ?? undefined },
    );
}

/**
 * A redirect to `path` from the app's root, each `:param` filled from the old address, the query
 * and fragment dropped: the page they narrowed is gone (qits-2489, the Maintenance section's
 * listings to the Components).
 */
export function replacedBy(path: string): RedirectFunction {
  return ({ params }) =>
    inject(Router).createUrlTree([
      '/',
      ...path
        .split('/')
        .map((part) => (part.startsWith(':') ? String(params[part.slice(1)]) : part)),
    ]);
}

/**
 * Redirects from an old section's addresses to its new ones, one per page below it (`''` is the
 * section itself): `redirects('a', 'b', ['', ':id'])` sends `a` to `b` and `a/<id>` to `b/<id>`,
 * keeping the query (`movedTo`). Each is an entry point: no link of this app leads to an old
 * address, only bookmarks and links from outside do.
 */
function redirects(from: string, to: string, pages: readonly string[]): Routes {
  const join = (base: string, page: string) => (page ? `${base}/${page}` : base);
  return pages.map((page) => ({
    path: join(from, page),
    pathMatch: 'full',
    data: { qitsEntry: true },
    redirectTo: movedTo(join(to, page)),
  }));
}

/**
 * The old Slow spans page's address (qits-2536): the Traces page at the floor Slow spans opened on
 * (500 ms), slowest first, keeping the old link's `source`, `service` and `since`. A tree, not a
 * string: a string redirect keeps the old query whole and drops its own.
 */
export const slowSpansToTraces: RedirectFunction = ({ params, queryParams }) => {
  const kept: Record<string, string> = { threshold: '500', sort: 'duration' };
  for (const key of ['source', 'service', 'since']) {
    const value: unknown = queryParams[key];
    if (typeof value === 'string' && value) kept[key] = value;
  }
  return inject(Router).createUrlTree(
    ['/projects', String(params['slug']), 'observability', 'traces'],
    { queryParams: kept },
  );
};

/** The query names the Logs page reads: an old Observability link carrying one lands there. */
const LOGS_QUERY = ['source', 'service', 'level', 'q', 'since', 'traceId', 'fingerprint'];

/**
 * The Observability section's own address (qits-3215): the Rules page, its landing, or the Logs
 * page when the query narrows the logs (the section's landing until qits-3215, so an old
 * `/observability?source=…` link still shows that source's logs). The query is kept either way.
 */
export const observabilityLanding: RedirectFunction = ({ params, queryParams, fragment }) => {
  const logs = LOGS_QUERY.some((key) => queryParams[key] !== undefined);
  return inject(Router).createUrlTree(
    ['/projects', String(params['slug']), 'observability', logs ? 'logs' : 'rules'],
    { queryParams, fragment: fragment ?? undefined },
  );
};

export const routes: Routes = [
  qitsAuthCallbackRoute,
  {
    path: '',
    loadComponent: () => import('$layout/shell/shell.layout').then((m) => m.ShellLayout),
    canActivate: [qitsSignedInGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./routes/root.page').then((m) => m.RootPage),
        // An entry point (qits-2049): the app's front door, entered from outside whatever leads here.
        data: { qitsEntry: true },
      },
      {
        path: 'projects',
        loadComponent: () =>
          import('./routes/projects/project-picker.page').then((m) => m.ProjectPickerPage),
      },
      {
        path: 'projects/:slug',
        loadComponent: () =>
          import('./routes/projects/[slug]/project.page').then((m) => m.ProjectPage),
      },
      {
        path: 'projects/:slug/work/detail/:id',
        loadComponent: () =>
          import('./routes/projects/[slug]/work/detail/[id]/work-item.page').then(
            (m) => m.WorkItemPage,
          ),
      },
      {
        // The item's refinement room (qits-3086): the address names the item, never the room.
        path: 'projects/:slug/work/detail/:id/refinement',
        loadComponent: () =>
          import('./routes/projects/[slug]/work/detail/[id]/refinement/refinement-room.page').then(
            (m) => m.RefinementRoomPage,
          ),
      },
      {
        // The item's old agent address: leads to its ACTIVE agent's page, on the same tab.
        path: 'projects/:slug/work/detail/:id/agent',
        loadComponent: () =>
          import('./routes/projects/[slug]/work/detail/[id]/agent/work-agent.layout').then(
            (m) => m.WorkAgentLayout,
          ),
        children: [
          { path: '', children: [] },
          {
            path: ':tab',
            children: [],
            // An entry point (qits-2049): the old address qits-projects-frontend's `agentAddress`
            // and bookmarks still link; no outcome of this app leads here.
            data: { qitsEntry: true },
          },
        ],
      },
      {
        // Outside the layout like an item's page, and before it, so `create` is never a tab.
        path: 'projects/:slug/work/create',
        loadComponent: () =>
          import('./routes/projects/[slug]/work/create/work-create.page').then(
            (m) => m.WorkCreatePage,
          ),
      },
      {
        path: 'projects/:slug/ideas',
        loadComponent: () =>
          import('./routes/projects/[slug]/ideas/project-ideas.page').then(
            (m) => m.ProjectIdeasPage,
          ),
      },
      {
        path: 'projects/:slug/ideas/create',
        loadComponent: () =>
          import('./routes/projects/[slug]/ideas/create/idea-create.page').then(
            (m) => m.IdeaCreatePage,
          ),
      },
      {
        path: 'projects/:slug/ideas/detail/:ideaId',
        loadComponent: () =>
          import('./routes/projects/[slug]/ideas/detail/[ideaId]/idea.page').then(
            (m) => m.IdeaPage,
          ),
      },
      {
        path: 'projects/:slug/ideas/detail/:ideaId/edit',
        loadComponent: () =>
          import('./routes/projects/[slug]/ideas/detail/[ideaId]/edit/idea-edit.page').then(
            (m) => m.IdeaEditPage,
          ),
      },
      {
        path: 'projects/:slug/work',
        loadComponent: () =>
          import('./routes/projects/[slug]/work/work.layout').then((m) => m.WorkLayout),
        children: [
          // A redirect, not a page like the root's `RootPage`: see "The work section" above.
          { path: '', pathMatch: 'full', redirectTo: 'in-progress' },
          {
            path: 'refinement',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/refinement/work-refinement.page').then(
                (m) => m.WorkRefinementPage,
              ),
          },
          {
            path: 'schedule',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/schedule/work-schedule.page').then(
                (m) => m.WorkSchedulePage,
              ),
          },
          {
            path: 'in-progress',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/in-progress/work-in-progress.page').then(
                (m) => m.WorkInProgressPage,
              ),
          },
          {
            path: 'acceptance',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/acceptance/work-acceptance.page').then(
                (m) => m.WorkAcceptancePage,
              ),
          },
          {
            path: 'archive',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/archive/work-archive.page').then(
                (m) => m.WorkArchivePage,
              ),
          },
          {
            // qits-projects' issue about orphaned work links to this address (qits-5036).
            path: 'orphaned',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/orphaned/work-orphaned.page').then(
                (m) => m.WorkOrphanedPage,
              ),
          },
          {
            // The platform's workers and their queue (qits-5552): the same below every project.
            path: 'workers',
            loadComponent: () =>
              import('./routes/projects/[slug]/work/workers/work-workers.page').then(
                (m) => m.WorkWorkersPage,
              ),
          },
        ],
      },
      {
        // The Releases section (qits-2482): no component of its own, one route per page. Its own
        // address opens Requests by a relative `redirectTo`, which keeps the query.
        path: 'projects/:slug/releases',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'requests' },
          {
            path: 'requests',
            loadComponent: () =>
              import('./routes/projects/[slug]/releases/requests/release-requests.page').then(
                (m) => m.ReleaseRequestsPage,
              ),
          },
          {
            path: 'requests/:requestId',
            // A request's UUID in place of its qualified id (older links) is replaced.
            canActivate: [releaseRequestIdToQualifiedId],
            loadComponent: () =>
              import('./routes/projects/[slug]/releases/requests/[requestId]/release-request.page').then(
                (m) => m.ReleaseRequestPage,
              ),
          },
          {
            path: 'builds',
            loadComponent: () =>
              import('./routes/projects/[slug]/releases/builds/project-builds.page').then(
                (m) => m.ProjectBuildsPage,
              ),
          },
          {
            path: 'builds/:stepRunId',
            loadComponent: () =>
              import('./routes/projects/[slug]/releases/builds/[stepRunId]/build-step.page').then(
                (m) => m.BuildStepPage,
              ),
          },
          {
            path: 'flaky-tests',
            loadComponent: () =>
              import('./routes/projects/[slug]/releases/flaky-tests/flaky-tests.page').then(
                (m) => m.FlakyTestsPage,
              ),
          },
        ],
      },
      // The old addresses before the Releases section (qits-2482): one redirect per depth, so
      // child paths and the query are kept.
      ...redirects('projects/:slug/release-requests', 'projects/:slug/releases/requests', [
        '',
        ':requestId',
      ]),
      // The agents and their workspaces are no project's (qits-5418): every address they had below one.
      ...redirects('projects/:slug/releases/agents', 'agents', ['', ':agentId', ':agentId/:tab']),
      ...redirects('projects/:slug/agents', 'agents', ['', ':agentId', ':agentId/:tab']),
      {
        path: 'projects/:slug/workspaces',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: movedTo('agents'),
      },
      {
        path: 'projects/:slug/workspaces/:slotId',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: movedTo('workspaces/:slotId'),
      },
      {
        path: 'agents',
        loadComponent: () => import('./routes/agents/agents.page').then((m) => m.AgentsPage),
      },
      {
        path: 'agents/:agentId',
        loadComponent: () =>
          import('./routes/agents/[agentId]/agent.layout').then((m) => m.AgentLayout),
        // The agent's tabs (`AGENT_TABS`); the bare URL is its Overview.
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./routes/agents/[agentId]/agent-overview.page').then(
                (m) => m.AgentOverviewPage,
              ),
          },
          {
            path: 'chat',
            loadComponent: () =>
              import('./routes/agents/[agentId]/chat/agent-chat.page').then((m) => m.AgentChatPage),
          },
          {
            path: 'files',
            loadComponent: () =>
              import('./routes/agents/[agentId]/files/agent-files.page').then(
                (m) => m.AgentFilesPage,
              ),
          },
          {
            path: 'terminal',
            loadComponent: () =>
              import('./routes/agents/[agentId]/terminal/agent-terminal.page').then(
                (m) => m.AgentTerminalPage,
              ),
          },
        ],
      },
      {
        path: 'workspaces/:slotId',
        loadComponent: () =>
          import('./routes/workspaces/[slotId]/workspace-slot.page').then(
            (m) => m.WorkspaceSlotPage,
          ),
      },
      {
        // The Desk is the platform's, not a project's (qits-5417).
        path: 'projects/:slug/desk',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: movedTo('desk'),
      },
      {
        path: 'desk',
        loadComponent: () => import('./routes/desk/desk.page').then((m) => m.DeskPage),
      },
      {
        path: 'projects/:slug/components',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/project-repositories.page').then(
            (m) => m.ProjectRepositoriesPage,
          ),
      },
      {
        // One repository's page (qits-2478): its own pages and the artifacts it publishes.
        path: 'projects/:slug/components/:repo',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/repository.page').then(
            (m) => m.RepositoryPage,
          ),
      },
      {
        // A repository's Artifacts (qits-2492): what it publishes.
        path: 'projects/:slug/components/:repo/artifacts',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/repository-artifacts.page').then(
            (m) => m.RepositoryArtifactsPage,
          ),
      },
      {
        // A repository's release requests (qits-2506), and one of them under the repository.
        path: 'projects/:slug/components/:repo/release-requests',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/release-requests/repository-release-requests.page').then(
            (m) => m.RepositoryReleaseRequestsPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/release-requests/:requestId',
        // A request's UUID in place of its qualified id (older links) is replaced.
        canActivate: [releaseRequestIdToQualifiedId],
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/release-requests/[requestId]/repository-release-request.page').then(
            (m) => m.RepositoryReleaseRequestPage,
          ),
      },
      {
        // A repository's CLI/landing feature parity (qits-3721): its entries and their actions.
        path: 'projects/:slug/components/:repo/parity',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/parity/repository-parity.page').then(
            (m) => m.RepositoryParityPage,
          ),
      },
      {
        // What a repository depends on (qits-2489): its pins and recent bumps.
        path: 'projects/:slug/components/:repo/depends-on',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/depends-on/repository-depends-on.page').then(
            (m) => m.RepositoryDependsOnPage,
          ),
      },
      {
        // Who depends on a repository (qits-2489): dependents, downstream and its releases.
        path: 'projects/:slug/components/:repo/dependents',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/dependents/repository-dependents.page').then(
            (m) => m.RepositoryDependentsPage,
          ),
      },
      {
        // How far one release got (qits-2333), a detail page below Dependents.
        path: 'projects/:slug/components/:repo/adoption/:version',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/adoption/[version]/repository-adoption.page').then(
            (m) => m.RepositoryAdoptionPage,
          ),
      },
      // An artifact's page (qits-2324…qits-2328, under its repository since qits-2477):
      // `artifacts/<store>/<kind>/<name>`, `<store>` the artifact store's repository (`qits`,
      // `npm`, `maven`, `daemons`, `docs`) and the name one segment (a slash rides as %2F).
      {
        path: 'projects/:slug/components/:repo/artifacts/:store/images/:image',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/images/[image]/artifacts-image.page').then(
            (m) => m.ArtifactsImagePage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/artifacts/:store/daemons/:daemon',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/daemons/[daemon]/artifacts-daemon.page').then(
            (m) => m.ArtifactsDaemonPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/artifacts/:store/maven-packages/:coordinate',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/maven-packages/[coordinate]/artifacts-maven-package.page').then(
            (m) => m.ArtifactsMavenPackagePage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/artifacts/:store/docs/:site',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/docs/[site]/artifacts-docs-site.page').then(
            (m) => m.ArtifactsDocsSitePage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/artifacts/:store/packages/:package',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/packages/[package]/artifacts-npm-package.page').then(
            (m) => m.ArtifactsNpmPackagePage,
          ),
      },
      {
        // A repository's docs (qits-2336, here since qits-2486), and one site's reader (qits-2337):
        // one page under three addresses, as before: `docs/:site[/-/:version]` (this app's links,
        // the site one segment) and `docs/**` (the site split); it reads both off the URL.
        path: 'projects/:slug/components/:repo/docs',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/docs/repository-docs.page').then(
            (m) => m.RepositoryDocsPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/docs/:site',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/docs/[site]/docs-reader.page').then(
            (m) => m.DocsReaderPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/docs/:site/-/:version',
        // eslint-disable-next-line qits/route-matches-directory -- the version is read off the URL by the site's page
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/docs/[site]/docs-reader.page').then(
            (m) => m.DocsReaderPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/docs/**',
        // A site split over segments: only its full URL, from outside, leads here.
        data: { qitsEntry: true },
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/docs/[site]/docs-reader.page').then(
            (m) => m.DocsReaderPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/ui-builder',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/ui-builder/ui-builder.page').then(
            (m) => m.UiBuilderPage,
          ),
      },
      {
        // What each UI interaction of a component sets off (qits-3318), `?interaction=` opening one.
        path: 'projects/:slug/components/:repo/userflows/traces',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/userflows/traces/userflow-traces.page').then(
            (m) => m.UserflowTracesPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/contracts',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/contracts/contracts.page').then(
            (m) => m.ContractsPage,
          ),
      },
      {
        // The outbound calls the bundle excludes (qits-3877), before `:state` so it wins.
        path: 'projects/:slug/components/:repo/contracts/excluded',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/contracts/excluded/excluded-calls.page').then(
            (m) => m.ExcludedCallsPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/contracts/:state',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/contracts/[state]/contract-state.page').then(
            (m) => m.ContractStatePage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/entities',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/entities/entities.page').then(
            (m) => m.EntitiesPage,
          ),
      },
      {
        // A repository's code (qits-3051, from qits-githost-frontend): the tree and a file at a
        // rev (`?branch=`, `?tag=` or `?commit=`), a branch's commits, and one commit.
        path: 'projects/:slug/components/:repo/code',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/code/repository-code.page').then(
            (m) => m.RepositoryCodePage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/commits',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/commits/repository-commits.page').then(
            (m) => m.RepositoryCommitsPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/commits/:sha',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/commits/[sha]/repository-commit.page').then(
            (m) => m.RepositoryCommitPage,
          ),
      },
      {
        path: 'projects/:slug/components/:repo/entities/:entity',
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/entities/[entity]/entity.page').then(
            (m) => m.EntityPage,
          ),
      },
      // The old addresses before the Components section (qits-2491), as for Releases above.
      ...redirects('projects/:slug/repositories', 'projects/:slug/components', [
        '',
        ':repo',
        ':repo/artifacts',
        ':repo/docs',
        ':repo/docs/:site',
        ':repo/docs/:site/-/:version',
        ':repo/release-requests',
        ':repo/release-requests/:requestId',
        ':repo/ui-builder',
        ':repo/contracts',
        ':repo/contracts/:state',
        ':repo/entities',
        ':repo/entities/:entity',
      ]),
      {
        // The Deployments section (qits-2315): no layout of its own, one page per view.
        path: 'projects/:slug/deployments',
        children: [
          // Relative, as the Observability section's: see "The Deployments section".
          { path: '', pathMatch: 'full', redirectTo: 'requests' },
          {
            path: 'requests',
            loadComponent: () =>
              import('./routes/projects/[slug]/deployments/requests/deployment-requests.page').then(
                (m) => m.DeploymentRequestsPage,
              ),
          },
          {
            // One release's requests (qits-2323), before `requests/:requestId`.
            path: 'requests/by-release/:repoId/:version',
            // A repository's id in place of its name (older links) is replaced.
            canActivate: [repositoryIdToName('repoId')],
            loadComponent: () =>
              import('./routes/projects/[slug]/deployments/requests/by-release/[repoId]/[version]/deployment-requests-by-release.page').then(
                (m) => m.DeploymentRequestsByReleasePage,
              ),
          },
          {
            // One request (qits-2322); the sidebar keeps Requests current below it.
            path: 'requests/:requestId',
            loadComponent: () =>
              import('./routes/projects/[slug]/deployments/requests/[requestId]/deployment-request.page').then(
                (m) => m.DeploymentRequestPage,
              ),
          },
        ],
      },
      {
        // The Observability section (qits-2313): no layout of its own, one page per view.
        path: 'projects/:slug/observability',
        // A project's id in place of its slug (qits-observability's ISSUE links) is replaced.
        canActivate: [projectIdToSlug],
        children: [
          // Rules, or Logs for an old link narrowing the logs: see "The Observability section".
          { path: '', pathMatch: 'full', redirectTo: observabilityLanding },
          {
            // The project's metric rules (qits-3215), the section's landing.
            path: 'rules',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/rules/observability-rules.page').then(
                (m) => m.ObservabilityRulesPage,
              ),
          },
          {
            // One metric rule (qits-3215), a detail page: the sidebar keeps Rules current.
            path: 'rules/:repositoryId/:ruleId',
            // A repository's id in place of its name (older ISSUE links) is replaced.
            canActivate: [repositoryIdToName('repositoryId')],
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/rules/[repositoryId]/[ruleId]/observability-rule.page').then(
                (m) => m.ObservabilityRulePage,
              ),
          },
          {
            path: 'logs',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/logs/observability-logs.page').then(
                (m) => m.ObservabilityLogsPage,
              ),
          },
          {
            path: 'errors',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/errors/observability-errors.page').then(
                (m) => m.ObservabilityErrorsPage,
              ),
          },
          {
            // One stored error issue (qits-2538), a detail page: the sidebar keeps Errors.
            path: 'errors/:fingerprint',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/errors/[fingerprint]/observability-error.page').then(
                (m) => m.ObservabilityErrorPage,
              ),
          },
          {
            path: 'metrics',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/metrics/observability-metrics.page').then(
                (m) => m.ObservabilityMetricsPage,
              ),
          },
          {
            // Each service's container memory against its limit (qits-3830).
            path: 'memory',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/memory/observability-memory.page').then(
                (m) => m.ObservabilityMemoryPage,
              ),
          },
          { path: 'slow-spans', data: { qitsEntry: true }, redirectTo: slowSpansToTraces },
          {
            path: 'traces',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/traces/observability-traces.page').then(
                (m) => m.ObservabilityTracesPage,
              ),
          },
          {
            // One trace of a source (qits-2343), a detail page: the sidebar keeps Observability.
            path: 'traces/:traceId',
            loadComponent: () =>
              import('./routes/projects/[slug]/observability/traces/[traceId]/observability-trace.page').then(
                (m) => m.ObservabilityTracePage,
              ),
          },
        ],
      },
      // The project's Docs section is gone (qits-2486): docs belong to the repository that
      // publishes them. Its addresses redirect: the section to the Components, a repository's
      // docs to `components/<repo>/docs`, and the reader (`DocsReadRedirectPage`) to the
      // reader under the site's publisher.
      {
        path: 'projects/:slug/docs',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: movedTo('projects/:slug/components'),
      },
      {
        path: 'projects/:slug/docs/repositories/:repo',
        data: { qitsEntry: true },
        redirectTo: movedTo('projects/:slug/components/:repo/docs'),
      },
      {
        path: 'projects/:slug/docs/read/:site',
        data: { qitsEntry: true },
        loadComponent: () =>
          import('./routes/projects/[slug]/docs/read/[site]/docs-read-redirect.page').then(
            (m) => m.DocsReadRedirectPage,
          ),
      },
      {
        path: 'projects/:slug/docs/read/:site/-/:version',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the version is read off the URL by the redirect page
        loadComponent: () =>
          import('./routes/projects/[slug]/docs/read/[site]/docs-read-redirect.page').then(
            (m) => m.DocsReadRedirectPage,
          ),
      },
      {
        path: 'projects/:slug/docs/read/**',
        data: { qitsEntry: true },
        loadComponent: () =>
          import('./routes/projects/[slug]/docs/read/[site]/docs-read-redirect.page').then(
            (m) => m.DocsReadRedirectPage,
          ),
      },
      {
        path: 'projects/:slug/events',
        loadComponent: () =>
          import('./routes/projects/[slug]/events/project-events.page').then(
            (m) => m.ProjectEventsPage,
          ),
      },
      {
        // One event (qits-2338), a detail page of the Events section.
        path: 'projects/:slug/events/:id',
        loadComponent: () =>
          import('./routes/projects/[slug]/events/[id]/project-event.page').then(
            (m) => m.ProjectEventPage,
          ),
      },
      // The project's Maintenance section is gone (qits-2489): a repository's maintenance is its
      // Depends on and Dependents. Its addresses are entry points (qits-maintenance-frontend's
      // `DependenciesRedirect` hands off to them), so each keeps resolving.
      {
        path: 'projects/:slug/maintenance',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: replacedBy('projects/:slug/components'),
      },
      {
        path: 'projects/:slug/maintenance/dependencies',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: replacedBy('projects/:slug/components'),
      },
      {
        path: 'projects/:slug/maintenance/artifacts',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: replacedBy('projects/:slug/components'),
      },
      {
        path: 'projects/:slug/maintenance/repositories/:name',
        data: { qitsEntry: true },
        redirectTo: movedTo('projects/:slug/components/:name/depends-on'),
      },
      {
        path: 'projects/:slug/maintenance/adoption/:repository/:version',
        data: { qitsEntry: true },
        redirectTo: movedTo('projects/:slug/components/:repository/adoption/:version'),
      },
      {
        path: 'projects/:slug/setup',
        loadComponent: () =>
          import('./routes/projects/[slug]/setup/project-setup.page').then(
            (m) => m.ProjectSetupPage,
          ),
      },
      {
        // A new repository (qits-3054, from qits-projects-frontend), reached from Setup and the
        // Components page.
        path: 'projects/:slug/setup/create-repository',
        loadComponent: () =>
          import('./routes/projects/[slug]/setup/create-repository/create-repository.page').then(
            (m) => m.CreateRepositoryPage,
          ),
      },
      {
        // The repositories the git host stores and no project names (qits-3051, from
        // qits-githost-frontend's own root page).
        path: 'projects/:slug/setup/orphaned-repositories',
        loadComponent: () =>
          import('./routes/projects/[slug]/setup/orphaned-repositories/orphaned-repositories.page').then(
            (m) => m.OrphanedRepositoriesPage,
          ),
      },
      // The Artifacts section (qits-2316) is gone (qits-2477): an artifact is reached from the
      // repository that publishes it. qits-artifacts-frontend still hands its old pages off to
      // `artifacts/repositories/<store>/<kind>/<name>`, so those stay entries of the same pages
      // (no repository named, so no back link); every other old address opens the front door.
      {
        path: 'artifacts/repositories/:store/images/:image',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the old address of a page below the repository
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/images/[image]/artifacts-image.page').then(
            (m) => m.ArtifactsImagePage,
          ),
      },
      {
        path: 'artifacts/repositories/:store/daemons/:daemon',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the old address of a page below the repository
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/daemons/[daemon]/artifacts-daemon.page').then(
            (m) => m.ArtifactsDaemonPage,
          ),
      },
      {
        path: 'artifacts/repositories/:store/maven-packages/:coordinate',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the old address of a page below the repository
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/maven-packages/[coordinate]/artifacts-maven-package.page').then(
            (m) => m.ArtifactsMavenPackagePage,
          ),
      },
      {
        path: 'artifacts/repositories/:store/docs/:site',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the old address of a page below the repository
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/docs/[site]/artifacts-docs-site.page').then(
            (m) => m.ArtifactsDocsSitePage,
          ),
      },
      {
        path: 'artifacts/repositories/:store/packages/:package',
        data: { qitsEntry: true },
        // eslint-disable-next-line qits/route-matches-directory -- the old address of a page below the repository
        loadComponent: () =>
          import('./routes/projects/[slug]/components/[repo]/artifacts/[store]/packages/[package]/artifacts-npm-package.page').then(
            (m) => m.ArtifactsNpmPackagePage,
          ),
      },
      { path: 'artifacts', pathMatch: 'full', redirectTo: '' },
      // Absolute: the server renderer resolves a relative target here to `/artifacts` (qits-2567).
      { path: 'artifacts/**', redirectTo: '/' },
      {
        // The System section (qits-2344): qits-system's one swarm, bound to no project. No front
        // page of its own yet: `/system` and `/system/swarm` open the swarm's services.
        path: 'system',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'swarm/services' },
          { path: 'swarm', pathMatch: 'full', redirectTo: 'swarm/services' },
          {
            path: 'swarm/services/:id',
            // An entry point (qits-2049): qits-system-frontend's old `swarm/services/:id` hands
            // off here with a full-document load (qits-2345); the services list links it too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/services/[id]/swarm-service.page').then(
                (m) => m.SwarmServicePage,
              ),
          },
          {
            path: 'swarm/services',
            // An entry point (qits-2049): qits-system-frontend's old `swarm/services` hands off
            // here with a full-document load, and its bookmarks follow; the sidebar's System
            // leads to `system`, which redirects here, Services below it names it (qits-2346),
            // and a service's page leads back.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/services/swarm-services.page').then(
                (m) => m.SwarmServicesPage,
              ),
          },
          {
            path: 'swarm/nodes',
            // An entry point (qits-2049, qits-2346): qits-system-frontend's old `swarm/nodes` hands
            // off here with a full-document load, and its bookmarks follow; Nodes below the
            // sidebar's System leads here too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/nodes/swarm-nodes.page').then((m) => m.SwarmNodesPage),
          },
          {
            path: 'swarm/nodes/:id',
            // An entry point (qits-2049): qits-system-frontend's old `swarm/nodes/:id` hands off
            // here with a full-document load (qits-2347); the nodes list links it too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/nodes/[id]/swarm-node.layout').then(
                (m) => m.SwarmNodeLayout,
              ),
            // The node's tabs (`NODE_TABS`, qits-2354) are added here, one child route each
            // (qits-2352 containers, qits-2353 images, qits-2355 volumes, qits-2354 networks); the
            // bare URL shows the node alone.
            children: [
              { path: '', children: [] },
              {
                // The node's Containers tab (qits-2352): every container on the node qits-system
                // runs on, filtered to the running ones, with each one's log tail. An entry point:
                // qits-system-frontend's old `swarm/nodes/:id/containers` hands off here.
                path: 'containers',
                data: { qitsEntry: true },
                loadComponent: () =>
                  import('./routes/system/swarm/nodes/[id]/containers/swarm-node-containers.page').then(
                    (m) => m.SwarmNodeContainersPage,
                  ),
              },
              {
                path: 'images',
                // An entry point (qits-2049): qits-system-frontend's old
                // `swarm/nodes/:id/images` hands off here with a full-document load (qits-2353).
                data: { qitsEntry: true },
                loadComponent: () =>
                  import('./routes/system/swarm/nodes/[id]/images/swarm-node-images.page').then(
                    (m) => m.SwarmNodeImagesPage,
                  ),
              },
              {
                path: 'volumes',
                // An entry point (qits-2355): qits-system-frontend's node volumes tab hands off here.
                data: { qitsEntry: true },
                loadComponent: () =>
                  import('./routes/system/swarm/nodes/[id]/volumes/swarm-node-volumes.page').then(
                    (m) => m.SwarmNodeVolumesPage,
                  ),
              },
              {
                path: 'networks',
                // An entry point (qits-2049, qits-2354): qits-system-frontend's old
                // `swarm/nodes/:id/networks` hands off here with a full-document load.
                data: { qitsEntry: true },
                loadComponent: () =>
                  import('./routes/system/swarm/nodes/[id]/networks/swarm-node-networks.page').then(
                    (m) => m.SwarmNodeNetworksPage,
                  ),
              },
            ],
          },
          {
            path: 'swarm/configs',
            // An entry point (qits-2049, qits-2348): qits-system-frontend's old `swarm/configs`
            // hands off here with a full-document load, and its bookmarks follow; Configs below
            // the sidebar's System leads here too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/configs/swarm-configs.page').then(
                (m) => m.SwarmConfigsPage,
              ),
          },
          {
            path: 'swarm/configs/:id',
            // An entry point (qits-2049): qits-system-frontend's old `swarm/configs/:id` hands off
            // here with a full-document load (qits-2349); the configs list links it too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/configs/[id]/swarm-config.page').then(
                (m) => m.SwarmConfigPage,
              ),
          },
          {
            path: 'swarm/secrets',
            // An entry point (qits-2049, qits-2350): qits-system-frontend's old `swarm/secrets`
            // hands off here with a full-document load, and its bookmarks follow; Secrets below the
            // sidebar's System leads here too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/swarm/secrets/swarm-secrets.page').then(
                (m) => m.SwarmSecretsPage,
              ),
          },
          {
            path: 'targets',
            // An entry point (qits-2049, qits-2351): qits-system-frontend's old `targets` hands off
            // here with a full-document load, and its bookmarks follow; Targets below the sidebar's
            // System and the Agents page's Targets link lead here too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/targets/system-targets.page').then(
                (m) => m.SystemTargetsPage,
              ),
          },
          {
            path: 'signing-keys',
            // The platform's Android signing key (qits-4182): its fingerprint, generated once,
            // exported with a confirmation. Signing keys below the sidebar's System leads here.
            loadComponent: () =>
              import('./routes/system/signing-keys/system-signing-keys.page').then(
                (m) => m.SystemSigningKeysPage,
              ),
          },
          {
            path: 'egress/secrets',
            // An entry point (qits-5777): every declared egress secret, its status, open issue,
            // prefilled token creation link, single-statement CLI command, and admin stored-secret
            // probe. Filed issues, the backup alert, and Egress secrets below System lead here.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/egress/secrets/system-egress-secrets.page').then(
                (m) => m.SystemEgressSecretsPage,
              ),
          },
          {
            path: 'terminals/:id',
            // An entry point (qits-2049, qits-2356): qits-system-frontend's old `terminals/:id`
            // hands off here with a full-document load, its `?node=` kept; a running container's
            // `bash`/`sh` on a node's Containers tab opens it too.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/system/terminals/[id]/system-terminal.page').then(
                (m) => m.SystemTerminalPage,
              ),
          },
        ],
      },
      {
        // The Mirror section (qits-2357): qits-mirror's pull-through caches, bound to no project.
        // `/mirror` opens the Caches page, every cache root (qits-2479).
        path: 'mirror',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'repositories' },
          {
            path: 'upstreams',
            // An entry point (qits-2049): qits-mirror-frontend's old `upstreams` hands off here
            // with a full-document load, and its bookmarks follow; OCI upstreams below the
            // sidebar's Mirror leads here (qits-2479).
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/mirror/upstreams/mirror-upstreams.page').then(
                (m) => m.MirrorUpstreamsPage,
              ),
          },
          {
            path: 'repositories',
            // An entry point (qits-2049): qits-mirror-frontend's old root route (`''`, its cached
            // repositories) hands off here with a full-document load (qits-2471); the sidebar's
            // Mirror leads to `mirror`, which redirects here, and Caches below it (qits-2479).
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/mirror/repositories/mirror-repositories.page').then(
                (m) => m.MirrorRepositoriesPage,
              ),
          },
          {
            path: 'repositories/:repository',
            // An entry point (qits-2049): qits-mirror-frontend's old `repositories/:repository`
            // hands off here with a full-document load (qits-2358); the Caches list at
            // `mirror/repositories` links here (`open-mirror-repository`, qits-2471).
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/mirror/repositories/[repository]/mirror-repository.page').then(
                (m) => m.MirrorRepositoryPage,
              ),
          },
        ],
      },
      {
        // The Orchestrator section (qits-2359): qits-orchestrator's technical processes, bound to
        // no project. `/orchestrator` and `/orchestrator/processes` open gc, the first of the
        // sidebar's processes (gc, scan and sbom-check since qits-2490); the sidebar lists them.
        path: 'orchestrator',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'processes/gc' },
          { path: 'processes', pathMatch: 'full', redirectTo: 'processes/gc' },
          {
            path: 'processes/:kind',
            // An entry point (qits-2049): qits-orchestrator-frontend's old `''` and
            // `processes/:kind` hand off here with a full-document load, and their bookmarks
            // follow; the sidebar's Orchestrator leads to `orchestrator`, which redirects here.
            data: { qitsEntry: true },
            loadComponent: () =>
              import('./routes/orchestrator/processes/[kind]/orchestrator-process.page').then(
                (m) => m.OrchestratorProcessPage,
              ),
          },
        ],
      },
      {
        // The platform's events across every project (qits-2906): the root navigation's Events,
        // the one place they are listed outside a project.
        path: 'events',
        loadComponent: () => import('./routes/events/events.page').then((m) => m.EventsPage),
      },
      {
        // The Toggles section (qits-2704): qits-toggles' declared toggles and their rules, bound to
        // no project.
        path: 'toggles',
        children: [
          {
            path: '',
            pathMatch: 'full',
            loadComponent: () => import('./routes/toggles/toggles.page').then((m) => m.TogglesPage),
          },
          {
            path: ':slug',
            loadComponent: () =>
              import('./routes/toggles/[slug]/toggle.page').then((m) => m.TogglePage),
          },
        ],
      },
      {
        // The IdP admin section (qits-2481): the idp's own admin pages, each in a frame in the main
        // slot. `/idp` opens the clients.
        path: 'idp',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'clients' },
          {
            path: 'clients',
            loadComponent: () =>
              import('./routes/idp/clients/idp-clients.page').then((m) => m.IdpClientsPage),
          },
          {
            path: 'users',
            loadComponent: () =>
              import('./routes/idp/users/idp-users.page').then((m) => m.IdpUsersPage),
          },
          {
            path: 'devices',
            loadComponent: () =>
              import('./routes/idp/devices/idp-devices.page').then((m) => m.IdpDevicesPage),
          },
        ],
      },
      {
        // The platform's private network (epic qits-1977, qits-3060): not a project's, so no
        // project opens.
        path: 'network-access',
        loadComponent: () =>
          import('./routes/network-access/network-access.page').then((m) => m.NetworkAccessPage),
      },
      {
        // The Onboarding page is gone with its service (qits-5483): Add device gives the link now.
        path: 'onboarding',
        pathMatch: 'full',
        data: { qitsEntry: true },
        redirectTo: replacedBy('network-access'),
      },
      {
        // The Nodes UI (qits-5015, epic qits-4986): the private network of machines.
        path: 'nodes',
        loadComponent: () => import('./routes/nodes/nodes.page').then((m) => m.NodesPage),
      },
      {
        path: 'nodes/-/add',
        loadComponent: () =>
          import('./routes/nodes/-/add/node-add.page').then((m) => m.NodeAddPage),
      },
      {
        path: 'nodes/-/orphans',
        loadComponent: () =>
          import('./routes/nodes/-/orphans/node-orphans.page').then((m) => m.NodeOrphansPage),
      },
      {
        path: 'nodes/-/services',
        loadComponent: () =>
          import('./routes/nodes/-/services/node-services.page').then((m) => m.NodeServicesPage),
      },
      {
        path: 'nodes/-/services/:service',
        loadComponent: () =>
          import('./routes/nodes/-/services/[service]/node-service.page').then(
            (m) => m.NodeServicePage,
          ),
      },
      {
        path: 'nodes/:node',
        loadComponent: () => import('./routes/nodes/[node]/node.page').then((m) => m.NodePage),
      },
      {
        // The Public UI (qits-5261): what the public ingress serves.
        path: 'public',
        loadComponent: () => import('./routes/public/public.page').then((m) => m.PublicPage),
      },
      {
        // The agent configuration (qits-3054, from qits-projects-frontend): one configuration per
        // session surface for the whole platform, so no project opens.
        path: 'agent-configuration',
        loadComponent: () =>
          import('./routes/agent-configuration/agent-configuration.page').then(
            (m) => m.AgentConfigurationPage,
          ),
      },
      {
        path: 'agent-configuration/mcp-catalog',
        loadComponent: () =>
          import('./routes/agent-configuration/mcp-catalog/agent-mcp-catalog.page').then(
            (m) => m.AgentMcpCatalogPage,
          ),
      },
      {
        path: 'agent-configuration/surfaces/:surface',
        loadComponent: () =>
          import('./routes/agent-configuration/surfaces/[surface]/agent-surface.page').then(
            (m) => m.AgentSurfacePage,
          ),
      },
      {
        path: 'agent-configuration/surfaces/:surface/skills',
        loadComponent: () =>
          import('./routes/agent-configuration/surfaces/[surface]/skills/agent-surface-skills.page').then(
            (m) => m.AgentSurfaceSkillsPage,
          ),
      },
      {
        path: '**',
        loadComponent: () =>
          import('./routes/projects/project-picker.page').then((m) => m.ProjectPickerPage),
      },
    ],
  },
];
