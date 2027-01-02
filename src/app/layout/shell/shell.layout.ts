import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { RouterOutlet, type Params } from '@angular/router';
import {
  exit,
  external,
  itemMark,
  outcomes,
  QitsExit,
  QitsTriggers,
  sourceMark,
  type ExitOutcome,
  type ExternalOutcome,
} from '@qits/angular';
import { ActiveSwarmNodes } from '$core/nodes/active-swarm-nodes';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { PROJECT_LIST, PROJECT_RELEASE_REQUESTS } from '$core/projects/projects.operations';
import { latestReleaseRequest, requestBadge, requestTitle } from '$core/projects/release-requests';
import { ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { WORK_TABS } from '$core/work/work-tabs';
import { deskLabel, openIssueCount } from '$core/work/open-issues';
import { AllOpenIssues } from '$core/work/all-open-issues';
import { OPEN_ISSUES } from '$core/work/work.operations';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { FinishToasts } from '$patterns/work/finish-toasts/finish-toasts';
import { EntitySearch } from '$patterns/shell/entity-search/entity-search';
import { StaleNote } from '$patterns/shell/stale-note/stale-note';
import { ToastStack } from '$ui/components/toast/toast';
import { NotificationsMenu } from '$patterns/events/notifications-menu/notifications-menu';
import { BumpsMenu } from '$patterns/maintenance/bumps-menu/bumps-menu';
import { NodesMenu } from '$patterns/system/nodes-menu/nodes-menu';
import { ReleaseMenu } from '$patterns/release-requests/release-menu/release-menu';
import { AgentsMenu } from '$patterns/agents/agents-menu/agents-menu';
import { ThemeChoices } from '$patterns/appearance/theme-choices/theme-choices';
import { ComponentSearch } from '$patterns/repositories/component-search/component-search';
import { Breadcrumbs, type Crumb, type CrumbMarks } from '$ui/components/breadcrumbs/breadcrumbs';
import { chipClass, type ChipTone } from '$ui/components/chip/chip';
import { platformUis, uiAt } from './platform-uis';
import { SidebarOutlet } from './sidebar-outlet';

/** A page of the sidebar: its label and its URL, which says where the user is. */
export interface NavPage {
  readonly label: string;
  /** The page's URL (absolute, `/projects/…`), matched against the router's. */
  readonly path: string;
}

/**
 * The shell's sections: one per sidebar entry, and Setup from the sidebar's Settings.
 */
type SectionKey = 'components' | 'deployments' | 'observability' | 'events' | 'setup';

/** A page of the open project the sidebar leads to: its exit takes the slug alone. */
type ProjectPageExit = ExitOutcome<`projects/:slug/${
  | 'components'
  | 'deployments'
  | 'deployments/requests'
  | 'observability'
  | 'observability/rules'
  | 'observability/logs'
  | 'observability/errors'
  | 'observability/metrics'
  | 'observability/memory'
  | 'observability/traces'
  | 'events'
  | 'setup'}`>;

/** One entry of the sidebar's sections, or Setup (Settings' section). */
export interface NavLink extends NavPage {
  readonly key: SectionKey;
  /** Where the entry leads: its declared exit (epic qits-2000), with the open project's slug. */
  readonly exit: ProjectPageExit;
  /** The section's own pages, listed below it in the sidebar while the section is open. */
  readonly children?: readonly NavChild[];
  /** A search field as the section's first entry while it is open (Components, qits-2491). */
  readonly search?: boolean;
}

/** One of a section's own pages, below it in the sidebar. */
export interface NavChild extends NavPage {
  readonly exit: ProjectPageExit;
}

/**
 * A global section's page in this app: a route that takes no params (qits-2316), or one process of
 * the Orchestrator's, by its kind (qits-2480).
 */
export type GlobalPath =
  | 'work'
  | 'work/ideas'
  | 'work/refinement'
  | 'work/schedule'
  | 'work/in-progress'
  | 'work/acceptance'
  | 'work/archive'
  | 'work/orphaned'
  | 'releases'
  | 'releases/requests'
  | 'releases/builds'
  | 'releases/flaky-tests'
  | 'agents'
  | 'agents/archive'
  | 'agents/workers'
  | 'projects'
  | 'events'
  | 'system'
  | 'system/signing-keys'
  | 'system/egress/secrets'
  | 'system/backups'
  | 'mirror'
  | 'mirror/repositories'
  | 'mirror/upstreams'
  | 'orchestrator'
  | 'idp'
  | 'idp/clients'
  | 'idp/users'
  | 'idp/devices'
  | 'toggles'
  | 'nodes'
  | 'nodes/-/add'
  | 'nodes/-/orphans'
  | 'nodes/-/services'
  | 'public'
  | 'orchestrator/processes/:kind';

/** A global section's own page: a route that takes no params (the sidebar's entry). */
type GlobalSectionPath = Exclude<GlobalPath, 'orchestrator/processes/:kind'>;

/** A global link's query (`ProjectScope.query`). */
type GlobalQuery = ProjectScope['query'] extends () => infer Q ? Q : never;

/** One of a global section's own pages, below it in the sidebar while the section is open. */
export interface GlobalChild {
  /** Stable tracking key when several children share a `path` (e.g. per-node Services submenus). */
  readonly key?: string;
  readonly label: string;
  /** Its `exit(...)` outcome, rendered through `[qitsExit]` and current on its page. */
  readonly exit: ExitOutcome<GlobalPath>;
  /** The page's URL (absolute, `/system/…`), matched against the router's. */
  readonly path: string;
  /** Its exit's params, for a page that takes some (an Orchestrator process's `kind`). */
  readonly params?: Readonly<Record<string, string>>;
  /** Its link's query: the chosen projects (qits-5892), or a node filter (qits-6098). */
  readonly query?: Params | null | undefined;
  /** Explicit `aria-current`, where query params decide instead of path alone (qits-6098). */
  readonly current?: 'page' | null;
  /** A page below it has no name of its own for the trail (a build step's number). */
  readonly unnamed?: boolean;
  /** Match only the exact path, not child routes below it (e.g. Agents → Active at `/agents`). */
  readonly exact?: boolean;
  /**
   * Other URLs (absolute) whose pages it stays current on, though they are not below `path`: Nodes
   * on a terminal's page, `/system/terminals` (qits-2356), opened from a node's Containers tab.
   */
  readonly alsoOn?: readonly string[];
}

/**
 * One of the sidebar's global sections, shown while no project is open: a platform page that
 * belongs to no project. Either a section of this app, opened by its declared exit as a router
 * link (`kind: 'exit'`, qits-2316: Artifacts; qits-2344: System; qits-2357: Mirror; qits-2359:
 * Orchestrator; qits-2481: IdP admin), with its own pages listed below it while it is open
 * (`children`, qits-2346: System's Services, Nodes, Configs and Secrets; qits-2479: Mirror's Caches
 * and OCI upstreams; qits-2481: IdP admin's Clients, Users and Signed-in devices), or a site of its
 * own the app leaves for at `href`, through its declared external outcome (`kind: 'external'`;
 * none today).
 */
export type GlobalLink =
  | {
      readonly kind: 'exit';
      readonly label: string;
      /** Its `exit(...)` outcome, rendered through `[qitsExit]` and current on its pages. */
      readonly exit: ExitOutcome<GlobalSectionPath>;
      /** Its `aria-current`, where the path rule does not say it (the Nodes UI's Overview). */
      readonly current?: 'page' | 'true' | null;
      /** Its link's query, as {@link GlobalChild.query}. */
      readonly query?: GlobalQuery;
      /** A line below the label: what is newest in the section, with a chip. */
      readonly note?: NavNote;
      /** Keep `children` visible even when the URL is outside this section (Nodes Services, qits-6098). */
      readonly alwaysOpen?: boolean;
      /** The section's own pages, listed below it in the sidebar while the section is open. */
      readonly children?: readonly GlobalChild[];
    }
  | {
      readonly kind: 'external';
      readonly label: string;
      /** Where the entry leads; `''` while it is not known (the server render), and then hidden. */
      readonly href: string;
      /** Its `external(...)` outcome, which records and then leaves for `href`. */
      readonly open: ExternalOutcome;
    };

/** The line below a sidebar entry's label. */
export interface NavNote {
  readonly text: string;
  readonly chip: string;
  readonly tone: ChipTone;
  /** The full story, on hover. */
  readonly title: string;
  /** Where the line comes from (qits-2141): the read, the record, the fields it is derived from. */
  readonly marks: CrumbMarks;
}

/**
 * The platform's one layout: a top bar, a sidebar and the page. Mounted as the root route
 * component, so it survives navigation and only the outlet changes.
 *
 * From 768px up the sidebar is always shown. Below that, the burger shows and hides it. The
 * breakpoint is CSS, so the server renders the same markup as the browser.
 *
 * The page's column is `minmax(0,1fr)`, not `1fr` or an implicit track: those grow to the top
 * bar's min-content (the trail and the menus, which do not wrap), and on a phone that widened the
 * whole page past the screen. The trail truncates instead.
 *
 * Below 768px the top bar's padding and gaps tighten, so on a phone the trail keeps room for its
 * "…" and the current page beside the burger and the bar's five menus (qits-2792): the nodes
 * (qits-3963), version bumps, notifications, the release requests (all projects across root
 * navigation, qits-6087, or scoped on a project, `/work`, or `/releases`, hidden only on an unknown
 * project slug) and the Desk. The bar holds those five at
 * every width; the desk icon (qits-2484) shows on phones too since the agents menu and the gear
 * left it for the sidebar, so no burger entry stands in for it any more. The active agents of all
 * projects (`app-agents-menu`, its live state and overdue marks as in the bar) sit at the sidebar's
 * foot on every page, in the Nodes and Public UIs too (qits-5418), and below them, while a project is
 * open, Settings (the gear's exit); a choice in the agents menu closes the burger's navigation as a sidebar link does (qits-2493). The theme
 * (`app-theme-choices`, qits-2086) is in neither bar: with a project open it is on the project's
 * Setup page, which Settings opens; with none open it sits in the sidebar below Network access.
 * Network access is in the sidebar with no project open only (qits-2262, qits-2485): it opens this
 * app's Network access page, `network-access` (qits-3060; qits-2361 had sent it to
 * qits-network-access' own frontend).
 *
 * Who scrolls (qits-2050): from 768px up the shell is exactly the window's height and the window
 * never scrolls; the sidebar and the page (`<main>`) each scroll on their own, with their own
 * scrollbar, so a long page does not carry the sidebar away and a long sidebar does not move the
 * page. Below 768px the document scrolls, as on any phone page: the top bar stays pinned to the
 * top of the window and the sidebar lies over the page. There it sits at `z-48`, above every layer
 * the page pins or raises (up to the work section's tabs, `z-45`) and below the top bar (`z-50`), so
 * nothing of the page shows through it and the burger still closes it (qits-2224). What pins at the
 * top of the scrolling box (the page's actions, the board's headings) reads `--app-pin-top`, which
 * covers both cases.
 *
 * A page's own navigation (qits-2493): while a repository's page holds a template in
 * `SidebarOutlet` (the UI builder: Routes, Entities, Outcomes and the open one's list), the sidebar
 * draws it in the repository sidebar's place, below “← <repo>” (`leave-sidebar-ui-builder`
 * `overview`, the repository's page); the template is the page's and runs in its context, and a
 * choice in it that changes what the page shows closes the burger's navigation
 * (`SidebarOutlet.close`). The page holds it in the browser only, once it has something to list, so
 * the server render shows the repository sidebar.
 *
 * Shell navigation is declared once, here (epic qits-2000, owner decision 3), and app-wide: the
 * sidebar's sections of a project (`open-sidebar-section`), the global sections shown with no
 * project open (Work and Releases, `open-sidebar-all-projects`, with their pages below them,
 * `open-sidebar-work-page`, one exit per `WORK_TABS` entry, and `open-sidebar-releases-page`,
 * qits-5892: their links keep the chosen projects, `ProjectScope.query`; Agents, `open-sidebar-agents`, qits-5418, System, `open-sidebar-system`, Mirror,
 * `open-sidebar-mirror`, and Orchestrator, `open-sidebar-orchestrator`, in-app sections, with
 * System's own pages below it while it is open, `open-sidebar-system-page`, and Mirror's,
 * `open-sidebar-mirror-page`; IdP admin, `open-sidebar-idp`, with its pages below it,
 * `open-sidebar-idp-page`, qits-2481; Toggles, `open-sidebar-toggles`, qits-2704; Events, `open-sidebar-events`,
 * after Projects, the events across every project, qits-2906) and Network access below them (`open-sidebar-network-access`,
 * qits-3060), then Agent configuration (`open-sidebar-agent-configuration`, qits-3054), the desk icon (`open-project-desk`), the sidebar's Settings
 * (`open-project-settings`), and the trail's brand and crumbs (`follow-breadcrumb`: home,
 * the project and the repository, one per layer of the sidebar, qits-2570), handed to
 * `ui-breadcrumbs` as each crumb's exit and params. The agents and release menus declare
 * their own, being patterns (app-wide too). Settings, the sidebar's Artifacts, Orchestrator and
 * Network access, a work page and a global section's page are marked current by `[qitsExit]`; a section keeps its own rule
 * (`currentOf`: `true` while one of its pages below it is open), and so
 * does a global section with pages of its own (`globalCurrentOf`, the same rule: System is `true`
 * on Services, Nodes, Configs or Secrets, qits-2346, and Mirror on Caches or OCI upstreams,
 * qits-2479), given to `[qitsExit]` through `[exitCurrent]` (qits-2064).
 *
 * What the shell shows of the platform comes from root services, each one `qitsResource` the shell
 * and the project pages share (qits-2146), never a store: the open project (`SelectedProject`),
 * the release requests of the page's projects (`ProjectReleaseRequests`: the sidebar's Releases line and the lightning
 * menu, which the shell hands that resource), the ACTIVE agents of all projects (`ActiveAgents`: the
 * sidebar's agents menu, which the shell hands that resource), and the OPEN issues of all projects
 * (`AllOpenIssues`: the desk icon's badge, qits-2976, qits-5417). Their staleness is each resource's `refreshOn` (see each
 * service). What it shows of them is data the template cannot trace to a resource of its own, so
 * it carries its data marks (qits-2141) as plain attributes: the trail's project crumb
 * (`CrumbMarks`) and the sidebar's line (`data-qits-source`, `data-qits-item`, `data-qits-derived`).
 */
@Component({
  selector: 'app-shell-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentsMenu,
    Breadcrumbs,
    QitsExit,
    QitsTriggers,
    RouterOutlet,
    BumpsMenu,
    NodesMenu,
    ComponentSearch,
    EntitySearch,
    FinishToasts,
    StaleNote,
    ToastStack,
    NgTemplateOutlet,
    NotificationsMenu,
    ReleaseMenu,
    ThemeChoices,
  ],
  // `--app-header-h`: the top bar's fixed height (what sits below the bar in the window reads it,
  // such as a menu's sheet on a phone). `--app-pin-top`: where what pins at the top of the scrolling
  // box (the page's actions, the board's headings) pins. Below 768px the document scrolls under the
  // pinned bar, so it is the bar's height; `<main>` sets it to 0 from 768px up, where `<main>` is
  // the scrolling box and the bar lies outside it. Outside the shell both are unset and read as 0.
  // On a phone a toast lies over the page's foot (an agent's Send): the page scrolls that far on.
  host: {
    class:
      'block [--app-header-h:3.5rem] [--app-pin-top:var(--app-header-h)] max-md:[&:has(ui-toast)_main]:pb-32',
  },
  template: `
    <div
      class="grid min-h-screen grid-cols-[minmax(0,1fr)] grid-rows-[var(--app-header-h)_1fr] md:h-dvh md:min-h-0 md:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-[var(--app-header-h)_minmax(0,1fr)]"
    >
      <!-- At the top of the window, always. Below 768px the document scrolls and the bar is
           pinned over it; from 768px up the shell is the window's height and the bar stays put
           while the sidebar and the page below it scroll each on their own. -->
      <header
        class="sticky top-0 z-50 col-span-full flex items-center gap-1 border-b border-line bg-surface px-2 md:gap-3 md:px-4"
      >
        <button
          type="button"
          class="inline-flex size-9 shrink-0 cursor-pointer flex-col justify-center gap-1 rounded-md border-0 bg-transparent p-2 md:hidden"
          aria-controls="layout-nav"
          [attr.aria-expanded]="navOpen()"
          aria-label="Navigation"
          (click)="toggleNav()"
        >
          <span class="block h-0.5 bg-fg-control"></span>
          <span class="block h-0.5 bg-fg-control"></span>
          <span class="block h-0.5 bg-fg-control"></span>
        </button>
        <ui-breadcrumbs
          [home]="home()"
          [crumbs]="crumbs()"
          [current]="trailCurrent()"
          [uis]="uis"
          [ui]="ui()"
        />
        <!-- The menus at the right end, the same five at every width (qits-2792): the nodes
             (qits-3963), version bumps, notifications, release requests (all projects across root
             navigation, qits-6087, scoped on a project, Work, or Releases, hidden only on an unknown
             project slug) and the Desk (always: it is no project's, qits-5417).
             The agents menu and Settings are the sidebar's, the theme the Setup page's or the
             root sidebar's. Network access is no project's concern: only the sidebar without a
             project links it (qits-2485). -->
        <div class="ml-auto flex items-center gap-1">
          <!-- Compact global logical-ID search in the desktop header (>= 768px, qits-6187); on
               mobile (< 768px) it moves into the burger menu below so breadcrumbs stay readable. -->
          <div class="mr-1 hidden w-44 shrink-0 md:block lg:w-56">
            <app-entity-search idPrefix="header" panelAlign="end" />
          </div>
          <app-nodes-menu />
          <app-bumps-menu />
          <app-notifications-menu />
          <app-release-menu
            [requests]="releaseRequests.resource"
            [state]="releaseRequests.state()"
          />
          <!-- The badge: the OPEN issues of all projects (qits-2976), none at 0; the link's name
               carries the count, so the badge itself is hidden from assistive technology. -->
          <a
            class="relative inline-flex size-9 items-center justify-center rounded-md text-fg-muted no-underline hover:bg-surface-muted hover:text-fg aria-[current=page]:bg-surface-active aria-[current=page]:text-fg"
            [qitsExit]="desk.open"
            [attr.aria-label]="deskName()"
            [title]="deskName()"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M22 12h-6l-2 3h-4l-2-3H2" />
              <path
                d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"
              />
            </svg>
            @if (issues.issues().length && !openIssuesUnknown()) {
              <span
                class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[0.625rem] leading-4 font-semibold text-fg-on-accent"
                aria-hidden="true"
                [attr.data-qits-source]="openIssueMarks.source"
                [attr.data-qits-derived]="openIssueMarks.derived"
                >{{ openIssueCount() }}</span
              >
            }
            @if (openIssuesUnknown()) {
              <span
                class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[0.625rem] leading-4 font-semibold text-fg-on-accent"
                aria-hidden="true"
                >?</span
              >
            }
          </a>
        </div>
      </header>

      <!-- An open menu or list of the sidebar rises over the top bar; an expanded branch of the UI
           builder's tree is none, and the top bar's own menus must stay over it. -->
      <nav
        id="layout-nav"
        class="z-1 col-start-1 row-start-2 border-r border-line bg-surface-subtle max-md:z-48 md:block md:min-h-0 md:overflow-y-auto md:has-[:is([aria-haspopup],[role=combobox])[aria-expanded=true]]:z-55"
        [class.hidden]="!navOpen()"
        aria-label="qits"
      >
        <!-- Mobile global logical-ID search (< 768px, qits-6187): closes the burger menu on
             result selection. -->
        <div class="border-b border-line px-3 py-2.5 md:hidden">
          <app-entity-search idPrefix="nav" (chosen)="closeNav()" />
        </div>
        <!-- With no project open, the global sections in its place (Artifacts, System, Mirror,
             Orchestrator, IdP admin). A section of this app is a router link through its exit,
             current on its pages; one that leaves the app (none today) is a real link that records its outcome first. The list
             and a leaving entry with no address yet (the server render) are switched by class; such
             an entry names no outcome, being a trigger nobody can reach. -->
        <ul class="m-0 list-none px-2 py-3" [class.hidden]="!globalShown()">
          @for (link of globalLinks(); track link.label) {
            @if (link.kind === 'exit') {
              <li>
                <a
                  class="group block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg aria-[current=true]:font-semibold aria-[current=true]:text-fg"
                  [qitsExit]="link.exit"
                  [exitQueryParams]="link.query"
                  [exitCurrent]="globalCurrentOf(link)"
                  (click)="closeNav()"
                  >{{ link.label }}
                  <!-- The section's newest item, below the label; switched by class. -->
                  <span
                    class="mt-0.5 items-center gap-1.5 text-xs font-normal text-fg-muted group-aria-[current=page]:text-fg-soft"
                    [class]="link.note ? 'flex' : 'hidden'"
                    [attr.title]="link.note?.title"
                    [attr.data-qits-source]="link.note?.marks?.source"
                    [attr.data-qits-item]="link.note?.marks?.item"
                    [attr.data-qits-derived]="link.note?.marks?.derived"
                  >
                    <span class="min-w-0 truncate">{{ link.note?.text }}</span>
                    <span
                      class="shrink-0 rounded px-1.5 text-[0.6875rem] leading-4 font-semibold"
                      [class]="chip(link.note?.tone)"
                      >{{ link.note?.chip }}</span
                    >
                  </span></a
                >
                <!-- The open global section's pages, indented below it, as a project section's
                     (qits-2346): the list switched by class, its links rendered only while the
                     section is open (\`openGlobalChildren\`, qits-2225). -->
                <ul
                  class="m-0 mt-0.5 mb-1 ml-3 list-none border-l border-line pl-2"
                  [class.hidden]="openGlobalChildren(link).length === 0"
                >
                  @for (child of openGlobalChildren(link); track child.key ?? child.path) {
                    <li>
                      <a
                        class="block truncate rounded-md px-3 py-[0.3rem] text-sm text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                        [qitsExit]="child.exit"
                        [exitParams]="child.params"
                        [exitQueryParams]="child.query"
                        [exitCurrent]="globalChildCurrent(child)"
                        [title]="child.label"
                        (click)="closeNav()"
                        >{{ child.label }}</a
                      >
                    </li>
                  }
                </ul>
              </li>
            } @else {
              <li [class.hidden]="!link.href">
                <a
                  class="block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted"
                  [attr.href]="link.href || null"
                  [qitsTriggers]="link.href ? [link.open] : []"
                  (click)="leave($event, link.href, link.open)"
                  >{{ link.label }}</a
                >
              </li>
            }
          }
        </ul>
        <!-- With a repository open (qits-2492), its own pages in the project's sections' place,
             below a way back to the project's Components; rendered only then (qits-2225). While
             a page of it holds its own navigation (qits-2493, \`SidebarOutlet\`: the UI builder's
             Routes, Entities and Outcomes), that instead, below a way back to the repository. -->
        @if (repository(); as repo) {
          @if (pageNav.template(); as nav) {
            <div class="px-2 py-3" data-page-nav>
              <a
                class="mb-1 block truncate rounded-md px-3 py-[0.4rem] text-sm text-fg-muted no-underline hover:bg-surface-muted"
                [qitsExit]="pageNavBack.overview"
                [exitParams]="{ slug: slug(), repo: repo }"
                [exitCurrent]="null"
                [title]="repo"
                (click)="closeNav()"
                >← {{ repo }}</a
              >
              <ng-container [ngTemplateOutlet]="nav" />
            </div>
          } @else {
            <ul class="m-0 list-none px-2 py-3" aria-label="Repository">
              <li>
                <a
                  class="block rounded-md px-3 py-[0.4rem] text-sm text-fg-muted no-underline hover:bg-surface-muted"
                  [qitsExit]="repositoryBack.components"
                  [exitParams]="{ slug: slug() }"
                  [exitCurrent]="null"
                  (click)="closeNav()"
                  >← Components</a
                >
              </li>
              <li
                class="truncate px-3 pt-2 pb-1 font-mono text-xs font-semibold text-fg"
                [title]="repo"
              >
                {{ repo }}
              </li>
              @for (entry of repositoryLinks(); track entry.label) {
                <li>
                  <a
                    class="block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                    [qitsExit]="entry.exit"
                    [exitParams]="{ slug: slug(), repo: repo }"
                    [exitCurrent]="entry.current"
                    (click)="closeNav()"
                    >{{ entry.label }}</a
                  >
                </li>
              }
            </ul>
          }
        }
        <!-- The open project's sections; switched by class while there are none. -->
        <ul class="m-0 list-none px-2 py-3" [class.hidden]="shownLinks().length === 0">
          @for (link of shownLinks(); track link.key) {
            <li>
              <a
                class="group block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg aria-[current=true]:font-semibold aria-[current=true]:text-fg"
                [qitsExit]="link.exit"
                [exitParams]="{ slug: slug() }"
                [exitCurrent]="currentOf(link)"
                (click)="closeNav()"
                >{{ link.label }}</a
              >
              <!-- The open section's pages, indented below it; the list switched by class, so the
                   server render hydrates as is, its links rendered only while the section is open
                   (\`openChildren\`, qits-2225). -->
              <ul
                class="m-0 mt-0.5 mb-1 ml-3 list-none border-l border-line pl-2"
                [class.hidden]="
                  (!link.children?.length && !link.search) || link.path !== section()?.path
                "
              >
                <!-- The section's search, its first entry while it is open (qits-2491). -->
                @if (link.search && link.path === section()?.path) {
                  <li class="py-1">
                    <app-component-search />
                  </li>
                }
                @for (child of openChildren(link); track child.path) {
                  <li>
                    <a
                      class="block rounded-md px-3 py-[0.3rem] text-sm text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                      [qitsExit]="child.exit"
                      [exitParams]="{ slug: slug() }"
                      (click)="closeNav()"
                      >{{ child.label }}</a
                    >
                  </li>
                }
              </ul>
            </li>
          }
        </ul>
        <!-- The platform's own pages, with no project open only: Network access (qits-2262,
             qits-3060) and Agent configuration (qits-3054), which are no project's concern
             (qits-2485); then the theme (qits-2792), the browser's and no project's, whose place
             with a project open is the project's Setup page. In the Nodes UI (qits-5015) and
             the Public UI (qits-5261) only the theme stays: the sidebar shows that UI's pages and none of Qits'. -->
        @if (!slug()) {
          <ul
            class="m-0 list-none px-2 py-3"
            [class.border-t]="globalShown()"
            [class.border-line]="globalShown()"
          >
            @if (ui() === 'qits') {
              <li>
                <a
                  class="block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                  [qitsExit]="platformPages.networkAccess"
                  (click)="closeNav()"
                  >Network access</a
                >
              </li>
              <li>
                <a
                  class="block rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                  [qitsExit]="agentConfiguration.open"
                  (click)="closeNav()"
                  >Agent configuration</a
                >
              </li>
            }
            <li class="px-3 pt-3 pb-1">
              <app-theme-choices name="theme-nav" />
            </li>
          </ul>
        }
        <!-- The sidebar's foot on every page (qits-2792, qits-5418): the active agents of all projects
             (the menu the top bar held, its badge and live lines as there; a choice in it closes the
             burger's navigation, as a sidebar link does, qits-2493) and, with a project open,
             Settings (the gear's exit, current on Setup, where the theme is chosen; rendered only
             then, qits-2225). -->
        <ul class="m-0 list-none border-t border-line px-2 py-3">
          <li>
            <app-agents-menu
              [agents]="activeAgents.resource"
              [state]="agentsState()"
              (chosen)="closeNav()"
            />
          </li>
          @if (slug()) {
            <li>
              <a
                class="flex items-center gap-2 rounded-md px-3 py-[0.4rem] text-fg-soft no-underline hover:bg-surface-muted aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                [qitsExit]="settings.open"
                [exitParams]="{ slug: slug() }"
                (click)="closeNav()"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  class="size-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path
                    d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                  />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                Settings</a
              >
            </li>
          }
        </ul>
      </nav>

      <main
        class="col-start-1 row-start-2 min-w-0 md:col-start-2 md:min-h-0 md:overflow-y-auto md:[--app-pin-top:0px]"
      >
        <router-outlet />
      </main>
    </div>
    <!-- That something on show is out of date (qits-5567), and the board's finishes and their Undo,
         kept while the user moves between pages. -->
    <ui-toast-stack>
      <app-stale-note />
      <app-finish-toasts />
    </ui-toast-stack>
  `,
})
export class ShellLayout {
  private readonly selected = inject(SelectedProject);
  private readonly scope = inject(ProjectScope);
  private readonly activeSwarmNodes = inject(ActiveSwarmNodes);
  protected readonly releaseRequests = inject(ProjectReleaseRequests);
  protected readonly activeAgents = inject(ActiveAgents);

