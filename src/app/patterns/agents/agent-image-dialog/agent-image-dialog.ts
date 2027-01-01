import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { formatBytes } from '$core/artifacts/artifact-listings';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { formatInstant } from '$core/release-requests/release-request-model';
import {
  agentImageContentUrl,
  agentImagePitchHtmlUrl,
  agentImagePitchImageUrl,
  agentImagesListUrl,
  type AgentImageEntry,
  type AgentImageList,
  type AgentImagePitchEntry,
} from '$core/workspaces/agent-proxy';
import { sentence } from '$core/workspaces/refusals';

export type { AgentImageEntry, AgentImageList, AgentImagePitchEntry };

type PitchViewMode = 'image' | 'html';

/** One-line status message for a failed agent image list or image bytes read. */
export function agentImagesRefusal(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const body =
      error.error !== null && typeof error.error === 'object'
        ? (error.error as Record<string, unknown>)
        : {};
    const message = typeof body['message'] === 'string' ? body['message'].trim() : '';
    if (error.status === 405 || (error.status === 404 && message.includes('No such endpoint'))) {
      return 'This agent’s workspace is too old to preview images yet.';
    }
    if (message) return sentence(message);
    if (error.status) return `Could not load images (${error.status}).`;
    return 'Could not load images: the service is unreachable.';
  }
  if (error instanceof Error && error.message.trim()) {
    return sentence(error.message.trim());
  }
  return 'Could not load images.';
}

/**
 * Full-resolution preview dialog for images submitted to an active agent session (qits-6094) and
 * versioned agent design pitches below the original capture (qits-6095): opened from web terminals
 * on `OSC 5113;images;<agentId>` (`F7` key or `F7 image` top-bar tile).
 *
 * - Reads `GET /workspaces/agent/{agentId}/images` (newest first) and fetches the active image's
 *   bytes via `HttpClient` (`responseType: 'blob'`, carrying the bearer token) into an object URL
 *   that is always revoked on cycle, refresh, close, or destroy.
 * - When pitches exist on the active image, renders the Original capture on top and the Proposed
 *   pitch directly below it (defaulting to the latest version), with an `Image` (default,
 *   rasterized PNG object URL) | `Sandboxed HTML` (`<iframe sandbox="" [srcdoc]>`, zero scripts,
 *   opaque null origin, shown only when `pitch.hasHtml` is true) toggle.
 * - Supports `ArrowLeft` (newer element), `ArrowRight` (older element), `ArrowUp` / `[` (previous
 *   pitch version), `ArrowDown` / `]` (next pitch version), `r` (refresh), and closing via
 *   `Escape`, `F7`, the Close button, or a click on the backdrop.
 */
