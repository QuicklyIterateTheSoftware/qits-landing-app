import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  QitsTriggers,
  stay,
  type QitsDomainEvent,
} from '@qits/angular';
import { projectRef } from '$core/events/project-ref';
import { movesLastRelease } from '$core/release/last-release';
import { SelectedProject } from '$core/projects/selected-project';
import {
  actionTitle,
  entriesInOrder,
  ignoreRequest,
  IGNORE_FORBIDDEN,
  introducingTickets,
  isForbidden,
  isUnmatched,
  parityKey,
  parityRefusal,
  repositoryParity,
  ticketRequest,
  type TicketKind,
} from '$core/release/parity';
import type { ParityEntry, RepositoryParity } from '$core/release/parity.consumes';
import {
  FILE_PARITY_TICKET_WRITE,
  IGNORE_PARITY_ENTRY_WRITE,
  PROJECT_PARITY,
} from '$core/release/parity.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** What this page's own actions answered for one entry, until the read shows it. */
interface Done {
  readonly add?: string;
  readonly remove?: string;
  readonly ignore?: { readonly branch: string; readonly request: string };
}

/** An entry as the page lists it: the read's entry and its key. */
interface Row {
  readonly key: string;
  readonly entry: ParityEntry;
}

/**
 * A repository's CLI/landing feature parity, at `/projects/<slug>/components/<repo>/parity`
 * (qits-3721): the repository sidebar's Feature parity entry, which a Components tile's
 * `<n> unmatched` badge opens too.
 *
 * It reads the project's parity state (`PROJECT_PARITY`, `getProjectParity`), in the browser only,
 * and shows the repository's own report at its newest release: which app it is compared with and
 * at which release, the counts, and every operation it makes that the other app does not, each with
 * the app that makes it, its status (unmatched, or ignored with the reason: ignored entries stay
 * listed but are not counted), and the commit and ticket that introduced it (the ticket opens its
 * work item, `open-parity-work`). A repository the view holds no report of (not one of the
 * mirrored apps, or not released with a report yet) says so.
 *
 * Each unmatched entry has three actions:
 * - Add (`file-parity-ticket`): files a ticket to make the operation in the app that lacks it.
 * - Remove (`file-parity-ticket`): files a ticket to stop making it in this app.
 * - Ignore (`ask-ignore-parity-entry`, then `ignore-parity-entry`): asks for a reason, then commits
 *   the exclusion into the lacking app's `release.yml` on a maintenance branch and names the
 *   release request shipping it. qits:admin only: the app knows no roles, so a 403 says so and takes
 *   Ignore off every row.
 *
 * A filed ticket shows in place of its button: the read's `actions.add.ticket`, or what the write
 * answered (`done`), a repeat answering the ticket filed before. An ignore reads ignored only once
 * the lacking app's request releases, so until then the row names the request.
 *
 * Staleness (qits-1270): `ReleaseRequestStateChanged` of one of the view's repositories (by
 * its project and `repoName`, `movesLastRelease`) → the parity, debounced: a release of either app moves the view.
 * Refresh reads it again.
 *
 * Marks (qits-2141): the list is the parity read, each entry an entity by `operationId`, each value
 * its field or the fields it is derived from (`marks`).
 */