  /** The agents menu's spinner: the agents' read, as the menu's own read was. */
  protected readonly agentsState = computed(() => loadState(this.activeAgents.resource));

  /** The sidebar's sections, one exit each (epic qits-2000). */
  private readonly sections = outcomes('open-sidebar-section', {
    components: exit('projects/:slug/components'),
    deployments: exit('projects/:slug/deployments'),
    observability: exit('projects/:slug/observability'),
    events: exit('projects/:slug/events'),
  });

  /**
   * The sidebar's Work and Releases (qits-5892): the work and the releases of all projects, or of
   * those the filter there chose, which their links keep. `work` opens In Progress and `releases`
   * the requests (redirects).
   */
  private readonly allProjects = outcomes('open-sidebar-all-projects', {
    work: exit('work'),
    releases: exit('releases'),
  });

  /** The work pages below Work in the sidebar, one exit per `WORK_TABS` entry (epic qits-2000). */
  private readonly workPages = outcomes('open-sidebar-work-page', {
    ideas: exit('work/ideas'),
    refinement: exit('work/refinement'),
    schedule: exit('work/schedule'),
    inProgress: exit('work/in-progress'),
    acceptance: exit('work/acceptance'),
    archive: exit('work/archive'),
    orphaned: exit('work/orphaned'),
  });

