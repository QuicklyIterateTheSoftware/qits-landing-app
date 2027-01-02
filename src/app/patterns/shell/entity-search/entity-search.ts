import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import {
  hitContextTitle,
  hitKindBadgeClass,
  hitKindLabel,
  hitNavigation,
  hitStateLabel,
  type GlobalSearchExits,
  type SearchHitNavigation,
} from '$core/search/search-hits';
import type { SearchResultHit } from '$core/search/search.consumes';
import { SEARCH_ENTITIES } from '$core/search/search.operations';

/** Input debounce before sending a query to `qits-search-goservice` (qits-6187). */
export const ENTITY_SEARCH_DEBOUNCE_MS = 180;

const MARKS = {
  kind: { derived: ['kind', 'subtype'] },
  state: { derived: ['state'] },
  title: { derived: ['logicalId', 'title'] },
} as const;

/**
 * Global logical-ID search combobox (qits-6187): mounted compactly in the desktop shell `<header>`
 * (`idPrefix="header"`, `>= 768px`) and in the mobile burger menu `<nav id="layout-nav">`
 * (`idPrefix="nav"`, `< 768px`, closing the burger menu via `(chosen)`).
 *
 * Modeled on `ComponentSearch` (`src/app/patterns/repositories/component-search/component-search.ts`):
 * an ARIA `combobox`/`listbox` with `ArrowUp`/`ArrowDown`/`Enter`/`Escape`,
 * `aria-activedescendant`, `mousedown` `preventDefault()` to preserve focus during clicks, and
 * `[qitsExit]` navigation via declared `outcomes('open-global-search', …)`.
 *
 * Queries only the single backend endpoint `GET /search/api/entities` (`SEARCH_ENTITIES`) in the
 * browser after a short debounce (`ENTITY_SEARCH_DEBOUNCE_MS`), with zero browser-side fan-out.
 * Each match renders as a larger typed entity tile prominently showing the entity kind badge,
 * monospace logical ID, optional matched alias, and brief title/state/project context.
 */
