import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  PLATFORM_ID,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Spinner } from '$ui/components/spinner/spinner';
import { deltaSummary, imageDelta, type ImageDelta, type Raster } from './image-delta';
import {
  byteSize,
  colourTypeName,
  imageFormat,
  metadataRow,
  PNG_HEADER_BYTES,
  pngHeader,
  pixelSize,
  type PngHeader,
} from './image-metadata';
import { ImageRasters } from './image-rasters';
import { htmlLines, linePatch } from './line-diff';
import { PageFrame, type FrozenPage } from './page-frame';
import { DiffViewer } from '$ui/components/diff-viewer/diff-viewer';

/** One side of an image change: still coming, the image's bytes, or why there is none. */
export type ImageDiffSide =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly blob: Blob; readonly page?: FrozenPage }
  | { readonly status: 'error'; readonly message: string };

/**
 * The ids of the two sides' bytes, where the caller has them: the git blob sha of the change's
 * `oldSha`/`newSha`, or the sha256 a `.baselines/**\/*.png.ref` reference names (qits-3013).
 */
export interface ImageDiffIds {
  readonly before?: string | null;
  readonly after?: string | null;
}

const LOADING: ImageDiffSide = { status: 'loading' };

/** Above this many pixels on either side Delta is not offered: comparing would freeze the page. */
export const DELTA_MAX_PIXELS = 16_000_000;

/** The ways a two-sided change is drawn; Side by side first, the one it opens on. */
export type ImageDiffTab = 'side' | 'delta' | 'overlay' | 'metadata' | 'html';

const TABS: readonly { readonly id: ImageDiffTab; readonly label: string }[] = [
  { id: 'side', label: 'Side by side' },
  { id: 'delta', label: 'Delta' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'metadata', label: 'Metadata' },
];

/** What a frozen page has besides (qits-5501). */
const PAGE_TABS: typeof TABS = [...TABS, { id: 'html', label: 'HTML' }];

/** One drawn side: its heading, its state, and the object URL of its bytes once loaded. */
interface Pane {
  readonly label: string;
  readonly side: ImageDiffSide;
  readonly url: string | null;
  readonly page: FrozenPage | null;
}

interface Dimensions {
  readonly width: number;
  readonly height: number;
}

/** The Delta tab's comparison: not asked yet, running, failed, or done with its mask's URL. */
type DeltaState =
  | { readonly status: 'idle' }
  | { readonly status: 'computing' }
  | { readonly status: 'failed' }
  | { readonly status: 'done'; readonly delta: ImageDelta; readonly maskUrl: string | null };

/** What a side's first bytes say: its format, and for a PNG its header. */
interface SideHeader {
  readonly format: string | null;
  readonly png: PngHeader | null;
}

/** One row of the Metadata tab. */
interface MetadataRow {
  readonly label: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly differs: boolean;
  readonly mono?: boolean;
}

const IDLE: DeltaState = { status: 'idle' };

/**
 * A changed image, drawn as images: an added one shows the new image only, a deleted one the old
 * image only, and any other change (modified, renamed, type changed, copied) "Before" and "After".
 *
 * ```html
 * <ui-image-diff changeType="MODIFIED" [before]="before()" [after]="after()" />
 * ```
 *
 * One row above the images states the pixel size and byte size, as a diff for a two-sided change
 * (`1440 × 900 px → 1440 × 924 px · 84.1 KiB → 85.3 KiB`, a value that did not change written once).
 *
 * A two-sided change offers four tabs once both sides have loaded (qits-3407), and opens on Side by
 * side. The chosen tab is kept for the next image handed to the same component (qits-5227), which
 * shows Side by side until it has loaded; nothing remembers it beyond the component's life.
 * - Side by side: each image fits its column, stacked on a narrow screen, never drawn larger than it
 *   is.
 * - Delta: an exact per-pixel comparison, made when the tab is first opened and kept for the
 *   component's life. The After image faded, every differing pixel painted in the danger colour and
 *   their bounding box outlined, with the count (`1 464 pixels differ (0.11 %), within 122 × 12 px at
 *   1318, 4`) or `No pixels differ`. Not offered above {@link DELTA_MAX_PIXELS} on either side.
 * - Overlay: Before and After stacked at one scale, a divider showing Before to its left and After to
 *   its right, dragged by mouse or touch, or focused and moved by keyboard (`role="slider"`).
 * - Metadata: a Before/After table (pixel size, byte size, format, a PNG's bit depth and colour type
 *   from its header, and the bytes' ids when the caller passes `ids`), differing rows marked.
 * Images of different pixel sizes are anchored at the top left on the larger canvas; a pixel only
 * one of them covers differs.
 *
 * A side that is a frozen page (`page`, qits-5501) is drawn in a frame (`ui-page-frame`) wherever an
 * image is drawn, with the same tabs and one more: HTML, the inline diff of its markup. Delta draws
 * both pages to pixels first; a browser that cannot says that they could not be compared.
 *
 * A side still coming shows the spinner. A side that failed says why in a sentence (`message`), and
 * so do bytes the browser cannot draw: never a broken image icon, and only Side by side. The bytes
 * are shown through object URLs, made in the browser only and revoked when a side changes and when
 * the view goes.
 */
