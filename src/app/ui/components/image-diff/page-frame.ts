import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  afterNextRender,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

/** A frozen page, to draw where an image would be (qits-5501). */
export interface FrozenPage {
  /** The whole document, everything it needs in it: the frame can fetch nothing with a bearer. */
  readonly html: string;
  /** The document as stored, for the HTML diff. */
  readonly source: string;
  /** The window it was shot in, in CSS px. */
  readonly width: number;
  readonly height: number;
}

/**
 * A frozen page drawn as a picture of itself: in a frame of the window it was shot in, grown to the
 * page's height as its screenshot is, and scaled down to the width it is given. `sized` says the
 * height once it is known; with `height` given it is not measured again.
 *
 * Only the sandbox makes the document safe to draw, as in the UI builder: `allow-same-origin` lets
 * this app measure it, and without `allow-scripts` nothing in it runs. `inert` keeps the pointer,
 * the focus and so every link of it out.
 */
@Component({
  selector: 'ui-page-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'relative block w-full overflow-hidden',
    role: 'img',
    '[attr.aria-label]': 'label()',
    '[style.max-width.px]': 'page().width',
    '[style.aspect-ratio]': 'page().width + " / " + drawn()',
  },
  template: `
    <iframe
      class="pointer-events-none absolute top-0 left-0 block origin-top-left border-0"
      sandbox="allow-same-origin"
      inert
      tabindex="-1"
      [title]="label()"
      [style.width.px]="page().width"
      [style.height.px]="drawn()"
      [style.transform]="'scale(' + scale() + ')'"
      [srcdoc]="trusted()"
      (load)="loaded($event)"
    ></iframe>
  `,
})
export class PageFrame {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly page = input.required<FrozenPage>();
  readonly label = input.required<string>();
  /** The page's whole height, where it was measured before. */
  readonly height = input<number>();
  readonly sized = output<{ readonly width: number; readonly height: number }>();

  private readonly measured = signal<{ html: string; height: number } | null>(null);
  protected readonly drawn = computed(() => {
    const own = this.measured();
    return (
      this.height() ??
      (own?.html === this.page().html ? own.height : undefined) ??
      this.page().height
    );
  });

  private readonly boxWidth = signal(0);
  protected readonly scale = computed(
    () => (this.boxWidth() || this.page().width) / this.page().width,
  );

  /** Trusted, or the sanitizer strips the document's styles; see the class for why it may be. */
  protected readonly trusted = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(this.page().html),
  );

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const box = this.host.nativeElement;
      const observer = new ResizeObserver(() => this.boxWidth.set(box.clientWidth));
      observer.observe(box);
      destroy.onDestroy(() => observer.disconnect());
    });
  }

  protected async loaded(event: Event): Promise<void> {
    const frame = event.target as HTMLIFrameElement;
    // A frame loads an empty document as it is put in, before it is given its own.
    if (!frame.srcdoc) return;
    const page = this.page();
    const document = frame.contentDocument;
    // The text wraps differently until the page's own fonts are in.
    await document?.fonts?.ready;
    if (this.page() !== page) return;
    const height =
      this.height() ?? Math.max(page.height, document?.documentElement?.scrollHeight ?? 0);
    this.measured.set({ html: page.html, height });
    this.sized.emit({ width: page.width, height });
  }
}
