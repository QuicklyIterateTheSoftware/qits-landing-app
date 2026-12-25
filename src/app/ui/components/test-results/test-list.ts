import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  type TemplateRef,
} from '@angular/core';
import { plainText } from '$core/release/ansi';
import {
  filterTests,
  hasFailed,
  suiteTotals,
  testTime,
  type TestFilter,
  type TestRow,
} from '$core/release-requests/test-report';
import { chipClass } from '$ui/components/chip/chip';
import { NearViewport } from './near-viewport';

/** How many rows are drawn, or left out, together. */
const PART = 50;

/** The height of a row (px, its line included), as its classes give it, without and with a message. */
const ROW = 45;
const ROW_WITH_MESSAGE = 65;

interface Part {
  readonly rows: readonly TestRow[];
  readonly from: number;
  readonly height: number;
  readonly open: boolean;
}

/**
 * Every test of a report, in the order given, with a search over suites and names, a filter by
 * status and the totals per suite. A press on a test asks to open or close it (`toggle`); the open
 * one shows `detail` below its row and stays in the list whatever is searched. Opened by an address,
 * it is scrolled into view.
 *
 * Thousands of tests stay quick because only the rows near the visible part are in the page
 * (`uiNearViewport`), fifty at a time. A row's height is in its classes and in the constants above:
 * change both.
 */
@Component({
  selector: 'ui-test-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NearViewport, NgTemplateOutlet],
  host: { class: 'block text-sm' },
  template: `
    <details
      class="mb-3 rounded-md border border-line px-3 py-2"
      (toggle)="suitesOpen.set($any($event.target).open)"
      data-suites
    >
      <summary class="cursor-pointer font-semibold">Suites ({{ suites().length }})</summary>
      @if (suitesOpen()) {
        <ul class="m-0 mt-2 max-h-96 list-none overflow-auto p-0" aria-label="Suites" tabindex="0">
          @for (suite of suites(); track suite.suite) {
            <li class="flex flex-wrap items-baseline gap-x-3 border-t border-line-subtle py-1">
              <span class="min-w-0 flex-[1_1_16rem] font-mono text-xs break-all">{{
                suite.suite
              }}</span
              >&ngsp;
              <span class="text-xs text-fg-soft tabular-nums"
                >{{ suite.tests }} {{ suite.tests === 1 ? 'test' : 'tests' }}
                @if (suite.failed) {
                  · <span class="font-semibold text-danger">{{ suite.failed }} failed</span>
                }
                @if (suite.skipped) {
                  · {{ suite.skipped }} skipped
                }
                · {{ time(suite.durationMs) }}</span
              >
            </li>
          }
        </ul>
      }
    </details>
    <div class="mb-2 flex flex-wrap items-center gap-2" role="search">
      <input
        type="search"
        class="h-8 min-w-48 flex-1 rounded-md border border-line bg-surface px-2 text-sm text-fg"
        placeholder="Suite or name"
        aria-label="Search the tests"
        [value]="search()"
        (input)="search.set($any($event.target).value)"
      />
      <select
        class="h-8 rounded-md border border-line bg-surface px-2 text-sm text-fg"
        aria-label="Status"
        [value]="filter()"
        (change)="filter.set($any($event.target).value)"
      >
        <option value="all">All</option>
        <option value="failed">Failed</option>
        <option value="skipped">Skipped</option>
        <option value="passed">Passed</option>
      </select>
      <span class="text-xs text-fg-muted tabular-nums" role="status" data-shown
        >{{ shown().length }} of {{ rows().length }}</span
      >
    </div>
    <div role="list" aria-label="Tests" class="border-b border-line-subtle">
      @for (part of parts(); track part.from) {
        <div
          role="none"
          #visible="uiNearViewport"
          [uiNearViewport]="part.open || part.from === 0"
          [style.height.px]="visible.near() ? null : part.height"
        >
          @if (visible.near()) {
            @for (row of part.rows; track row.key) {
              <div
                role="listitem"
                class="border-t border-line-subtle"
                [attr.aria-posinset]="part.from + $index + 1"
                [attr.aria-setsize]="shown().length"
                [attr.data-test]="row.name"
              >
                <button
                  type="button"
                  class="flex w-full cursor-pointer flex-col justify-center gap-0.5 border-0 px-2 text-left text-fg hover:bg-surface-muted"
                  [class]="
                    (row.message ? 'h-16 ' : 'h-11 ') +
                    (row.key === open() ? 'bg-surface-muted' : 'bg-transparent')
                  "
                  [attr.aria-expanded]="row.key === open()"
                  (click)="press(row)"
                >
                  <span class="flex w-full items-baseline gap-2">
                    <span
                      class="w-14 shrink-0 rounded text-center text-[0.6875rem] leading-4 font-semibold"
                      [class]="tone(row.status)"
                      >{{ row.status }}</span
                    >&ngsp;
                    <span class="min-w-0 flex-1 truncate leading-5" [title]="row.name">{{
                      row.name
                    }}</span
                    >&ngsp;
                    <span class="shrink-0 text-xs text-fg-muted tabular-nums">{{
                      time(row.durationMs)
                    }}</span>
                  </span>
                  &ngsp;
                  @if (row.message) {
                    <span
                      class="w-full truncate font-mono text-xs leading-4"
                      [class]="failed(row.status) ? 'text-danger-strong' : 'text-fg-soft'"
                      >{{ plain(row.message) }}</span
                    >&ngsp;
                  }
                  <span class="w-full truncate font-mono text-xs leading-4 text-fg-muted">{{
                    row.suite
                  }}</span>
                </button>
                @if (row.key === open()) {
                  <div class="px-2 pt-1 pb-3" data-open-test>
                    <ng-container [ngTemplateOutlet]="detail()" />
                  </div>
                }
              </div>
            }
          }
        </div>
      }
    </div>
    @if (!shown().length) {
      <p class="m-0 py-3 text-fg-muted" data-no-tests>
        {{ filter() === 'failed' && !search().trim() ? 'No test failed.' : 'No test matches.' }}
      </p>
    }
  `,
})
export class TestList {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly rows = input.required<readonly TestRow[]>();
  /** The open test's key; `''` for none. */
  readonly open = input('');
  /** What is below the open test's row. */
  readonly detail = input.required<TemplateRef<unknown>>();
  /** The test pressed: to be opened, or closed when it is open. */
  readonly toggle = output<TestRow>();

