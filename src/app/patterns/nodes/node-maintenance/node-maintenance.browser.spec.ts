import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { NodeMaintenance } from './node-maintenance';

/**
 * The section on a phone, from the recording of a recurring window that was ended for this time
 * (qits-5915). The page's own browser spec shows it in the page.
 */
describe('NodeMaintenance (screenshots)', () => {
  afterEach(() => page.viewport(800, 600));

  it('says that a recurring window was ended for this time, beside its button', async () => {
    await page.viewport(390, 900);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NodeMaintenance);
    fixture.componentRef.setInput('node', 'laptop');
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: 100vw; padding: 1rem';
    fixture.autoDetectChanges();
    const answer = await goldenMaster(
      'a node whose recurring maintenance holds, asked by an admin',
      'endMaintenanceOccurrence',
      'nodes-control',
    );
    await vi.waitFor(() => http.expectOne('/nodes/api/nodes/laptop/maintenance').flush(answer));
    const locator = page.elementLocator(element);
    await expect.element(locator.getByText('ended for this time, next on')).toBeInTheDocument();
    const remove = element.querySelector('[data-recurring] button')!.getBoundingClientRect();
    expect(remove.right).toBeLessThanOrEqual(390);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    await expect.element(locator).toMatchScreenshot('ended-for-this-time', { kind: 'DATA' });
  });
});
