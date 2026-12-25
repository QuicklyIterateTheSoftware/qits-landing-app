import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
} from '@angular/core';

/** One line of a file: its number and text. */
export interface FileViewLine {
  readonly number: number;
  readonly text: string;
}

/**
 * A file's text with line numbers (qits-3051, from qits-githost-frontend's file viewer): the lines
 * from `startLine` to `endLine` are marked, and the first of them is scrolled into view (`reveal`).
 */
@Component({
  selector: 'ui-file-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
  template: `
    <div class="max-h-[34rem] overflow-auto rounded-md border border-line bg-surface">
      <ol class="m-0 list-none py-1.5 font-mono text-xs leading-normal">
        @for (line of lines(); track line.number) {
          <li
            class="flex items-start gap-2.5 px-2"
            [class.bg-warning-soft]="marked(line.number)"
            [attr.data-line]="line.number"
          >
            <span class="w-12 shrink-0 text-right text-fg-muted select-none" aria-hidden="true">{{
              line.number
            }}</span>
            <code class="flex-1 whitespace-pre text-fg">{{ line.text }}</code>
          </li>
        }
      </ol>
    </div>
  `,
})
export class FileView {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly lines = input.required<readonly FileViewLine[]>();
  /** The first marked line; none marks nothing. */
  readonly startLine = input<number | null>(null);
  /** The last marked line; the first when not given. */
  readonly endLine = input<number | null>(null);
  /** Whether the first marked line is scrolled into view. */
  readonly reveal = input(true);

  constructor() {
    afterRenderEffect(() => {
      const start = this.startLine();
      if (!this.reveal() || start === null || this.lines().length < start) return;
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-line="${start}"]`)
        // jsdom has no layout, and no scrollIntoView.
        ?.scrollIntoView?.({ block: 'center' });
    });
  }

  protected marked(line: number): boolean {
    const start = this.startLine();
    if (start === null) return false;
    return line >= start && line <= (this.endLine() ?? start);
  }
}