@Component({
  selector: 'app-entity-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsEntityList, QitsExit, QitsField],
  host: { class: 'relative block' },
  template: `
    <div class="relative flex items-center">
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="pointer-events-none absolute left-2.5 size-4 text-fg-muted"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        type="search"
        class="block h-9 w-full rounded-md border border-line bg-surface-subtle py-1 pr-2.5 pl-8 text-sm text-fg placeholder:text-fg-muted focus:border-accent focus:bg-surface focus:outline-none"
        role="combobox"
        aria-label="Search platform IDs"
        placeholder="Jump to ID…"
        autocomplete="off"
        aria-autocomplete="list"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId()"
        [attr.aria-activedescendant]="activeId()"
        [value]="text()"
        (input)="typed($event)"
        (keydown)="key($event)"
        (blur)="close()"
      />
    </div>
    <ul
      [id]="listId()"
      role="listbox"
      aria-label="Matching entities"
      class="absolute top-full z-30 m-0 mt-1.5 max-h-96 list-none overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-lg"
      [class]="
        panelAlign() === 'end' ? 'right-0 w-[min(24rem,calc(100vw-1rem))]' : 'inset-x-0 w-full'
      "
      [class.hidden]="!open()"
      [qitsEntityList]="results"
    >
      @for (hit of hits(); track hit.route; let i = $index) {
        @if (navigationFor(hit); as nav) {
          <li class="not-last:mb-1" [qitsEntity]="hit" entityKey="route">
            <a
              role="option"
              [id]="optionId(i)"
              [attr.aria-selected]="i === active()"
              class="flex flex-col gap-1 rounded-md border border-transparent px-3 py-2 text-left no-underline hover:bg-surface-muted aria-selected:border-accent-line aria-selected:bg-surface-active"
              [qitsExit]="nav.exit"
              [exitParams]="nav.params"
              [exitCurrent]="null"
              (mousedown)="$event.preventDefault()"
              (click)="select()"
            >
              <span class="flex items-center gap-2">
                <span
                  class="inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[0.6875rem] leading-4 font-semibold whitespace-nowrap"
                  [class]="kindBadgeClass(hit)"
                  [fieldOf]="hit"
                  [qitsField]="marks.kind"
                  data-hit-kind
                  >{{ kindLabel(hit) }}</span
                >
                <span
                  class="min-w-0 truncate font-mono text-sm font-semibold text-fg"
                  [fieldOf]="hit"
                  qitsField="logicalId"
                  data-hit-id
                  >{{ hit.logicalId }}</span
                >
                @if (stateLabel(hit.state); as stateText) {
                  <span
                    class="ml-auto shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[0.6875rem] leading-4 font-medium text-fg-soft whitespace-nowrap"
                    [fieldOf]="hit"
                    [qitsField]="marks.state"
                    data-hit-state
                    >{{ stateText }}</span
                  >
                }
              </span>
              @if (
                hit.matchedAlias || contextTitle(hit) || (hit.projectSlug && hit.kind !== 'PROJECT')
              ) {
                <span class="flex items-baseline gap-2 text-xs text-fg-muted">
                  @if (hit.matchedAlias) {
                    <span
                      class="shrink-0 font-mono text-fg-soft"
                      [fieldOf]="hit"
                      qitsField="matchedAlias"
                      data-hit-alias
                      >alias {{ hit.matchedAlias }}</span
                    >
                  }
                  @if (contextTitle(hit); as title) {
                    <span
                      class="min-w-0 truncate text-fg-soft"
                      [fieldOf]="hit"
                      [qitsField]="marks.title"
                      data-hit-title
                      >{{ title }}</span
                    >
                  }
                  @if (hit.projectSlug && hit.kind !== 'PROJECT') {
                    <span
                      class="ml-auto shrink-0 font-mono text-[0.6875rem] text-fg-muted"
                      [fieldOf]="hit"
                      qitsField="projectSlug"
                      data-hit-project
                      >{{ hit.projectSlug }}</span
                    >
                  }
                </span>
              }
            </a>
          </li>
        }
      } @empty {
        <li class="px-3 py-2 text-xs text-fg-muted" data-no-match>
          @switch (state()) {
            @case ('loading') {
              Searching…
            }
            @case ('error') {
              The search could not be completed.
            }
            @default {
              No matching entity.
            }
          }
        </li>
      }
    </ul>
  `,
})
export class EntitySearch {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Prefix ensuring desktop header and mobile nav instances never duplicate DOM IDs. */
  readonly idPrefix = input.required<string>();
  /** Dropdown alignment: `'end'` for the desktop header bar, `'start'` for the mobile drawer. */
  readonly panelAlign = input<'start' | 'end'>('start');
  /** Emits when a search result is chosen, so the mobile burger menu closes on selection. */
  readonly chosen = output<void>();

  /** Declared exits for all 10 confirmed platform logical-ID entity kinds plus `/desk`. */
  protected readonly search: GlobalSearchExits = outcomes('open-global-search', {
    workItem: exit('work/detail/:id'),
    idea: exit('work/ideas/detail/:ideaId'),
    releaseRequest: exit('releases/requests/:requestId'),
    agent: exit('agents/:agentId'),
    desk: exit('desk'),
    workspace: exit('workspaces/:slotId'),
    repository: exit('projects/:slug/components/:repo'),
    project: exit('projects/:slug'),
    node: exit('nodes/:node'),
    service: exit('nodes/-/services/:service'),
    toggle: exit('toggles/:slug'),
  });

  protected readonly marks = MARKS;
  protected readonly kindLabel = hitKindLabel;
  protected readonly kindBadgeClass = hitKindBadgeClass;
  protected readonly contextTitle = hitContextTitle;
  protected readonly stateLabel = hitStateLabel;