  /**
   * The Releases pages below Releases in the sidebar, one exit per page (qits-2482).
   */
  private readonly releasesPages = outcomes('open-sidebar-releases-page', {
    requests: exit('releases/requests'),
    builds: exit('releases/builds'),
    'flaky-tests': exit('releases/flaky-tests'),
  });

  /** The Deployments pages below Deployments in the sidebar, one exit per page (qits-2315). */
  private readonly deploymentsPages = outcomes('open-sidebar-deployments-page', {
    requests: exit('projects/:slug/deployments/requests'),
  });

  /**
   * The Observability pages below Observability in the sidebar, one exit per page (qits-2313;
   * Rules first, qits-3215, the section's landing, a rule's page keeping it current; Errors, qits-2339, the stored error issues since qits-2538, an issue page keeping it current; Metrics, qits-2340; Traces, qits-2342). Slow spans is no page of its own any
   * more but the Traces page's duration floor (qits-2536).
   */
  private readonly observabilityPages = outcomes('open-sidebar-observability-page', {
    rules: exit('projects/:slug/observability/rules'),
    logs: exit('projects/:slug/observability/logs'),
    errors: exit('projects/:slug/observability/errors'),
    metrics: exit('projects/:slug/observability/metrics'),
    memory: exit('projects/:slug/observability/memory'),
    traces: exit('projects/:slug/observability/traces'),
  });