@Component({
  selector: 'ui-image-diff',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DiffViewer, PageFrame, Spinner],
  host: { class: 'block min-w-0' },
  template: `
    @if (tabsShown()) {
      <div
        role="tablist"
        [attr.aria-label]="'Compare the ' + noun() + 's'"
        class="mb-2 flex flex-wrap gap-1"
      >
        @for (item of tabs(); track item.id) {
          <button
            type="button"
            role="tab"
            class="cursor-pointer rounded px-2 py-0.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            [class]="
              item.id === tab()
                ? 'bg-surface-inverse text-fg-on-inverse'
                : 'bg-surface-muted text-fg-soft enabled:hover:bg-surface-active'
            "
            [attr.aria-selected]="item.id === tab()"
            [attr.data-tab]="item.id"
            [disabled]="!offered(item.id)"
            (click)="chosen.set(item.id)"
          >
            {{ item.label }}
          </button>
        }
      </div>
      @if (tooLarge()) {
        <p class="m-0 mb-2 text-xs text-fg-muted" data-delta-unavailable>
          Delta is not offered for {{ noun() }}s above 16 megapixels, so comparing them cannot
          freeze the page.
        </p>
      }
    }
    @if (metadata()) {
      <p class="m-0 mb-2 text-xs text-fg-muted" data-image-metadata>{{ metadata() }}</p>
    }
    @switch (tab()) {
      @case ('delta') {
        <div role="tabpanel" aria-label="Delta" data-panel="delta">
          @if (sizeNote()) {
            <p class="m-0 mb-2 text-xs text-warning-strong" data-size-note>{{ sizeNote() }}</p>
          }
          @let state = delta();
          @if (state.status === 'done') {
            <p class="m-0 mb-2 text-sm font-semibold" role="status" data-delta-summary>
              {{ summary(state.delta) }}
            </p>
            <div
              class="relative w-full bg-surface-muted"
              [style.max-width.px]="state.delta.width"
              [style.aspect-ratio]="state.delta.width + ' / ' + state.delta.height"
            >
              @if (afterPage(); as page) {
                <ui-page-frame
                  class="absolute! top-0 left-0 max-w-none! opacity-30"
                  [page]="page"
                  [height]="afterSize()?.height"
                  label="After the change, faded"
                  [style.width.%]="share(afterSize()?.width, state.delta.width)"
                />
              } @else {
                <img
                  class="absolute top-0 left-0 block h-auto max-w-none opacity-30"
                  [src]="afterUrl()"
                  alt="After the change, faded"
                  draggable="false"
                  [style.width.%]="share(afterSize()?.width, state.delta.width)"
                />
              }
              @if (state.maskUrl) {
                <div
                  class="absolute inset-0 bg-danger"
                  data-delta-mask
                  [style]="maskStyle(state.maskUrl)"
                ></div>
              }
              @if (state.delta.box; as box) {
                <div
                  class="absolute outline-2 outline-offset-1 outline-accent"
                  data-delta-box
                  [style.left.%]="share(box.x, state.delta.width)"
                  [style.top.%]="share(box.y, state.delta.height)"
                  [style.width.%]="share(box.width, state.delta.width)"
                  [style.height.%]="share(box.height, state.delta.height)"
                ></div>
              }
            </div>
          } @else if (state.status === 'failed') {
            <p class="m-0 text-sm text-fg-muted" role="status">
              The {{ noun() }}s could not be compared.
            </p>
          } @else {
            <ui-spinner state="loading" class="min-h-24" />
          }
        </div>
      }
      @case ('overlay') {
        <div role="tabpanel" aria-label="Overlay" data-panel="overlay">
          @if (sizeNote()) {
            <p class="m-0 mb-2 text-xs text-warning-strong" data-size-note>{{ sizeNote() }}</p>
          }
          @let canvas = canvasSize();
          @if (canvas) {
            <div
              #overlay
              class="relative w-full touch-none bg-surface-muted select-none"
              data-overlay
              [style.max-width.px]="canvas.width"
              [style.aspect-ratio]="canvas.width + ' / ' + canvas.height"
              (pointerdown)="grab($event)"
              (pointermove)="drag($event)"
              (pointerup)="release($event)"
              (pointercancel)="release($event)"
            >
              @if (beforePage(); as page) {
                <ui-page-frame
                  class="pointer-events-none absolute! top-0 left-0 max-w-none!"
                  [page]="page"
                  [height]="beforeSize()?.height"
                  label="Before the change"
                  [style.width.%]="share(beforeSize()?.width, canvas.width)"
                />
              } @else {
                <img
                  class="pointer-events-none absolute top-0 left-0 block h-auto max-w-none"
                  [src]="beforeUrl()"
                  alt="Before the change"
                  draggable="false"
                  [style.width.%]="share(beforeSize()?.width, canvas.width)"
                />
              }
              <div
                class="pointer-events-none absolute inset-0 bg-surface-muted"
                data-overlay-after
                [style.clip-path]="'inset(0 0 0 ' + divider() + '%)'"
              >
                @if (afterPage(); as page) {
                  <ui-page-frame
                    class="absolute! top-0 left-0 max-w-none!"
                    [page]="page"
                    [height]="afterSize()?.height"
                    label="After the change"
                    [style.width.%]="share(afterSize()?.width, canvas.width)"
                  />
                } @else {
                  <img
                    class="absolute top-0 left-0 block h-auto max-w-none"
                    [src]="afterUrl()"
                    alt="After the change"
                    draggable="false"
                    [style.width.%]="share(afterSize()?.width, canvas.width)"
                  />
                }
              </div>
              <span
                class="pointer-events-none absolute top-1 left-1 rounded bg-surface px-1 text-xs font-semibold text-fg-soft"
                >Before</span
              >
              <span
                class="pointer-events-none absolute top-1 right-1 rounded bg-surface px-1 text-xs font-semibold text-fg-soft"
                >After</span
              >
              <div
                role="slider"
                tabindex="0"
                aria-label="Divider, Before to its left and After to its right"
                aria-orientation="horizontal"
                aria-valuemin="0"
                aria-valuemax="100"
                class="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 cursor-ew-resize bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                [attr.aria-valuenow]="dividerNow()"
                [attr.aria-valuetext]="dividerNow() + ' %'"
                [style.left.%]="divider()"
                (keydown)="nudge($event)"
              >
                <span
                  class="absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface"
                ></span>
              </div>
            </div>
          }
        </div>
      }
      @case ('metadata') {
        <div role="tabpanel" aria-label="Metadata" data-panel="metadata">
          <table class="w-full border-collapse text-left text-sm">
            <thead>
              <tr class="border-b border-line text-xs text-fg-soft">
                <th scope="col" class="py-1 pr-3 font-semibold">
                  <span class="sr-only">Fact</span>
                </th>
                <th scope="col" class="py-1 pr-3 font-semibold">Before</th>
                <th scope="col" class="py-1 font-semibold">After</th>
              </tr>
            </thead>
            <tbody>
              @for (row of metadataRows(); track row.label) {
                <tr
                  class="border-b border-line-subtle align-top"
                  [class.bg-warning-soft]="row.differs"
                  [attr.data-differs]="row.differs || null"
                >
                  <th scope="row" class="py-1 pr-3 font-normal whitespace-nowrap text-fg-soft">
                    {{ row.label }}
                    @if (row.differs) {
                      <span class="ml-1 text-xs font-semibold text-warning-strong">changed</span>
                    }
                  </th>
                  <td class="py-1 pr-3" [class.font-mono]="row.mono" [class.break-all]="row.mono">
                    {{ row.before ?? '—' }}
                  </td>
                  <td class="py-1" [class.font-mono]="row.mono" [class.break-all]="row.mono">
                    {{ row.after ?? '—' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @case ('html') {
        <div role="tabpanel" aria-label="HTML" data-panel="html">
          @if (htmlPatch(); as patch) {
            <p class="m-0 mb-2 text-xs text-fg-muted">
              One line per tag, so the line numbers are not the stored file’s.
            </p>
            <ui-diff-viewer path="HTML" [patch]="patch" />
          } @else {
            <p class="m-0 text-sm text-fg-muted" role="status">The HTML does not differ.</p>
          }
        </div>
      }
      @default {
        <div
          [class]="panes().length > 1 ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3'"
          [attr.role]="tabsShown() ? 'tabpanel' : null"
          [attr.aria-label]="tabsShown() ? 'Side by side' : null"
          data-panel="side"
        >
          @for (pane of panes(); track pane.label) {
            <figure class="m-0 min-w-0 rounded border border-line p-2">
              <figcaption class="mb-2 text-xs font-semibold text-fg-soft">
                {{ pane.label }}
              </figcaption>
              @if (pane.side.status === 'error') {
                <p class="m-0 text-sm text-fg-muted" role="status">
                  {{ pane.side.message }}
                </p>
              } @else if (pane.url && broken()[pane.url]) {
                <p class="m-0 text-sm text-fg-muted" role="status">The image could not be shown.</p>
              } @else {
                <ui-spinner [state]="pane.url ? 'loaded' : 'loading'" class="min-h-24">
                  @if (pane.url && pane.page) {
                    <ui-page-frame
                      [page]="pane.page"
                      [height]="sizes()[pane.url]?.height"
                      [label]="pane.label + ' the change'"
                      (sized)="sizedAs(pane.url, $event)"
                    />
                  } @else if (pane.url) {
                    <img
                      class="block h-auto max-w-full"
                      [src]="pane.url"
                      [alt]="pane.label + ' the change'"
                      (load)="measured($event, pane.url)"
                      (error)="failed(pane.url)"
                    />
                  }
                </ui-spinner>
              }
            </figure>
          }
        </div>
      }
    }
  `,
})
export class ImageDiff {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly rasters = inject(ImageRasters);