  protected readonly search = signal('');
  protected readonly filter = signal<TestFilter>('all');
  protected readonly suitesOpen = signal(false);

  protected readonly suites = computed(() => suiteTotals(this.rows()));
  protected readonly shown = computed(() =>
    filterTests(this.rows(), this.filter(), this.search(), this.open()),
  );
  protected readonly parts = computed((): readonly Part[] => {
    const shown = this.shown();
    return Array.from({ length: Math.ceil(shown.length / PART) }, (_, at) => {
      const rows = shown.slice(at * PART, (at + 1) * PART);
      return {
        rows,
        from: at * PART,
        height: rows.reduce((sum, { message }) => sum + (message ? ROW_WITH_MESSAGE : ROW), 0),
        open: rows.some(({ key }) => key === this.open()),
      };
    });
  });

  protected readonly failed = hasFailed;
  protected readonly time = testTime;
  protected readonly plain = plainText;

  /** The test the reader opened here, or the one scrolled to: neither is scrolled to again. */
  private placed = '';

  constructor() {
    afterRenderEffect(() => {
      const open = this.open();
      if (!open || open === this.placed) return;
      const row = this.rows().length
        ? this.host.nativeElement.querySelector('[data-open-test]')?.parentElement
        : undefined;
      if (!row) return;
      this.placed = open;
      // jsdom has no layout, and no scrollIntoView.
      row.scrollIntoView?.({ block: 'start' });
    });
  }

  protected press(row: TestRow): void {
    this.placed = row.key;
    this.toggle.emit(row);
  }

  protected tone(status: string): string {
    return chipClass(hasFailed(status) ? 'failed' : status === 'passed' ? 'ok' : 'neutral');
  }
}