  /**
   * The repository sidebar's entries (qits-2492), one exit per page of the open repository:
   * Overview, Code and Commits (qits-3051), Artifacts, Docs, Contracts, Entities, UI builder,
   * Release requests (qits-2506), Feature parity (qits-3721), and Depends on and Dependents (qits-2489, the repository's
   * maintenance).
   */
  private readonly repositoryPages = outcomes('open-sidebar-repository-page', {
    overview: exit('projects/:slug/components/:repo'),
    code: exit('projects/:slug/components/:repo/code'),
    commits: exit('projects/:slug/components/:repo/commits'),
    artifacts: exit('projects/:slug/components/:repo/artifacts'),
    docs: exit('projects/:slug/components/:repo/docs'),
    contracts: exit('projects/:slug/components/:repo/contracts'),
    entities: exit('projects/:slug/components/:repo/entities'),
    uiBuilder: exit('projects/:slug/components/:repo/ui-builder'),
    releaseRequests: exit('projects/:slug/components/:repo/release-requests'),
    parity: exit('projects/:slug/components/:repo/parity'),
    dependsOn: exit('projects/:slug/components/:repo/depends-on'),
    dependents: exit('projects/:slug/components/:repo/dependents'),
  });

  /** The repository sidebar's way back to the project's sidebar (qits-2492). */
  protected readonly repositoryBack = outcomes('leave-sidebar-repository', {
    components: exit('projects/:slug/components'),
  });

  /**
   * A page's own navigation in the sidebar (qits-2493): the template the open page holds, drawn in
   * the repository sidebar's place while it holds one (the UI builder's Routes, Entities and
   * Outcomes).
   */
  protected readonly pageNav = inject(SidebarOutlet);

