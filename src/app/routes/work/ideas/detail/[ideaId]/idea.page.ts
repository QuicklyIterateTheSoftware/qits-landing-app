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
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  type QitsMutation,
} from '@qits/angular';
import { map } from 'rxjs';
import { aboutProjectIdeas, IDEA_EVENTS } from '$core/ideas/idea-events';
import { projectOfIdea } from '$core/ideas/idea-ids';
import { ideaStatusTone } from '$core/ideas/idea-path';
import {
  archiveIdeaParams,
  ideaRefusal,
  ideaRunRefusal,
  unarchiveIdeaParams,
} from '$core/ideas/idea-writes';
import type { WrittenIdea } from '$core/ideas/ideas.consumes';
import { ARCHIVE_IDEA, IDEA, UNARCHIVE_IDEA } from '$core/ideas/ideas.operations';
import { valueMarks } from '$core/marks/value-marks';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Markdown } from '$ui/components/markdown/markdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';

/**
 * One idea's page (epic qits-888), at `/projects/<slug>/ideas/detail/<logical id>` (qits-3611:
 * `<slug>-i-<n>`; an old address by the idea's id opens it too, since `getIdea` takes either)
 * (`IDEA`): its logical id, its derived status, whether it is archived (and why), its description
 * (Markdown), the idea enabling it (a link, with a hint when that idea is archived), the ideas it
 * enables, and the work naming it as its inspiration, each linked to its page
 * (`/work/detail/<qualified id>`; an idea by its logical id, or its id where the
 * answer carries none).
 *
 * Its actions: Edit (`detail/<id>/edit`); Archive, which asks for the reason the service requires
 * before it sends `ARCHIVE_IDEA`, or Unarchive on an archived idea; and Create epic / Create
 * ticket, which open the work create form (`work/create`) filled with the idea's title and
 * description and naming it as the inspiration (`inspiredBy`). A refused write shows the service's
 * words; a write that went through reads the idea again.
 *
 * Where it leads is declared (epic qits-2000): the enabling idea (`open-enabling-idea` `open`), an
 * idea it enables (`open-enabled-idea` `open`), a work item it inspired (`open-inspired-work`
 * `open`), Edit (`open-idea-edit` `open`), and Create epic / Create ticket (`create-work-from-idea`
 * `epic` / `ticket`, the form's query naming the archetype, the idea's title and description and
 * the idea as `inspiredBy`).
 *
 * It reads the idea through its own `qitsResource` over `IDEA` and writes through `qitsMutation`
 * (`ARCHIVE_IDEA`, `UNARCHIVE_IDEA`, qits-2146), in the browser only, and marks what it shows
 * (qits-2141): the page's root is the idea, the idea enabling it, each idea it enables and each work
 * item it inspired an entity of their own.
 *
 * Staleness (qits-1270): `IDEA_EVENTS` whose `projectId` is the open project → this idea (the
 * resource's `refreshOn`, narrowed by `aboutProjectIdeas`, as `IdeasStore.follow` was): any of
 * the project's ideas can be the one enabling it or one it enables, and its own status follows its
 * work as an `IdeaUpdated`.
 */
