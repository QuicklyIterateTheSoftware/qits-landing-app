import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { switchMap } from 'rxjs';
import { ALL, DomainEvents } from '$core/events/domain-events';
import type { EventNames, ProjectEventEntry } from '$core/events/events.consumes';
import { EVENT_NAMES, PROJECT_EVENTS_LIST } from '$core/events/events.operations';
import { eventDistinction } from '$core/events/event-distinction';
import {
  eventDetail,
  eventsQuery,
  eventSubjects,
  matchesProjectEvents,
  mayMatchProjectEvents,
  mergeEvents,
  NO_FILTER,
  parseFilterText,
  SINCE_PRESETS,
  type EventsScope,
  type EventSubject,
  type ProjectEventsFilter,
  type SincePreset,
} from '$core/events/project-events';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { relativeSince } from '$core/workspaces/agent-labels';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { JsonBlock } from '$ui/components/json-block/json-block';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { QitsWorkRef } from '$ui/components/work-refs/work-ref';

/** No stored names yet. */
const NO_NAMES: EventNames = { names: [] };

/**
 * The Events pages' list (qits-2312; shared since qits-2906): domain events, newest first, a page
 * at a time, with "Load older" paging back by the answer's `nextCursor` until it is null. Mounted by
 * a project's Events page (`projects/<slug>/events`, `scope` the project) and by the root's Events
 * page (`/events`, `scope` null: every project's, reached from the sidebar with no project open, the
 * one place events across projects belong, by the owner's ruling of qits-2906). `undefined` reads
 * nothing yet (the project is not loaded).
 *
 * Each row names the event and when it happened (`formatInstant`, and how long ago), the fields
 * that tell it apart from another event of its name (`eventDistinction`, qits-2908: a build's
 * `previousStatus → status`, a release's package and version), what it concerns, read from its
 * payload (`eventSubjects`: the repository, the release request, the work
 * items as `<slug>-<number>`, the branch, the agent), and, scoped to a project, links the
 * request's and the items' pages. Opening a row shows the whole event below it (`ui-json-block`:
 * the envelope's fields and the payload parsed from its JSON string). No UUID is shown (epic
 * qits-2909): not the event's id nor its cause's, and no UUID value of the payload (`eventDetail`);
 * each subject is named, and linked, by its logical id. Across projects nothing is
 * linked and no work item is named: those pages are a project's, and an event does not say which
 * project's slug it is under.
 *
 * The filters are the list's own state, and each change reads the list again from the top
 * (`eventsQuery`); the mounting page may start it on some types (`startTypes`: the project's
 * Events page's `?name=A,B`, which the userflow traces page links an event with, qits-3318): the
 * types (`name=A,B`; the choice is every stored name, `EVENT_NAMES`, and the names the list
 * shows), how far back (Any, 1 h, 24 h, 7 d: `since`), an optional "until" instant
 * (`cursor=<until>,ffffffff-…`), and a text box whose `key=value` tokens are `attr`s (at most seven
 * besides the project's) and whose other words are `q`. A project's first page is
 * `attr=projectid=<slug>&order=desc&limit=50`; every project's is `limit=20` (as qits-events records
 * it, newest first by default).
 *
 * Where it leads is declared (epic qits-2000): a row's Open link opens the event's own page
 * (`open-project-event` `event`, qits-2338), a release request a row names opens its page
 * (`open-project-event-subject` `releaseRequest`), a work item its page (`open-work-ref:opened` via
 * `<qits-work-ref lazy>`); each only while scoped to a project. An agent is named but not linked: no recorded event names one, so no
 * screenshot could follow the exit.
 *
 * It reads through its own `qitsResource`s over `PROJECT_EVENTS_LIST` and `EVENT_NAMES`, in the
 * browser only (the server render has no session), "Load older" through the operation's `fetch`,
 * and marks what it shows (qits-2141): the list is that read, each row an event by its id.
 *
 * Staleness (qits-1270): none needed; the live stream itself is what moves the list. `DomainEvents`
 * (the selected names, else every name) puts each frame that the scope and the filters let through
 * (`matchesProjectEvents`, by the project's slug) at the top, once;
 * never while "until" is set. Paused, the frames are held and counted ("N new"); resuming puts them
 * at the top. A frame that names its project by a UUID alone is put there once the
 * list, asked again, holds it. A live frame is the same envelope the list's pact binds (`LIST_PROJECT_EVENTS`).
 */
