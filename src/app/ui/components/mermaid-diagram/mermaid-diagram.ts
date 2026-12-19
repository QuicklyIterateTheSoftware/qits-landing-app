import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

/** The mermaid theme a diagram is drawn in: `neutral` on a light page, `dark` on a dark one. */
export type QitsMermaidTheme = 'neutral' | 'dark';

/**
 * The two calls made on mermaid — its default export, structurally. Declared here rather than
 * imported so a spec or story can hand in a stub.
 */
export interface QitsMermaid {
  initialize(config: {
    startOnLoad: boolean;
    securityLevel: 'strict';
    theme: QitsMermaidTheme;
  }): void;
  render(id: string, definition: string): Promise<{ svg: string }>;
}

/**
 * How `QitsMermaidDiagram` gets mermaid. The real loader lives behind `provideQitsMermaid()` in
 * `./provide-mermaid`; without it this default factory's loader rejects, and a diagram falls back
 * to its definition as text, same as any other load failure. A spec replaces the token outright
 * with `{ provide: QITS_MERMAID_LOADER, useValue: () => stub }`.
 */
export const QITS_MERMAID_LOADER = new InjectionToken<() => Promise<QitsMermaid>>(
  'QITS_MERMAID_LOADER',
  {
    providedIn: 'root',
    factory: () => () =>
      Promise.reject(
        new Error(
          'QITS_MERMAID_LOADER has no mermaid loader: add provideQitsMermaid() to this app providers to draw diagrams',
        ),
      ),
  },
);

type DrawState = 'drawing' | 'drawn' | 'failed';

let sequence = 0;

const DARK = '(prefers-color-scheme: dark)';

/**
 * The scheme the page is in, as theme.css says it: `dark` exactly when the document's
 * `--qits-color-scheme` is `dark`.
 */
function pageTheme(document: Document): QitsMermaidTheme {
  const view = document.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') return 'neutral';
  const scheme = view
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--qits-color-scheme');
  return scheme.trim() === 'dark' ? 'dark' : 'neutral';
}

/**
 * One Mermaid diagram, drawn from its definition.
 *
 * - mermaid is loaded lazily through {@link QITS_MERMAID_LOADER}, only once this component
 *   renders, and initialised with `securityLevel: 'strict'`: labels are text, never markup, and
 *   the SVG it returns has been through mermaid's own DOMPurify pass — which is why it may be put
 *   in place as it is.
 * - A definition mermaid cannot draw, or mermaid failing to load, leaves the definition in a
 *   `<pre>`, legible as text. It never throws.
 * - It redraws when `definition` changes, and when the page's scheme does: `theme: 'dark'` exactly
 *   when theme.css's `--qits-color-scheme` on `<html>` is `dark`, `'neutral'` otherwise.
 */
@Component({
  selector: 'qits-mermaid-diagram',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #canvas
      class="diagram"
      role="img"
      [attr.aria-label]="label()"
      [hidden]="state() !== 'drawn'"
    ></div>
    @if (state() === 'failed') {
      <pre class="definition">{{ definition() }}</pre>
    } @else if (state() === 'drawing') {
      <p class="drawing">Drawing diagram…</p>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .diagram {
      overflow-x: auto;
    }
    .diagram ::ng-deep svg {
      max-width: 100%;
      height: auto;
    }
    .definition {
      margin: 0;
      padding: 0.5rem 0.75rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.75rem;
      line-height: 1.4;
      white-space: pre;
      overflow-x: auto;
      color: var(--color-fg);
      background: var(--color-surface-subtle);
      border: 1px solid var(--color-line);
      border-radius: 6px;
    }
    .drawing {
      margin: 0.25rem 0;
      color: var(--color-fg-muted);
      font-size: 0.8rem;
    }
  `,
})
export class QitsMermaidDiagram {
  /** The Mermaid definition — `erDiagram …`, `flowchart …` — without the Markdown fence. */
  readonly definition = input.required<string>();
  /** What the drawn diagram is, for assistive technology. */
  readonly label = input<string>('Diagram');

  private readonly load = inject(QITS_MERMAID_LOADER);
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');

  protected readonly state = signal<DrawState>('drawing');
  private readonly theme = signal<QitsMermaidTheme>('neutral');
  private drawn = 0;

  constructor() {
    const document = inject(DOCUMENT);
    const follow = () => this.theme.set(pageTheme(document));
    follow();
    const view = document.defaultView;
    const media = typeof view?.matchMedia === 'function' ? view.matchMedia(DARK) : null;
    media?.addEventListener?.('change', follow);
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(follow) : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    inject(DestroyRef).onDestroy(() => {
      media?.removeEventListener?.('change', follow);
      observer?.disconnect();
    });

    effect(() => {
      const definition = this.definition();
      const theme = this.theme();
      untracked(() => void this.draw(definition, theme));
    });
  }

  /** Draws one definition; a draw overtaken by a newer one is dropped when it lands. */
  private async draw(definition: string, theme: QitsMermaidTheme): Promise<void> {
    const draw = ++this.drawn;
    const id = `qits-mermaid-${++sequence}`;
    this.state.set('drawing');
    try {
      if (!definition.trim()) throw new Error('empty definition');
      const mermaid = await this.load();
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme });
      const { svg } = await mermaid.render(id, definition);
      if (draw !== this.drawn) return;
      this.canvas().nativeElement.innerHTML = svg;
      this.state.set('drawn');
    } catch {
      if (typeof document !== 'undefined') document.getElementById(`d${id}`)?.remove();
      if (draw === this.drawn) this.state.set('failed');
    }
  }
}