  /**
   * The way back from a page's own navigation (qits-2493) to the repository's page, whose sidebar
   * is the repository's again: the UI builder's “← <repo>”.
   */
  protected readonly pageNavBack = outcomes('leave-sidebar-ui-builder', {
    overview: exit('projects/:slug/components/:repo'),
  });

  /** Each work page's exit, by its segment (`WORK_TABS`). */
  private readonly workPageExits: Readonly<Record<string, ExitOutcome<GlobalSectionPath>>> = {
    ideas: this.workPages.ideas,
    refinement: this.workPages.refinement,
    schedule: this.workPages.schedule,
    'in-progress': this.workPages.inProgress,
    acceptance: this.workPages.acceptance,
    archive: this.workPages.archive,
    orphaned: this.workPages.orphaned,
  };

  /**
   * The desk icon, at the top bar's right end: the platform's Desk (qits-2484), shown on every
   * page and at every width (qits-2792, qits-5417).
   */
  protected readonly desk = outcomes('open-project-desk', {
    open: exit('desk'),
  });

  /**
   * The OPEN issues of all projects (`AllOpenIssues`: `listWork` with `archetype=ISSUE&status=OPEN`,
   * qits-5417), followed for as long as the shell lives: the desk icon counts them. The shell reads
   * no other work.
   */
  protected readonly issues = inject(AllOpenIssues);

  /**
   * The OPEN issues of all projects, as the Desk page lists them (`openIssues`, qits-2976): the desk
   * icon's red badge, `200+` when the service cut the list, none at 0, before they are read or when the read failed.
   *
   * Staleness (qits-1270): `AllOpenIssues.follow`, which the shell holds while it lives:
   * `EntityTransitioned` naming an issue (one resolved) or `EntityCreated` naming one (one raised) → the open issues, read again at most once a second, in a hidden tab once it
   * is shown again (qits-5108). No poll.
   */
  protected readonly openIssueCount = computed(() =>
    openIssueCount(this.issues.issues().length, this.issues.truncated()),
  );

  /** Whether their read failed: the badge says `?` then, not that there are none (qits-5417). */
  protected readonly openIssuesUnknown = this.issues.failed;

  /** The desk icon's name and tooltip: `Desk`, or `Desk, 4 open issues` (qits-2976). */
  protected readonly deskName = computed(() =>
    deskLabel(this.issues.issues().length, this.openIssuesUnknown(), this.issues.truncated()),
  );

  /** The badge's data marks (qits-2141): a count derived from the open issues' archetypes and statuses. */
  protected readonly openIssueMarks = {
    source: sourceMark(OPEN_ISSUES),
    derived: 'archetype status truncated',
  };

  /**
   * Settings, with the gear's icon, at the sidebar's foot (qits-2792; the top bar's gear before):
   * the open project's settings (epic qits-2000), where the theme is chosen.
   */
  protected readonly settings = outcomes('open-project-settings', {
    open: exit('projects/:slug/setup'),
  });

  /**
   * The sidebar's platform pages, below the global sections, with no project open only: Network
   * access (qits-2262), this app's page again (qits-3060); no project's concern (qits-2485).
   */
  protected readonly platformPages = outcomes('open-sidebar-network-access', {
    networkAccess: exit('network-access'),
  });

  /**
   * The sidebar's Agent configuration (qits-3054), below Network access with no project open: the
   * platform-wide session surfaces.
   */
  protected readonly agentConfiguration = outcomes('open-sidebar-agent-configuration', {
    open: exit('agent-configuration'),
  });

  /**
   * The sidebar's Projects (qits-2532): the first global entry, the project picker, current on it.
   */
  protected readonly projects = outcomes('open-sidebar-projects', {
    open: exit('projects'),
  });

  /**
   * The sidebar's Events (qits-2906): the platform's events across every project, after Projects.
   * The owner's ruling: what sits under a project is that project's, so events across projects
   * are listed only here, in the root navigation; the top bar's notifications panel is scoped to
   * the open project while one is.
   */
  protected readonly events = outcomes('open-sidebar-events', {
    open: exit('events'),
  });

  /**
   * The sidebar's Agents (qits-5418): the ACTIVE agents and workspaces of all projects, which belong
   * to the platform, not to a project. The entry stays current on an agent's page and on a slot's
   * (`workspaces/<slot id>`).
   */
  protected readonly agentsPage = outcomes('open-sidebar-agents', {
    open: exit('agents'),
  });

  /** The Agents section's pages below the sidebar's Agents (qits-6016: Workers; qits-6022: Active, Archive). */
  private readonly agentsPages = outcomes('open-sidebar-agents-page', {
    active: exit('agents'),
    archive: exit('agents/archive'),
    workers: exit('agents/workers'),
  });

  /**
   * The sidebar's System (qits-2344): the System section, qits-system's one swarm, which belongs
   * to no project. `system` opens the swarm's services (a redirect), and the entry stays current
   * on every page below it.
   */
  protected readonly system = outcomes('open-sidebar-system', {
    open: exit('system'),
  });

  /**
   * The sidebar's Mirror (qits-2357): the Mirror section, qits-mirror's pull-through caches, which
   * belong to no project. `mirror` opens the Caches page (a redirect, qits-2479), and the entry
   * stays current on every page below it.
   */
  protected readonly mirror = outcomes('open-sidebar-mirror', {
    open: exit('mirror'),
  });

  /**
   * The sidebar's Orchestrator (qits-2359): the Orchestrator section, qits-orchestrator's
   * technical processes, which belong to no project. `orchestrator` opens the gc process (a
   * redirect), and the entry stays current on every page below it.
   */
  protected readonly orchestrator = outcomes('open-sidebar-orchestrator', {
    open: exit('orchestrator'),
  });

  /**
   * The System section's pages below the sidebar's System, one exit per page, listed while the
   * section is open: Signing keys (qits-4182), Egress secrets (qits-5777) and Backups (qits-6000).
   */
  private readonly systemPages = outcomes('open-sidebar-system-page', {
    signingKeys: exit('system/signing-keys'),
    egressSecrets: exit('system/egress/secrets'),
    backups: exit('system/backups'),
  });

  /**
   * The Orchestrator section's pages below the sidebar's Orchestrator, one exit per process
   * (qits-2480), listed while the section is open: Garbage collection (`gc`), Manifest scan
   * (`scan`) and SBOM check (`sbom-check`, qits-2490), the processes qits-orchestrator runs today. A
   * static list: the shell reads no processes.
   */
  private readonly orchestratorPages = outcomes('open-sidebar-orchestrator-page', {
    gc: exit('orchestrator/processes/:kind'),
    scan: exit('orchestrator/processes/:kind'),
    sbomCheck: exit('orchestrator/processes/:kind'),
  });

  /**
   * The Mirror section's pages below the sidebar's Mirror, one exit per page (qits-2479), listed
   * while the section is open: Caches (every cache root, qits-2471) and OCI upstreams (qits-2357).
   */
  private readonly mirrorPages = outcomes('open-sidebar-mirror-page', {
    caches: exit('mirror/repositories'),
    upstreams: exit('mirror/upstreams'),
  });

  /**
   * The sidebar's IdP admin (qits-2481, qits-6073): the IdP admin section (Clients, Users,
   * Signed-in devices). `idp` opens the clients (a redirect), and the entry stays current on every
   * page below it.
   */
  protected readonly idp = outcomes('open-sidebar-idp', {
    open: exit('idp'),
  });

  /**
   * The sidebar's Toggles (qits-2704): the Toggles section, qits-toggles' declared feature toggles,
   * which belong to no project. `toggles` opens the list, and the entry stays current on a
   * toggle's rule editor below it.
   */
  protected readonly toggles = outcomes('open-sidebar-toggles', {
    open: exit('toggles'),
  });

  /** The IdP admin section's pages below the sidebar's IdP admin, one exit per page (qits-2481). */
  private readonly idpPages = outcomes('open-sidebar-idp-page', {
    clients: exit('idp/clients'),
    users: exit('idp/users'),
    devices: exit('idp/devices'),
  });

