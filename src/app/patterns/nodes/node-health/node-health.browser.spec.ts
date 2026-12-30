import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import type { NodeDetails } from '$core/nodes/nodes.consumes';
import { NODE_LIST } from '$core/nodes/nodes.operations';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { NodeHealth } from './node-health';

const UNWELL = 'a node whose health check fails, asked by an admin';

/** Why a node gets no new containers (nodes-145), as wide as a row of the list. */
describe('NodeHealth (screenshots)', () => {
  function render(node: Pick<NodeDetails, 'target' | 'health'>, explain: boolean): HTMLElement {
    const fixture = TestBed.createComponent(NodeHealth);
    fixture.componentRef.setInput('node', node);
    fixture.componentRef.setInput('read', { operation: NODE_LIST });
    fixture.componentRef.setInput('explain', explain);
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: 22rem; padding: 1rem';
    fixture.detectChanges();
    return element;
  }

  it('says since when and why, in the list', async () => {
    const node = await goldenMaster<NodeDetails>(UNWELL, 'getNode', 'nodes-control');
    const line = page.elementLocator(render(node, false));
    await expect
      .element(line)
      .toMatchTextContent('no new containers since 2026-01-01 00:00 UTC: the disk of');
    await expect.element(line).toMatchScreenshot('line', { kind: 'DATA' });
  });

  it('says on the node’s page what that means too', async () => {
    const node = await goldenMaster<NodeDetails>(UNWELL, 'getNode', 'nodes-control');
    const said = page.elementLocator(render(node, true));
    await expect.element(said).toMatchTextContent('What runs there goes on.');
    await expect.element(said).toMatchTextContent('Fix the cause on the machine');
    await expect.element(said).toMatchScreenshot('explained', { kind: 'DATA' });
  });

  it('breaks a long reason without spaces', () => {
    const health = { since: '2026-01-01T00:00:00Z', reason: 'x'.repeat(200) };
    const element = render({ target: 'laptop', health }, true);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  });
});