  /** The change, as qits-projects names it: `ADDED`, `DELETED`, `MODIFIED`, `RENAMED`, … */
  readonly changeType = input<string | undefined>(undefined);
  /** The image before the change; unused for an added one. */
  readonly before = input<ImageDiffSide>(LOADING);
  /** The image after the change; unused for a deleted one. */
  readonly after = input<ImageDiffSide>(LOADING);
  /** The sides' blob ids for the Metadata tab, where the caller has them; left out otherwise. */
  readonly ids = input<ImageDiffIds | undefined>(undefined);

  /** The sides' documents where they are frozen pages, the same object while it is the same page. */
  protected readonly beforePage = computed(() => pageOf(this.before()), { equal: samePage });
  protected readonly afterPage = computed(() => pageOf(this.after()), { equal: samePage });
  private readonly isPage = computed(() => !!(this.beforePage() ?? this.afterPage()));
  protected readonly noun = computed(() => (this.isPage() ? 'page' : 'image'));

  protected readonly tabs = computed(() => (this.isPage() ? PAGE_TABS : TABS));

  /** The change of the markup, worked out only while the HTML tab is open. */
  protected readonly htmlPatch = computed(() =>
    linePatch(
      htmlLines(this.beforePage()?.source ?? ''),
      htmlLines(this.afterPage()?.source ?? ''),
    ),
  );

