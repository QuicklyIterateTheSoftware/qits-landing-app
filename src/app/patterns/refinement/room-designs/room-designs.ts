import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import type { DesignRow } from '$core/refinement/refinement.consumes';
import {
  ADD_REFINEMENT_DESIGN,
  DELETE_REFINEMENT_DESIGN,
  REFINEMENT_DESIGN,
  REFINEMENT_DESIGNS,
  UPDATE_REFINEMENT_DESIGN,
} from '$core/refinement/refinement.operations';
import { sizeLabel } from '$core/refinement/refinement-room';
import { readSettled } from '$core/events/live-changes';
import { roomRefresh } from '$core/refinement/room-events';
import { followRoomChanges, ROOM_LIVE } from '$core/refinement/room-live';
import { workWriteRunRefusal } from '$core/work/work-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { loadState } from '$core/resources/load-state';

/** The write in flight. */
type DesignWrite = 'add' | 'rename' | 'delete';

/**
 * A refinement room's Designs tab (qits-3086, ported from qits-projects-frontend's Design tab):
 * pages of the application, frozen with their styles, which a person and the session's agent write
 * together. Newest change first.
 *
 * - The list (`REFINEMENT_DESIGNS`, no documents): each design's title, the route it was frozen
 *   from, its size, whether the freeze was cut short and whether a dossier page shows it.
 * - Opening one reads its document (`REFINEMENT_DESIGN`) and draws it in
 *   `<iframe sandbox="allow-same-origin" [srcdoc]>`, never with `allow-scripts`: an agent wrote it,
 *   and it is drawn on this page's own origin. The sandbox, not the sanitiser, keeps it inert.
 * - Rename rewrites the opened design with its new title (`UPDATE_REFINEMENT_DESIGN`, from the
 *   version read: a design changed meanwhile is refused, and said so). Delete asks twice
 *   (`DELETE_REFINEMENT_DESIGN`).
 * - Add design saves a titled, pasted HTML document (`ADD_REFINEMENT_DESIGN`). The old room made
 *   designs by freezing its Web view, which only a legacy container room had.
 *
 * The list and the opened design are read again on a change of the room's `DESIGNS`
 * (`ROOM_LIVE`: the agent or another tab wrote one), and right after each write here.
 */
