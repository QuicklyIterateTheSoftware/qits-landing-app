import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { TestCountView } from './test-count';

/** Every way a count reads: against a guess, with failures, without a guess, past it, and ended. */
@Component({
  imports: [TestCountView],
  host: { class: 'flex w-72 flex-col gap-2 bg-surface p-4 text-sm' },
  template: `
    @for (row of rows; track $index) {
      <ui-test-count [tests]="row.tests" [live]="row.live" />
    }
  `,
})
class Counts {
  readonly rows = [
    { live: true, tests: { run: 1812, failed: 0, skipped: 3, expected: 4019 } },
    { live: true, tests: { run: 1812, failed: 2, skipped: 0, expected: 4019 } },
    { live: true, tests: { run: 1812, failed: 0, skipped: 0, expected: null } },
    { live: true, tests: { run: 4021, failed: 2, skipped: 0, expected: 4019 } },
    { live: false, tests: { run: 4021, failed: 0, skipped: 3, expected: 4019 } },
    { live: false, tests: { run: 4021, failed: 23, skipped: 3, expected: 4019 } },
  ];
}

describe('TestCountView (screenshots)', () => {
  it('shows a count of a running and of an ended step', async () => {
    const fixture = TestBed.createComponent(Counts);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchTextContent('1812 of about 4019 tests ran, 2 failed');
    await expect.element(view).toMatchScreenshot('counts', { kind: 'DATA' });
  });
});
