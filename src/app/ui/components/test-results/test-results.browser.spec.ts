import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { testFigures } from '$core/release-requests/test-report';
import { TestResultsView } from './test-results';

/** Screenshots of a test report's figures, on synthetic ones (`src/app/ui/`, no backend). */
const NOW = { tests: 456, failed: 3, skipped: 2, durationMs: 44_448, lines: 9000, covered: 7731 };

@Component({
  imports: [TestResultsView],
  host: { class: 'flex w-[44rem] flex-col gap-6 p-4' },
  template: `
    <ui-test-results [figures]="worse" against="Changes are against version 2026.101.10000." />
    <ui-test-results [figures]="better" against="Changes are against version 2026.101.10000." />
    <ui-test-results [figures]="alone" against="There is no released version to compare with." />
  `,
})
class Results {
  readonly worse = testFigures(NOW, {
    tests: 450,
    failed: 1,
    skipped: 2,
    durationMs: 45_000,
    lines: 8800,
    covered: 7700,
  });
  readonly better = testFigures(NOW, {
    tests: 460,
    failed: 9,
    skipped: 4,
    durationMs: 40_000,
    lines: 8800,
    covered: 7300,
  });
  readonly alone = testFigures(NOW, null);
}

describe('TestResultsView (screenshots)', () => {
  it('shows more and fewer failures than before, and figures without a comparison', async () => {
    const fixture = TestBed.createComponent(Results);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchTextContent('(−6)');
    await expect.element(view).toMatchScreenshot('figures', { kind: 'DATA' });
  });
});
