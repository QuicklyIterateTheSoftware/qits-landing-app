import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { page } from 'vitest/browser';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { REPORTING_USAGE } from '../../../../testing/system-states';
import { NodesMenu } from './nodes-menu';

/**
 * Screenshots of the top bar's nodes menu (qits-3963), its use answered from qits-system's golden
 * masters: closed with the busiest node's CPU ring, open with each node's bars, while loading and
 * when the read fails.
 */

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const USAGE = '/system/api/targets/usage';

describe('NodesMenu (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        // No live stream in a screenshot: the real DomainEvents, on a stream that never connects.
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The menu at the right of a 30rem-wide bar, room below it for the panel. */
  async function render() {
    const fixture = TestBed.createComponent(NodesMenu);
    const element = fixture.nativeElement as HTMLElement;
    element.parentElement!.style.cssText =
      'display:flex; justify-content:flex-end; width:30rem; height:16rem; padding:0.5rem; align-items:flex-start';
    fixture.detectChanges();
    await settle();
    return { fixture, frame: page.elementLocator(element.parentElement!) };
  }

  async function answered(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Opens the panel. */
  async function open(fixture: { detectChanges(): void }) {
    await page.getByRole('button', { name: 'Nodes' }).click();
    fixture.detectChanges();
    await settle();
  }

  it('rings the icon with the busiest node’s CPU, closed', async () => {
    const { fixture, frame } = await render();
    http
      .expectOne(USAGE)
      .flush(await goldenMaster(REPORTING_USAGE, 'getTargetsUsage', 'qits-system'));
    await answered(fixture);
    await expect.element(frame).toMatchScreenshot('closed', { kind: 'DATA' });
  });

  it('shows each node’s CPU, memory, storage and leases, open', async () => {
    const { fixture, frame } = await render();
    http
      .expectOne(USAGE)
      .flush(await goldenMaster(REPORTING_USAGE, 'getTargetsUsage', 'qits-system'));
    await answered(fixture);
    await open(fixture);
    await expect
      .element(page.getByRole('meter', { name: 'lab CPU' }))
      .toHaveAttribute('aria-valuenow', '43');
    await expect.element(frame).toMatchScreenshot('open', { kind: 'DATA' });
  });

  it('shows the spinner while loading, and the error icon when the read fails', async () => {
    const { fixture, frame } = await render();
    const read = http.expectOne(USAGE);
    await open(fixture);
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    read.flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
    await expect.element(frame).toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
