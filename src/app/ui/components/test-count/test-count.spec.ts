import { TestBed } from '@angular/core/testing';
import { TestCountView } from './test-count';

describe('TestCountView', () => {
  function render(tests: object | null, live: boolean) {
    const fixture = TestBed.createComponent(TestCountView);
    fixture.componentRef.setInput('tests', tests);
    fixture.componentRef.setInput('live', live);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the count and the failures, and has a screen reader read a sentence instead', () => {
    const element = render({ run: 1812, failed: 2, skipped: 0, expected: 4019 }, true);
    const count = element.querySelector('[data-count]')!;
    expect(count.textContent?.trim()).toBe('1812 / ~4019, 2 failed');
    expect(count.getAttribute('aria-hidden')).toBe('true');
    // Told apart by more than the colour: a cross, and bold.
    const failures = count.querySelector('[data-failures]')!;
    expect(failures.querySelector('svg')).not.toBeNull();
    expect(failures.classList.contains('font-semibold')).toBe(true);
    expect(element.querySelector('.sr-only')?.textContent).toBe(
      '1812 of about 4019 tests ran, 2 failed',
    );
    // Its number changes every ten seconds: no live region reads it out.
    expect(element.closest('[aria-live], [role="status"]')).toBeNull();
    expect(element.querySelector('[aria-live], [role]')).toBeNull();
  });

  it('says nothing of failures when there are none', () => {
    const element = render({ run: 1812, failed: 0, skipped: 0, expected: null }, true);
    expect(element.querySelector('[data-count]')?.textContent?.trim()).toBe('1812 tests');
    expect(element.querySelector('[data-failures]')).toBeNull();
  });

  it('is empty without a count', () => {
    expect(render(null, true).textContent).toBe('');
  });
});
