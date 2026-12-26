import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  type TemplateRef,
} from '@angular/core';

/** What a line of a unified diff is. */
export type DiffLineKind = 'add' | 'del' | 'hunk' | 'meta' | 'context';

/** One line of a unified diff. */
export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
  /** Its number in the old file; none on added, hunk and meta lines. */
  readonly oldLine?: number;
  /** Its number in the new file; none on removed, hunk and meta lines. */
  readonly newLine?: number;
  /** The index of its hunk, from 0; none on lines outside every hunk. */
  readonly hunk?: number;
}

/** A range of new-side lines, both ends included. */
export interface DiffRange {
  readonly start: number;
  readonly end: number;
}

const META_PREFIXES = [
  'diff ',
  'index ',
  'new ',
  'old ',
  'rename ',
  'copy ',
  'similarity ',
  'deleted ',
  'Binary ',
  '\\ ',
];

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** What a line outside every hunk is, by its first characters. */
function kindOutsideHunk(text: string): DiffLineKind {
  if (text.startsWith('@@')) return 'hunk';
  if (text.startsWith('+++') || text.startsWith('---')) return 'meta';
  if (text.startsWith('+')) return 'add';
  if (text.startsWith('-')) return 'del';
  if (META_PREFIXES.some((prefix) => text.startsWith(prefix))) return 'meta';
  return 'context';
}

/** What a line inside a hunk is, by its first character; undefined when no hunk holds such a line. */
function kindInHunk(text: string): DiffLineKind | undefined {
  switch (text.charAt(0)) {
    case '+':
      return 'add';
    case '-':
      return 'del';
    case '\\':
      return 'meta';
    // A tool that strips trailing spaces leaves an empty context line entirely empty.
    case ' ':
    case '':
      return 'context';
    default:
      return undefined;
  }
}

/**
 * A unified diff as numbered lines; a trailing newline adds no empty line. Each hunk header says
 * how many lines its hunk has, and only inside those does the first character alone decide: there
 * `--- drop the index` is a removed SQL comment, outside it is a file header. A line no hunk can
 * hold ends the hunk early. Without a hunk header no line has a number.
 */
export function diffLines(patch: string): readonly DiffLine[] {
  if (!patch) return [];
  const pieces = patch.split('\n');
  if (pieces.length > 1 && pieces[pieces.length - 1] === '') pieces.pop();

  let hunk = -1;
  let oldLine = 0;
  let newLine = 0;
  let oldLeft = 0;
  let newLeft = 0;
  return pieces.map((text): DiffLine => {
    const kind = oldLeft > 0 || newLeft > 0 ? kindInHunk(text) : undefined;
    switch (kind) {
      case 'add':
        newLeft--;
        return { kind, text, newLine: newLine++, hunk };
      case 'del':
        oldLeft--;
        return { kind, text, oldLine: oldLine++, hunk };
      case 'context':
        oldLeft--;
        newLeft--;
        return { kind, text, oldLine: oldLine++, newLine: newLine++, hunk };
      case 'meta':
        return { kind, text, hunk };
    }
    oldLeft = newLeft = 0;
    const header = HUNK_HEADER.exec(text);
    if (!header) return { kind: kindOutsideHunk(text), text };
    oldLine = Number(header[1]);
    oldLeft = Number(header[2] ?? 1);
    newLine = Number(header[3]);
    newLeft = Number(header[4] ?? 1);
    hunk++;
    return { kind: 'hunk', text, hunk };
  });
}

/** The new-side line numbers a unified diff contains: those of its added and context lines. */
export function shownNewLines(patch: string): ReadonlySet<number> {
  return new Set(
    diffLines(patch).flatMap(({ newLine }) => (newLine === undefined ? [] : [newLine])),
  );
}

const LINE_CLASSES: Readonly<Record<DiffLineKind, string>> = {
  add: 'bg-success-soft text-success-strong',
  del: 'bg-danger-soft text-danger-strong',
  hunk: 'bg-accent-soft text-accent',
  meta: 'text-fg-muted',
  context: 'text-fg',
};

/** A chosen line keeps its text colour, on the background `ui-file-view` marks lines with. */
const CHOSEN_CLASSES: Readonly<Record<DiffLineKind, string>> = {
  ...LINE_CLASSES,
  add: 'bg-warning-soft text-success-strong',
  context: 'bg-warning-soft text-fg',
};

const within = ({ newLine }: DiffLine, range: DiffRange | null): boolean =>
  !!range && newLine !== undefined && newLine >= range.start && newLine <= range.end;

/**
 * One file's unified diff, line by line, added lines green, removed red, hunk headers blue (ported
 * from `@qits/ui-components`' `qits-diff-viewer`). Without a `path` it asks for a file to be
 * chosen; an empty patch is an answer (a binary file, a pure rename, or a patch too large to send)
 * and says so.
 *
 * Each line has its old and new number in a gutter that stays put while the code scrolls sideways
 * and is not part of copied text. A patch without hunk headers has no numbers, so no gutter.
 *
 * With `selectable`, the new number of each added and context line is a button that chooses a range
 * of new-side lines. The caller owns the range (`selection`); a press only emits the next one
 * (`selectionChange`):
 * - with none chosen, or one that starts in another hunk (or outside this diff): the pressed line
 *   alone;
 * - a line of the same hunk before the range: the range starts there instead;
 * - a line after the range, or inside it: the range ends there instead (it grows or shrinks).
 *
 * `marked` is a range the caller points at, such as the one a link names: drawn like the chosen one,
 * but it is no selection. Its first line can take the focus (`data-marked`), so the caller can bring
 * the reader there.
 *
 * Under each line whose new number is in `belowLines`, the `below` template is drawn with that
 * number, as wide as the visible part of the diff; it does not scroll sideways with the code.
 */