  /** Each loaded image's pixel size, by object URL, read from its load. */
  protected readonly sizes = signal<Readonly<Record<string, Dimensions>>>({});
  /** The object URLs whose bytes the browser could not draw. */
  protected readonly broken = signal<Readonly<Record<string, true>>>({});

  // The blob first, so a side handed again with the same bytes keeps its URL.
  private readonly beforeBlob = computed(() => blobOf(this.before()));
  private readonly afterBlob = computed(() => blobOf(this.after()));
  protected readonly beforeUrl = computed(() => this.urlOf(this.beforeBlob()));
  protected readonly afterUrl = computed(() => this.urlOf(this.afterBlob()));
  /** The pair of bytes shown: what is worked out of them starts again when it changes. */
  private readonly shown = computed(() => [this.beforeBlob(), this.afterBlob()] as const);

  /** The tab last chosen, for every pair of bytes. */
  protected readonly chosen = signal<ImageDiffTab>('side');
  /** The open tab: the chosen one where this pair of bytes can be drawn so. */
  protected readonly tab = computed(() => (this.drawable(this.chosen()) ? this.chosen() : 'side'));
  /** The overlay divider, in percent of the width from the left. */
  readonly divider = linkedSignal<readonly unknown[], number>({
    source: this.shown,
    computation: () => 50,
  });
  protected readonly delta = linkedSignal<readonly unknown[], DeltaState>({
    source: this.shown,
    computation: () => IDLE,
  });
  private readonly headers = linkedSignal<
    readonly unknown[],
    { readonly before: SideHeader | null; readonly after: SideHeader | null } | null
  >({ source: this.shown, computation: () => null });