@Component({
  selector: 'app-room-designs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, EmptyText, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-4" aria-label="Designs">
      <p class="m-0 text-sm text-fg-soft">
        A design is one page of the application, frozen with its styles. You and the session’s agent
        write these together; the newest change is first.
      </p>
      <ui-spinner [state]="listState()" class="min-h-16">
        <ul class="m-0 flex list-none flex-wrap gap-3 p-0" [qitsEntityList]="designs">
          @for (design of rows(); track design.id) {
            <li [qitsEntity]="design" entityKey="id">
              <button
                type="button"
                class="design-tile flex w-56 cursor-pointer flex-col gap-1 rounded-md border border-line bg-surface p-3 text-left text-sm text-fg hover:bg-surface-subtle aria-pressed:border-accent"
                [attr.aria-pressed]="design.id === openedId()"
                (click)="open(design)"
              >
                <span class="font-semibold" [fieldOf]="design" qitsField="title">{{
                  design.title
                }}</span>
                @if (design.sourceRoute; as route) {
                  <span
                    class="font-mono text-xs text-fg-muted"
                    [fieldOf]="design"
                    qitsField="sourceRoute"
                    >{{ route }}</span
                  >
                }
                <span
                  class="text-xs text-fg-muted"
                  [fieldOf]="design"
                  [qitsField]="{ derived: ['htmlBytes', 'truncated', 'inUse'] }"
                  >{{ factsOf(design) }}</span
                >
              </button>
            </li>
          } @empty {
            <li uiEmptyText class="text-sm text-fg-soft">No designs yet.</li>
          }
        </ul>
      </ui-spinner>

      @if (openedId()) {
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            @if (renaming()) {
              <label class="flex items-center gap-2 text-sm text-fg">
                <span class="sr-only">A name for this design</span>
                <input
                  type="text"
                  class="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg"
                  [value]="newTitle()"
                  (input)="newTitle.set($any($event.target).value)"
                />
              </label>
              <ui-action-button [action]="saveRename()" />
              <ui-action-button [action]="cancelRename()" />
            } @else {
              @if (shown(); as design) {
                <span
                  class="text-sm font-semibold text-fg"
                  [qitsEntity]="design"
                  entityKey="id"
                  [entitySource]="opened"
                  [fieldOf]="design"
                  [qitsField]="{ derived: ['title'] }"
                  >{{ design.title }}</span
                >
              }
              <ui-action-button [action]="rename()" />
              <ui-action-button [action]="remove()" />
            }
          </div>
          <ui-spinner [state]="openedState()" class="min-h-48">
            @if (srcdoc(); as html) {
              <iframe
                class="h-[28rem] w-full rounded-md border border-line bg-surface"
                sandbox="allow-same-origin"
                [srcdoc]="html"
                [title]="'Design: ' + (shown()?.title ?? '')"
              ></iframe>
            }
          </ui-spinner>
        </div>
      }

      @if (problem(); as problem) {
        <p class="m-0 text-sm text-danger" role="alert">{{ problem }}</p>
      }

      <details class="rounded-md border border-line p-3">
        <summary class="cursor-pointer text-sm font-semibold text-fg">Add design</summary>
        <div class="mt-2 flex flex-col gap-2">
          <label class="flex flex-col gap-1 text-sm text-fg">
            Title
            <input
              type="text"
              class="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg"
              [value]="addTitle()"
              (input)="addTitle.set($any($event.target).value)"
            />
          </label>
          <label class="flex flex-col gap-1 text-sm text-fg">
            HTML document
            <textarea
              class="min-h-28 rounded-md border border-line bg-surface p-2 font-mono text-xs text-fg"
              [value]="addHtml()"
              (input)="addHtml.set($any($event.target).value)"
            ></textarea>
          </label>
          <div><ui-action-button [action]="add()" /></div>
        </div>
      </details>
    </section>
  `,
})
export class RoomDesigns {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly adding = qitsMutation(ADD_REFINEMENT_DESIGN);
  private readonly updating = qitsMutation(UPDATE_REFINEMENT_DESIGN);
  private readonly deleting = qitsMutation(DELETE_REFINEMENT_DESIGN);

  /** The room's row id. */
  readonly roomId = input.required<number>();

  /** The room's live stream, from the page. */
  private readonly live = inject(ROOM_LIVE);

  /** The room's designs, in the browser only. */
  protected readonly designs = qitsResource(
    readSettled(REFINEMENT_DESIGNS, () => this.live()),
    () => (this.browser ? { path: { id: `${this.roomId()}` } } : undefined),
    { refreshOn: roomRefresh(['DESIGNS'], () => this.roomId(), this.live) },
  );
  protected readonly listState = computed(() => loadState(this.designs));

  /** Newest change first. */
  protected readonly rows = computed(() =>
    [...((this.designs.hasValue() ? this.designs.value()?.designs : undefined) ?? [])].sort(
      (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
    ),
  );

  /** The opened design's id; null for none. */
  protected readonly openedId = signal<string | null>(null);

  /** The opened design, with its document. */
  protected readonly opened = qitsResource(
    readSettled(REFINEMENT_DESIGN, () => this.live()),
    () => {
      const designId = this.openedId();
      return this.browser && designId ? { path: { id: `${this.roomId()}`, designId } } : undefined;
    },
    { refreshOn: roomRefresh(['DESIGNS'], () => this.roomId(), this.live) },
  );
  constructor() {
    for (const read of [this.designs, this.opened]) {
      followRoomChanges(this.live, read, ['DESIGNS'], () => this.roomId());
    }
  }

  protected readonly openedState = computed(() => loadState(this.opened));
  protected readonly shown = computed(() =>
    this.opened.hasValue() ? (this.opened.value() ?? null) : null,
  );

  /** The opened document, trusted for `[srcdoc]` only: the sandbox keeps it inert. */
  protected readonly srcdoc = computed((): SafeHtml | null => {
    const html = this.shown()?.html;
    return html ? this.sanitizer.bypassSecurityTrustHtml(html) : null;
  });

  protected readonly renaming = signal(false);
  protected readonly newTitle = signal('');
  protected readonly addTitle = signal('');
  protected readonly addHtml = signal('');
  private readonly confirmingDelete = signal(false);
  private readonly busy = signal<DesignWrite | null>(null);
  protected readonly problem = signal<string | null>(null);

  protected readonly rename = computed((): Action => ({
    label: 'Rename',
    variant: 'muted',
    disabled: this.busy() !== null,
    callback: () => this.startRename(),
  }));

  protected readonly saveRename = computed((): Action => ({
    label: this.busy() === 'rename' ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.busy() !== null || !this.newTitle().trim(),
    callback: () => void this.sendRename(),
  }));

  protected readonly cancelRename = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy() !== null,
    callback: () => this.renaming.set(false),
  }));

  protected readonly remove = computed((): Action => ({
    label:
      this.busy() === 'delete'
        ? 'Deleting…'
        : this.confirmingDelete()
          ? 'Confirm delete?'
          : 'Delete',
    variant: this.confirmingDelete() ? 'danger' : 'muted',
    disabled: this.busy() !== null,
    callback: () => void this.pressDelete(),
  }));

  protected readonly add = computed((): Action => ({
    label: this.busy() === 'add' ? 'Adding…' : 'Add design',
    variant: 'success',
    disabled: this.busy() !== null || !this.addTitle().trim() || !this.addHtml().trim(),
    callback: () => void this.sendAdd(),
  }));

  protected factsOf(design: DesignRow): string {
    return [
      sizeLabel(design.htmlBytes),
      design.truncated ? 'cut short' : '',
      design.inUse ? 'in a dossier' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** Rename opens the title field, filled with the opened design's title. */
  private startRename(): void {
    const design = this.shown();
    if (!design) return;
    this.newTitle.set(design.title ?? '');
    this.renaming.set(true);
  }

  protected open(design: DesignRow): void {
    this.openedId.set(design.id ?? null);
    this.renaming.set(false);
    this.confirmingDelete.set(false);
    this.problem.set(null);
  }

  private async sendRename(): Promise<void> {
    const design = this.shown();
    const designId = this.openedId();
    if (!design || !designId) return;
    const done = await this.write('rename', 'rename the design', () =>
      this.updating.run({
        path: { id: `${this.roomId()}`, designId },
        body: { title: this.newTitle().trim(), html: design.html, version: design.version },
      }),
    );
    if (done) {
      this.renaming.set(false);
      this.opened.reload();
    }
  }

  private async pressDelete(): Promise<void> {
    const designId = this.openedId();
    if (!designId) return;
    if (!this.confirmingDelete()) {
      this.confirmingDelete.set(true);
      return;
    }
    const done = await this.write('delete', 'delete the design', () =>
      this.deleting.run({ path: { id: `${this.roomId()}`, designId } }),
    );
    this.confirmingDelete.set(false);
    if (done) this.openedId.set(null);
  }

  private async sendAdd(): Promise<void> {
    const done = await this.write('add', 'add the design', () =>
      this.adding.run({
        path: { id: `${this.roomId()}` },
        body: { title: this.addTitle().trim(), html: this.addHtml() },
      }),
    );
    if (done) {
      this.addTitle.set('');
      this.addHtml.set('');
    }
  }

  /** Runs one write, then reads the list again; true when it went through. */
  private async write(which: DesignWrite, doing: string, run: () => Promise<unknown>) {
    if (this.busy()) return false;
    this.busy.set(which);
    this.problem.set(null);
    try {
      await run();
      this.designs.reload();
      return true;
    } catch (error) {
      this.problem.set(`Could not ${doing} — ${workWriteRunRefusal(error)}`);
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}
