import { DatePipe, DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  QitsBearerFetch,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { isUuid } from '$core/events/event-ids';
import { isUserSubject } from '$core/idp/people';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { loadState } from '$core/resources/load-state';
import { AgentNames } from '$core/workspaces/agent-names';
import {
  addAttachmentParams,
  attachmentContentUrl,
  attachmentRefusal,
  attachmentSize,
  deleteAttachmentParams,
  isRasterImage,
  readFileAsBase64,
  validateAttachmentFile,
} from '$core/work/work-attachments';
import type {
  WorkAttachmentEntry,
  WorkAttachmentsList,
} from '$core/work/work-attachments.consumes';
import {
  ADD_WORK_ATTACHMENT,
  DELETE_WORK_ATTACHMENT,
} from '$core/work/work-attachments.operations';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';

/** Historical agent uploader names stored beside an agent UUID when absent from `ActiveAgents`. */
const AGENT_UPLOADER_NAME = /^(?:worker-\d+|adhoc-[a-z0-9]+-[a-z0-9]+)$/;

/**
 * A work item's file attachments (qits-5882), rendered on `WorkItemPage` for every archetype:
 * - Sniffed raster images (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) show an
 *   authenticated inline preview thumbnail (fetched via `QitsBearerFetch.fetchObjectUrl` and
 *   revoked on destroy) with View full and Download actions.
 * - All other file types (including HTML, SVG, JSON, logs) are never rendered inline in the app
 *   origin: they show a download button with filename, MIME type, and human-readable size.
 * - A person can add a file (with a 10 MiB client-side guard and base64 upload) and delete an
 *   attachment (two-press confirmation), with any refusal shown inline.
 */
@Component({
  selector: 'app-work-attachments',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AgentName, DatePipe, EmptyText, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    <section
      class="flex flex-col gap-3 text-sm text-fg"
      aria-label="Attachments"
      [qitsEntityList]="attachments()"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="m-0 text-base font-semibold text-fg">Attachments</h2>
        <div class="flex items-center gap-2">
          <input
            #fileInput
            type="file"
            class="sr-only"
            aria-label="Attach file"
            [disabled]="uploading()"
            (change)="onFileSelected($event)"
          />
          <ui-action-button [action]="addAction()" />
        </div>
      </div>

      @if (state() === 'error') {
        <p class="m-0 text-sm text-danger" role="alert">Failed to load attachments.</p>
      }

      @if (items().length) {
        <ul class="m-0 flex list-none flex-col gap-3 p-0">
          @for (attachment of items(); track attachment.id) {
            <li
              class="flex flex-col gap-2 rounded-md border border-line px-4 py-3"
              [qitsEntity]="attachment"
              entityKey="id"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="flex min-w-0 flex-col gap-1">
                  <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    @if (isImage(attachment)) {
                      <span
                        class="min-w-0 font-semibold wrap-anywhere text-fg"
                        [fieldOf]="attachment"
                        qitsField="filename"
                        >{{ attachment.filename }}</span
                      >
                    } @else {
                      <button
                        type="button"
                        class="min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left font-semibold wrap-anywhere text-accent underline-offset-2 hover:underline disabled:cursor-wait disabled:opacity-60"
                        [disabled]="downloadingId() === attachment.id"
                        [fieldOf]="attachment"
                        qitsField="filename"
                        (click)="download(attachment)"
                      >
                        {{ attachment.filename }}
                      </button>
                    }
                    <span
                      class="font-mono text-xs text-fg-soft"
                      [fieldOf]="attachment"
                      qitsField="mimeType"
                      >{{ attachment.mimeType }}</span
                    >
                    <span
                      class="text-xs text-fg-soft"
                      [fieldOf]="attachment"
                      [qitsField]="{ derived: ['size'] }"
                      >{{ formatSize(attachment.size) }}</span
                    >
                    @if (attachment.large) {
                      <span
                        class="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-fg"
                        [fieldOf]="attachment"
                        [qitsField]="{ derived: ['large'] }"
                        >large</span
                      >
                    }
                  </div>
                  <p class="m-0 text-xs wrap-anywhere text-fg-soft">
                    @if (attachment.uploadedByName || attachment.uploadedBy) {
                      Uploaded by
                      <span
                        class="font-semibold text-fg"
                        [fieldOf]="attachment"
                        [qitsField]="{ derived: ['uploadedByName', 'uploadedBy'] }"
                      >
                        @let uploader = uploaderOf(attachment);
                        @if (uploader.agentId; as agentId) {
                          <app-agent-name
                            [name]="uploader.label"
                            [agentId]="agentId"
                            [lazy]="true"
                          />
                        } @else if (uploader.resolveByName) {
                          <app-agent-name
                            [name]="uploader.label"
                            [agentId]="null"
                            [resolveByName]="true"
                          />
                        } @else {
                          {{ uploader.label }}
                        }
                      </span>
                      on
                    } @else {
                      Uploaded on
                    }
                    <span [fieldOf]="attachment" [qitsField]="{ derived: ['createdAt'] }">{{
                      attachment.createdAt | date: 'd MMM y, HH:mm' : 'UTC'
                    }}</span>
                  </p>
                </div>

                <div
                  class="flex shrink-0 flex-wrap items-center gap-2"
                  [fieldOf]="attachment"
                  [qitsField]="{ derived: ['id', 'filename', 'path', 'url'] }"
                >
                  @if (isImage(attachment) && previewOf(attachment); as previewUrl) {
                    <ui-action-button [action]="viewFullAction(previewUrl)" />
                  }
                  <ui-action-button [action]="downloadAction(attachment)" />
                  <ui-action-button [action]="deleteAction(attachment)" />
                </div>
              </div>

              @if (isImage(attachment)) {
                <div
                  class="pt-1"
                  [fieldOf]="attachment"
                  [qitsField]="{ derived: ['mimeType', 'path', 'url'] }"
                >
                  @if (previewOf(attachment); as previewUrl) {
                    <img
                      class="max-h-48 max-w-full rounded border border-line bg-surface-muted object-contain"
                      [src]="previewUrl"
                      [alt]="attachment.filename"
                    />
                  } @else if (previewFailed().has(attachment.id)) {
                    <p class="m-0 text-xs text-fg-muted">Preview unavailable.</p>
                  } @else {
                    <p class="m-0 text-xs text-fg-muted">Loading preview…</p>
                  }
                </div>
              }
            </li>
          }
        </ul>
      }

      <p [uiEmptyText]="state()" class="m-0 text-sm text-fg-muted" [class.hidden]="items().length">
        No attachments yet
      </p>

      @if (failure(); as failure) {
        <p class="m-0 text-sm text-danger" role="alert">{{ failure }}</p>
      }
    </section>
  `,
})
export class WorkAttachments {
  /** The work item's qualified id. */
  readonly qualifiedId = input.required<string>();
  /** The work item's attachments read (`WORK_ATTACHMENTS`). */
  readonly attachments = input.required<QitsResourceRef<WorkAttachmentsList>>();

  private readonly origins = inject(PlatformOrigins);
  private readonly agentNames = inject(AgentNames);
  private readonly bearer = inject(QitsBearerFetch, { optional: true });
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly adding = qitsMutation(ADD_WORK_ATTACHMENT);
  private readonly deleting = qitsMutation(DELETE_WORK_ATTACHMENT);

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly state = computed(() => loadState(this.attachments()));
  protected readonly items = computed((): readonly WorkAttachmentEntry[] => {
    const read = this.attachments();
    return (read.hasValue() ? read.value()?.attachments : undefined) ?? [];
  });

  protected readonly uploading = signal(false);
  protected readonly downloadingId = signal<string | null>(null);
  private readonly deletingId = signal<string | null>(null);
  private readonly armedId = signal<string | null>(null);
  protected readonly failure = signal<string | null>(null);

  /** Authenticated object URLs fetched for raster image previews, keyed by attachment id. */
  private readonly previews = signal<ReadonlyMap<string, string>>(new Map());
  /** Raster image ids whose preview fetch failed. */
  protected readonly previewFailed = signal<ReadonlySet<string>>(new Set());
  private readonly asked = new Set<string>();
  private destroyed = false;

  protected readonly formatSize = attachmentSize;

  constructor() {
    effect(() => {
      if (!this.browser || !this.bearer) return;
      for (const attachment of this.items()) {
        if (!isRasterImage(attachment.mimeType)) continue;
        this.loadPreview(attachment);
      }
    });

    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      for (const objectUrl of this.previews().values()) {
        URL.revokeObjectURL(objectUrl);
      }
    });
  }

  protected isImage(attachment: WorkAttachmentEntry): boolean {
    return isRasterImage(attachment.mimeType);
  }

  /**
   * Resolves an attachment uploader (qits-6103): active agents by UUID or name and historical
   * agent UUIDs with agent-shaped names use `<app-agent-name [lazy]="true">`; non-UUID names fall
   * back to `[resolveByName]="true"` (zero HTTP calls); human UUIDs stay plain text.
   */
  protected uploaderOf(attachment: WorkAttachmentEntry): {
    readonly label: string;
    readonly agentId: string | null;
    readonly resolveByName: boolean;
  } {
    const rawBy = attachment.uploadedBy?.trim() ?? '';
    const rawName = attachment.uploadedByName?.trim() ?? '';
    const label = rawName || rawBy;
    if (rawBy && this.agentNames.activeById(rawBy)) {
      return { label, agentId: rawBy, resolveByName: false };
    }
    if (isUuid(rawBy) && AGENT_UPLOADER_NAME.test(rawName)) {
      return { label, agentId: rawBy, resolveByName: false };
    }
    const activeByName =
      (rawName ? this.agentNames.findActiveByName(rawName) : undefined) ??
      (rawBy && !isUuid(rawBy) ? this.agentNames.findActiveByName(rawBy) : undefined);
    if (activeByName) {
      return { label, agentId: activeByName.agentId, resolveByName: false };
    }
    return { label, agentId: null, resolveByName: !!label && !isUserSubject(label) };
  }

  protected previewOf(attachment: WorkAttachmentEntry): string | undefined {
    return this.previews().get(attachment.id);
  }

  protected addAction(): Action {
    return {
      label: this.uploading() ? 'Uploading…' : 'Add file',
      variant: 'muted',
      disabled: this.uploading(),
      callback: () => this.fileInput()?.nativeElement.click(),
    };
  }

  protected viewFullAction(previewUrl: string): Action {
    return {
      label: 'View full',
      variant: 'muted',
      callback: () => {
        this.document.defaultView?.open(previewUrl, '_blank', 'noopener,noreferrer');
      },
    };
  }

  protected downloadAction(attachment: WorkAttachmentEntry): Action {
    const busy = this.downloadingId() === attachment.id;
    return {
      label: busy ? 'Downloading…' : 'Download',
      variant: 'muted',
      disabled: busy,
      callback: () => void this.download(attachment),
    };
  }

  protected deleteAction(attachment: WorkAttachmentEntry): Action {
    const armed = this.armedId() === attachment.id;
    const deleting = this.deletingId() === attachment.id;
    return {
      label: deleting ? 'Deleting…' : armed ? 'Confirm delete?' : 'Delete',
      variant: armed ? 'danger' : 'muted',
      disabled: deleting || this.uploading(),
      callback: () => void this.remove(attachment),
    };
  }

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.armedId.set(null);
    this.failure.set(null);

    const invalid = validateAttachmentFile(file);
    if (invalid) {
      this.failure.set(invalid);
      if (input) input.value = '';
      return;
    }

    this.uploading.set(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      await this.adding.run(
        addAttachmentParams(this.qualifiedId(), file.name, dataBase64, file.type || undefined),
      );
      this.attachments().reload();
    } catch (error) {
      this.failure.set(attachmentRefusal('upload', error));
    } finally {
      this.uploading.set(false);
      if (input) input.value = '';
    }
  }

  protected async download(attachment: WorkAttachmentEntry): Promise<void> {
    if (!this.browser || !this.bearer || this.downloadingId() === attachment.id) return;
    const url = attachmentContentUrl(this.origins.api('projects'), attachment);
    if (!url) return;
    this.failure.set(null);
    this.downloadingId.set(attachment.id);
    try {
      await this.bearer.download(url, attachment.filename);
    } catch (error) {
      this.failure.set(attachmentRefusal('download', error));
    } finally {
      this.downloadingId.set(null);
    }
  }

  private async remove(attachment: WorkAttachmentEntry): Promise<void> {
    if (this.armedId() !== attachment.id) {
      this.armedId.set(attachment.id);
      return;
    }
    this.failure.set(null);
    this.deletingId.set(attachment.id);
    try {
      await this.deleting.run(deleteAttachmentParams(this.qualifiedId(), attachment.id));
      const preview = this.previews().get(attachment.id);
      if (preview) {
        URL.revokeObjectURL(preview);
        this.previews.update((map) => {
          const next = new Map(map);
          next.delete(attachment.id);
          return next;
        });
      }
      this.asked.delete(attachment.id);
      this.attachments().reload();
    } catch (error) {
      this.failure.set(attachmentRefusal('delete', error));
    } finally {
      this.armedId.set(null);
      this.deletingId.set(null);
    }
  }

  private loadPreview(attachment: WorkAttachmentEntry): void {
    if (this.asked.has(attachment.id) || !this.bearer) return;
    const url = attachmentContentUrl(this.origins.api('projects'), attachment);
    if (!url) return;
    this.asked.add(attachment.id);
    this.bearer.fetchObjectUrl(url).then(
      (objectUrl) => {
        if (this.destroyed) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        this.previews.update((map) => new Map(map).set(attachment.id, objectUrl));
      },
      () => {
        if (!this.destroyed) {
          this.previewFailed.update((set) => new Set(set).add(attachment.id));
        }
      },
    );
  }
}