@Component({
  selector: 'app-idea-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    LoadFailure,
    Markdown,
    PageLayoutComponent,
    QitsCommitMessage,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout
        [title]="title()"
        [titleMarks]="titleMarks()"
        [titleProject]="ideaSlug()"
        [actions]="actions()"
      >
        @if (archiving()) {
          <div
            class="mb-6 flex flex-col gap-3 rounded-md border border-danger-line bg-danger-soft p-4"
            role="group"
            aria-label="Archive the idea"
          >
            <label class="flex flex-col gap-1 text-sm text-fg">
              Why is it archived?
              <textarea
                class="min-h-16 w-full rounded-md border border-line-strong p-2 text-sm"
                aria-label="Reason"
                [value]="reason()"
                (input)="reason.set(text($event))"
              ></textarea>
            </label>
            <div class="flex justify-end gap-2">
              <ui-action-button [action]="cancelArchiveAction()" />
              <ui-action-button [action]="confirmArchiveAction()" />
            </div>
          </div>
        }
        @if (failure(); as failure) {
          <p class="mt-0 mb-4 text-sm text-danger" role="alert">{{ failure }}</p>
        }
        <ui-load-failure
          message="This idea could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
          @if (idea(); as idea) {
            <div
              class="flex flex-col gap-6"
              [qitsEntity]="idea"
              entityKey="qualifiedId"
              [entitySource]="read"
            >
              <div class="flex flex-wrap items-baseline gap-2 text-sm">
                @if (idea.qualifiedId) {
                  <span
                    class="font-mono whitespace-nowrap text-fg-muted"
                    data-idea-id
                    [fieldOf]="idea"
                    qitsField="qualifiedId"
                    >{{ idea.qualifiedId }}</span
                  >
                }
                <ui-chip
                  [label]="(idea.status ?? '').toLowerCase()"
                  [tone]="tone(idea.status)"
                  [fieldOf]="idea"
                  [qitsField]="{ derived: ['status'] }"
                />
                @if (idea.archived) {
                  <ui-chip
                    label="archived"
                    data-archived
                    [fieldOf]="idea"
                    [qitsField]="{ derived: ['archived'] }"
                  />
                  @if (idea.archiveReason) {
                    <span class="text-fg-soft" [fieldOf]="idea" qitsField="archiveReason">{{
                      idea.archiveReason
                    }}</span>
                  }
                }
              </div>
              @if (idea.description) {
                <ui-markdown [text]="idea.description" [fieldOf]="idea" qitsField="description" />
              } @else {
                <p class="m-0 text-sm text-fg-muted">No description.</p>
              }
              <section aria-label="Enabled by" class="text-sm text-fg">
                <h2 class="mt-0 mb-1 text-sm font-semibold">Enabled by</h2>
                @if (idea.enabledByIdea; as enabler) {
                  <a
                    class="text-accent no-underline hover:underline"
                    [qitsExit]="enabling.open"
                    [exitParams]="{ ideaId: enabler.qualifiedId ?? '' }"
                    [qitsEntity]="enabler"
                    entityKey="qualifiedId"
                    [fieldOf]="enabler"
                    qitsField="title"
                    >{{ enabler.title }}</a
                  >
                  @if (enabler.archived) {
                    <span
                      class="ml-2 text-warning"
                      data-enabler-archived
                      [qitsEntity]="enabler"
                      entityKey="qualifiedId"
                      [fieldOf]="enabler"
                      [qitsField]="{ derived: ['archived'] }"
                      >That idea is archived.</span
                    >
                  }
                } @else {
                  <span class="text-fg-muted">No idea.</span>
                }
              </section>
              <section aria-label="Enables" class="text-sm text-fg">
                <h2 class="mt-0 mb-1 text-sm font-semibold">Enables</h2>
                <ul class="m-0 flex list-none flex-col gap-1 p-0">
                  @for (enabled of idea.enables ?? []; track enabled.qualifiedId) {
                    <li
                      class="flex flex-wrap items-baseline gap-2"
                      [qitsEntity]="enabled"
                      entityKey="qualifiedId"
                    >
                      <ui-chip
                        [label]="(enabled.status ?? '').toLowerCase()"
                        [tone]="tone(enabled.status)"
                        [fieldOf]="enabled"
                        [qitsField]="{ derived: ['status'] }"
                      />
                      @if (enabled.archived) {
                        <ui-chip
                          label="archived"
                          [fieldOf]="enabled"
                          [qitsField]="{ derived: ['archived'] }"
                        />
                      }
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="enabledIdeas.open"
                        [exitParams]="{ ideaId: enabled.qualifiedId ?? '' }"
                        [fieldOf]="enabled"
                        qitsField="title"
                        >{{ enabled.title }}</a
                      >
                    </li>
                  } @empty {
                    <li class="text-fg-muted">No idea.</li>
                  }
                </ul>
              </section>
              <section aria-label="Inspired work" class="text-sm text-fg">
                <h2 class="mt-0 mb-1 text-sm font-semibold">Inspired work</h2>
                <ul class="m-0 flex list-none flex-col gap-1 p-0">
                  @for (work of idea.inspired ?? []; track work.qualifiedId) {
                    <li
                      class="flex flex-wrap items-baseline gap-2"
                      [qitsEntity]="work"
                      entityKey="qualifiedId"
                    >
                      <a
                        class="font-mono whitespace-nowrap text-accent no-underline hover:underline"
                        [qitsExit]="inspiredWork.open"
                        [exitParams]="{ id: work.qualifiedId ?? '' }"
                        data-work-item
                        [fieldOf]="work"
                        qitsField="qualifiedId"
                        >{{ work.qualifiedId }}</a
                      >
                      <span
                        class="text-fg-muted"
                        [fieldOf]="work"
                        [qitsField]="{ derived: ['archetype', 'status'] }"
                        >{{ (work.archetype ?? '').toLowerCase() }} ·
                        {{ (work.status ?? '').toLowerCase() }}</span
                      >
                      <qits-commit-message
                        [message]="work.title ?? ''"
                        [project]="ideaSlug()"
                        [fieldOf]="work"
                        qitsField="title"
                      />
                    </li>
                  } @empty {
                    <li class="text-fg-muted">No work names this idea yet.</li>
                  }
                </ul>
              </section>
            </div>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class IdeaPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The "Enabled by" link: the idea enabling this one. */
  protected readonly enabling = outcomes('open-enabling-idea', {
    open: exit('work/ideas/detail/:ideaId'),
  });
  /** An idea under "Enables": that idea's page. */
  protected readonly enabledIdeas = outcomes('open-enabled-idea', {
    open: exit('work/ideas/detail/:ideaId'),
  });
  /** A work item under "Inspired work": the item's page. */
  protected readonly inspiredWork = outcomes('open-inspired-work', {
    open: exit('work/detail/:id'),
  });
  /** Edit: the idea's edit form. */
  private readonly editing = outcomes('open-idea-edit', {
    open: exit('work/ideas/detail/:ideaId/edit'),
  });
  /** Create epic, Create ticket: the work create form, filled with the idea. */
  private readonly creatingWork = outcomes('create-work-from-idea', {
    epic: exit('projects/:slug/work/create'),
    ticket: exit('projects/:slug/work/create'),
  });

  /** The idea id in the URL. */
  protected readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('ideaId') ?? '')),
    { initialValue: '' },
  );

  /** The idea, in the browser only; read again on its project's idea events. */
  protected readonly read = qitsResource(
    IDEA,
    () => {
      const id = this.id();
      return this.browser && id ? { path: { id } } : undefined;
    },
    {
      refreshOn: {
        names: IDEA_EVENTS,
        when: (event): boolean => aboutProjectIdeas(event, this.ideaSlug()),
      },
    },
  );

  private readonly archiving$ = qitsMutation(ARCHIVE_IDEA, { affects: () => [this.read] });
  private readonly unarchiving = qitsMutation(UNARCHIVE_IDEA, { affects: () => [this.read] });

  protected readonly idea = computed(() => (this.read.hasValue() ? this.read.value() : undefined));

  /** The slug of the project this idea belongs to: from the read, else from its logical id. */
  protected readonly ideaSlug = computed(
    (): string | undefined => this.idea()?.projectSlug ?? projectOfIdea(this.id()),
  );

  protected readonly state = computed((): LoadState => loadState(this.read));

  protected readonly title = computed(() => this.idea()?.title ?? 'Idea');
  /** The title's data marks (qits-2146): the idea's title, once it is read. */
  protected readonly titleMarks = computed(() => {
    const idea = this.idea();
    return idea?.title != null ? valueMarks(IDEA, idea, 'qualifiedId', 'title') : undefined;
  });
  protected readonly tone = ideaStatusTone;

  protected readonly archiving = signal(false);
  protected readonly reason = signal('');
  protected readonly writing = signal(false);
  protected readonly failure = signal<string | null>(null);

  protected readonly actions = computed((): readonly Action[] => {
    const idea = this.idea();
    if (!idea) return [];
    const busy = this.writing();
    const noProject = !this.ideaSlug();
    return [
      {
        label: 'Create epic',
        variant: 'muted',
        disabled: busy || noProject,
        callback: () => this.createWork('EPIC'),
        outcomes: [this.creatingWork.epic],
      },
      {
        label: 'Create ticket',
        variant: 'muted',
        disabled: busy || noProject,
        callback: () => this.createWork('TICKET'),
        outcomes: [this.creatingWork.ticket],
      },
      {
        label: 'Edit',
        variant: 'muted',
        disabled: busy,
        callback: () => void this.editing.open.go({ ideaId: idea.qualifiedId || this.id() }),
        outcomes: [this.editing.open],
      },
      idea.archived
        ? {
            label: busy ? 'Unarchiving…' : 'Unarchive',
            variant: 'success',
            disabled: busy,
            callback: () => void this.unarchive(),
          }
        : {
            label: 'Archive',
            variant: 'danger',
            disabled: busy || this.archiving(),
            callback: () => this.openArchive(),
          },
    ];
  });

  protected readonly confirmArchiveAction = computed((): Action => ({
    label: this.writing() ? 'Archiving…' : 'Confirm archive',
    variant: 'danger',
    disabled: this.writing() || !this.reason().trim(),
    callback: () => void this.archive(),
  }));

  protected readonly cancelArchiveAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.archiving.set(false),
  }));

  protected text(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  protected retry(): void {
    this.read.reload();
  }

  /** The work create form, filled with the idea and naming it as the inspiration. */
  private createWork(archetype: 'EPIC' | 'TICKET'): void {
    const idea = this.idea();
    const slug = this.ideaSlug();
    if (!idea || !slug) return;
    const exit = archetype === 'EPIC' ? this.creatingWork.epic : this.creatingWork.ticket;
    void exit.go(
      { slug },
      {
        queryParams: {
          archetype,
          title: idea.title ?? '',
          description: idea.description ?? '',
          inspiredBy: idea.qualifiedId || this.id(),
        },
      },
    );
  }

  private openArchive(): void {
    this.failure.set(null);
    this.reason.set('');
    this.archiving.set(true);
  }

  private async archive(): Promise<void> {
    if (this.writing()) return;
    if (!this.reason().trim()) {
      this.failure.set('Archiving needs a reason.');
      return;
    }
    if (await this.write(this.archiving$, archiveIdeaParams(this.id(), this.reason()))) {
      this.archiving.set(false);
    }
  }

  private async unarchive(): Promise<void> {
    if (this.writing()) return;
    await this.write(this.unarchiving, unarchiveIdeaParams(this.id()));
  }

  /**
   * Runs a write; the idea is read again once it landed (the mutation's `affects`). Answers whether
   * it went through; a refusal shows in the service's words.
   */
  private async write<P>(mutation: QitsMutation<P, WrittenIdea>, params: P): Promise<boolean> {
    this.writing.set(true);
    this.failure.set(null);
    const refusal = await mutation
      .run(params)
      .then((idea) => (idea ? null : ideaRefusal(undefined, 200)), ideaRunRefusal);
    this.writing.set(false);
    this.failure.set(refusal);
    return refusal === null;
  }
}