@Component({
  selector: 'app-events-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentName,
    Dropdown,
    EmptyText,
    JsonBlock,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    QitsWorkRef,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fg">
      <ui-dropdown
        align="start"
        panelLabel="Event types"
        panelId="events-types"
        haspopup="dialog"
        triggerClass="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-2 text-xs font-semibold text-fg-soft"
      >
        <span dropdown-trigger>{{ typesLabel() }}</span>
        <fieldset
          dropdown-panel
          class="m-0 flex max-h-80 flex-col gap-1 overflow-y-auto border-0 px-3 py-2"
          [qitsEntityList]="names"
        >
          <legend class="sr-only">Event types</legend>
          @for (name of typeChoices(); track name) {
            <label
              class="flex items-center gap-2 text-sm text-fg"
              [fieldOf]="namesAnswer()"
              [qitsField]="{ derived: ['names'] }"
            >
              <input
                type="checkbox"
                [checked]="filter().names.includes(name)"
                (change)="toggleName(name, checked($event))"
              />
              {{ name }}
            </label>
          } @empty {
            <p [uiEmptyText]="namesState()" class="m-0 text-sm text-fg-muted">No event types yet</p>
          }
        </fieldset>
      </ui-dropdown>
      <div class="flex gap-1" role="group" aria-label="Since">
        @for (preset of presets; track preset.value) {
          <button
            type="button"
            class="h-7 cursor-pointer rounded-md border px-2 text-xs font-semibold"
            [class]="
              filter().since === preset.value
                ? 'border-accent-line bg-accent-soft text-accent'
                : 'border-line bg-surface text-fg-soft'
            "
            [attr.aria-pressed]="filter().since === preset.value"
            [attr.data-qits-state]="'events-since-' + preset.value"
            (click)="setSince(preset.value)"
          >
            {{ preset.label }}
          </button>
        }
      </div>
      <label class="flex items-center gap-2 text-xs text-fg-soft">
        Until
        <input
          type="datetime-local"
          step="1"
          class="h-7 rounded-md border border-line bg-surface px-1 text-xs text-fg"
          aria-label="Until"
          [value]="untilInput()"
          (change)="setUntil(inputValue($event))"
        />
      </label>
      @if (filter().until) {
        <button
          type="button"
          class="h-7 cursor-pointer rounded-md border border-line bg-surface px-2 text-xs text-fg-soft"
          (click)="setUntil('')"
        >
          Clear until
        </button>
      }
      <input
        type="search"
        class="h-7 min-w-48 flex-1 rounded-md border border-line bg-surface px-2 text-sm text-fg"
        aria-label="Filter events"
        placeholder="Text, or key=value"
        [value]="filter().text"
        (keydown.enter)="setText(inputValue($event))"
        (change)="setText(inputValue($event))"
      />
    </div>
    <div class="mb-3 flex flex-wrap items-center gap-3 text-xs text-fg-soft">
      @if (filter().until) {
        <span>Live updates are off while “until” is set.</span>
      } @else {
        <button
          type="button"
          class="h-7 cursor-pointer rounded-md border border-line bg-surface px-2 font-semibold text-fg-soft"
          [attr.aria-pressed]="paused()"
          (click)="togglePause()"
        >
          {{ paused() ? 'Resume live' : 'Pause live' }}
        </button>
        @if (paused()) {
          <span aria-live="polite">{{ held().length }} new</span>
        } @else {
          <span>Live</span>
        }
      }
      @if (droppedAttrs(); as dropped) {
        <span class="text-warning-strong"
          >{{ dropped }} key=value filter{{ dropped === 1 ? '' : 's' }} past the seventh left
          out</span
        >
      }
    </div>
    <ui-load-failure
      [message]="failureText()"
      [class.hidden]="state() !== 'error'"
      (retry)="retry()"
    />
    <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
      <ul
        class="m-0 flex list-none flex-col gap-2 p-0"
        aria-label="Events"
        [qitsEntityList]="events"
      >
        @for (event of shown(); track event.id) {
          <li
            class="flex flex-col gap-1 rounded-md border border-line bg-surface px-3 py-2"
            [qitsEntity]="event"
            entityKey="id"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <button
                type="button"
                class="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-0.5 border-0 bg-transparent p-0 text-left"
                [attr.aria-expanded]="isOpen(event.id)"
                [attr.aria-controls]="'event-' + event.id"
                (click)="toggleOpen(event.id)"
              >
                <span class="font-semibold break-all text-fg" [fieldOf]="event" qitsField="name">{{
                  event.name
                }}</span>
                <span
                  class="text-xs text-fg-muted tabular-nums"
                  [fieldOf]="event"
                  [qitsField]="{ derived: ['occurredAt'] }"
                  >{{ when(event.occurredAt) }}</span
                >
                @if (distinctionOf(event); as distinction) {
                  <span
                    class="font-mono text-xs break-all text-fg"
                    [fieldOf]="event"
                    [qitsField]="subjectMark"
                    >{{ distinction }}</span
                  >
                }
              </button>
              @if (slug(); as slug) {
                <a
                  class="text-xs font-semibold text-accent no-underline hover:underline"
                  [qitsExit]="viewing.event"
                  [exitParams]="{ slug, id: event.id ?? '' }"
                  [attr.aria-label]="'Open event ' + event.name"
                  >Open</a
                >
              }
            </div>
            @let subjects = subjectsOf(event);
            @if (subjects.length) {
              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-fg-soft">
                @for (subject of subjects; track subject.kind + subject.label) {
                  <span
                    class="inline-flex items-baseline gap-1"
                    [fieldOf]="event"
                    [qitsField]="subjectMark"
                  >
                    <span class="text-fg-muted">{{ kindLabel(subject) }}</span>
                    @switch (subject.link?.exit) {
                      @case ('releaseRequest') {
                        <a
                          class="font-mono text-accent no-underline hover:underline"
                          [qitsExit]="opening.releaseRequest"
                          [exitParams]="{ requestId: requestIdOf(subject) }"
                          >{{ subject.label }}</a
                        >
                      }
                      @case ('workItem') {
                        <qits-work-ref
                          lazy
                          class="font-mono text-accent"
                          [project]="slug() || undefined"
                          [qualifiedId]="workIdOf(subject)"
                          [label]="subject.label"
                        />
                      }
                      @default {
                        @if (subject.kind === 'agent') {
                          <span class="font-mono text-fg"
                            ><app-agent-name
                              [name]="subject.label"
                              [agentId]="subject.agentId ?? null"
                              [lazy]="true"
                              [resolveByName]="true"
                          /></span>
                        } @else {
                          <span class="font-mono text-fg">{{ subject.label }}</span>
                        }
                      }
                    }
                  </span>
                }
              </div>
            }
            @if (isOpen(event.id)) {
              <ui-json-block
                class="mt-1"
                heading="Event"
                copyLabel="Copy event"
                [attr.id]="'event-' + event.id"
                [json]="detailOf(event)"
                [fieldOf]="event"
                [qitsField]="detailMark"
              />
            }
          </li>
        }
      </ul>
      <p
        class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
        [class]="state() === 'loaded' && shown().length === 0 ? 'block' : 'hidden'"
      >
        {{ emptyText() }}
      </p>
      @if (cursor()) {
        <div class="mt-3 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            class="h-8 cursor-pointer rounded-md border border-line bg-surface px-3 text-sm font-semibold text-fg-soft disabled:cursor-default disabled:opacity-60"
            [disabled]="loadingOlder()"
            (click)="loadOlder()"
          >
            {{ loadingOlder() ? 'Loading…' : 'Load older' }}
          </button>
          @if (olderFailed()) {
            <span role="alert" class="text-sm text-danger"
              >The older events could not be read.</span
            >
          }
        </div>
      }
    </ui-spinner>
  `,
})
export class EventsList {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Whose events: a project's, every project's (`null`), or not known yet (`undefined`). */
  readonly scope = input.required<EventsScope | undefined>();

  /** The types the list starts on (none: every type); a new value starts the filters over. */
  readonly startTypes = input<readonly string[]>([]);

  /** A release request a row names: its page. Work items open through `<qits-work-ref lazy>` (`open-work-ref:opened`). */
  protected readonly opening = outcomes('open-project-event-subject', {
    releaseRequest: exit('releases/requests/:requestId'),
  });

  /** A row's event: its own page (qits-2338). */
  protected readonly viewing = outcomes('open-project-event', {
    event: exit('projects/:slug/events/:id'),
  });

  /** The marks over values a helper derives from the event (class constants, which the rule trusts). */
  protected readonly subjectMark = { derived: ['payload'] } as const;
  protected readonly detailMark = {
    derived: ['name', 'occurredAt', 'publisher', 'environment', 'payload'],
  } as const;

  protected readonly presets = SINCE_PRESETS;

  /** The project's slug, the links' param; empty across projects, where nothing is linked. */
  protected readonly slug = computed(() => this.scope() ?? '');

  protected readonly emptyText = computed(() =>
    this.scope() === null ? 'No events match.' : 'No events for this project match.',
  );
  protected readonly failureText = computed(() =>
    this.scope() === null
      ? 'The events could not be read.'
      : 'This project’s events could not be read.',
  );

  /** The filters: each change reads the list again from the top. */
  protected readonly filter = linkedSignal<ProjectEventsFilter>(() => {
    const names = this.startTypes();
    return names.length ? { ...NO_FILTER, names } : NO_FILTER;
  });

  /** The scope, in the browser only: the reads wait for it. */
  private readonly scoped = computed(() => (this.browser ? this.scope() : undefined));

  /** The first page's query; its `since` is taken from the clock when the filters change. */
  private readonly query = computed(() => {
    const scope = this.scoped();
    return scope === undefined ? undefined : eventsQuery(scope, this.filter(), Date.now());
  });
  /** The newest events under the scope and the filters: the first page. */
  protected readonly events = qitsResource(PROJECT_EVENTS_LIST, () => {
    const query = this.query();
    return query ? { query } : undefined;
  });

  /** Every stored event name, for the type filter. */
  protected readonly names = qitsResource(EVENT_NAMES, () => (this.browser ? {} : undefined));

  protected readonly namesState = computed(() => loadState(this.names));

  /** The stored names' answer, for the type filter's marks; no names until it answered. */
  protected readonly namesAnswer = computed(
    (): EventNames => (this.names.hasValue() ? this.names.value() : undefined) ?? NO_NAMES,
  );

  /** The older pages "Load older" read, oldest last; none again once the first page is read anew. */
  private readonly older = linkedSignal<unknown, readonly ProjectEventEntry[]>({
    source: () => (this.events.hasValue() ? this.events.value() : undefined),
    computation: () => [],
  });

  /** The next older page's cursor: the last page's `nextCursor`, null on the last page. */
  protected readonly cursor = linkedSignal<unknown, string | null>({
    source: () => (this.events.hasValue() ? this.events.value() : undefined),
    computation: () => (this.events.hasValue() ? (this.events.value()?.nextCursor ?? null) : null),
  });

  protected readonly loadingOlder = signal(false);
  protected readonly olderFailed = linkedSignal({ source: this.query, computation: () => false });

  /** The live frames put at the top since the list was read under these filters, newest first. */
  private readonly arrived = linkedSignal<unknown, readonly ProjectEventEntry[]>({
    source: this.query,
    computation: () => [],
  });
  /** The live frames held while paused, newest first. */
  protected readonly held = linkedSignal<unknown, readonly ProjectEventEntry[]>({
    source: this.query,
    computation: () => [],
  });
  protected readonly paused = signal(false);

  /** The rows opened to their detail, by event id. */
  private readonly opened = signal<ReadonlySet<string>>(new Set());

  /** What the list shows: the arrivals, then the pages read, each id once. */
  protected readonly shown = computed((): readonly ProjectEventEntry[] =>
    mergeEvents(this.arrived(), [
      ...(this.events.hasValue() ? (this.events.value()?.events ?? []) : []),
      ...this.older(),
    ]),
  );

  protected readonly state = computed((): LoadState => loadState(this.events));

  /** The type filter's choices: every stored name and every name the list shows, sorted. */
  protected readonly typeChoices = computed((): readonly string[] => {
    const stored = this.names.hasValue() ? (this.names.value()?.names ?? []) : [];
    const listed = this.shown().map((event) => event.name ?? '');
    return [...new Set([...stored, ...listed, ...this.filter().names])].filter(Boolean).sort();
  });

  protected readonly typesLabel = computed(() => {
    const names = this.filter().names;
    if (names.length === 0) return 'All types';
    return names.length === 1 ? names[0] : `${names.length} types`;
  });

  /** The "until" instant as the input shows it: local time, to the second. */
  protected readonly untilInput = computed(() => {
    const until = this.filter().until;
    if (!until) return '';
    const date = new Date(until);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 19);
  });

  protected readonly droppedAttrs = computed(() => parseFilterText(this.filter().text).dropped);

  constructor() {
    const live = inject(DomainEvents);
    toObservable(computed(() => this.filter().names))
      .pipe(
        switchMap((names) => live.on(names.length ? names : [ALL])),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => this.arrive(event as ProjectEventEntry));
  }

  /**
   * A live frame: put at the top (or held, while paused) when it is in the scope, the filters
   * let it through, "until" is not set and it is not listed yet.
   */
  private arrive(event: ProjectEventEntry): void {
    const scope = this.scoped();
    const filter = this.filter();
    if (scope === undefined || filter.until || !this.events.hasValue()) return;
    if (mayMatchProjectEvents(event, scope)) void this.askWhose(event);
    else if (matchesProjectEvents(event, scope, filter)) this.put(event);
  }

  /**
   * Puts a frame that names its project by a UUID alone in the list, when qits-events lists it. When
   * it cannot be asked, the list is read again: that shows the event, or fails and is said.
   */
  private async askWhose(event: ProjectEventEntry): Promise<void> {
    const query = this.query();
    if (!query) return;
    const { data, error } = await PROJECT_EVENTS_LIST.fetch({ query });
    if (this.query() !== query) return;
    if (error !== undefined) {
      this.events.reload();
      return;
    }
    if ((data?.events ?? []).some((listed) => listed.id === event.id)) this.put(event);
  }

  /** Puts a frame at the top, or holds it while paused, unless it is listed already. */
  private put(event: ProjectEventEntry): void {
    const known = (list: readonly ProjectEventEntry[]) => list.some((e) => e.id === event.id);
    if (known(this.shown()) || known(this.held())) return;
    if (this.paused()) this.held.update((held) => [event, ...held]);
    else this.arrived.update((arrived) => [event, ...arrived]);
  }

  protected togglePause(): void {
    if (this.paused()) {
      const held = this.held();
      this.held.set([]);
      this.arrived.update((arrived) => [...held, ...arrived]);
    }
    this.paused.update((paused) => !paused);
  }

  /** The next older page, appended; a failure says so beside the button. */
  protected async loadOlder(): Promise<void> {
    const query = this.query();
    const cursor = this.cursor();
    if (!query || !cursor || this.loadingOlder()) return;
    this.loadingOlder.set(true);
    this.olderFailed.set(false);
    const { data, error } = await PROJECT_EVENTS_LIST.fetch({ query: { ...query, cursor } });
    this.loadingOlder.set(false);
    if (this.query() !== query) return;
    if (error !== undefined || !data) {
      this.olderFailed.set(true);
      return;
    }
    this.older.update((older) => [...older, ...(data.events ?? [])]);
    this.cursor.set(data.nextCursor ?? null);
  }

  protected toggleName(name: string, on: boolean): void {
    this.filter.update((filter) => ({
      ...filter,
      names: on
        ? [...filter.names.filter((n) => n !== name), name]
        : filter.names.filter((n) => n !== name),
    }));
  }

  protected setSince(since: SincePreset): void {
    if (this.filter().since !== since) this.filter.update((filter) => ({ ...filter, since }));
  }

  /** The "until" input's local date and time, as an instant; empty clears it. */
  protected setUntil(value: string): void {
    const date = value ? new Date(value) : undefined;
    const until = date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
    if (this.filter().until !== until) this.filter.update((filter) => ({ ...filter, until }));
  }

  protected setText(text: string): void {
    const trimmed = text.trim();
    if (this.filter().text !== trimmed)
      this.filter.update((filter) => ({ ...filter, text: trimmed }));
  }

  protected isOpen(id: string | undefined): boolean {
    return !!id && this.opened().has(id);
  }

  protected toggleOpen(id: string | undefined): void {
    if (!id) return;
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** When an event happened: the instant, and how long ago. */
  protected when(iso: string | undefined): string {
    return iso ? `${formatInstant(iso)} · ${relativeSince(iso)}` : '';
  }

  /** What tells a row's event apart from another of its name (`eventDistinction`, qits-2908). */
  protected distinctionOf(event: ProjectEventEntry): string | undefined {
    return eventDistinction(event);
  }

  /** What a row's event concerns; across projects no work item (its id needs the slug), nothing linked. */
  protected subjectsOf(event: ProjectEventEntry): readonly EventSubject[] {
    const slug = this.slug();
    const subjects = eventSubjects(event, slug);
    return slug
      ? subjects
      : subjects
          .filter((subject) => subject.kind !== 'work-item')
          .map(({ kind, label, agentId }) =>
            agentId ? { kind, label, agentId } : { kind, label },
          );
  }

  protected kindLabel(subject: EventSubject): string {
    switch (subject.kind) {
      case 'release-request':
        return 'request';
      case 'work-item':
        return 'item';
      default:
        return subject.kind;
    }
  }

  protected requestIdOf(subject: EventSubject): string {
    return subject.link?.exit === 'releaseRequest' ? subject.link.requestId : '';
  }

  protected workIdOf(subject: EventSubject): string {
    return subject.link?.exit === 'workItem' ? subject.link.id : '';
  }

  protected detailOf(event: ProjectEventEntry): string {
    return eventDetail(event);
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected retry(): void {
    this.events.reload();
  }
}
