import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { AssigneeFilter, UNASSIGNED, type WorkHolder } from '$core/work/assignee-filter';

/** At most this many holders show in the list at once: the Archive has over a thousand. */
export const HOLDER_MATCHES = 50;

/** What a holder is called: "(Orphan)" behind one that is gone. */
const labelOf = (holder: WorkHolder) => `${holder.name}${holder.orphaned ? ' (Orphan)' : ''}`;

/**
 * "Assigned to" above the work pages (qits-5519, over `AssigneeFilter`): toggle buttons, Unassigned
 * and one for each holder. Any number can be on, and the page shows the work of all of them; with
 * none on it shows everything. All, in front, turns every one off. It shows from two on (one is
 * turned off by itself) and keeps its place while it does not, so that no button moves.
 *
 * With `search` (the Archive, whose holders are too many for buttons) only the holders that are on
 * have a button, and a field before them finds the others. The field is an ARIA combobox as
 * `app-component-search` is, on a list that takes several: Enter or a click turns a holder on or
 * off and leaves the list open, Escape or leaving the field closes it. The list shows the first
 * {@link HOLDER_MATCHES} and says how many more there are.
 *
 * On a phone the buttons are one row that scrolls sideways, so the work stays in sight.
 */
@Component({
  selector: 'app-assignee-toggles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block text-sm' },
  template: `
    <div class="flex items-start gap-x-3 gap-y-1 max-md:flex-col">
      <span id="assigned-to" class="shrink-0 py-1 text-fg-soft">Assigned to</span>
      @if (search()) {
        <div class="relative w-64 max-w-full shrink-0">
          <input
            type="search"
            class="block h-7 w-full rounded-md border border-line-strong bg-surface px-2 text-sm text-fg placeholder:text-fg-muted"
            role="combobox"
            aria-label="Search assignees"
            placeholder="Search assignees"
            autocomplete="off"
            aria-autocomplete="list"
            aria-controls="assignee-toggles-list"
            [attr.aria-expanded]="open()"
            [attr.aria-activedescendant]="activeId()"
            [value]="text()"
            (click)="open.set(true)"
            (input)="typed($event)"
            (keydown)="key($event)"
            (blur)="close()"
          />
          <div
            class="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-lg"
            [class.hidden]="!open()"
            (mousedown)="$event.preventDefault()"
          >
            <ul
              #list
              id="assignee-toggles-list"
              role="listbox"
              aria-multiselectable="true"
              aria-label="Assignees"
              class="m-0 list-none p-0"
            >
              @for (holder of shown(); track holder.key; let i = $index) {
                <li
                  role="option"
                  [id]="'assignee-toggles-' + i"
                  [attr.aria-selected]="filter.choices().has(holder.key)"
                  class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-fg-soft hover:bg-surface-muted aria-selected:text-fg"
                  [class.bg-surface-active]="i === active()"
                  (click)="filter.toggle(holder.key)"
                >
                  <span
                    class="w-3 shrink-0 text-accent"
                    [class.invisible]="!filter.choices().has(holder.key)"
                    aria-hidden="true"
                    >✓</span
                  >
                  <span class="min-w-0 truncate">{{ label(holder) }}</span>
                </li>
              }
            </ul>
            @if (!shown().length) {
              <p class="m-0 px-2 py-1 text-xs text-fg-muted">No assignee matches.</p>
            } @else if (more()) {
              <p class="m-0 px-2 py-1 text-xs text-fg-muted">
                {{ more() }} more. Type to find them.
              </p>
            }
          </div>
        </div>
      }
      <div
        role="group"
        aria-labelledby="assigned-to"
        class="flex min-w-0 gap-1 max-md:-m-1 max-md:max-w-full max-md:overflow-x-auto max-md:p-1 md:flex-wrap"
      >
        <button
          type="button"
          class="h-7 shrink-0 cursor-pointer rounded-md border border-line bg-surface px-2 text-xs font-semibold text-fg-soft transition-opacity hover:text-fg"
          [class]="filter.choices().size > 1 ? 'opacity-100' : 'invisible opacity-0'"
          (click)="all()"
        >
          All
        </button>
        <button
          #first
          type="button"
          class="h-7 shrink-0 cursor-pointer rounded-md border px-2 text-xs font-semibold"
          [class]="look(unassigned)"
          [attr.aria-pressed]="filter.choices().has(unassigned)"
          (click)="filter.toggle(unassigned)"
        >
          Unassigned
        </button>
        @for (holder of buttons(); track holder.key) {
          <button
            type="button"
            class="h-7 max-w-64 shrink-0 cursor-pointer truncate rounded-md border px-2 text-xs font-semibold"
            [class]="look(holder.key)"
            [attr.aria-pressed]="filter.choices().has(holder.key)"
            (click)="filter.toggle(holder.key)"
          >
            {{ label(holder) }}
          </button>
        }
      </div>
    </div>
    <p class="m-0 mt-1 text-xs text-fg-soft" [class.hidden]="!filter.orphansUnknown()">
      It is not known now which holders are gone.
    </p>
  `,
})
export class AssigneeToggles {
  protected readonly filter = inject(AssigneeFilter);
  protected readonly unassigned = UNASSIGNED;
  protected readonly label = labelOf;

