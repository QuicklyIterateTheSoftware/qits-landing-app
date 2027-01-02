import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const QUEUE = '/projects/api/work/queue';
const WORKERS = '/projects/api/workers';
const CAPABILITIES = '/projects/api/agent-capabilities';

/** qits-projects' recorded states: on with a new worker, off, on trial, and on with one that ends. */
const ON = 'a queue with an item in work';
const OFF = 'a queue that is off';
const TRIAL = 'a queue on trial';
const ENDING = 'a queue with a worker that is ending';
const SEVERAL = 'a queue with several harnesses';
const LOW = 'a queue whose quota runs low';
const REPORTED = 'a container reported its harness capabilities';

/** Ten seconds after the pass they record. */
const NOW = new Date('2026-01-01T00:00:10Z');

/**
 * Screenshots of the Workers page (qits-5552, moved under Agents in qits-6016) inside the shell
 * (`openRoute`), answered with qits-projects' golden masters. Off and on trial have no recorded
 * workers: the ones of the queue that is on stand there, as there can be workers with every mode.
 * The plain spec alone shows that there is none.
 */
describe('AgentsWorkersPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  /** The page, with both reads requested. */
  async function start(width: number, height: number) {
    await page.viewport(width, height);
    const opened = await openRoute('/agents/workers');
    return {
      opened,
      queue: http.expectOne(QUEUE),
      workers: http.expectOne(WORKERS),
      element: page.elementLocator(opened.page),
      frame: page.elementLocator(opened.frame),
    };
  }

  async function shown(queue: string, workers = ON, width = 1040, height = 1500) {
    const started = await start(width, height);
    started.queue.flush(await goldenMaster(queue, 'getWorkQueue'));
    started.workers.flush(await goldenMaster(workers, 'listWorkers'));
    await started.opened.idle();
    http.expectOne(CAPABILITIES).flush(await goldenMaster(REPORTED, 'getAgentCapabilities'));
    await started.opened.settled();
    return started;
  }

  it.each(['ending', 'shell menus'])(
    'shows the settings, the workers and what the queue does (%s)',
    async (picture) => {
      const { opened, element, frame } = await shown(ENDING, ENDING);
      await expect
        .element(element.getByRole('heading', { level: 1 }))
        .toMatchTextContent('Workers');
      await expect.element(element.getByLabelText('Target tickets per worker')).toHaveValue(1);
      await expect.element(element.getByLabelText('Max parallel worker workspaces')).toHaveValue(2);
      await expect.element(element.getByText('1/1 tickets')).toBeVisible();
      await expect.element(element.getByText('What still holds it')).toBeVisible();
      await expect.element(element.getByText('it has a refinement room')).toBeVisible();
      if (picture === 'ending') {
        await expect.element(frame).toMatchScreenshot('ending', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'workers');
      }
    },
  );

  it('shows what would be done in the trial', async () => {
    const { element, frame } = await shown(TRIAL);
    await expect.element(element.getByText('What it would do now')).toBeVisible();
    await expect.element(element.getByText('Would be in work')).toBeVisible();
    await expect.element(frame).toMatchScreenshot('trial', { kind: 'DATA' });
  });

  it('says whose turn it is when several harnesses take turns, and who is passed over', async () => {
    const { element, frame } = await shown(SEVERAL);
    await expect
      .element(
        element.getByText(
          /Next worker: (Claude Code|Antigravity), after 1 more ticket is finished\./,
        ),
      )
      .toBeVisible();
    await expect
      .element(element.getByText(/(Antigravity|KIMI) is passed over: it is not signed in\./))
      .toBeVisible();
    await expect.element(frame).toMatchScreenshot('turns', { kind: 'DATA' });
  });

  it('shows the quota of each provider and who waits for it', async () => {
    // Every recorded time is the same, so before it a reset is still to come.
    vi.setSystemTime(new Date('2025-12-31T23:59:50Z'));
    const { element, frame } = await shown(LOW, LOW);
    await expect.element(element.getByText('waits for quota')).toBeVisible();
    await expect.element(element.getByText('held back').first()).toBeVisible();
    await expect.element(frame).toMatchScreenshot('quota', { kind: 'DATA' });
  });

  it('says that the queue is off, and still shows the workers', async () => {
    const { element, frame } = await shown(OFF, ON, 1040, 1000);
    await expect.element(element.getByLabelText('Target tickets per worker')).toHaveValue(20);
    await expect
      .element(
        element.getByText(
          'When 5 tickets or fewer are in work, a new worker starts with the next 10 and takes up to 20 in total.',
        ),
      )
      .toBeVisible();
    await expect.element(element.getByText('The queue is off, so it plans nothing')).toBeVisible();
    await expect.element(element.getByRole('list', { name: 'Workers', exact: true })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('off', { kind: 'DATA' });
  });

  it('asks before a worker switches harness, and names its tickets', async () => {
    const { element, frame } = await shown(ON);
    await element.getByRole('button', { name: 'Switch harness of worker-1' }).click();
    const question = element.getByRole('alertdialog', {
      name: 'Switch worker-1 to another harness?',
    });
    await expect
      .element(question)
      .toMatchTextContent('These tickets move to the replacement worker');
    await expect.element(frame).toMatchScreenshot('switch-harness', { kind: 'DATA' });
  });

  it('asks before a worker is decommissioned, and names its tickets', async () => {
    const { element, frame } = await shown(ON);
    await expect.element(element.getByText('for: release request')).toBeVisible();
    await element.getByRole('button', { name: 'Decommission worker-1' }).click();
    const question = element.getByRole('alertdialog', { name: 'Decommission worker-1?' });
    await expect.element(question).toMatchTextContent('These tickets become unassigned');
    await expect.element(frame).toMatchScreenshot('decommission', { kind: 'DATA' });
  });

  it('asks on its own before a worker is ended by force, and names what can be lost', async () => {
    const { element, frame } = await shown(ENDING, ENDING);
    await element.getByRole('button', { name: 'End worker-1 by force' }).click();
    const question = element.getByRole('alertdialog', { name: 'End worker-1 by force?' });
    await expect.element(question).toMatchTextContent('Work that it has not pushed can be lost.');
    await expect.element(frame).toMatchScreenshot('force', { kind: 'DATA' });
  });

  it.each(['page', 'question'])('fits a phone without scrolling sideways (%s)', async (what) => {
    const { opened, element } = await shown(ON, ON, 390, 2400);
    if (what === 'question') {
      await element.getByRole('button', { name: 'Decommission worker-1' }).click();
    }
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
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
    const { opened, element } = await shown(ON);
    const link = element.getByRole('link', { name: 'Sort the invoices' });
    (link.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-queue-item:open',
    ]);
    expect(TestBed.inject(Router).url).toBe('/work/detail/contract-00000001-3');
  });

  it('open-acting-agent agent: clicking a worker heading opens its Agent InfoCard popover and navigates to its page (qits-6103)', async () => {
    const { opened, element, frame } = await shown(ON);
    const workersList = await goldenMaster(ON, 'listWorkers');
    const workerId = workersList.workers[0].id;
    const trigger = element.getByRole('button', { name: 'worker-1', exact: true });
    await trigger.click();
    await opened.idle();
    http
      .expectOne(`/workspaces/api/agents/${workerId}`)
      .flush(await goldenMaster('a running standing agent', 'getAgent', 'qits-workspaces'));
    await opened.settled();
    const card = element.getByRole('group', { name: 'developer', exact: true });
    await expect.element(card).toBeVisible();
    await expect.element(frame).toMatchScreenshot('agent-popover', { kind: 'DATA' });

    const cardLink = card.getByRole('link', { name: 'developer', exact: true });
    await expect.element(cardLink).toHaveAttribute('data-qits-outcome', 'open-acting-agent:agent');
    await cardLink.click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-acting-agent:agent',
    ]);
    expect(TestBed.inject(Router).url).toBe(`/agents/${workerId}`);
  });
});
