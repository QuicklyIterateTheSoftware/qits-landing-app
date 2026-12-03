import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * One row of a file tree. `path` is what a press emits; `name` is shown, after the folded
 * directories' names (`prefix`, dimmed: `src / main / java`); `depth` indents it; a directory
 * (`dir`) shows a chevron, turned while `open`.
 */
export interface FileTreeRow {
  readonly path: string;
  readonly name: string;
  readonly dir: boolean;
  readonly prefix: readonly string[];
  readonly depth: number;
  readonly open: boolean;
}

/**
 * A file tree, as flat rows (qits-3051, from qits-githost-frontend's Code page): a file is a
 * button that emits its path (`openFile`), a directory a button that emits itself (`toggleDir`).
 * The chosen file (`selected`) is marked. A flat list with `aria-level` is the tree pattern screen
 * readers expect; it holds no state and makes no request.
 */
@Component({
  selector: 'ui-file-tree',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
  template: `
    <ul class="m-0 list-none p-0" role="tree" [attr.aria-label]="label()">
      @for (row of rows(); track row.path) {
        <li
          role="treeitem"
          [attr.aria-level]="row.depth + 1"
          [attr.aria-expanded]="row.dir ? row.open : null"
          [attr.aria-selected]="!row.dir && row.path === selected()"
        >
          <button
            type="button"
            class="flex w-full cursor-pointer items-center gap-1.5 rounded py-0.5 pr-2 text-left font-mono text-xs text-fg hover:bg-surface-muted"
            [class.bg-accent-soft]="!row.dir && row.path === selected()"
            [class.font-semibold]="!row.dir && row.path === selected()"
            [style.padding-left.rem]="0.35 + row.depth * 0.85"
            [title]="row.path"
            [attr.data-path]="row.path"
            (click)="row.dir ? toggleDir.emit(row) : openFile.emit(row.path)"
          >
            <span
              class="inline-block size-3 shrink-0 text-center text-fg-muted transition-transform"
              [class.rotate-90]="row.dir && row.open"
              aria-hidden="true"
              >{{ row.dir ? '›' : '' }}</span
            >
            @for (segment of row.prefix; track $index) {
              <span class="text-fg-muted">{{ segment }} /</span>
            }
            <span class="min-w-0 truncate">{{ row.name }}</span>
          </button>
        </li>
      }
    </ul>
  `,
})
export class FileTree {
  /** The rows to draw, in order. */
  readonly rows = input.required<readonly FileTreeRow[]>();
  /** The open file's path. */
  readonly selected = input<string | null>(null);
  /** The tree's accessible name. */
  readonly label = input('Files');
  /** A file was pressed. */
  readonly openFile = output<string>();
  /** A directory was pressed. */
  readonly toggleDir = output<FileTreeRow>();
}
