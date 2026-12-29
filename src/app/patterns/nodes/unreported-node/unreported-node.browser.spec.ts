import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { NODE_SWARM_ROLES } from '$core/nodes/nodes.operations';
import { UnreportedNode } from './unreported-node';

/**
 * The line about a node whose swarm nobody reports (qits-5769), a block of 40rem. The node is an
 * input, not an answer: no recorded list has a node in a swarm.
 */
describe('UnreportedNode (screenshots)', () => {
  function render(target: string): HTMLElement {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'nodes/:node', children: [] }])],
    });
    const fixture = TestBed.createComponent(UnreportedNode);
    fixture.componentRef.setInput('node', { target, capabilities: { dockerSwarm: 'worker' } });
    fixture.componentRef.setInput('read', { operation: NODE_SWARM_ROLES });
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: min(40rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    return element;
  }

  afterEach(() => page.viewport(800, 600));

  it('breaks the longest name without hyphens on a phone (qits-5893)', async () => {
    await page.viewport(390, 844);
    const element = render('n'.repeat(63));
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    expect(element.querySelector('a')!.getBoundingClientRect().right).toBeLessThanOrEqual(390);
  });

  it('open-unreported-node node: names the node, which opens its page', async () => {
    const element = render('nas');
    const locator = page.elementLocator(element);
    await expect
      .element(locator)
      .toMatchTextContent('nas is in a swarm, but its agent has not reported its swarm.');
    await expect.element(locator).toMatchScreenshot('unreported', { kind: 'DATA' });
    await userEvent.click(locator.getByRole('link', { name: 'nas' }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/nas'));
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      'open-unreported-node:node',
    ]);
  });
});
