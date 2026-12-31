import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { exit, outcomes, QitsEntity, QitsEntityList, QitsExit, QitsField } from '@qits/angular';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { isPendingRelease } from '$core/projects/projects.consumes';
import { ProjectScope } from '$core/projects/project-scope';
import { requestTone } from '$core/projects/release-request-states';
import { releaseRequestRef, requestTitle } from '$core/projects/release-requests';
import { queueChip } from '$core/release/release-steps';
import { attentionOf, lifecycleSummary } from '$core/release-requests/release-lifecycle';
import { LifecycleLine } from '$ui/components/lifecycle-line/lifecycle-line';
import { chipClass, type ChipTone } from '$ui/components/chip/chip';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** How long a burst of domain events waits before the requests are fetched again. */
export { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';

/**
 * The top bar's lightning menu: the pending release requests of the page's projects (all projects
 * across root navigation, qits-6087; the open project or filtered projects in `/projects/:slug`,
 * `/work`, and `/releases`), each named by its logical id (`<repository>-rr-<n>`) and shown with its
 * state and its lifecycle as a line (`lifecycleSummary`): a cog for the automations, phase chips, a
 * shield for each group of gates. Shown across every route under the shell (`qits`, `nodes`, and
 * `public`), hidden only when the URL names an unknown project slug.
 *
 * The requests keep the answer's order, the order the platform runs them (qits-3953), each with
 * its place in the queue (`running`, `next #2`, `waiting`) beside its state. A request that needs
 * a person (`attentionOf`: an approval to give, a conflict, a failed gate or automation) has an
 * amber border, and its shield or cog stands out; its link opens the request's page at that check,
 * whose name is in the link's tooltip. The button's badge counts those requests, in red; with none, it counts the
 * pending requests, in amber.
 *
 * The requests are the shell's (`ProjectReleaseRequests`, qits-2146), which hands the menu its
 * `qitsResource` (`requests`): read across root pages (all projects) and scoped on `/projects/:slug`,
 * `/work`, and `/releases` (never on SSR), so the button carries their count
 * right away (none when nothing is pending), one request for the shell, the menu and the Release
 * Requests page. An opening after a failed read reads them again.
 * Staleness (qits-5566): `ProjectReleaseRequests` keeps the requests by qits-release's live stream,
 * or by events without one; their places in the queue only while the panel is open (`showPlaces`).
 * The panel holds the requests only: the runners, slots and release memory are the nodes menu's
 * (qits-4006).
 * What it shows carries the data marks (qits-2141): the list is the requests' read, each row its
 * request (`qitsEntity` by `qualifiedId`) with each value its field or the fields it is derived from; the
 * badge is derived from the answer's `requests`.
 * The button and the panel are `ui-dropdown`'s. Each request links to its page
 * (`/releases/requests/<requestId>`); following the link closes the panel. The link
 * is a declared exit (`open-menu-release-request`, epic qits-2000), declared here rather than
 * handed down from the shell that draws the menu: like the shell's, a pattern's declarations are
 * app-wide. A request needing a person carries its first check's anchor as the fragment.
 */
@Component({
  selector: 'app-release-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, LifecycleLine, QitsEntity, QitsEntityList, QitsExit, QitsField, Spinner],
  // One display class or the other: a static display class would beat `hidden`. `ml-auto` pushes
  // the menu and the settings gear after it to the right end of the top bar.
  host: {
    '[class]': "shown() ? 'inline-flex' : 'hidden'",
  },
  template: `
    <ui-dropdown
      #menu
      label="Release requests"
      panelLabel="Pending release requests"
      panelId="release-menu"
      (opened)="load()"
    >
      <svg
        dropdown-trigger
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="size-5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
      </svg>
      <span
        dropdown-trigger
        class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-[0.625rem] leading-4 font-semibold"
        [class]="
          (attentionCount()
            ? 'bg-danger text-fg-on-accent'
            : 'bg-warning-soft text-warning-strong ring-1 ring-warning-line') +
          (count() ? '' : ' hidden')
        "
        aria-hidden="true"
        [qitsEntityList]="requests()"
        [fieldOf]="answer()"
        [qitsField]="marks.badge"
        >{{ attentionCount() || count() }}</span
      >
      <ui-spinner dropdown-panel [state]="state()" class="min-h-16">
        <ul class="m-0 list-none p-0" [qitsEntityList]="requests()">
          @for (row of rows(); track row.request.qualifiedId) {
            @let request = row.request;
            <li
              class="border-b border-line-subtle last:border-b-0"
              [class]="
                row.attention.length ? 'border-l-4 border-l-warning-line bg-warning-soft' : ''
              "
              [qitsEntity]="request"
              entityKey="qualifiedId"
            >
              <a
                class="flex flex-col gap-1 px-3 py-2 no-underline hover:bg-surface-muted"
                [qitsExit]="opening.request"
                [exitParams]="{ requestId: ref(request) }"
                [exitFragment]="row.attention[0]?.anchor"
                [attr.title]="
                  row.attention[0] ? row.attention[0].action + ': ' + row.attention[0].label : null
                "
                (click)="menu.close()"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <span
                    class="truncate text-sm font-semibold text-fg"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['qualifiedId', 'repoName'] }"
                    >{{ request.qualifiedId ?? request.repoName }}</span
                  >
                  <span class="flex shrink-0 items-baseline gap-1">
                    @if (row.place; as place) {
                      <span
                        class="rounded px-1.5 text-[0.6875rem] leading-4 font-semibold"
                        [class]="chip(place.tone)"
                        [fieldOf]="request"
                        [qitsField]="marks.place"
                        data-queue
                        >{{ place.label }}</span
                      >
                    }
                    <span
                      class="rounded px-1.5 text-[0.6875rem] leading-4 font-semibold"
                      [class]="chip(requestTone(request.state))"
                      [fieldOf]="request"
                      qitsField="state"
                      >{{ request.state }}</span
                    >
                  </span>
                </div>
                <span
                  class="truncate text-[0.8125rem] text-fg-soft"
                  [fieldOf]="request"
                  [qitsField]="marks.title"
                  >{{ title(request) }}</span
                >
                <ui-lifecycle-line
                  [points]="row.summary"
                  [spread]="true"
                  [fieldOf]="request"
                  [qitsField]="marks.lifecycle"
                />
              </a>
            </li>
          }
        </ul>
        <p
          class="m-0 px-3 py-4 text-center text-sm text-fg-muted"
          [class.hidden]="state() !== 'loaded' || pending().length > 0"
        >
          No pending release requests
        </p>
      </ui-spinner>
    </ui-dropdown>
  `,
})
export class ReleaseMenu {
  /** The release requests of the page's projects (`ProjectScope`): the shell's `ProjectReleaseRequests.resource`. */
  readonly requests = input.required<ProjectReleaseRequests['resource']>();

  /** How the requests' read stands, as the shell's resource says it. */
  readonly state = input<LoadState>('loading');

  private readonly scope = inject(ProjectScope);
  protected readonly requestTone = requestTone;
  protected readonly ref = releaseRequestRef;
  protected readonly title = requestTitle;
  protected readonly marks = MARKS;

  /** Shown across all root and project pages; hidden only when the URL names an unknown project slug. */
  protected readonly shown = computed(() => !this.scope.unknown().length);

  /** A request's row, linked to the request's page (epic qits-2000). */
  protected readonly opening = outcomes('open-menu-release-request', {
    request: exit('releases/requests/:requestId'),
  });

  /** The requests' answer, once read; an empty one before. */
  protected readonly answer = computed(() => {
    const read = this.requests();
    return (read.hasValue() ? read.value() : undefined) ?? { requests: [] };
  });

  protected readonly pending = computed((): readonly ReleaseRequestEntry[] =>
    (this.answer().requests ?? []).filter(isPendingRelease),
  );

  /**
   * The pending requests with their lifecycle line, their place in the queue and what in them
   * needs a person, in the answer's order: the order the platform runs them (qits-3953). Never
   * sorted here; a request that needs a person stands out by its border, not by its place.
   */
  protected readonly rows = computed(() =>
    this.pending().map((request) => ({
      request,
      summary: lifecycleSummary(request),
      attention: attentionOf(request),
      place: queueChip(request.queue),
    })),
  );

  /** How many pending requests need a person: the badge shows these, in red, when there are any. */
  protected readonly attentionCount = computed(
    () => this.rows().filter((row) => row.attention.length).length,
  );

  /** How many are pending, once fetched; undefined before. */
  protected readonly count = computed(() =>
    this.state() === 'loaded' ? this.pending().length : undefined,
  );

  protected chip(tone: ChipTone): string {
    return chipClass(tone);
  }

  private readonly menu = viewChild.required<Dropdown>('menu');

  constructor() {
    const shared = inject(ProjectReleaseRequests);
    effect((onCleanup) => {
      if (this.menu().isOpen()) onCleanup(untracked(() => shared.showPlaces()));
    });
  }

  /** On each opening: the requests again after a failed read. */
  protected load(): void {
    untracked(() => {
      const requests = this.requests();
      if (requests.status() === 'error') requests.reload();
    });
  }
}

/**
 * The marks of a row's values computed from its request: the title from what it carries
 * (`requestTitle`: its sources), the lifecycle line from its pipeline, gates and
 * automations (`lifecycleSummary`).
 */
const MARKS = {
  /** The badge counts the pending requests, or the ones needing a person (active runs aside). */
  badge: { derived: ['requests'] },
  title: { derived: ['sources'] },
  lifecycle: { derived: ['pipeline', 'qualityGates', 'state'] },
  place: { derived: ['queue'] },
} as const;