@Component({
  selector: 'app-agent-image-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <dialog
      #dialog
      role="dialog"
      tabindex="-1"
      class="m-auto box-border open:flex max-h-[calc(100dvh-2rem)] w-[min(64rem,calc(100vw-2rem))] flex-col rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-shadow max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:w-screen max-md:max-w-none max-md:rounded-none max-md:border-0"
      aria-label="Submitted agent images"
      (keydown)="onKeydown($event)"
      (cancel)="onCancel($event)"
      (close)="finish()"
      (click)="onBackdropClick($event)"
    >
      <div class="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <header class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 class="m-0 text-lg font-semibold">Submitted images</h2>
            @if (positionLabel(); as pos) {
              <span class="image-position text-sm font-medium text-fg-soft">{{ pos }}</span>
            }
            @if (metadataLabel(); as meta) {
              <span class="image-meta text-xs text-fg-muted">{{ meta }}</span>
            }
          </div>
          <div class="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="prev-image cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg hover:bg-surface-subtle disabled:cursor-default disabled:opacity-50"
              aria-label="Newer image"
              [disabled]="!canPrev() || loadingList()"
              (click)="showNewer()"
            >
              ← Newer
            </button>
            <button
              type="button"
              class="next-image cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg hover:bg-surface-subtle disabled:cursor-default disabled:opacity-50"
              aria-label="Older image"
              [disabled]="!canNext() || loadingList()"
              (click)="showOlder()"
            >
              Older →
            </button>
            <button
              type="button"
              class="refresh-images cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg hover:bg-surface-subtle disabled:cursor-default disabled:opacity-50"
              [disabled]="loadingList()"
              (click)="refresh()"
            >
              Refresh
            </button>
            <button
              type="button"
              class="close-images cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg hover:bg-surface-subtle"
              aria-label="Close submitted agent images"
              (click)="finish()"
            >
              Close
            </button>
          </div>
        </header>

        <div
          class="flex min-h-56 flex-1 flex-col overflow-auto rounded-md border border-line bg-surface-subtle p-3"
          [class.items-center]="!hasPitches()"
          [class.justify-center]="!hasPitches()"
          [class.gap-4]="hasPitches()"
        >
          @if (loadingList()) {
            <p class="loading-list m-0 text-sm text-fg-soft" role="status">
              Loading submitted images…
            </p>
          } @else if (listError(); as error) {
            <p class="list-error m-0 text-sm text-danger" role="alert">{{ error }}</p>
          } @else if (images().length === 0) {
            <p class="empty-images m-0 text-sm text-fg-soft">
              No submitted images for this agent yet.
            </p>
          } @else if (currentImage(); as entry) {
            @if (hasPitches()) {
              <section class="original-section flex flex-col gap-2" aria-label="Original capture">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-fg-soft"
                  >
                    Original
                  </span>
                  @if (metadataLabel(); as meta) {
                    <span class="text-xs text-fg-muted">{{ meta }}</span>
                  }
                </div>
                <div
                  class="flex min-h-32 items-center justify-center rounded border border-line bg-surface p-2"
                >
                  @if (loadingImage()) {
                    <p class="loading-image m-0 text-sm text-fg-soft" role="status">
                      Loading image…
                    </p>
                  } @else if (imageError(); as error) {
                    <p class="image-error m-0 text-sm text-danger" role="alert">{{ error }}</p>
                  } @else if (imageUrl(); as src) {
                    <img
                      class="preview-image block max-h-[calc(42dvh)] max-w-full rounded border border-line object-contain"
                      [src]="src"
                      [alt]="entry.filename"
                    />
                  }
                </div>
              </section>

              @if (currentPitch(); as pitch) {
                <section class="pitch-section flex flex-col gap-2" aria-label="Proposed pitch">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-2">
                    <span
                      class="rounded border border-accent-line bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent"
                    >
                      Proposed
                    </span>
                    @if (pitchVersionLabel(); as ver) {
                      <span class="pitch-version text-sm font-medium text-fg">{{ ver }}</span>
                    }
                    @if (pitchMetaLabel(); as pMeta) {
                      <span class="pitch-meta text-xs text-fg-muted">{{ pMeta }}</span>
                    }
                    <div class="ml-auto flex flex-wrap items-center gap-2">
                      @if (pitch.hasHtml) {
                        <div
                          class="inline-flex rounded-md border border-line bg-surface p-0.5"
                          role="group"
                          aria-label="Proposed pitch view"
                        >
                          <button
                            type="button"
                            class="pitch-mode-image cursor-pointer rounded px-2 py-0.5 text-xs font-medium"
                            [class.bg-accent]="pitchMode() === 'image'"
                            [class.text-fg-on-accent]="pitchMode() === 'image'"
                            [class.text-fg-soft]="pitchMode() !== 'image'"
                            [attr.aria-pressed]="pitchMode() === 'image'"
                            (click)="setPitchMode('image')"
                          >
                            Image
                          </button>
                          <button
                            type="button"
                            class="pitch-mode-html cursor-pointer rounded px-2 py-0.5 text-xs font-medium"
                            [class.bg-accent]="pitchMode() === 'html'"
                            [class.text-fg-on-accent]="pitchMode() === 'html'"
                            [class.text-fg-soft]="pitchMode() !== 'html'"
                            [attr.aria-pressed]="pitchMode() === 'html'"
                            (click)="setPitchMode('html')"
                          >
                            Sandboxed HTML
                          </button>
                        </div>
                      }
                      <button
                        type="button"
                        class="prev-pitch cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg hover:bg-surface-subtle disabled:cursor-default disabled:opacity-50"
                        aria-label="Previous pitch version"
                        [disabled]="!canPrevPitch() || loadingList()"
                        (click)="showPrevPitch()"
                      >
                        ↑ Prev
                      </button>
                      <button
                        type="button"
                        class="next-pitch cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg hover:bg-surface-subtle disabled:cursor-default disabled:opacity-50"
                        aria-label="Next pitch version"
                        [disabled]="!canNextPitch() || loadingList()"
                        (click)="showNextPitch()"
                      >
                        Next ↓
                      </button>
                    </div>
                  </div>

                  @if (pitch.note; as note) {
                    <p class="pitch-note m-0 text-sm text-fg-soft">{{ note }}</p>
                  }

                  <div
                    class="flex min-h-36 items-center justify-center rounded border border-line bg-surface p-2"
                  >
                    @if (loadingPitch()) {
                      <p class="loading-pitch m-0 text-sm text-fg-soft" role="status">
                        {{ pitchMode() === 'html' ? 'Loading pitch HTML…' : 'Loading pitch…' }}
                      </p>
                    } @else if (pitchError(); as error) {
                      <p class="pitch-error m-0 text-sm text-danger" role="alert">{{ error }}</p>
                    } @else if (pitchMode() === 'html' && pitch.hasHtml) {
                      @if (pitchSrcdoc(); as html) {
                        <iframe
                          class="pitch-preview-frame block w-full rounded border border-line bg-surface"
                          [style.height.px]="pitchFrameHeight()"
                          sandbox=""
                          [srcdoc]="html"
                          [title]="'Proposed pitch v' + pitch.version"
                        ></iframe>
                      }
                    } @else if (pitchImageUrl(); as pitchSrc) {
                      <img
                        class="pitch-preview-image block max-h-[calc(42dvh)] max-w-full rounded border border-line object-contain"
                        [src]="pitchSrc"
                        [alt]="'Proposed pitch v' + pitch.version"
                      />
                    }
                  </div>
                </section>
              }
            } @else {
              @if (loadingImage()) {
                <p class="loading-image m-0 text-sm text-fg-soft" role="status">Loading image…</p>
              } @else if (imageError(); as error) {
                <p class="image-error m-0 text-sm text-danger" role="alert">{{ error }}</p>
              } @else if (imageUrl(); as src) {
                <img
                  class="preview-image block max-h-[calc(100dvh-14rem)] max-w-full rounded border border-line object-contain"
                  [src]="src"
                  [alt]="entry.filename"
                />
              }
            }
          }
        </div>

        <footer class="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
          @if (currentImage(); as entry) {
            <code class="image-path font-mono break-all text-fg-soft">{{ entry.path }}</code>
          }
          <span class="footer-hint ml-auto">{{ footerHint() }}</span>
        </footer>
      </div>
    </dialog>
  `,
})
export class AgentImageDialog {
  private readonly origins = inject(PlatformOrigins);
  private readonly http = inject(HttpClient);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The agent whose submitted images are listed and previewed. */
  readonly agentId = input.required<string>();
  /** Emitted once when the dialog closes (Escape, F7, Close button, or backdrop click). */
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly images = signal<readonly AgentImageEntry[]>([]);
  protected readonly selectedIndex = signal(0);
  protected readonly loadingList = signal(false);
  protected readonly listError = signal<string | null>(null);
  protected readonly loadingImage = signal(false);
  protected readonly imageError = signal<string | null>(null);
  protected readonly imageUrl = signal<string | null>(null);

  protected readonly selectedPitchIndex = signal(0);
  protected readonly pitchMode = signal<PitchViewMode>('image');
  protected readonly loadingPitch = signal(false);
  protected readonly pitchError = signal<string | null>(null);
  protected readonly pitchImageUrl = signal<string | null>(null);
  private readonly pitchHtml = signal<string | null>(null);

  protected readonly currentImage = computed(() => this.images()[this.selectedIndex()] ?? null);
  protected readonly currentPitches = computed(() => this.currentImage()?.pitches ?? []);
  protected readonly hasPitches = computed(() => this.currentPitches().length > 0);
  protected readonly currentPitch = computed(
    () => this.currentPitches()[this.selectedPitchIndex()] ?? null,
  );
  protected readonly canPrev = computed(() => this.selectedIndex() > 0);
  protected readonly canNext = computed(() => this.selectedIndex() < this.images().length - 1);
  protected readonly canPrevPitch = computed(() => this.selectedPitchIndex() > 0);
  protected readonly canNextPitch = computed(
    () => this.selectedPitchIndex() < this.currentPitches().length - 1,
  );
  protected readonly positionLabel = computed(() => {
    const total = this.images().length;
    return total > 0 ? `${this.selectedIndex() + 1} / ${total}` : null;
  });
  protected readonly metadataLabel = computed(() => {
    const entry = this.currentImage();
    if (!entry) return null;
    const parts: string[] = [];
    if (entry.width && entry.height) parts.push(`${entry.width}×${entry.height}`);
    parts.push(formatBytes(entry.size));
    const time = formatInstant(entry.createdAt);
    if (time && time !== '—') parts.push(time);
    return parts.join(' · ');
  });
  protected readonly pitchVersionLabel = computed(() => {
    const pitch = this.currentPitch();
    const total = this.currentPitches().length;
    return pitch && total > 0 ? `v${pitch.version}/${total}` : null;
  });
  protected readonly pitchMetaLabel = computed(() => {
    const pitch = this.currentPitch();
    if (!pitch) return null;
    const parts: string[] = [];
    if (pitch.width && pitch.height) parts.push(`${pitch.width}×${pitch.height}`);
    parts.push(formatBytes(pitch.imageSize));
    const time = formatInstant(pitch.createdAt);
    if (time && time !== '—') parts.push(time);
    return parts.join(' · ');
  });
  /**
   * The pitch HTML, trusted for `[srcdoc]` only: the `<iframe sandbox="">` attribute has zero
   * tokens (no scripts, opaque null origin), which keeps it strictly inert regardless of markup.
   */
  protected readonly pitchSrcdoc = computed((): SafeHtml | null => {
    const html = this.pitchHtml();
    return html ? this.sanitizer.bypassSecurityTrustHtml(html) : null;
  });
  protected readonly pitchFrameHeight = computed(() => {
    const pitch = this.currentPitch();
    const entry = this.currentImage();
    const cssHeight =
      entry?.cssHeight ?? (pitch?.height ? Math.round(pitch.height / 2) : undefined);
    if (!cssHeight || cssHeight <= 0) return 320;
    return Math.min(Math.max(cssHeight + 24, 160), 560);
  });
  protected readonly footerHint = computed(() =>
    this.hasPitches()
      ? '←/→ element · ↑/↓ or [/] pitch · r refresh · F7 or Esc to close'
      : '← newer · → older · r refresh · F7 or Esc to close',
  );

  private objectUrl: string | null = null;
  private pitchObjectUrl: string | null = null;
  private listGeneration = 0;
  private imageGeneration = 0;
  private pitchGeneration = 0;
  private done = false;
  private destroyed = false;
  private readonly handledKeys = new WeakSet<KeyboardEvent>();
  private removeWindowKeys: (() => void) | null = null;

  constructor() {
    afterNextRender(() => this.show());

    const destroyRef = inject(DestroyRef);
    if (this.browser) {
      const view = this.document.defaultView;
      if (view) {
        const listener = (event: KeyboardEvent) => this.onKeydown(event);
        view.addEventListener('keydown', listener, true);
        this.removeWindowKeys = () => view.removeEventListener('keydown', listener, true);
      }

      effect(() => {
        const agentId = this.agentId().trim();
        untracked(() => {
          if (agentId) void this.loadList(agentId);
        });
      });
    }

    destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.listGeneration += 1;
      this.imageGeneration += 1;
      this.pitchGeneration += 1;
      this.cleanupListeners();
      this.revokeAllObjectUrls();
    });
  }

  protected refresh(): void {
    const agentId = this.agentId().trim();
    if (!agentId || this.done || this.destroyed || this.loadingList()) return;
    void this.loadList(agentId);
  }

  protected showNewer(): void {
    const idx = this.selectedIndex();
    if (idx <= 0) return;
    this.selectIndex(idx - 1);
  }

  protected showOlder(): void {
    const idx = this.selectedIndex();
    if (idx >= this.images().length - 1) return;
    this.selectIndex(idx + 1);
  }

  protected showPrevPitch(): void {
    const idx = this.selectedPitchIndex();
    if (idx <= 0) return;
    this.selectPitchIndex(idx - 1);
  }

  protected showNextPitch(): void {
    const idx = this.selectedPitchIndex();
    if (idx >= this.currentPitches().length - 1) return;
    this.selectPitchIndex(idx + 1);
  }

  protected setPitchMode(mode: PitchViewMode): void {
    if (this.done || this.destroyed) return;
    const entry = this.currentImage();
    const pitch = this.currentPitch();
    const agentId = this.agentId().trim();
    if (!entry || !pitch || !agentId) return;
    if (mode === 'html' && !pitch.hasHtml) return;
    if (this.pitchMode() === mode) return;
    this.pitchMode.set(mode);
    void this.loadPitch(agentId, entry, pitch, mode);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.done || this.destroyed || this.handledKeys.has(event)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape' || event.key === 'F7') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.finish();
      return;
    }
    if (event.key === 'ArrowLeft') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.showNewer();
      return;
    }
    if (event.key === 'ArrowRight') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.showOlder();
      return;
    }
    if (event.key === 'ArrowUp' || event.key === '[') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.showPrevPitch();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === ']') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.showNextPitch();
      return;
    }
    if (event.key === 'r') {
      this.handledKeys.add(event);
      event.preventDefault();
      event.stopPropagation();
      this.refresh();
    }
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.finish();
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.finish();
  }

  protected finish(): void {
    if (this.done) return;
    this.done = true;
    this.listGeneration += 1;
    this.imageGeneration += 1;
    this.pitchGeneration += 1;
    this.cleanupListeners();
    this.revokeAllObjectUrls();
    const dialog = this.dialog().nativeElement;
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    this.closed.emit();
  }

  private show(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open || this.done) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  private selectIndex(index: number): void {
    const list = this.images();
    const entry = list[index];
    const agentId = this.agentId().trim();
    if (!entry || !agentId) return;
    this.selectedIndex.set(index);
    this.activateEntry(agentId, entry);
  }

  private selectPitchIndex(pitchIndex: number): void {
    const entry = this.currentImage();
    const pitch = this.currentPitches()[pitchIndex];
    const agentId = this.agentId().trim();
    if (!entry || !pitch || !agentId) return;
    this.selectedPitchIndex.set(pitchIndex);
    const mode: PitchViewMode = this.pitchMode() === 'html' && pitch.hasHtml ? 'html' : 'image';
    this.pitchMode.set(mode);
    void this.loadPitch(agentId, entry, pitch, mode);
  }

  private activateEntry(agentId: string, entry: AgentImageEntry): void {
    const pitches = entry.pitches ?? [];
    const latestIndex = pitches.length > 0 ? pitches.length - 1 : 0;
    this.selectedPitchIndex.set(latestIndex);
    this.pitchMode.set('image');
    void this.loadImage(agentId, entry);
    const latestPitch = pitches[latestIndex];
    if (latestPitch) {
      void this.loadPitch(agentId, entry, latestPitch, 'image');
    } else {
      this.clearPitchState();
    }
  }

  private async loadList(agentId: string): Promise<void> {
    const generation = ++this.listGeneration;
    this.imageGeneration += 1;
    this.pitchGeneration += 1;
    this.revokeAllObjectUrls();
    this.pitchHtml.set(null);
    this.pitchMode.set('image');
    this.loadingList.set(true);
    this.listError.set(null);
    this.imageError.set(null);
    this.pitchError.set(null);
    this.loadingImage.set(false);
    this.loadingPitch.set(false);
    try {
      const response = await firstValueFrom(
        this.http.get<AgentImageList>(agentImagesListUrl(this.origins.api('workspaces'), agentId)),
      );
      if (this.destroyed || this.done || generation !== this.listGeneration) return;
      const list = Array.isArray(response?.images) ? response.images : [];
      this.images.set(list);
      this.selectedIndex.set(0);
      this.loadingList.set(false);
      if (list.length > 0) {
        this.activateEntry(agentId, list[0]);
      } else {
        this.clearPitchState();
      }
    } catch (error) {
      if (this.destroyed || this.done || generation !== this.listGeneration) return;
      this.images.set([]);
      this.selectedIndex.set(0);
      this.clearPitchState();
      this.loadingList.set(false);
      this.listError.set(agentImagesRefusal(error));
    }
  }

  private async loadImage(agentId: string, entry: AgentImageEntry): Promise<void> {
    const generation = ++this.imageGeneration;
    this.revokeObjectUrl();
    this.imageError.set(null);
    this.loadingImage.set(true);
    try {
      const blob = await firstValueFrom(
        this.http.get(agentImageContentUrl(this.origins.api('workspaces'), agentId, entry.id), {
          responseType: 'blob',
        }),
      );
      if (this.destroyed || this.done || generation !== this.imageGeneration) return;
      const url = URL.createObjectURL(blob);
      this.objectUrl = url;
      this.imageUrl.set(url);
      this.loadingImage.set(false);
    } catch (error) {
      if (this.destroyed || this.done || generation !== this.imageGeneration) return;
      this.loadingImage.set(false);
      this.imageError.set(agentImagesRefusal(error));
    }
  }

  private async loadPitch(
    agentId: string,
    entry: AgentImageEntry,
    pitch: AgentImagePitchEntry,
    mode: PitchViewMode,
  ): Promise<void> {
    const generation = ++this.pitchGeneration;
    this.revokePitchObjectUrl();
    this.pitchHtml.set(null);
    this.pitchError.set(null);
    this.loadingPitch.set(true);
    try {
      if (mode === 'html') {
        const html = await firstValueFrom(
          this.http.get(
            agentImagePitchHtmlUrl(
              this.origins.api('workspaces'),
              agentId,
              entry.id,
              pitch.version,
            ),
            { responseType: 'text' },
          ),
        );
        if (this.destroyed || this.done || generation !== this.pitchGeneration) return;
        this.pitchHtml.set(html);
        this.loadingPitch.set(false);
      } else {
        const blob = await firstValueFrom(
          this.http.get(
            agentImagePitchImageUrl(
              this.origins.api('workspaces'),
              agentId,
              entry.id,
              pitch.version,
            ),
            { responseType: 'blob' },
          ),
        );
        if (this.destroyed || this.done || generation !== this.pitchGeneration) return;
        const url = URL.createObjectURL(blob);
        this.pitchObjectUrl = url;
        this.pitchImageUrl.set(url);
        this.loadingPitch.set(false);
      }
    } catch (error) {
      if (this.destroyed || this.done || generation !== this.pitchGeneration) return;
      this.loadingPitch.set(false);
      this.pitchError.set(agentImagesRefusal(error));
    }
  }

  private clearPitchState(): void {
    this.pitchGeneration += 1;
    this.revokePitchObjectUrl();
    this.pitchHtml.set(null);
    this.pitchError.set(null);
    this.loadingPitch.set(false);
    this.selectedPitchIndex.set(0);
    this.pitchMode.set('image');
  }

  private revokeObjectUrl(): void {
    if (!this.objectUrl) return;
    URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.imageUrl.set(null);
  }

  private revokePitchObjectUrl(): void {
    if (!this.pitchObjectUrl) return;
    URL.revokeObjectURL(this.pitchObjectUrl);
    this.pitchObjectUrl = null;
    this.pitchImageUrl.set(null);
  }

  private revokeAllObjectUrls(): void {
    this.revokeObjectUrl();
    this.revokePitchObjectUrl();
  }

  private cleanupListeners(): void {
    this.removeWindowKeys?.();
    this.removeWindowKeys = null;
  }
}