@Component({
  selector: 'app-repository-parity-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    QitsTriggers,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Feature parity" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The operations {{ name() }} makes that the other app does not, from the parity report of
          its newest release. Drift is reported, never refused.
        </p>
        @if (note(); as note) {
          <p
            class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            role="status"
            data-parity-note
          >
            {{ note }}
          </p>
        }
        <ui-load-failure
          message="The project’s feature parity could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="parity.reload()"
        />
        <ui-spinner [state]="state()" class="min-h-24" [class.hidden]="state() === 'error'">
          <section [qitsEntityList]="parity" aria-label="Parity entries" data-parity>
            @if (shown(); as repository) {
              <p class="mt-0 mb-3 text-sm" data-parity-summary>
                <span [fieldOf]="repository" [qitsField]="marks.compared"
                  >{{ repository.repoName }} at {{ repository.version }} against
                  {{ repository.counterpart }} at {{ repository.counterpartAt }}:</span
                >
                <span class="font-semibold" [fieldOf]="repository" [qitsField]="marks.unmatched">
                  {{ repository.unmatched ?? 0 }} unmatched</span
                >,
                <span [fieldOf]="repository" [qitsField]="marks.ignored"
                  >{{ repository.ignored ?? 0 }} ignored</span
                >
              </p>
              @if (rows().length) {
                <ul
                  class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0 text-sm"
                >
                  @for (row of rows(); track row.key) {
                    @let entry = row.entry;
                    @let done = doneOf(row.key);
                    <li
                      class="flex flex-col gap-1 px-3 py-2"
                      data-parity-entry
                      [attr.data-status]="entry.status"
                      [qitsEntity]="entry"
                      entityKey="operationId"
                    >
                      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span
                          class="font-mono font-semibold break-all text-fg"
                          [fieldOf]="entry"
                          [qitsField]="marks.operation"
                          >{{ entry.provider }} {{ entry.operationId }}</span
                        >
                        <span
                          class="text-xs text-fg-soft"
                          [fieldOf]="entry"
                          [qitsField]="marks.apps"
                          >made by {{ entry.madeBy }}, not by {{ entry.lackedBy }}</span
                        >
                        <ui-chip
                          [label]="entry.status ?? 'unknown'"
                          [tone]="unmatched(entry) ? 'waiting' : 'neutral'"
                          [fieldOf]="entry"
                          [qitsField]="marks.status"
                        />
                        @if (entry.reason) {
                          <span
                            class="text-xs text-fg-muted italic"
                            [fieldOf]="entry"
                            qitsField="reason"
                            >{{ entry.reason }}</span
                          >
                        }
                      </div>
                      <div
                        class="flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted"
                        [fieldOf]="entry"
                        [qitsField]="marks.introduction"
                      >
                        <span>added by</span>
                        <span class="font-mono">{{ entry.introduction?.shortSha }}</span>
                        <span class="min-w-0 break-words">{{ entry.introduction?.subject }}</span>
                        @for (ticket of tickets(entry); track ticket) {
                          <a
                            class="font-mono text-accent no-underline hover:underline"
                            [qitsExit]="work.item"
                            [exitParams]="{ slug: slug(), id: ticket }"
                            >{{ ticket }}</a
                          >
                        }
                      </div>
                      @if (unmatched(entry)) {
                        <div
                          class="flex flex-wrap items-center gap-2 pt-1"
                          [fieldOf]="entry"
                          [qitsField]="marks.actions"
                          data-parity-actions
                        >
                          @let added = done.add ?? entry.actions?.add?.ticket;
                          @if (added) {
                            <span class="text-xs" data-filed="add"
                              >add ticket
                              <a
                                class="font-mono text-accent no-underline hover:underline"
                                [qitsExit]="work.item"
                                [exitParams]="{ slug: slug(), id: added }"
                                >{{ added }}</a
                              >
                              filed</span
                            >
                          } @else {
                            <button
                              type="button"
                              class="rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-muted disabled:opacity-50"
                              [title]="titleOf(entry, 'add')"
                              [disabled]="busy() === row.key"
                              (click)="file(row, 'add')"
                              [qitsTriggers]="[filing.filed, filing.refused]"
                              data-action="add"
                            >
                              Add
                            </button>
                          }
                          @if (done.remove; as removed) {
                            <span class="text-xs" data-filed="remove"
                              >remove ticket
                              <a
                                class="font-mono text-accent no-underline hover:underline"
                                [qitsExit]="work.item"
                                [exitParams]="{ slug: slug(), id: removed }"
                                >{{ removed }}</a
                              >
                              filed</span
                            >
                          } @else {
                            <button
                              type="button"
                              class="rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-muted disabled:opacity-50"
                              [title]="titleOf(entry, 'remove')"
                              [disabled]="busy() === row.key"
                              (click)="file(row, 'remove')"
                              [qitsTriggers]="[filing.filed, filing.refused]"
                              data-action="remove"
                            >
                              Remove
                            </button>
                          }
                          @if (done.ignore; as ignored) {
                            <span class="text-xs" data-filed="ignore"
                              >ignore requested in
                              <a
                                class="font-mono text-accent no-underline hover:underline"
                                [qitsExit]="work.request"
                                [exitParams]="{ slug: slug(), requestId: ignored.request }"
                                >{{ ignored.request }}</a
                              ></span
                            >
                          } @else if (!forbidden()) {
                            @if (asking() === row.key) {
                              <form
                                class="flex w-full flex-wrap items-center gap-2"
                                (submit)="$event.preventDefault(); ignore(row)"
                                data-ignore-form
                              >
                                <label class="sr-only" [attr.for]="'reason-' + $index"
                                  >Reason</label
                                >
                                <input
                                  class="min-w-48 flex-1 rounded border border-line bg-surface px-2 py-1 text-sm"
                                  [id]="'reason-' + $index"
                                  placeholder="Why the other app does not need it"
                                  [value]="reason()"
                                  (input)="reason.set($any($event.target).value)"
                                />
                                <button
                                  type="submit"
                                  class="rounded border border-warning-line px-2 py-0.5 text-xs disabled:opacity-50"
                                  [disabled]="!reason().trim() || busy() === row.key"
                                  [qitsTriggers]="[ignoring.requested, ignoring.refused]"
                                  data-action="confirm-ignore"
                                >
                                  Ignore
                                </button>
                                <button
                                  type="button"
                                  class="px-2 py-0.5 text-xs text-fg-soft"
                                  (click)="cancelIgnore()"
                                  [qitsTriggers]="[askingIgnore.cancelled]"
                                >
                                  Cancel
                                </button>
                              </form>
                            } @else {
                              <button
                                type="button"
                                class="rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-muted"
                                [title]="titleOf(entry, 'ignore')"
                                (click)="askIgnore(row)"
                                [qitsTriggers]="[askingIgnore.opened]"
                                data-action="ignore"
                              >
                                Ignore…
                              </button>
                            }
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p class="m-0 text-sm text-fg-muted" data-no-entries>
                  {{ name() }} makes no call the other app does not.
                </p>
              }
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" data-no-parity>
                There is no parity report for {{ name() }}: it is not one of the mirrored apps, or
                has not released with a report yet.
              </p>
            }
          </section>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryParityPage {
  private readonly selected = inject(SelectedProject);
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  /** The repository the address names. */
  protected readonly name = computed(() => this.params().get('repo') ?? '');
  protected readonly slug = computed(() => this.selected.slug() ?? this.params().get('slug') ?? '');

  /** The open project's id, in the browser only: the read waits for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.id : undefined,
  );

  /** The project's parity, read again after a release request of one of its repositories moves. */
  protected readonly parity = qitsResource(
    PROJECT_PARITY,
    () => {
      const projectId = this.projectId();
      return projectId ? { path: { projectId } } : undefined;
    },
    {
      refreshOn: {
        names: ['ReleaseRequestStateChanged'],
        when: (event: QitsDomainEvent) => this.movesParity(event),
      },
    },
  );

  private readonly fileWrite = qitsMutation(FILE_PARITY_TICKET_WRITE, { offline: 'online-only' });
  private readonly ignoreWrite = qitsMutation(IGNORE_PARITY_ENTRY_WRITE, {
    offline: 'online-only',
  });

  protected readonly state = computed(() => loadState(this.parity));

  /** The repository's parity at its newest release; undefined when the view holds none. */
  protected readonly shown = computed((): RepositoryParity | undefined =>
    repositoryParity(this.parity.hasValue() ? this.parity.value() : undefined, this.name()),
  );

  /** Its entries, unmatched first. */
  protected readonly rows = computed((): readonly Row[] =>
    entriesInOrder(this.shown()?.entries).map((entry) => ({ key: parityKey(entry), entry })),
  );

  /** What this page's actions answered, by entry key. */
  private readonly done = signal<ReadonlyMap<string, Done>>(new Map());
  protected doneOf(key: string): Done {
    return this.done().get(key) ?? {};
  }

  /** The entry an action is running for; null while none is. */
  protected readonly busy = signal<string | null>(null);
  /** The entry whose Ignore asks for a reason; null while none does. */
  protected readonly asking = signal<string | null>(null);
  /** The reason typed for that Ignore. */
  protected readonly reason = signal('');
  /** Whether an Ignore was refused for the viewer's roles: Ignore is gone from every row. */
  protected readonly forbidden = signal(false);
  /** What the last action came to, for a person; empty before one. */
  protected readonly note = signal('');

  /** A ticket or a request an entry names. */
  protected readonly work = outcomes('open-parity-work', {
    item: exit('projects/:slug/work/detail/:id'),
    request: exit('projects/:slug/releases/requests/:requestId'),
  });

  /** Add / Remove: the ticket filed, or the refusal. */
  protected readonly filing = outcomes('file-parity-ticket', {
    filed: stay(),
    refused: stay(),
  });

  /** Ignore…: the reason field opened; Cancel closes it. */
  protected readonly askingIgnore = outcomes('ask-ignore-parity-entry', {
    opened: stay(),
    cancelled: stay(),
  });

  /** The confirmed Ignore: the exclusion requested, or the refusal. */
  protected readonly ignoring = outcomes('ignore-parity-entry', {
    requested: stay(),
    refused: stay(),
  });

  /** Refresh: reads the parity again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.parity.reload() },
  ];

  protected readonly marks = MARKS;
  protected readonly unmatched = isUnmatched;
  protected readonly tickets = introducingTickets;
  protected readonly titleOf = actionTitle;

  /** Whether an event moves a release request of a repository the view holds. */
  private movesParity(event: QitsDomainEvent): boolean {
    const repositories = this.parity.hasValue() ? (this.parity.value()?.repositories ?? []) : [];
    const names = new Set(repositories.flatMap((repository) => repository.repoName ?? []));
    return movesLastRelease(event, names, projectRef(this.projectId(), this.slug()));
  }

  private record(key: string, change: Done): void {
    this.done.update((done) => new Map(done).set(key, { ...done.get(key), ...change }));
  }

  /** Add / Remove: files the ticket and shows it in place of the button. */
  protected async file(row: Row, kind: TicketKind): Promise<void> {
    const projectId = this.projectId();
    if (!projectId || this.busy()) return;
    this.busy.set(row.key);
    this.note.set('');
    try {
      const answer = await this.fileWrite.run({
        path: { projectId },
        body: ticketRequest(row.entry, kind),
      });
      if (answer?.ticket) this.record(row.key, { [kind]: answer.ticket });
      this.filing.filed.reach();
    } catch (error) {
      this.note.set(parityRefusal(kind, error));
      this.filing.refused.reach();
    } finally {
      this.busy.set(null);
    }
  }

  /** Ignore…: opens the reason field under the entry. */
  protected askIgnore(row: Row): void {
    this.asking.set(row.key);
    this.reason.set('');
    this.askingIgnore.opened.reach();
  }

  protected cancelIgnore(): void {
    this.asking.set(null);
    this.askingIgnore.cancelled.reach();
  }

  /** The confirmed Ignore: commits the exclusion and names the request shipping it. */
  protected async ignore(row: Row): Promise<void> {
    const projectId = this.projectId();
    const reason = this.reason().trim();
    if (!projectId || !reason || this.busy()) return;
    this.busy.set(row.key);
    this.note.set('');
    try {
      const answer = await this.ignoreWrite.run({
        path: { projectId },
        body: ignoreRequest(row.entry, reason),
      });
      this.asking.set(null);
      this.record(row.key, {
        ignore: { branch: answer?.branch ?? '', request: answer?.request ?? '' },
      });
      this.note.set(
        `The exclusion is committed on ${answer?.branch ?? 'a maintenance branch'}; the entry ` +
          `reads ignored once ${answer?.request ?? 'its release request'} releases.`,
      );
      this.ignoring.requested.reach();
    } catch (error) {
      this.asking.set(null);
      if (isForbidden(error)) {
        this.forbidden.set(true);
        this.note.set(IGNORE_FORBIDDEN);
      } else {
        this.note.set(parityRefusal('ignore', error));
      }
      this.ignoring.refused.reach();
    } finally {
      this.busy.set(null);
    }
  }
}

/** What the page derives from the repository's parity and its entries rather than shows as is. */
const MARKS = {
  compared: { derived: ['repoName', 'version', 'counterpart', 'counterpartAt'] },
  operation: { derived: ['provider', 'operationId'] },
  apps: { derived: ['madeBy', 'lackedBy'] },
  introduction: { derived: ['introduction'] },
  actions: { derived: ['actions', 'status'] },
  status: { derived: ['status'] },
  unmatched: { derived: ['unmatched'] },
  ignored: { derived: ['ignored'] },
} as const;