  private readonly overlay = viewChild<ElementRef<HTMLElement>>('overlay');
  /** The pointer dragging the divider, while one is. */
  private dragging: number | null = null;

  protected readonly panes = computed<readonly Pane[]>(() => {
    const before: Pane = {
      label: 'Before',
      side: this.before(),
      url: this.beforeUrl(),
      page: this.beforePage(),
    };
    const after: Pane = {
      label: 'After',
      side: this.after(),
      url: this.afterUrl(),
      page: this.afterPage(),
    };
    switch (this.changeType()) {
      case 'ADDED':
        return [after];
      case 'DELETED':
        return [before];
      default:
        return [before, after];
    }
  });

  private readonly twoSided = computed(() => this.panes().length > 1);

  protected readonly beforeSize = computed(() => this.sizeOf(this.beforeUrl()));
  protected readonly afterSize = computed(() => this.sizeOf(this.afterUrl()));

  /** Tabs for a two-sided change whose sides neither failed nor could not be drawn. */
  protected readonly tabsShown = computed(
    () =>
      this.twoSided() &&
      this.panes().every(
        (pane) => pane.side.status !== 'error' && !(pane.url && this.broken()[pane.url]),
      ),
  );

  /** Both sides loaded and measured: every tab can draw. */
  protected readonly ready = computed(
    () => this.tabsShown() && !!this.beforeSize() && !!this.afterSize(),
  );

  /** The canvas both sides lie on, top left: the larger width and the larger height. */
  protected readonly canvasSize = computed<Dimensions | null>(() => {
    const before = this.beforeSize();
    const after = this.afterSize();
    if (!before || !after) return null;
    return {
      width: Math.max(before.width, after.width),
      height: Math.max(before.height, after.height),
    };
  });

  protected readonly tooLarge = computed(() =>
    [this.beforeSize(), this.afterSize(), this.canvasSize()].some(
      (size) => !!size && size.width * size.height > DELTA_MAX_PIXELS,
    ),
  );

  /** `The ${this.noun()}s differ in size: 390 × 844 → 390 × 868 px`; null when they do not. */
  protected readonly sizeNote = computed(() => {
    const before = this.beforeSize();
    const after = this.afterSize();
    if (!before || !after) return null;
    if (before.width === after.width && before.height === after.height) return null;
    return (
      `The images differ in size: ${before.width} × ${before.height} → ` +
      `${after.width} × ${after.height} px`
    );
  });

  /** The row above the images: pixel size and byte size, as a diff for a two-sided change. */
  protected readonly metadata = computed(() => {
    const side = (blob: Blob | null, size: Dimensions | null) =>
      blob
        ? { pixels: size ? pixelSize(size.width, size.height) : null, bytes: byteSize(blob.size) }
        : null;
    const before = side(this.beforeBlob(), this.beforeSize());
    const after = side(this.afterBlob(), this.afterSize());
    switch (this.changeType()) {
      case 'ADDED':
        return metadataRow(null, after);
      case 'DELETED':
        return metadataRow(before, null);
      default:
        return metadataRow(before, after);
    }
  });

