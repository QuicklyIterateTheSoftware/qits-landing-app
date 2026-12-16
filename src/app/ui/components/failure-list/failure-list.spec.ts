import { TestBed } from '@angular/core/testing';
import { FailureList } from './failure-list';

describe('FailureList', () => {
  it('names each failure with its kind and its error lines', () => {
    const fixture = TestBed.createComponent(FailureList);
    fixture.componentRef.setInput('failures', [
      {
        kind: 'TEST',
        name: 'internal/httpkit TestSendFileStallTimeout',
        lines: ['httpkit_test.go:227: the stalled download was not ended'],
      },
      {
        kind: 'COMPILE',
        name: 'Greeter.java:6:16',
        lines: ['cannot find symbol', 'symbol:   method missing(java.lang.String)'],
      },
    ]);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const items = element.querySelectorAll('[data-failure]');
    expect(element.querySelector('ul')?.getAttribute('aria-label')).toBe('What failed');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('test');
    expect(items[0].textContent).toContain('internal/httpkit TestSendFileStallTimeout');
    expect(items[0].textContent).toContain(
      'httpkit_test.go:227: the stalled download was not ended',
    );
    expect(items[1].textContent).toContain('compiler');
    expect(items[1].querySelectorAll('p')).toHaveLength(2);
  });
});
