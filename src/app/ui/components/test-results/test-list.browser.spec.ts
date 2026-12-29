import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { testRows, type TestRow } from '$core/release-requests/test-report';
import { TestList } from './test-list';

/** The list of a report's tests, on 5000 synthetic ones (`src/app/ui/`, no backend). */
const COUNT = 5000;
const ROWS = testRows(
  Array.from({ length: COUNT }, (_, position) => ({
    position,
    suite: `src/app/part-${position % 250}/clock-${position % 250}.spec.ts`,
    name: `Clock > shows the time of zone ${position}`,
    status: position < 3 ? 'failed' : position < 8 ? 'skipped' : 'passed',
    durationMs: (position * 7) % 1500,
    message: position < 3 ? 'expected 12:00, received 11:59' : '',
  })),
);

@Component({
  imports: [TestList],
  host: { class: 'block h-[46rem] w-full max-w-[44rem] overflow-y-auto p-4' },
  template: `<ui-test-list
      [rows]="rows"
      [open]="open()"
      [detail]="detail"
      (toggle)="open.set(open() === $event.key ? '' : $event.key)"
    /><ng-template #detail><p class="m-0">What the open test wrote.</p></ng-template>`,
})
class View {
  readonly rows: readonly TestRow[] = ROWS;
  readonly open = signal('');
}

describe('TestList (screenshots)', () => {
  afterEach(() => page.viewport(800, 600));

  function render(open = '') {
    const fixture = TestBed.createComponent(View);
    fixture.componentInstance.open.set(open);
    fixture.autoDetectChanges();
    const box = fixture.nativeElement as HTMLElement;
    const drawn = () => box.querySelectorAll('[data-test]').length;
    return { fixture, box, drawn, view: page.elementLocator(box) };
  }

  it('shows the failed tests first, the open one with what it wrote, and the suites', async () => {
    await page.viewport(800, 800);
    const { view } = render(ROWS[1].key);
    await view.getByText('Suites (250)').click();
    await expect.element(view.getByRole('list', { name: 'Suites' })).toBeVisible();
    await expect.element(view.getByText('What the open test wrote.')).toBeInTheDocument();
    await expect.element(view).toMatchScreenshot('list', { kind: 'DATA' });
  });

  it('draws only the rows near the visible part, each as high as it is counted', async () => {
    const { box, drawn, view } = render();
    await expect.poll(drawn).toBeLessThanOrEqual(200);
    const height = box.scrollHeight;
    // 5000 rows, three with a message, whichever of them are drawn.
    expect(box.querySelector('[role=list]')!.clientHeight).toBe(COUNT * 45 + 3 * 20);
    box.scrollTop = height;
    await expect.element(view.getByText('zone 4999')).toBeVisible();
    expect(drawn()).toBeLessThanOrEqual(200);
    expect(box.scrollHeight).toBe(height);
  });

  it('scrolls to a test opened by its address, and leaves one opened by hand in place', async () => {
    const { box, view } = render(ROWS[4321].key);
    await expect.element(view.getByText('What the open test wrote.')).toBeInViewport();
    const at = box.scrollTop;
    const next = view.getByRole('button', { name: /zone 4323/ });
    (next.element() as HTMLElement).focus({ preventScroll: true });
    await userEvent.keyboard('{Enter}');
    await expect.element(next).toHaveAttribute('aria-expanded', 'true');
    expect(Math.abs(box.scrollTop - at)).toBeLessThan(200);
  });
});