  /**
   * The sidebar's global sections: where the sections that belong to no project go, shown in the
   * project's sections' place while no project is open, and not at all while one is: Projects
   * (qits-2532), Work and Releases (qits-5892, of all projects), Events (qits-2906: events across every project, which belong here only), Agents (qits-5418), System (qits-2344; the root Artifacts of
   * qits-2316 is gone, qits-2477), Mirror (qits-2357), Orchestrator (qits-2359) and IdP admin
   * (qits-2481), in-app sections. An in-app section may list its own pages
   * below it (`children`, qits-2346): System's Services, Nodes, Configs (qits-2348), Secrets
   * (qits-2350), Targets (qits-2351) and Signing keys (qits-4182), one exit each of
   * `open-sidebar-system-page`, and IdP
   * admin's Clients, Users and Signed-in devices, one exit each of `open-sidebar-idp-page`;
   * qits-2347…qits-2356 each add one child there. Mirror lists Caches and OCI upstreams
   * (qits-2479), one exit each of `open-sidebar-mirror-page`; Orchestrator lists its processes
   * (qits-2480): Garbage collection, which `orchestrator` opens, Manifest scan and SBOM check
   * (qits-2490), one exit each of `open-sidebar-orchestrator-page`. Toggles (qits-2704) lists no
   * pages of its own.
   */
  protected readonly globalLinks = computed((): readonly GlobalLink[] => {
    if (this.selected.slug() !== undefined) return [];
    if (this.ui() === 'nodes') {
      const { overview, services, serviceNode, add, orphans } = this.nodesPages;
      const url = this.selected.url();
      const path = this.path();
      const servicesUrl = services.url();
      const inServices = path === servicesUrl || path.startsWith(`${servicesUrl}/`);
      const queryIndex = url.indexOf('?');
      const rawQuery = queryIndex >= 0 ? url.slice(queryIndex + 1).split('#')[0] : '';
      const rawNode =
        path === servicesUrl ? new URLSearchParams(rawQuery).get('node')?.trim() : undefined;
      const selectedServiceNode = rawNode ? rawNode : null;
      return [
        {
          kind: 'exit',
          label: 'Overview',
          exit: overview,
          // The entry of a node's page too: only the other entries are pages of their own.
          current:
            inServices || [add.url(), orphans.url()].includes(path)
              ? null
              : path === '/nodes'
                ? 'page'
                : 'true',
        },
        {
          kind: 'exit',
          label: 'Services',
          exit: services,
          // The entry of a service's page and per-node filtered services too (qits-6098).
          current: !inServices
            ? null
            : path === servicesUrl && !selectedServiceNode
              ? 'page'
              : 'true',
          alwaysOpen: true,
          children: this.activeSwarmNodes.active().map((target) => ({
            key: `node:${target}`,
            label: target,
            exit: serviceNode,
            path: servicesUrl,
            query: { node: target },
            current: path === servicesUrl && selectedServiceNode === target ? 'page' : null,
          })),
        },
        { kind: 'exit', label: 'Orphans', exit: orphans },
        { kind: 'exit', label: 'Add a node', exit: add },
      ];
    }
    if (this.ui() === 'public') {
      return [{ kind: 'exit', label: 'Overview', exit: this.publicPages.overview }];
    }
    const query = this.scope.query();
    const releases = this.releasesPages;
    const system = this.systemPages;
    const mirror = this.mirrorPages;
    const idp = this.idpPages;
    const orchestrator = this.orchestratorPages;
    return [
      { kind: 'exit', label: 'Projects', exit: this.projects.open },
      {
        kind: 'exit',
        label: 'Work',
        exit: this.allProjects.work,
        query,
        children: WORK_TABS.flatMap((tab) => {
          const to = this.workPageExits[tab.segment];
          return to
            ? [
                {
                  label: tab.label,
                  exit: to,
                  path: to.url(),
                  query,
                  ...(tab.segment === 'ideas' ? { unnamed: true } : {}),
                },
              ]
            : [];
        }),
      },
      {
        kind: 'exit',
        label: 'Releases',
        exit: this.allProjects.releases,
        query,
        note: this.latestRelease(),
        children: [
          { label: 'Requests', exit: releases.requests, path: releases.requests.url(), query },
          {
            label: 'Builds',
            exit: releases.builds,
            path: releases.builds.url(),
            query,
            unnamed: true,
          },
          {
            label: 'Flaky tests',
            exit: releases['flaky-tests'],
            path: releases['flaky-tests'].url(),
            query,
          },
        ],
      },
      { kind: 'exit', label: 'Events', exit: this.events.open },
      {
        kind: 'exit',
        label: 'Agents',
        exit: this.agentsPage.open,
        current: within(this.path(), WORKSPACES) ? 'page' : undefined,
        children: [
          {
            label: 'Active',
            exit: this.agentsPages.active,
            path: this.agentsPages.active.url(),
            exact: true,
            unnamed: true,
          },
          {
            label: 'Archive',
            exit: this.agentsPages.archive,
            path: this.agentsPages.archive.url(),
          },
          {
            label: 'Workers',
            exit: this.agentsPages.workers,
            path: this.agentsPages.workers.url(),
          },
        ],
      },
      {
        kind: 'exit',
        label: 'System',
        exit: this.system.open,
        children: [
          {
            label: 'Signing keys',
            exit: system.signingKeys,
            path: system.signingKeys.url(),
          },
          {
            label: 'Egress secrets',
            exit: system.egressSecrets,
            path: system.egressSecrets.url(),
          },
          {
            label: 'Backups',
            exit: system.backups,
            path: system.backups.url(),
          },
        ],
      },
      {
        kind: 'exit',
        label: 'Mirror',
        exit: this.mirror.open,
        children: [
          { label: 'Caches', exit: mirror.caches, path: mirror.caches.url() },
          { label: 'OCI upstreams', exit: mirror.upstreams, path: mirror.upstreams.url() },
        ],
      },
      {
        kind: 'exit',
        label: 'Orchestrator',
        exit: this.orchestrator.open,
        children: [
          {
            label: 'Garbage collection',
            exit: orchestrator.gc,
            params: { kind: 'gc' },
            path: orchestrator.gc.url({ kind: 'gc' }),
          },
          {
            label: 'Manifest scan',
            exit: orchestrator.scan,
            params: { kind: 'scan' },
            path: orchestrator.scan.url({ kind: 'scan' }),
          },
          {
            label: 'SBOM check',
            exit: orchestrator.sbomCheck,
            params: { kind: 'sbom-check' },
            path: orchestrator.sbomCheck.url({ kind: 'sbom-check' }),
          },
        ],
      },
      {
        kind: 'exit',
        label: 'IdP admin',
        exit: this.idp.open,
        children: [
          { label: 'Clients', exit: idp.clients, path: idp.clients.url() },
          { label: 'Users', exit: idp.users, path: idp.users.url() },
          { label: 'Signed-in devices', exit: idp.devices, path: idp.devices.url() },
        ],
      },
      { kind: 'exit', label: 'Toggles', exit: this.toggles.open },
    ];
  });

  /** The pages of the Nodes UI (qits-5015, qits-6098), the sidebar's only entries while the page is in it. */
  private readonly nodesPages = outcomes('open-sidebar-nodes-page', {
    overview: exit('nodes'),
    services: exit('nodes/-/services'),
    serviceNode: exit('nodes/-/services'),
    add: exit('nodes/-/add'),
    orphans: exit('nodes/-/orphans'),
  });

  /** The page of the Public UI (qits-5261), the sidebar's only entry while the page is in it. */
  private readonly publicPages = outcomes('open-sidebar-public-page', {
    overview: exit('public'),
  });

  /** Whether any global section can be shown (an in-app one, or one with an address). */
  protected readonly globalShown = computed(() =>
    this.globalLinks().some((link) => link.kind === 'exit' || link.href),
  );

  /**
   * The trail's brand and its crumbs before the last (epic qits-2000), one per layer of the
   * sidebar (qits-2570): home (the root layer's), the open project's landing page and the open
   * repository's (its Overview). The UI builder's crumb is always the last, so it has no exit.
   */
  private readonly trail = outcomes('follow-breadcrumb', {
    home: exit(''),
    nodes: exit('nodes'),
    project: exit('projects/:slug'),
    repository: exit('projects/:slug/components/:repo'),
  });

  /** The UIs the heading's menu offers, and which of them the page is in (qits-5015). */
  protected readonly uis = platformUis();
  protected readonly ui = computed(() => uiAt(this.selected.url()));

  /** The trail's brand: the UI the page is in, leading to that UI's first page. */
  protected readonly home = computed((): Crumb =>
    this.ui() === 'nodes'
      ? { label: 'Nodes', exit: this.trail.nodes }
      : this.ui() === 'public'
        ? // Its one page is its first page, so its brand is always where the user is.
          { label: 'Public' }
        : { label: 'Qits', exit: this.trail.home },
  );

