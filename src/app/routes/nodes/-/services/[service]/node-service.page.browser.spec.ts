import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import {
  deployedAsAnswer,
  movesOfAnswer,
  NEW_COPY,
  newCopyAnswer,
} from '../../../../../../testing/browser/service-moves';
import { signedInAs, signOut } from '../../../../../../testing/browser/signed-in-as';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

const PROVIDER = 'nodes-control';
const HEALTHY = 'a healthy service, asked by an admin';
const UPDATING = 'a service that is being updated, asked by an admin';
const ROLLED_BACK = 'a service that was rolled back, asked by an admin';
const IMAGE_MISSING = 'a service whose image is missing, asked by an admin';
const KEPT = 'a service whose tasks were kept, asked by an admin';
const STOPPED = 'a stopped service, asked by an admin';
const TAKING_OVER = 'a service that is being taken over, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const TAKEOVER_FAILED = 'a service whose takeover failed, asked by an admin';
const AWAY = 'a healthy service in a swarm that is away, asked by an admin';
const PUT_BACK = 'a service whose version before was put back, asked by an admin';
const GONE = 'no such service, asked by an admin';
const LOGS_OK = 'a healthy service whose manager answers about logs, asked by an admin';
const LOGS_OLD_AGENT = 'a healthy service whose manager has an older agent, asked by an admin';
const APPLICATIONS = 'an application running in an environment';
const DEPLOYMENTS = 'the deployments of an environment asked for by its name';
const ID = '00000000-0000-4000-8000-000000000001';
const API = '/nodes/api';
const SERVICE = `${API}/services/${ID}`;

/**
 * Screenshots of a service's page inside the shell ("Nodes", Services), from nodes-control's golden
 * masters, each state that the page tells apart, with every fold opened once. No recording of
 * qits-deployments names the recorded service, so the plain spec shows the links to its component.
 */
