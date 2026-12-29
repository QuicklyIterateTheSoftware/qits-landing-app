import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page } from 'vitest/browser';
import { NodeNetwork } from '$core/nodes/node-network';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import type { NodeEntry } from '$core/nodes/nodes.consumes';
import { NODE_LIST, SUBNET_LIST } from '$core/nodes/nodes.operations';
import { NodeList } from './node-list';

const node = (target: string, maintenance: NodeEntry['maintenance']) =>
  ({
    target,
    address: '100.97.0.2',
    joinedAt: '2026-01-01T00:00:00Z',
    lastContactAt: null,
    publicAddresses: [],
    maintenance,
  }) as unknown as NodeEntry;

/**
 * Nodes in maintenance in the list (qits-5349), as wide as on a phone. They are inputs, not answers:
 * no recorded list has one. The values and the subnets are not read.
 */
describe('NodeList (screenshots)', () => {
  it('says until when and why a node is in maintenance, however long the reason', async () => {
    const none = { hasValue: () => false, operation: SUBNET_LIST };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NodeNetwork, useValue: { nodes: { operation: NODE_LIST } } },
        {
          provide: NodeResourcesRead,
          useValue: { entry: () => undefined, absence: () => '–', problem: () => null },
        },
        {
          provide: NodeSubnetsRead,
          useValue: {
            of: () => undefined,
            conflictsOf: () => [],
            problem: () => null,
            resource: none,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(NodeList);
    fixture.componentRef.setInput('label', 'In the network');
    fixture.componentRef.setInput('nodes', [
      node('laptop', { until: '2026-12-29T18:00:00Z', reason: 'kernel upgrade' }),
      node('nas', { until: null, reason: 'x'.repeat(100) }),
      node('platform', null),
    ]);
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: 24rem; padding: 1rem';
    fixture.detectChanges();
    expect(element.querySelectorAll('[data-maintenance]')).toHaveLength(2);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    await expect
      .element(page.elementLocator(element))
      .toMatchScreenshot('in-maintenance', { kind: 'DATA' });
  });
});