  protected readonly metadataRows = computed<readonly MetadataRow[]>(() => {
    const beforeSize = this.beforeSize();
    const afterSize = this.afterSize();
    const headers = this.headers();
    const ids = this.ids();
    const row = (label: string, before: string | null, after: string | null, mono = false) => ({
      label,
      before,
      after,
      differs: before !== after,
      mono,
    });
    const rows: MetadataRow[] = [
      row(
        'Pixel size',
        beforeSize && pixelSize(beforeSize.width, beforeSize.height),
        afterSize && pixelSize(afterSize.width, afterSize.height),
      ),
      row(
        'Byte size',
        sizeText(this.beforeBlob()?.size ?? null),
        sizeText(this.afterBlob()?.size ?? null),
      ),
      row('Format', headers?.before?.format ?? null, headers?.after?.format ?? null),
      row(
        'Bit depth',
        bits(headers?.before?.png?.bitDepth ?? null),
        bits(headers?.after?.png?.bitDepth ?? null),
      ),
      row(
        'Colour type',
        colourOf(headers?.before?.png ?? null),
        colourOf(headers?.after?.png ?? null),
      ),
      row('Blob id', ids?.before ?? null, ids?.after ?? null, true),
    ];
    return rows.filter((each) => each.before !== null || each.after !== null);
  });

  /** The divider's position for assistive technology, in whole percent. */
  protected readonly dividerNow = computed(() => Math.round(this.divider()));

  constructor() {
    // Each URL lives until its side changes or the view goes.
    for (const url of [this.beforeUrl, this.afterUrl]) {
      effect((onCleanup) => {
        const made = url();
        if (made) onCleanup(() => URL.revokeObjectURL(made));
      });
    }
    // So does the delta's mask.
    effect((onCleanup) => {
      const state = this.delta();
      if (state.status === 'done' && state.maskUrl) {
        const made = state.maskUrl;
        onCleanup(() => URL.revokeObjectURL(made));
      }
    });
    // The comparison runs once, when Delta is first opened for this pair of bytes.
    effect(() => {
      if (this.tab() !== 'delta' || !this.ready() || this.tooLarge()) return;
      untracked(() => {
        if (this.delta().status !== 'idle') return;
        this.delta.set({ status: 'computing' });
        void this.compare(this.shown());
      });
    });
    // A side's first bytes are read when Metadata is first opened for this pair of bytes.
    effect(() => {
      if (this.tab() !== 'metadata' || !this.ready()) return;
      untracked(() => {
        if (this.headers() !== null) return;
        this.headers.set({ before: null, after: null });
        void this.readHeaders(this.shown());
      });
    });
  }

  /** Whether this pair of bytes can be drawn as `tab` now. */
  private drawable(tab: ImageDiffTab): boolean {
    return (
      tab === 'side' ||
      (this.ready() && !(tab === 'delta' && this.tooLarge()) && !(tab === 'html' && !this.isPage()))
    );
  }

  /** The chosen tab stays enabled while its images load, so that it keeps the focus. */
  protected offered(tab: ImageDiffTab): boolean {
    return this.drawable(tab) || (tab === this.chosen() && !this.ready());
  }

  protected summary(delta: ImageDelta): string {
    return deltaSummary(delta);
  }

  /** `part` as a percentage of `whole`, for placing a layer on the canvas. */
  protected share(part: number | undefined, whole: number): number {
    return part === undefined || !whole ? 100 : (part / whole) * 100;
  }

  protected maskStyle(url: string): Record<string, string> {
    const image = `url("${url}")`;
    return {
      'mask-image': image,
      '-webkit-mask-image': image,
      'mask-size': '100% 100%',
      '-webkit-mask-size': '100% 100%',
      'mask-repeat': 'no-repeat',
      '-webkit-mask-repeat': 'no-repeat',
    };
  }

  protected measured(event: Event, url: string): void {
    const image = event.target as HTMLImageElement;
    this.sizes.update((sizes) => ({
      ...sizes,
      [url]: { width: image.naturalWidth, height: image.naturalHeight },
    }));
  }

  protected sizedAs(url: string, size: Dimensions): void {
    this.sizes.update((sizes) => ({ ...sizes, [url]: size }));
  }

  protected failed(url: string): void {
    this.broken.update((broken) => ({ ...broken, [url]: true }));
  }

