import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { NODE_LIST } from '$core/nodes/nodes.operations';
import { InMaintenance } from './in-maintenance';

/**
 * The line about a node in maintenance (qits-5349), as wide as a row of the list. The node is an
 * input, not an answer: no recorded list has one in maintenance.
 */
describe('InMaintenance (screenshots)', () => {
  function render(reason: string | null, until: string | null): HTMLElement {
    const fixture = TestBed.createComponent(InMaintenance);
    fixture.componentRef.setInput('node', { target: 'laptop', maintenance: { until, reason } });
    fixture.componentRef.setInput('read', { operation: NODE_LIST });
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: 22rem; padding: 1rem';
    fixture.detectChanges();
    return element;
  }

  it('says until when and why', async () => {
    const line = page.elementLocator(render('kernel upgrade', '2026-12-29T18:00:00Z'));
    await expect
      .element(line)
      .toMatchTextContent('in maintenance until 2026-12-29 18:00 UTC (kernel upgrade)');
    await expect.element(line).toMatchScreenshot('in-maintenance', { kind: 'DATA' });
  });

  it('breaks a long reason without spaces', () => {
    const element = render('x'.repeat(200), null);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  });
});
