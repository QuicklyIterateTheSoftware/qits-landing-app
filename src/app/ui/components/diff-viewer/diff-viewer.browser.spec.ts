import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { DiffViewer, type DiffRange } from './diff-viewer';

/** Screenshots of the diff viewer, on a synthetic patch (`src/app/ui/`, no backend). */
const PATCH = [
  'diff --git a/db/V7__orders.sql b/db/V7__orders.sql',
  'index 3f1c2aa..9b07d14 100644',
  '--- a/db/V7__orders.sql',
  '+++ b/db/V7__orders.sql',
  '@@ -8,5 +8,6 @@ create table orders (',
  ' );',
  ' ',
  '--- drop the old index',
  '-drop index orders_by_day;',
  '+-- one index per customer and day, so the overview reads a single range instead of the table',
  '+create index orders_by_customer on orders (customer_id, day);',
  '+analyze orders;',
  ' ',
  '@@ -112,2 +113,2 @@',
  ' -- the end',
  '-commit',
  '\\ No newline at end of file',
  '+commit;',
  '',
].join('\n');

@Component({
  imports: [DiffViewer],
  host: { class: 'block p-4' },
  template: `<ui-diff-viewer path="db/V7__orders.sql" [patch]="patch" />`,
})
class Plain {
  readonly patch = PATCH;
}

@Component({
  imports: [DiffViewer],
  host: { class: 'block p-4' },
  template: `
    <ui-diff-viewer
      path="db/V7__orders.sql"
      [patch]="patch"
      [selectable]="true"
      [selection]="selection()"
      [below]="note"
      [belowLines]="belowLines"
      (selectionChange)="selection.set($event)"
    />
    <ng-template #note let-line>
      <p class="m-2 rounded border border-line bg-surface p-2 text-sm text-fg">
        A note under line {{ line }}. It is long enough to wrap, and it stays in view while the code
        above and below it scrolls sideways.
      </p>
    </ng-template>
  `,
})
class Choosing {
  readonly patch = PATCH;
  readonly selection = signal<DiffRange | null>(null);
  readonly belowLines = new Set([12]);
}

describe('DiffViewer (screenshots)', () => {
  function shown(component: typeof Plain | typeof Choosing, width: string) {
    const fixture = TestBed.createComponent(component);
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = width;
    fixture.autoDetectChanges();
    return { element, view: page.elementLocator(element) };
  }

  it('numbers the lines', async () => {
    const { view } = shown(Plain, '44rem');
    await expect.element(view).toMatchTextContent('drop the old index');
    await expect.element(view).toMatchScreenshot('numbered', { kind: 'DATA' });
  });

  it('marks a range chosen by mouse and keyboard, with a template below it', async () => {
    const { view } = shown(Choosing, '44rem');
    await view.getByRole('button', { name: 'Comment on line 10' }).click();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    const last = view.getByRole('button', { name: 'Comment on line 12' });
    await expect.element(last).toHaveFocus();
    await expect.element(last).toHaveAttribute('aria-pressed', 'true');
    expect(view.getByRole('button', { pressed: true }).elements()).toHaveLength(3);
    await expect.element(view).toMatchScreenshot('chosen', { kind: 'DATA' });
  });

  it('keeps the numbers and the template in place while the code scrolls, at phone width', async () => {
    const { element, view } = shown(Choosing, '22rem');
    await view.getByRole('button', { name: 'Comment on line 11', exact: true }).click();
    const scroller = element.querySelector('ol')!.parentElement!;
    const lefts = () =>
      ['[data-old-line]', '[data-below]'].map(
        (selector) => element.querySelector(selector)!.getBoundingClientRect().left,
      );
    const before = lefts();
    scroller.scrollLeft = 120;
    expect(scroller.scrollLeft).toBe(120);
    expect(lefts()).toEqual(before);
    expect(element.querySelector('[data-below]')!.clientWidth).toBe(scroller.clientWidth);
    await expect.element(view).toMatchScreenshot('phone-scrolled', { kind: 'DATA' });
  });
});