  /** Finds the holders in a list instead of showing a button for each. */
  readonly search = input(false);

  /** The holders with a button. */
  protected readonly buttons = computed(() =>
    this.search()
      ? this.filter.holders().filter((holder) => this.filter.choices().has(holder.key))
      : this.filter.holders(),
  );

  /** What is typed. */
  protected readonly text = signal('');
  protected readonly open = signal(false);
  /** The highlighted option's index; -1 for none. */
  protected readonly active = signal(-1);

  private readonly matches = computed(() => {
    const wanted = this.text().trim().toLowerCase();
    return this.filter.holders().filter((holder) => labelOf(holder).toLowerCase().includes(wanted));
  });
  protected readonly shown = computed(() => this.matches().slice(0, HOLDER_MATCHES));
  /** How many matches the list leaves out. */
  protected readonly more = computed(() => this.matches().length - this.shown().length);

  protected readonly activeId = computed(() =>
    this.open() && this.active() >= 0 ? `assignee-toggles-${this.active()}` : null,
  );

  private readonly first = viewChild.required<ElementRef<HTMLButtonElement>>('first');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected look(key: string): string {
    return this.filter.choices().has(key)
      ? 'border-accent-line bg-accent-soft text-accent'
      : 'border-line bg-surface text-fg-soft hover:text-fg';
  }

  /** Turns every button off. All hides then, so the focus goes to the button behind it. */
  protected all(): void {
    this.filter.clear();
    this.first().nativeElement.focus();
  }

  protected typed(event: Event): void {
    this.text.set((event.target as HTMLInputElement).value);
    this.open.set(true);
    this.active.set(-1);
  }

  protected key(event: KeyboardEvent): void {
    const count = this.shown().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.open.set(true);
        if (count) this.move((this.active() + 1) % count);
        return;
      case 'ArrowUp':
        event.preventDefault();
        this.open.set(true);
        if (count) this.move(this.active() <= 0 ? count - 1 : this.active() - 1);
        return;
      case 'Enter': {
        // The highlighted one, or the only match.
        const holder = this.shown()[count === 1 ? 0 : this.active()];
        if (!this.open() || !holder) return;
        event.preventDefault();
        this.filter.toggle(holder.key);
        return;
      }
      case 'Escape':
        if (!this.open()) return;
        event.preventDefault();
        this.close();
        return;
    }
  }

  protected close(): void {
    this.open.set(false);
    this.active.set(-1);
  }

  private move(index: number): void {
    this.active.set(index);
    // Absent in jsdom (the plain specs).
    this.list()?.nativeElement.children[index]?.scrollIntoView?.({ block: 'nearest' });
  }
}