describe('NodeServicePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    signOut();
    http.verify();
    await page.viewport(800, 600);
  });

  /** Answers the reads that look for the service's application: they name other ones. */
  async function answerApplications(opened: OpenedRoute) {
    for (const read of http.match('/deployments/api/applications')) {
      read.flush(await goldenMaster(APPLICATIONS, 'listApplications', 'qits-deployments'));
    }
    await opened.idle();
    for (const read of http.match(({ url }) => url.startsWith('/deployments/api/deployments'))) {
      read.flush(await goldenMaster(DEPLOYMENTS, 'listDeployments', 'qits-deployments'));
    }
    await opened.settled();
  }

  async function render(state: string, height = 1200): Promise<OpenedRoute> {
    await page.viewport(1280, height);
    const opened = await openRoute(`/nodes/-/services/${ID}`);
    http.expectOne(SERVICE).flush(await goldenMaster(state, 'getService', PROVIDER));
    http
      .expectOne(`${API}/swarms`)
      .flush(await goldenMaster(state === AWAY ? AWAY : HEALTHY, 'listSwarms', PROVIDER));
    await opened.idle();
    await answerApplications(opened);
    return opened;
  }

  /** Opens the fold named `name`. */
  async function unfold(opened: OpenedRoute, name: string) {
    await userEvent.click(page.elementLocator(opened.page).getByText(name));
    await opened.idle();
  }

  /** Follows `link` and leaves the page it opens unanswered. */
  async function follow(opened: OpenedRoute, link: string, to: string, outcome: string) {
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('link', { name: link }).first());
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(to));
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      outcome,
    ]);
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  }

  /** The top of the page again, without the pointer on it: a click scrolls to what it clicks. */
  async function toTop(opened: OpenedRoute) {
    opened.page.closest('main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    await commands.parkPointer();
    await opened.settled();
  }

  it.each(['healthy', 'shell menus'])('shows a service that runs (%s)', async (picture) => {
    const opened = await render(HEALTHY);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'dev-example' })).toBeVisible();
    await expect.element(view.getByText('1 of 1')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.page.querySelector('[data-networks]')!))
      .toMatchTextContent('example-net · 10.231.0.7');
    if (picture === 'healthy') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('healthy', { kind: 'DATA' });
    }
    if (picture === 'shell menus') {
      await shootShellMenus(opened, 'healthy');
    }
  });

  it.each([
    ['updating', UPDATING, 'under way'],
    ['image-missing', IMAGE_MISSING, 'The registry does not have the image.'],
    ['kept', KEPT, 'Nothing changed, the tasks ran on.'],
    ['stopped', STOPPED, 'stopped'],
    ['taking-over', TAKING_OVER, 'has not taken it over yet'],
    ['taken-over', TAKEN_OVER, 'has had no deployment since'],
    ['takeover-failed', TAKEOVER_FAILED, 'failed'],
    ['away', AWAY, 'The manager of its swarm, laptop, does not answer.'],
  ] as const)('shows a service in the state %s', async (picture, state, text) => {
    const opened = await render(state);
    await expect.element(page.elementLocator(opened.page)).toMatchTextContent(text);
    const networks = page.elementLocator(opened.page.querySelector('[data-networks]')!);
    if (state === IMAGE_MISSING || state === TAKING_OVER || state === TAKEOVER_FAILED) {
      await expect.element(networks).toHaveTextContent('–');
    } else {
      await expect.element(networks).toMatchTextContent('example-net · 10.231.0.7');
    }
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(picture, { kind: 'DATA' });
  });

  it('shows why a version was rolled back, with the output of its task and all folds open', async () => {
    const opened = await render(ROLLED_BACK, 2200);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('The version from before runs again.')).toBeVisible();
    await unfold(opened, 'The end of what it wrote');
    await expect.element(view).toMatchTextContent('no database at db:5432');
    await unfold(opened, 'Environment and secrets');
    await unfold(opened, 'Docker’s document (docker service inspect)');
    await expect.element(view).toMatchTextContent('TOKEN=***');
    await toTop(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('rolled-back', { kind: 'DATA' });
  });

  it('shows the earlier changes once their fold is opened', async () => {
    const opened = await render(PUT_BACK, 1600);
    await unfold(opened, 'Earlier changes');
    http
      .expectOne(`${SERVICE}/results`)
      .flush(await goldenMaster(PUT_BACK, 'listServiceResults', PROVIDER));
    await toTop(opened);
    await expect
      .element(
        page
          .elementLocator(opened.page)
          .getByRole('list', { name: 'Earlier changes' })
          .getByText('Deployment', { exact: true }),
      )
      .toHaveLength(2);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('earlier-changes', { kind: 'DATA' });
  });

  it('leave-node-service list: “← All services” opens the list', async () => {
    const opened = await render(HEALTHY);
    await follow(opened, '← All services', '/nodes/-/services', 'leave-node-service:list');
  });

  it('leave-node-service node: the node of a task opens its page', async () => {
    await follow(await render(HEALTHY), 'laptop', '/nodes/laptop', 'leave-node-service:node');
  });

  it('open-failed-task-node: the node of a failed task opens its page', async () => {
    await follow(
      await render(ROLLED_BACK),
      'laptop',
      '/nodes/laptop',
      'open-failed-task-node:node',
    );
  });

  it('is no wider than a phone, with every fold open', async () => {
    const opened = await render(ROLLED_BACK);
    await page.viewport(390, 844);
    for (const fold of [
      'The end of what it wrote',
      'Environment and secrets',
      'Docker’s document (docker service inspect)',
    ]) {
      await unfold(opened, fold);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const main = opened.page.closest('main')!;
    expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
    for (const box of opened.page.querySelectorAll('pre, table')) {
      const { right } = (box.matches('table') ? box.parentElement! : box).getBoundingClientRect();
      expect(right).toBeLessThanOrEqual(390);
    }
  });

  /** Answers the next open request to `path`, whatever its query. */
  async function reply(opened: OpenedRoute, path: string, body: object, status = 200) {
    await vi.waitFor(() => {
      const [read] = http.match(({ url }) => url.split('?')[0] === path);
      expect(read).toBeDefined();
      read.flush(body, { status, statusText: 'x' });
    });
    await opened.idle();
  }

  /** The page of a service whose application is known, for somebody who may move it. */
  async function renderMovable(moves: string): Promise<OpenedRoute> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [signedInAs('a-person', ['qits:desk']), provideAppRoute()],
    });
    http = TestBed.inject(HttpTestingController);
    await page.viewport(1280, 1200);
    const opened = await openRoute(`/nodes/-/services/${ID}`);
    http.expectOne(SERVICE).flush(await goldenMaster(HEALTHY, 'getService', PROVIDER));
    http.expectOne(`${API}/swarms`).flush(await goldenMaster(HEALTHY, 'listSwarms', PROVIDER));
    await opened.idle();
    await reply(
      opened,
      '/deployments/api/applications',
      await goldenMaster(APPLICATIONS, 'listApplications', 'qits-deployments'),
    );
    await reply(opened, '/deployments/api/deployments', await deployedAsAnswer());
    await reply(opened, '/deployments/api/moves', await movesOfAnswer(moves));
    return opened;
  }

  it('offers a move to another node, and says which node fits (qits-5941)', async () => {
    const opened = await renderMovable('none of them');
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Move to another node' }));
    await opened.idle();
    await reply(
      opened,
      `${API}/nodes`,
      await goldenMaster('nodes, asked by an admin', 'listNodes', PROVIDER),
    );
    for (const node of ['laptop', 'platform', 'spare']) {
      const fits = node === 'spare';
      const answer = await goldenMaster(
        fits
          ? 'a service that can move to another node, only asked, asked for by its name'
          : 'a service that keeps data on its node asked for by its name',
        'moveApplication',
        'qits-deployments',
      );
      http
        .expectOne(({ url, body }) => url.split('?')[0].endsWith('/move') && body?.node === node)
        .flush(answer, { status: fits ? 200 : 409, statusText: 'x' });
      await opened.idle();
    }
    await toTop(opened);
    await expect.element(view.getByText('The service can move there.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('move-choice', { kind: 'DATA' });
  });

  it('open-other-service-copy copy: the old copy leads to the new one (qits-5941)', async () => {
    const opened = await renderMovable('dev-contract-moved');
    await reply(opened, `${API}/services`, await newCopyAnswer());
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('moved', { kind: 'DATA' });
    await follow(
      opened,
      'Open the new copy',
      `/nodes/-/services/${NEW_COPY}`,
      'open-other-service-copy:copy',
    );
  });

  it('says that a service is gone', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute(`/nodes/-/services/${ID}`);
    http.expectOne(SERVICE).flush(await goldenMaster(GONE, 'getService', PROVIDER), {
      status: 404,
      statusText: 'Not Found',
    });
    http.expectOne(`${API}/swarms`).flush(await goldenMaster(HEALTHY, 'listSwarms', PROVIDER));
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent(
        'This service is gone: it was removed, handed back or moved to another node.',
      );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('gone', { kind: 'ERROR' });
  });

  it('open-node-terminal: opens a shell in a running task and shows refusals inline', async () => {
    const opened = await render(HEALTHY);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'bash in task 1' }));
    const refused = http.expectOne(`${API}/nodes/laptop/terminals`);
    refused.flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByText(/Opening a terminal needs/)).toBeVisible();
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toContain(
      'open-node-terminal:refused',
    );
    await toTop(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('terminal-refused', { kind: 'ERROR' });

    await userEvent.click(view.getByRole('button', { name: 'sh in task 1', exact: true }));
    const post = http.expectOne(`${API}/nodes/laptop/terminals`);
    const term = await goldenMaster<{ id: string }>(
      'a node ready for a terminal, asked by an admin',
      'openTerminal',
      PROVIDER,
    );
    post.flush(term);
    await vi.waitFor(() =>
      expect(TestBed.inject(Router).url).toBe(`/nodes/-/terminals/${term.id}?service=${ID}`),
    );
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toContain(
      'open-node-terminal:terminal',
    );
  });

  it('names the roles a read needs', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute(`/nodes/-/services/${ID}`);
    for (const path of [SERVICE, `${API}/swarms`]) {
      http.expectOne(path).flush(null, { status: 403, statusText: 'Forbidden' });
    }
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent('Reading the nodes needs');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });

  it('shows all-tasks and per-task running service logs inline (nodes-76)', async () => {
    const opened = await render(HEALTHY, 1400);
    const view = page.elementLocator(opened.page);

    await userEvent.click(view.getByRole('button', { name: 'Logs of all running tasks' }));
    http
      .expectOne(`${SERVICE}/logs`)
      .flush(await goldenMaster(LOGS_OK, 'getServiceLogs', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('Logs — all running tasks')).toBeVisible();
    await expect.element(view.getByText('listening on :8080')).toBeVisible();
    await toTop(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('service-logs', { kind: 'DATA' });

    const service = await goldenMaster<{ tasks: { id: string }[] }>(
      HEALTHY,
      'getService',
      PROVIDER,
    );
    await userEvent.click(view.getByRole('button', { name: 'Logs of task 1' }));
    http
      .expectOne(`${SERVICE}/logs?task=${service.tasks[0].id}`)
      .flush(await goldenMaster(LOGS_OK, 'getServiceLogs', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('Logs — Task slot 1 on laptop')).toBeVisible();
    await toTop(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('task-logs', { kind: 'DATA' });
  });

  it('shows refusals in the service logs panel (nodes-76)', async () => {
    const opened = await render(HEALTHY, 1400);
    const view = page.elementLocator(opened.page);

    await userEvent.click(view.getByRole('button', { name: 'Logs of all running tasks' }));
    http
      .expectOne(`${SERVICE}/logs`)
      .flush(await goldenMaster(LOGS_OLD_AGENT, 'getServiceLogs', PROVIDER), {
        status: 409,
        statusText: 'Conflict',
      });
    await opened.settled();
    await expect.element(view.getByText(/cannot read service logs yet/)).toBeVisible();
    await toTop(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('service-logs-error', { kind: 'ERROR' });
  });
});
