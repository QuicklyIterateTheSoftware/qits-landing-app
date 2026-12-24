import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { ALL, DomainEvents } from '$core/events/domain-events';
import { RECENT_EVENTS, type EventEntry } from '$core/events/events.consumes';
import { eventDistinction } from '$core/events/event-distinction';
import { RECENT_EVENTS_LIST } from '$core/events/events.operations';
import {
  eventsQuery,
  eventSubjects,
  matchesProjectEvents,
  mayMatchProjectEvents,
  NO_FILTER,
  type EventsScope,
} from '$core/events/project-events';
import { owedReload } from '$core/resources/owed-reload';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** An instant as `2026-01-01 00:00 UTC`: the same on every machine, so screenshots are stable. */
export function eventTime(instant: string | undefined): string {
  if (!instant) return '';
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * The top bar's notifications menu: the newest domain events (qits-events), newest first, of the
 * open project while one is open, else of every project.
 *
 * Scoped like the page it sits over (qits-2906, the owner's ruling: what sits under a project's
 * navigation is that project's; events across projects belong to the root navigation only). While
 * a project is open it reads its Events page's first page, `projectEventsQuery`
 * (`attr=projectid=<slug>&order=desc&limit=50`), and shows the newest {@link RECENT_EVENTS}; while
 * the URL names a project that is not loaded yet it reads nothing. With no project open it reads
 * the newest {@link RECENT_EVENTS} across projects (`limit=20`), the root Events page's first page.
 *
 * The events are read the first time the menu opens, never before, again on an opening after a
 * failure, and again when the open project changes once it was opened: its own `qitsResource`
 * over `RECENT_EVENTS_LIST` (qits-2146; the menu is mounted in the shell for the app's lifetime),
 * keyed by the scope. Once they are, every event the live stream brings (`DomainEvents`) that the
 * scope lets through (`matchesProjectEvents`, by its project's slug) is put at
 * the top, once, keeping the newest {@link RECENT_EVENTS}; a change of project drops them. The
 * button and the panel are `ui-dropdown`'s; the list scrolls inside the panel. A row's second line
 * is what tells the event apart from another of its name (`eventDistinction`, qits-2908), then
 * the event's description, else what it concerns (`eventSubjects`, as the Events page's rows name
 * it), since a project's events often carry no description.
 *
 * What it shows carries the data marks (qits-2141): the list its read (`qitsEntityList`), each row
 * its event (`qitsEntity`, by `id`; a live one is the same envelope the list's pact binds), each
 * value its field or the fields it is derived from (`qitsField`).
 *
 * Staleness (qits-1270): none needed; the live stream itself is what moves the list.
 */
@Component({
  selector: 'app-notifications-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'inline-flex' },
  template: `
    <ui-dropdown
      label="Notifications"
      panelLabel="Recent domain events"
      panelId="notifications-menu"
      (opened)="open()"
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
        <path d="M4 4h16v12H9l-5 4V4z" />
      </svg>
      <ui-spinner dropdown-panel [state]="state()" class="min-h-16">
        <ul class="m-0 max-h-96 list-none overflow-y-auto p-0" [qitsEntityList]="events">
          @for (event of recent(); track event.id) {
            <li
              class="flex flex-col gap-0.5 border-b border-line-subtle px-3 py-2 last:border-b-0"
              [qitsEntity]="event"
              entityKey="id"
            >
              <div class="flex items-baseline justify-between gap-2">
                <span
                  class="truncate text-sm font-semibold text-fg"
                  [fieldOf]="event"
                  qitsField="name"
                  >{{ event.name }}</span
                >
                <span
                  class="shrink-0 text-[0.6875rem] text-fg-muted tabular-nums"
                  [fieldOf]="event"
                  [qitsField]="{ derived: ['occurredAt'] }"
                  >{{ time(event.occurredAt) }}</span
                >
              </div>
              <span
                class="truncate text-[0.8125rem] text-fg-soft"
                [fieldOf]="event"
                [qitsField]="{ derived: ['description', 'payload'] }"
                >{{ gist(event) }}</span
              >
            </li>
          }
        </ul>
        <p
          class="m-0 px-3 py-4 text-center text-sm text-fg-muted"
          [class.hidden]="state() !== 'loaded' || recent().length > 0"
        >
          No events yet
        </p>
      </ui-spinner>
    </ui-dropdown>
  `,
})
export class NotificationsMenu {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Whether the menu has been opened: nothing is read before. */
  private readonly asked = signal(false);

  /**
   * Whose events the menu lists: the open project's (its slug), every project's (`null`)
   * with none open, or not known yet (`undefined`: the URL names a project that is not loaded).
   */
  private readonly scope = computed((): EventsScope | undefined =>
    this.selected.slug() === undefined ? null : this.selected.project()?.slug,
  );

  /** The newest events of the scope, read on the first opening (in the browser only). */
  protected readonly events = qitsResource(RECENT_EVENTS_LIST, () => {
    const scope = this.scope();
    if (!this.browser || !this.asked() || scope === undefined) return undefined;
    return { query: eventsQuery(scope, NO_FILTER, Date.now()) };
  });

  /** The events the live stream brought since the list loaded, newest first; none again on a new scope. */
  private readonly arrived = linkedSignal<unknown, readonly EventEntry[]>({
    source: this.scope,
    computation: () => [],
  });

  /** What the menu lists: the arrivals, then the list, each id once, at most the newest 20. */
  protected readonly recent = computed((): readonly EventEntry[] => {
    const listed = this.events.hasValue() ? (this.events.value()?.events ?? []) : [];
    const seen = new Set<string | undefined>();
    return [...this.arrived(), ...listed]
      .filter((event) => !seen.has(event.id) && !!seen.add(event.id))
      .slice(0, RECENT_EVENTS);
  });

  protected readonly time = eventTime;

  /** Reads the list again, for an event that does not say whose it is (`mayMatchProjectEvents`). */
  private readonly reread = owedReload(this.events);

  constructor() {
    inject(DomainEvents)
      .on([ALL])
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((event) => {
        const scope = this.scope();
        if (scope === undefined || !this.events.hasValue()) return;
        if (mayMatchProjectEvents(event, scope)) this.reread();
        if (!matchesProjectEvents(event, scope, NO_FILTER)) return;
        this.arrived.update((arrived) =>
          [event, ...arrived.filter((e) => e.id !== event.id)].slice(0, RECENT_EVENTS),
        );
      });
  }

  protected readonly state = computed((): LoadState => loadState(this.events));

  /**
   * A row's second line: first what tells the event apart from another of its name
   * (`eventDistinction`, qits-2908: a build's `previousStatus → status`, a release's package and
   * version), then the event's description, else what it concerns as the Events page names it
   * (`eventSubjects`: repository, release request, work items, branch, agent; no work item with no
   * project open, as its id needs the slug), never the raw payload.
   */
  protected gist(event: EventEntry): string {
    const distinction = eventDistinction(event);
    const description = event.description?.trim();
    const slug = this.scope() ?? '';
    const rest = description
      ? [description]
      : eventSubjects(event, slug)
          .filter((subject) => slug || subject.kind !== 'work-item')
          .map((subject) => subject.label);
    return [...(distinction ? [distinction] : []), ...rest].join(' · ');
  }

  /** On an opening: the first reads the events, one after a failure reads them again. */
  protected open(): void {
    if (!this.asked()) this.asked.set(true);
    else if (this.events.status() === 'error') this.events.reload();
  }
}