  /** The URL's path, without query and fragment. */
  private readonly path = computed(() => this.selected.url().split(/[?#]/)[0]);

  /** The open project's slug, the exits' param; empty while no project is open. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /**
   * The newest release request (`latestReleaseRequest`) of the projects the page shows, as the line
   * below the sidebar's Releases entry: its repository and version, and its state. The requests are
   * `ProjectReleaseRequests`' (read across root pages for all projects, qits-6087, and scoped on
   * filtered Work/Releases); until they are there, or without any, there is no line.
   *
   * Staleness (qits-1270): that resource's `RELEASE_REQUEST_EVENTS` `refreshOn` reads the answer
   * again, so a request FINALIZED by `ReleaseRequestStateChanged` moves this line too.
   */
  private readonly latestRelease = computed((): NavNote | undefined => {
    const latest = latestReleaseRequest(this.releaseRequests.requests());
    if (!latest) return undefined;
    const badge = requestBadge(latest);
    const text = [latest.repoName, latest.version].filter(Boolean).join(' ');
    return {
      text,
      chip: badge.label,
      tone: badge.tone,
      title: `${text}: ${requestTitle(latest)} (${badge.label})`,
      marks: {
        source: sourceMark(PROJECT_RELEASE_REQUESTS),
        item: itemMark('qualifiedId', latest.qualifiedId),
        derived: 'repoName version state approvalRequired approvalState updatedAt',
      },
    };
  });

  /**
   * The sidebar lists the open project's sections; with no project open there are none, and only
   * the platform's pages below them show. Where you are is the breadcrumb's job, so the sidebar
   * does not repeat the project's name.
   */
  protected readonly links = computed((): readonly NavLink[] => {
    const slug = this.selected.slug();
    if (slug === undefined) return [];
    const params = { slug };
    const link = (key: SectionKey, label: string, to: ProjectPageExit): NavLink => ({
      key,
      label,
      exit: to,
      path: to.url(params),
    });
    const sections = this.sections;
    return [
      { ...link('components', 'Components', sections.components), search: true },
      {
        ...link('deployments', 'Deployments', sections.deployments),
        children: [
          {
            label: 'Requests',
            exit: this.deploymentsPages.requests,
            path: this.deploymentsPages.requests.url(params),
          },
        ],
      },
      {
        ...link('observability', 'Observability', sections.observability),
        children: [
          {
            label: 'Rules',
            exit: this.observabilityPages.rules,
            path: this.observabilityPages.rules.url(params),
          },
          {
            label: 'Logs',
            exit: this.observabilityPages.logs,
            path: this.observabilityPages.logs.url(params),
          },
          {
            label: 'Errors',
            exit: this.observabilityPages.errors,
            path: this.observabilityPages.errors.url(params),
          },
          {
            label: 'Metrics',
            exit: this.observabilityPages.metrics,
            path: this.observabilityPages.metrics.url(params),
          },
          {
            label: 'Memory',
            exit: this.observabilityPages.memory,
            path: this.observabilityPages.memory.url(params),
          },
          {
            label: 'Traces',
            exit: this.observabilityPages.traces,
            path: this.observabilityPages.traces.url(params),
          },
        ],
      },
      link('events', 'Events', sections.events),
    ];
  });

  /** The open repository's name while the URL is one of its pages (qits-2492), else undefined. */
  protected readonly repository = computed((): string | undefined => {
    const slug = this.selected.slug();
    if (slug === undefined) return undefined;
    return repositoryAt(this.selected.url(), `/projects/${slug}`)?.repo;
  });

  /**
   * The repository sidebar's entries (qits-2492): each page with its exit and its `aria-current`
   * (Overview `page` on the repository's own page only, the others by `[qitsExit]`'s path rule, so
   * Contracts stays current on a state's page; Dependents on a release's adoption page,
   * qits-2489; Docs on the userflow traces page, which its Userflows
   * section links, qits-3318). Every entry shows for every repository: each page says
   * itself when the repository has nothing for it.
   */
  protected readonly repositoryLinks = computed(() => {
    const slug = this.selected.slug();
    const repo = this.repository();
    if (slug === undefined || repo === undefined) return [];
    const pages = this.repositoryPages;
    const overview = pages.overview.url({ slug, repo });
    const path = this.selected.url().split(/[?#]/)[0];
    const atOverview = path === overview;
    const below = (segment: string) =>
      path.startsWith(`${overview}/${segment}/`) ? ('page' as const) : undefined;
    return [
      { label: 'Overview', exit: pages.overview, current: atOverview ? ('page' as const) : null },
      { label: 'Code', exit: pages.code, current: undefined },
      { label: 'Commits', exit: pages.commits, current: undefined },
      { label: 'Artifacts', exit: pages.artifacts, current: undefined },
      { label: 'Docs', exit: pages.docs, current: below(USERFLOWS) },
      { label: 'Contracts', exit: pages.contracts, current: undefined },
      { label: 'Entities', exit: pages.entities, current: undefined },
      { label: 'UI builder', exit: pages.uiBuilder, current: undefined },
      { label: 'Release requests', exit: pages.releaseRequests, current: undefined },
      { label: 'Feature parity', exit: pages.parity, current: undefined },
      { label: 'Depends on', exit: pages.dependsOn, current: undefined },
      { label: 'Dependents', exit: pages.dependents, current: below(ADOPTION) },
    ];
  });

  /** The project's sections as the sidebar renders them: none while a repository is open. */
  protected readonly shownLinks = computed(() => (this.repository() ? [] : this.links()));

  /**
   * Where the URL is, as the trail names it (qits-2570): one crumb per layer of the sidebar after
   * the "Qits" brand, the root layer's, each naming what owns its layer, never the page within it
   * (the sidebar's highlight shows that). The layer is decided from the route alone, so the server
   * render reads the same:
   *
   * - the Nodes UI (qits-5015): `Nodes`, and on a node's page `Nodes › <node>`;
   * - the Public UI (qits-5261): `Public`;
   * - no project open: the brand alone (Projects, System, Mirror, Orchestrator, IdP admin), but for
   *   a page below a global section's page (qits-2533), which names its thing by its decoded id
   *   (`globalLeaf`): `Qits › <work item id>`, `Qits › <release request id>`, `Qits › <service id>`, `Qits › <cache repository>`, `Qits › <node id>`;
   * - a project's page outside any repository: `Qits › <project>`;
   * - a repository's page (qits-2492): `Qits › <project> › <repo>`;
   * - the UI builder (qits-2493, whose own navigation replaces the repository sidebar):
   *   `Qits › <project> › <repo> › UI Builder`.
   *
   * Every crumb before the last leads to its layer's landing page through its `follow-breadcrumb`
   * exit; the last is where the user is (`trailCurrent`).
   */
  private readonly layer = computed((): { crumbs: readonly Crumb[]; landing: boolean } => {
    const url = this.selected.url();
    const path = url.split(/[?#]/)[0];
    const slug = this.selected.slug();
    if (this.ui() === 'nodes') {
      const node = globalLeaf(url, '/nodes');
      // `-` holds the UI's own pages, which no node can be named.
      if (node === undefined || node === '-') return { crumbs: [], landing: path === '/nodes' };
      return { crumbs: [{ label: node }], landing: true };
    }
    if (this.ui() === 'public') return { crumbs: [], landing: true };
    if (slug === undefined) {
      const pages = this.globalLinks().flatMap((link) =>
        link.kind === 'exit' ? (link.children ?? []) : [],
      );
      const named = pages.flatMap((page) =>
        page.unnamed ? [] : [page.path, ...(page.alsoOn ?? [])],
      );
      for (const page of [WORK_DETAIL, IDEA_DETAIL, ...named]) {
        const leaf = globalLeaf(url, page);
        if (leaf === undefined) continue;
        // The thing's own page is its landing page; its tabs are pages within it.
        const landing =
          path
            .slice(page.length + 1)
            .split('/')
            .filter(Boolean).length === 1;
        return { crumbs: [{ label: leaf }], landing };
      }
      return { crumbs: [], landing: path === '/' || path === '' || path === '/projects' };
    }
    const params = { slug };
    const project = this.selected.project();
    const projectCrumb: Crumb = {
      label: project?.name ?? slug,
      exit: this.trail.project,
      params,
      marks: project
        ? { source: sourceMark(PROJECT_LIST), item: itemMark('slug', project.slug), field: 'name' }
        : undefined,
    };
    const base = `/projects/${slug}`;
    const repository = repositoryAt(url, base);
    if (!repository) return { crumbs: [projectCrumb], landing: path === base };
    const repo = repository.repo;
    const repoCrumb: Crumb = {
      label: repo,
      exit: this.trail.repository,
      params: { slug, repo },
    };
    const [own, ...below] = repository.rest;
    if (own === UI_BUILDER) {
      return {
        crumbs: [projectCrumb, repoCrumb, { label: 'UI Builder' }],
        landing: below.length === 0,
      };
    }
    return { crumbs: [projectCrumb, repoCrumb], landing: own === undefined };
  });

  /** The trail's crumbs after the brand: one per layer (`layer`). */
  protected readonly crumbs = computed(() => this.layer().crumbs);

  /**
   * The last crumb's (or the lone brand's) `aria-current` (qits-2570): `page` on its layer's
   * landing page (`/projects` for the root layer, `/projects/<slug>`, a repository's Overview, the
   * UI builder itself, a global thing's own page), `location` on every other page of the layer,
   * where it names the layer and not the page.
   */
  protected readonly trailCurrent = computed(() => (this.layer().landing ? 'page' : 'location'));

  /**
   * The section the URL is in (its page or one below it): a sidebar link, or Setup from the sidebar's Settings.
   */
  protected readonly section = computed((): NavLink | undefined => {
    const slug = this.selected.slug();
    if (slug === undefined) return undefined;
    const url = this.selected.url();
    const setup: NavLink = {
      key: 'setup',
      label: 'Setup',
      exit: this.settings.open,
      path: this.settings.open.url({ slug }),
    };
    return [...this.links(), setup].find((link) => within(url, link.path));
  });

  /** Whether the URL is `page` or one below it. */
  private isAt(page: NavPage): boolean {
    return within(this.selected.url(), page.path);
  }

  /**
   * A section's `aria-current`: `page` when it is the current page, `true` when the current page
   * is one of its own pages in the sidebar below it (or another page of the section).
   */
  protected currentOf(link: NavLink): 'page' | 'true' | null {
    if (link.path !== this.section()?.path) return null;
    return link.children?.some((child) => this.isAt(child)) ? 'true' : 'page';
  }

  /** Whether the URL is within a global section: its page or one below it (qits-2346). */
  private isInGlobal(link: GlobalLink & { kind: 'exit' }): boolean {
    return within(this.selected.url(), link.exit.url()) || link.current === 'page';
  }

  /**
   * A global section's `aria-current`, as `currentOf` is a project section's (qits-2346): for one
   * with pages of its own, `page` on its page, `true` when the current page is one of its pages
   * below it, none outside it; for one without, unbound (`undefined`), so `[qitsExit]`'s path rule
   * marks it `page` on every page below it.
   */
  protected globalCurrentOf(
    link: GlobalLink & { kind: 'exit' },
  ): 'page' | 'true' | null | undefined {
    if (link.current !== undefined) return link.current;
    if (!link.children?.length) return undefined;
    if (!this.isInGlobal(link)) return null;
    return link.children.some((child) =>
      child.exact
        ? this.path() === child.path || this.isAlsoAt(child)
        : this.isAt(child) || this.isAlsoAt(child),
    )
      ? 'true'
      : 'page';
  }

  /**
   * A global section's page's `aria-current`: explicit `child.current` when provided (qits-6098),
   * `page` on a page it stays current on outside its own path (`alsoOn`, qits-2356), exact path
   * match when `exact` is set, else unbound so `[qitsExit]`'s path rule decides.
   */
  protected globalChildCurrent(child: GlobalChild): 'page' | null | undefined {
    if (child.current !== undefined) return child.current;
    if (this.isAlsoAt(child)) return 'page';
    if (child.exact) return this.path() === child.path ? 'page' : null;
    return undefined;
  }

  /** Whether the URL is one of the pages `child` stays current on outside its own path. */
  private isAlsoAt(child: GlobalChild): boolean {
    return (child.alsoOn ?? []).some((path) => within(this.selected.url(), path));
  }

  /**
   * A global section's own pages as the sidebar renders them (qits-2346, qits-6098): all of them
   * while `alwaysOpen` is set or the URL is within the section, none otherwise. Not rendered rather
   * than hidden, as `openChildren` (qits-2225).
   */
  protected openGlobalChildren(link: GlobalLink & { kind: 'exit' }): readonly GlobalChild[] {
    return link.alwaysOpen || this.isInGlobal(link) ? (link.children ?? []) : [];
  }

  /**
   * A section's own pages as the sidebar renders them: all of them while the section is open,
   * none otherwise. Not rendered rather than hidden (ticket qits-2225): a closed section's links
   * are triggers no person can reach (the sidebar has no control that opens a section without
   * leaving for it), and the outcome check counts a trigger a route renders and never shows
   * against that route.
   */
  protected openChildren(link: NavLink): readonly NavChild[] {
    return link.path === this.section()?.path ? (link.children ?? []) : [];
  }

  /** A note's chip colours; neutral while there is no note. */
  protected chip(tone: ChipTone | undefined): string {
    return chipClass(tone ?? 'neutral');
  }

  protected readonly navOpen = signal(false);

  constructor() {
    // A choice in a page's own navigation closes the burger's, as a sidebar link does (qits-2493).
    inject(DestroyRef).onDestroy(this.pageNav.onClose(() => this.closeNav()));
    this.issues.follow(inject(DestroyRef));
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
  }

  protected closeNav(): void {
    this.navOpen.set(false);
  }

  /**
   * A leaving global section's click: a plain primary click
   * records `open` and leaves for `href`, in this tab (`open.leave`); a click with a modifier,
   * another button or no `href` yet is the browser's, as `QitsExit` leaves it, and records nothing.
   */
  protected leave(event: MouseEvent, href: string, open: ExternalOutcome): void {
    if (
      !href ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    open.leave(href);
    this.closeNav();
  }
}

/** Where a work item's page is (`work/detail/:id`): the trail names the item. */
const WORK_DETAIL = '/work/detail';

/** Where an idea's page is (`work/ideas/detail/:ideaId`): the trail names the idea. */
const IDEA_DETAIL = '/work/ideas/detail';

/** True when `url` is `path` or a page below it, query and fragment ignored. */
function within(url: string, path: string): boolean {
  return url === path || /^[/?#]/.test(url.startsWith(path) ? url.slice(path.length) : 'x');
}

/**
 * The id of the page right below the global section page at `path` (qits-2533), decoded:
 * `/system/swarm/services/abc` below `/system/swarm/services` is "abc", and
 * `/system/swarm/nodes/n1/containers` below `/system/swarm/nodes` is "n1". Undefined for the page
 * itself and anything outside it.
 */
export function globalLeaf(url: string, path: string): string | undefined {
  if (!url.startsWith(`${path}/`)) return undefined;
  const id = url
    .slice(path.length + 1)
    .split(/[?#]/)[0]
    .split('/')[0];
  if (!id) return undefined;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/** Where the slots' pages are, `/workspaces/<slot id>`: the root sidebar's Agents is current there. */
const WORKSPACES = '/workspaces';

/**
 * The components section's segment below a project: `/projects/<slug>/components` (qits-2491;
 * the old `repositories` redirects).
 */
export const REPOSITORIES = 'components';

/** A repository's releases' adoption segment, `<repo>/adoption/<version>`, below Dependents. */
const ADOPTION = 'adoption';

/** A repository's userflow traces' segment, `<repo>/userflows/traces`, below Docs (qits-3318). */
const USERFLOWS = 'userflows';

/** The UI builder's segment below a repository, the one page with a layer of its own (qits-2493). */
const UI_BUILDER = 'ui-builder';

/** Where in a repository the URL is: the repository's name, and the segments below it. */
export interface RepositoryAt {
  readonly repo: string;
  /** The segments below the repository, as in the URL (`[]` on its own page). */
  readonly rest: readonly string[];
}

/**
 * The repository of the project at `project` (`/projects/<slug>`) the URL is on (qits-2492):
 * `<project>/components/<repo>` and every page below it, the name decoded, query and fragment
 * ignored. Undefined for the list itself and anything outside it.
 */
export function repositoryAt(url: string, project: string): RepositoryAt | undefined {
  const prefix = `${project}/${REPOSITORIES}/`;
  if (!url.startsWith(prefix)) return undefined;
  const [repo, ...rest] = url.slice(prefix.length).split(/[?#]/)[0].split('/');
  if (!repo) return undefined;
  return { repo: decodeURIComponent(repo), rest: rest.filter(Boolean) };
}