@Component({
  selector: 'ui-diff-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  host: { class: 'block min-w-0' },
  template: `
    @if (!path()) {
      <p class="m-0 p-3 text-sm text-fg-muted" role="status">
        Select a changed file to view its diff.
      </p>
    } @else if (lines().length === 0) {
      <p class="m-0 p-3 text-sm text-fg-muted" role="status">
        No textual change to show — a binary file, a pure rename, or a patch too large to send.
      </p>
    } @else {
      <!-- The size container: 100cqw below is its visible width, however far the code scrolls. -->
      <div class="@container overflow-x-auto rounded border border-line">
        <ol class="m-0 w-max min-w-full list-none p-0">
          @for (line of lines(); track $index) {
            @let chosen = isChosen(line);
            <li
              [attr.data-marked]="startsMarked(line) || null"
              [attr.tabindex]="startsMarked(line) ? -1 : null"
            >
              <div
                class="flex font-mono text-xs"
                [class]="lineClass(line.kind, chosen || isMarked(line))"
              >
                @if (digits(); as digits) {
                  <span
                    class="sticky left-0 z-1 flex shrink-0 border-r border-line bg-surface text-right text-fg-muted select-none"
                  >
                    <span
                      class="box-content px-1"
                      [style.width.ch]="digits"
                      aria-hidden="true"
                      data-old-line
                      >{{ line.oldLine }}</span
                    >
                    @if (selectable() && line.newLine !== undefined) {
                      <button
                        type="button"
                        class="m-0 box-content cursor-pointer border-0 px-1 py-0 text-right font-[inherit] leading-[inherit] select-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:px-2"
                        [class]="
                          chosen
                            ? 'bg-accent text-fg-on-accent focus-visible:outline-fg-on-accent'
                            : 'bg-transparent text-accent hover:bg-accent-soft focus-visible:outline-focus-ring'
                        "
                        [style.width.ch]="digits"
                        [attr.aria-label]="'Comment on line ' + line.newLine"
                        [attr.aria-pressed]="chosen"
                        data-new-line
                        (click)="choose(line.newLine, line.hunk)"
                      >
                        {{ line.newLine }}
                      </button>
                    } @else {
                      <span
                        class="box-content"
                        [class]="selectable() ? 'px-1 pointer-coarse:px-2' : 'px-1'"
                        [style.width.ch]="digits"
                        aria-hidden="true"
                        data-new-line
                        >{{ line.newLine }}</span
                      >
                    }
                  </span>
                }
                <span class="px-2 whitespace-pre" data-code>{{ line.text }}</span>
              </div>
              @if (below(); as template) {
                @if (line.newLine !== undefined && belowLines().has(line.newLine)) {
                  <div class="sticky left-0 w-[100cqw]" data-below>
                    <ng-container
                      [ngTemplateOutlet]="template"
                      [ngTemplateOutletContext]="{ $implicit: line.newLine }"
                    />
                  </div>
                }
              }
            </li>
          }
        </ol>
      </div>
    }
  `,
})
export class DiffViewer {
  /** The unified diff. */
  readonly patch = input('');
  /** The file it is of; empty while none is chosen. */
  readonly path = input('');
  /** Whether the reader can choose a range of new-side lines. */
  readonly selectable = input(false);
  /** The chosen range, marked in the diff; the caller sets it from `selectionChange`. */
  readonly selection = input<DiffRange | null>(null);
  /** The range the caller points at; null for none. */
  readonly marked = input<DiffRange | null>(null);
  /** Drawn under each line of `belowLines`, with its new line number. */
  readonly below = input<TemplateRef<unknown>>();
  /** The new line numbers `below` is drawn under. */
  readonly belowLines = input<ReadonlySet<number>>(new Set());
  /** The range a press on a line's number asks for. */
  readonly selectionChange = output<DiffRange>();

  protected readonly lines = computed(() => diffLines(this.patch()));

  /** How many digits the largest line number has; 0 when no line has one. */
  protected readonly digits = computed(() => {
    const largest = this.lines().reduce(
      (most, line) => Math.max(most, line.oldLine ?? 0, line.newLine ?? 0),
      0,
    );
    return largest ? String(largest).length : 0;
  });

  protected isChosen(line: DiffLine): boolean {
    return within(line, this.selection());
  }

  protected isMarked(line: DiffLine): boolean {
    return within(line, this.marked());
  }

  protected startsMarked({ newLine }: DiffLine): boolean {
    return newLine !== undefined && newLine === this.marked()?.start;
  }

  protected lineClass(kind: DiffLineKind, chosen: boolean): string {
    // Taller rows make the number buttons easier to hit with a finger.
    const height = this.selectable() ? 'leading-5 pointer-coarse:leading-7' : 'leading-5';
    return `${height} ${(chosen ? CHOSEN_CLASSES : LINE_CLASSES)[kind]}`;
  }

  protected choose(line: number, hunk: number | undefined): void {
    const range = this.selection();
    const sameHunk =
      !!range && this.lines().some((l) => l.newLine === range.start && l.hunk === hunk);
    if (!sameHunk) this.selectionChange.emit({ start: line, end: line });
    else if (line < range.start) this.selectionChange.emit({ start: line, end: range.end });
    else this.selectionChange.emit({ start: range.start, end: line });
  }
}