  /** A press on the overlay puts the divider there and drags it until released. */
  protected grab(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.dragging = event.pointerId;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // A pointer the browser no longer counts as active: the press still moves the divider.
    }
    this.moveTo(event.clientX);
    event.preventDefault();
  }

  protected drag(event: PointerEvent): void {
    if (this.dragging === event.pointerId) this.moveTo(event.clientX);
  }

  protected release(event: PointerEvent): void {
    if (this.dragging !== event.pointerId) return;
    this.dragging = null;
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    } catch {
      // Already released.
    }
  }

  /** Arrows move the divider 1 %, with Shift or PageUp/PageDown 10 %; Home and End to the edges. */
  protected nudge(event: KeyboardEvent): void {
    const step = event.shiftKey ? 10 : 1;
    const moves: Readonly<Record<string, (at: number) => number>> = {
      ArrowLeft: (at) => at - step,
      ArrowDown: (at) => at - step,
      ArrowRight: (at) => at + step,
      ArrowUp: (at) => at + step,
      PageDown: (at) => at - 10,
      PageUp: (at) => at + 10,
      Home: () => 0,
      End: () => 100,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    this.divider.update((at) => clamp(move(Math.round(at))));
  }

  private moveTo(clientX: number): void {
    const box = this.overlay()?.nativeElement.getBoundingClientRect();
    if (!box?.width) return;
    this.divider.set(clamp(((clientX - box.left) / box.width) * 100));
  }

  private async compare(pair: readonly unknown[]): Promise<void> {
    const before = this.beforeBlob();
    const after = this.afterBlob();
    const current = () => untracked(this.shown) === pair;
    try {
      if (!before || !after) throw new Error('A side is missing.');
      const [old, now] = await Promise.all([
        this.pixelsOf(before, this.beforePage(), this.beforeSize()),
        this.pixelsOf(after, this.afterPage(), this.afterSize()),
      ]);
      const delta = imageDelta(old, now);
      const maskUrl = delta.count ? await this.rasters.maskUrl(delta) : null;
      if (!current()) {
        if (maskUrl) URL.revokeObjectURL(maskUrl);
        return;
      }
      this.delta.set({ status: 'done', delta, maskUrl });
    } catch {
      if (current()) this.delta.set({ status: 'failed' });
    }
  }

  private pixelsOf(blob: Blob, page: FrozenPage | null, size: Dimensions | null): Promise<Raster> {
    return page && size
      ? this.rasters.draw(page.html, size.width, size.height)
      : this.rasters.decode(blob);
  }

  private async readHeaders(pair: readonly unknown[]): Promise<void> {
    const [before, after] = await Promise.all([
      headerOf(this.beforeBlob()),
      headerOf(this.afterBlob()),
    ]);
    if (untracked(this.shown) !== pair) return;
    const html = { format: 'HTML', png: null };
    this.headers.set(untracked(this.isPage) ? { before: html, after: html } : { before, after });
  }

  private sizeOf(url: string | null): Dimensions | null {
    return url ? (this.sizes()[url] ?? null) : null;
  }

  private urlOf(blob: Blob | null): string | null {
    return this.browser && blob ? URL.createObjectURL(blob) : null;
  }
}

const blobOf = (side: ImageDiffSide) => (side.status === 'loaded' ? side.blob : null);

const pageOf = (side: ImageDiffSide) => (side.status === 'loaded' ? (side.page ?? null) : null);

const samePage = (a: FrozenPage | null, b: FrozenPage | null) =>
  a === b || (!!a && !!b && a.html === b.html && a.width === b.width && a.height === b.height);

const clamp = (percent: number) => Math.min(100, Math.max(0, percent));

const sizeText = (bytes: number | null) =>
  bytes === null ? null : `${byteSize(bytes)} (${bytes} bytes)`;

const bits = (depth: number | null) => (depth === null ? null : `${depth} bit`);

const colourOf = (png: PngHeader | null) => (png ? colourTypeName(png.colourType) : null);

/** A side's format and PNG header, from its first bytes; null when they cannot be read. */
async function headerOf(blob: Blob | null): Promise<SideHeader | null> {
  if (!blob) return null;
  try {
    const bytes = new Uint8Array(await blob.slice(0, PNG_HEADER_BYTES).arrayBuffer());
    return { format: imageFormat(blob.type, bytes), png: pngHeader(bytes) };
  } catch {
    return { format: imageFormat(blob.type, new Uint8Array()), png: null };
  }
}