  /** Raw text currently in the combobox input. */
  protected readonly text = signal('');
  /** Trimmed query after debounce, sent to `GET /search/api/entities`. */
  private readonly debouncedQuery = signal('');
  /** Whether the listbox is open (non-empty text and not dismissed via Escape/blur). */
  private readonly shown = signal(false);
  /** Highlighted option index; -1 for none. */
  protected readonly active = signal(-1);

  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  /** Single backend search query (`GET /search/api/entities`), browser-only, never on render. */
  protected readonly results = qitsResource(SEARCH_ENTITIES, () => {
    const q = this.debouncedQuery();
    return this.browser && q ? { query: { q } } : undefined;
  });

  /** Ranked search hits for the current input; empty while a new debounced query is pending. */
  protected readonly hits = computed((): readonly SearchResultHit[] => {
    const trimmed = this.text().trim();
    if (!trimmed || trimmed !== this.debouncedQuery()) return [];
    return this.results.hasValue() ? (this.results.value()?.items ?? []) : [];
  });

  /** Read state for the listbox empty note: stays `'loading'` while debouncing or in flight. */
  protected readonly state = computed(() => {
    const trimmed = this.text().trim();
    if (trimmed && trimmed !== this.debouncedQuery()) return 'loading' as const;
    return loadState(this.results);
  });

  protected readonly open = computed(() => this.shown() && this.text().trim() !== '');
  protected readonly listId = computed(() => `${this.idPrefix()}-entity-search-list`);
  protected readonly activeId = computed(() =>
    this.open() && this.active() >= 0 ? this.optionId(this.active()) : null,
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearDebounce());
  }

  protected optionId(index: number): string {
    return `${this.idPrefix()}-entity-search-${index}`;
  }

  protected navigationFor(hit: SearchResultHit): SearchHitNavigation | null {
    return hitNavigation(hit, this.search);
  }

  protected typed(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const trimmed = value.trim();
    this.text.set(value);
    this.shown.set(trimmed !== '');
    this.active.set(-1);
    this.clearDebounce();
    if (!trimmed) {
      this.debouncedQuery.set('');
      return;
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      this.debouncedQuery.set(trimmed);
    }, ENTITY_SEARCH_DEBOUNCE_MS);
  }

  protected key(event: KeyboardEvent): void {
    const navigable = this.hits().filter((hit) => this.navigationFor(hit) !== null);
    const count = navigable.length;
    switch (event.key) {
      case 'ArrowDown':
        if (!this.text().trim()) return;
        event.preventDefault();
        this.shown.set(true);
        if (count) {
          this.active.update((i) => (i + 1) % count);
          this.revealActive();
        }
        return;
      case 'ArrowUp':
        if (!this.text().trim()) return;
        event.preventDefault();
        this.shown.set(true);
        if (count) {
          this.active.update((i) => (i <= 0 ? count - 1 : i - 1));
          this.revealActive();
        }
        return;
      case 'Enter': {
        const chosen = navigable[this.active() >= 0 ? this.active() : 0];
        const nav = chosen ? this.navigationFor(chosen) : null;
        if (!this.open() || !nav) return;
        event.preventDefault();
        this.select();
        void nav.exit.go(nav.params);
        return;
      }
      case 'Escape':
        if (!this.open()) return;
        event.preventDefault();
        this.close();
        return;
    }
  }

  /** Closes the listbox and resets the query after choosing a result, notifying the parent. */
  protected select(): void {
    this.clearDebounce();
    this.shown.set(false);
    this.active.set(-1);
    this.text.set('');
    this.debouncedQuery.set('');
    this.chosen.emit();
  }

  /** Closes the listbox without clearing the input; option clicks prevent blur via `mousedown`. */
  protected close(): void {
    this.shown.set(false);
    this.active.set(-1);
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== undefined) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
  }

  private revealActive(): void {
    const id = this.activeId();
    if (!id) return;
    setTimeout(() =>
      this.host.nativeElement.querySelector(`#${id}`)?.scrollIntoView?.({ block: 'nearest' }),
    );
  }
}
