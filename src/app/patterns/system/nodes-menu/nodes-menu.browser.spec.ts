import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { page } from 'vitest/browser';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { NodesMenu } from './nodes-menu';

/**
 * Screenshots of the top bar's nodes menu (qits-3963, qits-5959), answered from nodes-control's
 * recordings: closed with the busiest machine's CPU ring, open with a machine whose values are current,
 * one whose values are old and one without any, while loading and when the read fails.
 */

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const USAGE = '/nodes/api/resources';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';

describe('NodesMenu (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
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

  afterEach(() => {
    // Read again every 15 s: a slow test may leave one of them open.
    http.match((request) => request.url === USAGE);
    http.verify();
  });

  /** The menu at the right of a 30rem-wide bar, room below it for the panel. */
  async function render() {
    const fixture = TestBed.createComponent(NodesMenu);
    const element = fixture.nativeElement as HTMLElement;
    element.parentElement!.style.cssText =
      'display:flex; justify-content:flex-end; width:30rem; height:24rem; padding:0.5rem; align-items:flex-start';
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
    await page.getByRole('button', { name: 'Machines' }).click();
    fixture.detectChanges();
    await settle();
  }

  it('rings the icon with the busiest node’s CPU, closed', async () => {
    const { fixture, frame } = await render();
    http
      .expectOne(USAGE)
      .flush(await goldenMaster(RESOURCES, 'listNodeResources', 'nodes-control'));
    await answered(fixture);
    await expect.element(frame).toMatchScreenshot('closed', { kind: 'DATA' });
  });

  it('shows each node’s CPU, segmented memory, and storage, open', async () => {
    const { fixture, frame } = await render();
    http
      .expectOne(USAGE)
      .flush(await goldenMaster(RESOURCES, 'listNodeResources', 'nodes-control'));
    await answered(fixture);
    await open(fixture);
    await expect
      .element(page.getByRole('meter', { name: 'laptop CPU' }))
      .toHaveAttribute('aria-valuenow', '17');
    await expect
      .element(page.getByRole('meter', { name: 'laptop Memory' }))
      .toHaveAttribute('aria-valuenow', '36');
    await expect
      .element(page.getByRole('meter', { name: 'laptop Containers', includeHidden: true }))
      .not.toBeInTheDocument();
    await expect.element(page.getByText('Releases 1.00 / 2.00 GiB')).toBeVisible();
    await expect.element(page.getByText('Workspaces 512 MiB / 1.00 GiB')).toBeVisible();
    await expect.element(page.getByText('Out of date, received 2m ago')).toBeVisible();
    await expect.element(page.getByText('nothing received yet')).toBeVisible();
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
