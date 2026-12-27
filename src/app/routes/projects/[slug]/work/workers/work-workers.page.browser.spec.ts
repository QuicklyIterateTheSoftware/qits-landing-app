import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';
import { workerListAnswer, workQueueAnswer } from '../../../../../../testing/browser/workers';
import {
  WORKERS_NOW,
  type WorkerListCase,
  type WorkQueueCase,
} from '../../../../../../testing/workers';

const QUEUE = '/projects/api/work/queue';
const WORKERS = '/projects/api/workers';

/**
 * Screenshots of the Workers tab (qits-5552) inside the shell and the work tabs (`openRoute`), on
 * answers typed by the contract (`testing/browser/workers.ts`): qits-projects records neither a queue
 * that is off or in the trial, nor a worker that ends.
 */
describe('WorkWorkersPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: WORKERS_NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  /** The tab, with both reads requested. */
  async function start(width: number, height: number) {
    await page.viewport(width, height);
    const opened = await openRoute((project) => `/projects/${project.slug}/work/workers`);
    return {
      opened,
      queue: http.expectOne(QUEUE),
      workers: http.expectOne(WORKERS),
      element: page.elementLocator(opened.page),
      frame: page.elementLocator(opened.frame),
    };
  }

  async function shown(queue: WorkQueueCase, workers: WorkerListCase, width = 1040, height = 1900) {
    const started = await start(width, height);
    started.queue.flush(workQueueAnswer(queue));
    started.workers.flush(workerListAnswer(workers));
    await started.opened.settled();
    return started;
  }

  it.each(['on', 'shell menus'])(
    'shows the settings, the workers and what the queue does (%s)',
    async (picture) => {
      const { opened, element, frame } = await shown('on', 'several');
      await expect
        .element(element.getByRole('heading', { level: 1 }))
        .toMatchTextContent('Workers');
      await expect.element(element.getByText('What still holds it')).toBeVisible();
      await expect.element(element.getByText('it has a refinement room')).toBeVisible();
      if (picture === 'on') {
        await expect.element(frame).toMatchScreenshot('on', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'workers');
      }
    },
  );

  it('shows what would be done in the trial', async () => {
    const { element, frame } = await shown('trial', 'busy');
    await expect.element(element.getByText('What it would do now')).toBeVisible();
    await expect.element(frame).toMatchScreenshot('trial', { kind: 'DATA' });
  });

  it('says that the queue is off, and that there is no worker', async () => {
    const { element, frame } = await shown('off', 'none', 1040, 900);
    await expect.element(element.getByText('The queue is off, so it plans nothing')).toBeVisible();
    await expect.element(element.getByText('There is no worker.')).toBeVisible();
    await expect.element(frame).toMatchScreenshot('off', { kind: 'NO_DATA' });
  });

  it('asks before a worker is decommissioned, and names its tickets', async () => {
    const { element, frame } = await shown('on', 'busy');
    await element.getByRole('button', { name: 'Decommission worker-1' }).click();
    const question = element.getByRole('alertdialog', { name: 'Decommission worker-1?' });
    await expect.element(question).toMatchTextContent('These tickets become unassigned');
    await expect.element(frame).toMatchScreenshot('decommission', { kind: 'DATA' });
  });

  it('asks on its own before a worker is ended by force, and names what can be lost', async () => {
    const { element, frame } = await shown('on', 'several');
    await element.getByRole('button', { name: 'End worker-2 by force' }).click();
    const question = element.getByRole('alertdialog', { name: 'End worker-2 by force?' });
    await expect.element(question).toMatchTextContent('Work that it has not pushed can be lost.');
    await expect.element(frame).toMatchScreenshot('force', { kind: 'DATA' });
  });

  it.each(['page', 'question'])('fits a phone without scrolling sideways (%s)', async (what) => {
    const { opened, element, frame } = await shown('on', 'several', 390, 3200);
    if (what === 'question') {
      await element.getByRole('button', { name: 'Decommission worker-1' }).click();
    }
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    if (what === 'page') {
      await expect.element(frame).toMatchScreenshot('phone', { kind: 'DATA' });
    }
  });

  it('says that neither could be read', async () => {
    const { opened, queue, workers, element, frame } = await start(1040, 800);
    const message = 'qits-workspaces does not answer.';
    queue.flush(null, { status: 500, statusText: 'Server Error' });
    workers.flush({ message }, { status: 503, statusText: 'Service Unavailable' });
    await opened.settled();
    await expect.element(element.getByText(message)).toBeVisible();
    await expect.element(element.getByText('There is no worker.')).not.toBeVisible();
    await expect.element(frame).toMatchScreenshot('not-read', { kind: 'ERROR' });
  });

  it('shows that both are loading', async () => {
    const { opened, queue, workers, element, frame } = await start(1040, 800);
    await expect.element(element.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    queue.flush(null, { status: 500, statusText: 'Server Error' });
    workers.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
  });

  /** Answers every read the item's page makes with a 404: that page is its own spec's. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it('open-queue-item open: a ticket opens its page from the keyboard', async () => {
    const { opened, element } = await shown('on', 'none');
    const link = element.getByRole('link', { name: 'Sort the invoices' });
    (link.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-queue-item:open',
    ]);
    expect(TestBed.inject(Router).url).toBe('/projects/shop/work/detail/shop-50');
  });
});
