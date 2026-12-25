import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import { figureAddress } from '$core/work/work-detail';
import type { DossierPage, DossierPages } from '$core/work/work-detail.consumes';
import {
  addPageParams,
  deletePageParams,
  editPageParams,
  movePageParams,
  type PageDraft,
} from '$core/work/work-edits';
import {
  ADD_DOSSIER_PAGE,
  DELETE_DOSSIER_PAGE,
  EDIT_DOSSIER_PAGE,
  MOVE_DOSSIER_PAGE,
} from '$core/work/work-edits.operations';
import { workWriteRunRefusal } from '$core/work/work-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Markdown } from '$ui/components/markdown/markdown';
import { EmptyText } from '$ui/components/spinner/empty-text';

/** Which dossier write is in flight. */
type PageWrite = 'add' | 'save' | 'move' | 'delete';

/**
 * A work item's dossier (an epic's or a ticket's): each page a collapsible section, open at first,
 * its title the summary and its body Markdown. A figure the page names, by any of its
 * addresses (`figureAddress`), loads from where `figures` says (an epic's, from qits-projects' API). "No pages yet" for
 * none. A region named "Dossier". `pages` is the work item page's read (`WORK_DOSSIER`, qits-2146);
 * each page marks itself (`qitsEntity` by `id`), its title and its body.
 *
 * A ticket's dossier can be edited here (qits-3087, ported from qits-projects-frontend's entity
 * page; `editFor` is the ticket's qualified id, unset for a read-only dossier): Add page (a title,
 * required, and a body), and on each page Edit (its title and body, saved against the version read:
 * a page changed meanwhile is a 409, said below with the typed text kept), Up and Down, and Delete,
 * asking twice. Each goes through its own `qitsMutation` (`work-edits.operations.ts`), after which
 * the pages are read again.
 */
