import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { NearViewport } from '$ui/components/test-results/near-viewport';

/**
 * One changed file. `path` is what is selected, emitted on click and shown in a deep link; `label`
 * is what is shown instead, defaulting to `path` (a file nested under a submodule pin shows a path
 * relative to that submodule while `path` stays the full `<gitlink>/<file>`, so selecting it still
 * reads and links the same way). `oldLabel` is the shown rename source, defaulting to `oldPath`.
 * `depth` indents the row one level per unit, default 0 (a pin's own row stays at 0; a file nested
 * under it is 1). Rows in a row with the same `group` stand under it as one heading.
 */
export interface ChangeEntry {
  readonly path?: string;
  /** Null when the change has no old path. */
  readonly oldPath?: string | null;
  readonly changeType?: string;
  readonly label?: string;
  readonly oldLabel?: string;
  readonly depth?: number;
  readonly group?: string;
}

/** How many rows are drawn, or left out, together. */
const PART = 50;

/** A row's height (px) for each line, and how many characters a line of the usual column holds. */
const LINE = 20;
const CHARACTERS = 40;

interface Part {
  readonly from: number;
  readonly entries: readonly ChangeEntry[];
  /** About as high as its rows will be. */
  readonly height: number;
}

const LETTERS: Readonly<Record<string, string>> = {
  ADD: 'A',
  ADDED: 'A',
  MODIFY: 'M',
  MODIFIED: 'M',
  DELETE: 'D',
  DELETED: 'D',
  RENAME: 'R',
  RENAMED: 'R',
  COPY: 'C',
  COPIED: 'C',
};

const LETTER_CLASSES: Readonly<Record<string, string>> = {
  A: 'text-success',
  D: 'text-danger',
  R: 'text-accent',
  C: 'text-accent',
};

const height = ({ label, path }: ChangeEntry) =>
  LINE * Math.max(1, Math.ceil((label ?? path ?? '').length / CHARACTERS));

/** A change type as one letter: A, M, D, R, C, or `?`. */
export function changeLetter(changeType: string | undefined): string {
  return LETTERS[changeType ?? ''] ?? (changeType ? changeType.charAt(0) : '?');
}

/**
 * A list of changed files, each with its change as a letter (A added, M modified, D deleted,
 * R renamed, C copied) and, for a rename, where it came from. A file is a button; the chosen one
 * (`selected`) is marked, and pressing one emits its path (`select`). An entry shows its `label`
 * (and `oldLabel` for a rename) instead of `path`/`oldPath` when given, and is indented one level
 * per `depth` — a file nested under a submodule pin's row, for instance — while selection and the
 * emitted value always ride `path`.
 *
 * Thousands of files stay quick: fifty rows are drawn at a time, the first ones, those with the
 * chosen file and those the reader comes near to (`uiNearViewport`). A line about as high stands for
 * the others, and a row once drawn stays.
 */
@Component({
  selector: 'ui-change-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NearViewport],
  host: { class: 'block min-w-0' },
  template: `
    <ul class="m-0 flex list-none flex-col p-0" [attr.aria-label]="label()">
      @for (part of parts(); track part.from) {
        @if (drawn().has(part.from)) {
          @for (entry of part.entries; track entry.path) {
            @let letter = letterOf(entry.changeType);
            @let shownOldLabel = entry.oldLabel ?? entry.oldPath;
            @let shownLabel = entry.label ?? entry.path;
            <li [attr.data-depth]="entry.depth ? entry.depth : null">
              @if (entry.group && entry.group !== groupBefore(part.from + $index)) {
                <p class="m-0 pt-2 pl-2 text-xs font-semibold break-all text-fg-soft">
                  {{ entry.group }}
                </p>
              }
              <button
                type="button"
                class="flex w-full cursor-pointer items-baseline gap-2 rounded py-0.5 pr-2 text-left font-mono text-xs hover:bg-surface-muted"
                [class.pl-2]="!entry.depth"
                [class.pl-6]="entry.depth"
                [class.bg-accent-soft]="entry.path === selected()"
                [attr.aria-current]="entry.path === selected() ? 'true' : null"
                [title]="entry.changeType ?? ''"
                (click)="select.emit(entry.path ?? '')"
              >
                <span class="w-3 shrink-0 font-semibold" [class]="letterClass(letter)">{{
                  letter
                }}</span>
                <span class="min-w-0 break-all">
                  @if (shownOldLabel && shownOldLabel !== shownLabel) {
                    <span class="text-fg-muted">{{ shownOldLabel }} → </span>
                  }
                  {{ shownLabel }}
                </span>
              </button>
            </li>
          }
        } @else {
          <li
            [uiNearViewport]="false"
            [style.height.px]="part.height"
            (comesNear)="draw(part.from)"
          >
            <span class="sr-only">{{ part.entries.length }} more files</span>
          </li>
        }
      }
    </ul>
  `,
})
export class ChangeList {
  readonly entries = input.required<readonly ChangeEntry[]>();
  /** The chosen file's path. */
  readonly selected = input<string | null>(null);
  /** The list's accessible name. */
  readonly label = input('Changed files');
  readonly select = output<string>();

  protected readonly letterOf = changeLetter;

  protected readonly parts = computed((): readonly Part[] => {
    const entries = this.entries();
    return Array.from({ length: Math.ceil(entries.length / PART) }, (_, at) => {
      const part = entries.slice(at * PART, (at + 1) * PART);
      return {
        from: at * PART,
        entries: part,
        height: part.reduce((sum, e) => sum + height(e), 0),
      };
    });
  });

  /** Where the parts drawn so far start. */
  protected readonly drawn = linkedSignal<number, ReadonlySet<number>>({
    source: () => {
      const at = this.entries().findIndex(({ path }) => path === this.selected());
      return at < 0 ? 0 : at - (at % PART);
    },
    computation: (chosen, before) => new Set([...(before?.value ?? [0]), chosen]),
  });

  protected draw(from: number): void {
    this.drawn.update((drawn) => new Set([...drawn, from]));
  }

  protected groupBefore(at: number): string | undefined {
    return this.entries()[at - 1]?.group;
  }

  protected letterClass(letter: string): string {
    return LETTER_CLASSES[letter] ?? 'text-fg-soft';
  }
}