@Component({
  selector: 'app-work-dossier',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, EmptyText, Markdown, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-3" aria-label="Dossier" [qitsEntityList]="pages()">
      <h2 class="m-0 text-base font-semibold text-fg">Dossier</h2>
      @for (page of answer()?.pages ?? []; track page.id; let first = $first, last = $last) {
        <details
          open
          class="group rounded-md border border-line"
          [qitsEntity]="page"
          entityKey="id"
        >
          <summary
            class="cursor-pointer px-4 py-2 text-sm font-semibold text-fg select-none"
            [fieldOf]="page"
            qitsField="title"
          >
            {{ page.title }}
          </summary>
          <div class="border-t border-line px-4 py-3">
            @if (editing() === page.slug) {
              <div class="flex flex-col gap-2">
                <input
                  class="h-8 w-full rounded-md border border-line-strong px-2 text-sm"
                  type="text"
                  aria-label="Page title"
                  [value]="draftTitle()"
                  (input)="draftTitle.set(valueOf($event))"
                />
                <textarea
                  class="min-h-32 w-full rounded-md border border-line-strong p-2 text-sm"
                  aria-label="Page body"
                  [value]="draftBody()"
                  (input)="draftBody.set(valueOf($event))"
                ></textarea>
                <div class="flex justify-end gap-2">
                  <ui-action-button [action]="cancelAction()" />
                  <ui-action-button [action]="saveAction()" />
                </div>
              </div>
            } @else {
              <ui-markdown
                [fieldOf]="page"
                qitsField="body"
                [text]="page.body ?? ''"
                [resolveUrl]="resolve()"
              />
              @if (editFor()) {
                <div
                  class="mt-3 flex flex-wrap justify-end gap-2"
                  [fieldOf]="page"
                  [qitsField]="{ derived: ['slug', 'version', 'title', 'body'] }"
                >
                  <ui-action-button [action]="editAction(page)" />
                  <ui-action-button [action]="moveAction(page, -1, first)" />
                  <ui-action-button [action]="moveAction(page, 1, last)" />
                  <ui-action-button [action]="deleteAction(page)" />
                </div>
              }
            }
          </div>
        </details>
      }
      <p [uiEmptyText]="state()" class="m-0 text-sm text-fg-muted" [class.hidden]="count()">
        No pages yet
      </p>
      @if (editFor()) {
        <div class="flex flex-col gap-2 rounded-md border border-dashed border-line p-3">
          <input
            class="h-8 w-full rounded-md border border-line-strong px-2 text-sm"
            type="text"
            aria-label="New page title"
            placeholder="A new page's title"
            [value]="newTitle()"
            (input)="newTitle.set(valueOf($event))"
          />
          <textarea
            class="min-h-20 w-full rounded-md border border-line-strong p-2 text-sm"
            aria-label="New page body"
            placeholder="Its body (Markdown)"
            [value]="newBody()"
            (input)="newBody.set(valueOf($event))"
          ></textarea>
          <div class="flex justify-end">
            <ui-action-button [action]="addAction()" />
          </div>
        </div>
      }
      @if (failure(); as failure) {
        <p class="m-0 text-sm text-danger" role="alert">{{ failure }}</p>
      }
    </section>
  `,
})
export class WorkDossier {
  /** The dossier's pages: the work item page's read. */
  readonly pages = input.required<QitsResourceRef<DossierPages>>();

  /** The pages as read; none until they are in, and after a failed first read. */
  protected readonly answer = computed(() => {
    const read = this.pages();
    return read.hasValue() ? read.value() : undefined;
  });

  protected readonly count = computed(() => this.answer()?.pages?.length ?? 0);

  /**
   * How the pages' read stands, for the empty text. An item without a dossier (an issue) never
   * makes the read: then the state is the spinner's around the item.
   */
  protected readonly state = computed(() =>
    this.pages().status() === 'idle' ? '' : loadState(this.pages()),
  );

  /** Where each figure loads from, by the figure's id (`figuresOf`). */
  readonly figures = input<Readonly<Record<string, string>>>({});

  protected readonly resolve = computed(() => {
    const figures = this.figures();
    return (url: string) => figureAddress(figures, url);
  });

  /** The ticket whose dossier this is, when it can be edited; unset for a read-only one. */
  readonly editFor = input<string | undefined>(undefined);

  private readonly adding = qitsMutation(ADD_DOSSIER_PAGE);
  private readonly saving = qitsMutation(EDIT_DOSSIER_PAGE);
  private readonly moving = qitsMutation(MOVE_DOSSIER_PAGE);
  private readonly deleting = qitsMutation(DELETE_DOSSIER_PAGE);

  protected readonly newTitle = signal('');
  protected readonly newBody = signal('');
  /** The page open for editing (its slug), what it held when opened, and its text as typed. */
  protected readonly editing = signal<string | null>(null);
  private readonly opened = signal<{ draft: PageDraft; version: number } | null>(null);
  protected readonly draftTitle = signal('');
  protected readonly draftBody = signal('');
  /** The page whose Delete was pressed once. */
  private readonly armed = signal<string | null>(null);
  protected readonly writing = signal<PageWrite | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly addAction = computed((): Action => ({
    label: this.writing() === 'add' ? 'Adding…' : 'Add page',
    variant: 'success',
    disabled: this.writing() !== null || !this.newTitle().trim(),
    callback: () => void this.add(),
  }));

  protected readonly saveAction = computed((): Action => ({
    label: this.writing() === 'save' ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.writing() !== null || !this.draftTitle().trim(),
    callback: () => void this.save(),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing() !== null,
    callback: () => this.close(),
  }));

  protected editAction(page: DossierPage): Action {
    return {
      label: 'Edit',
      variant: 'muted',
      disabled: this.writing() !== null,
      callback: () => this.open(page),
    };
  }

  /** Up (`by` -1) or Down (+1); disabled at the end it would leave. */
  protected moveAction(page: DossierPage, by: -1 | 1, atEnd: boolean): Action {
    return {
      label: by < 0 ? 'Up' : 'Down',
      variant: 'muted',
      disabled: this.writing() !== null || atEnd,
      callback: () => void this.move(page, by),
    };
  }

  protected deleteAction(page: DossierPage): Action {
    return {
      label: this.armed() === page.slug ? 'Confirm delete?' : 'Delete',
      variant: 'danger',
      disabled: this.writing() !== null,
      callback: () => void this.remove(page),
    };
  }

  protected valueOf(event: Event): string {
    this.failure.set(null);
    return (event.target as HTMLInputElement).value;
  }

  private open(page: DossierPage): void {
    const draft = { title: page.title ?? '', body: page.body ?? '' };
    this.armed.set(null);
    this.failure.set(null);
    this.opened.set({ draft, version: page.version ?? 0 });
    this.draftTitle.set(draft.title);
    this.draftBody.set(draft.body);
    this.editing.set(page.slug ?? null);
  }

  private close(): void {
    this.editing.set(null);
    this.opened.set(null);
    this.failure.set(null);
  }

  /** Runs a dossier write, then reads the pages again; true when it went through. */
  private async write(kind: PageWrite, doing: string, run: () => Promise<unknown>) {
    const qualifiedId = this.editFor();
    if (!qualifiedId || this.writing()) return false;
    this.writing.set(kind);
    this.failure.set(null);
    try {
      await run();
      this.pages().reload();
      return true;
    } catch (error) {
      this.failure.set(`Could not ${doing} — ${workWriteRunRefusal(error)}`);
      return false;
    } finally {
      this.writing.set(null);
    }
  }

  private async add(): Promise<void> {
    const qualifiedId = this.editFor() ?? '';
    const added = await this.write('add', 'add the page', () =>
      this.adding.run(addPageParams(qualifiedId, this.newTitle(), this.newBody())),
    );
    if (!added) return;
    this.newTitle.set('');
    this.newBody.set('');
  }

  private async save(): Promise<void> {
    const qualifiedId = this.editFor() ?? '';
    const slug = this.editing();
    const opened = this.opened();
    if (!slug || !opened) return;
    const draft = { title: this.draftTitle(), body: this.draftBody() };
    const saved = await this.write('save', 'save the page', () =>
      this.saving.run(editPageParams(qualifiedId, slug, opened.draft, draft, opened.version)),
    );
    if (saved) this.close();
  }

  private async move(page: DossierPage, by: -1 | 1): Promise<void> {
    const qualifiedId = this.editFor() ?? '';
    const pages = this.answer()?.pages ?? [];
    const at = pages.findIndex((p) => p.id === page.id);
    if (!page.slug || at < 0) return;
    const slug = page.slug;
    this.armed.set(null);
    await this.write('move', 'move the page', () =>
      this.moving.run(movePageParams(qualifiedId, slug, at + by)),
    );
  }

  /** Delete: the first press arms it, the second removes the page. */
  private async remove(page: DossierPage): Promise<void> {
    const qualifiedId = this.editFor() ?? '';
    const slug = page.slug;
    if (!slug || this.writing()) return;
    if (this.armed() !== slug) {
      this.armed.set(slug);
      return;
    }
    this.armed.set(null);
    await this.write('delete', 'delete the page', () =>
      this.deleting.run(deletePageParams(qualifiedId, slug)),
    );
  }
}
