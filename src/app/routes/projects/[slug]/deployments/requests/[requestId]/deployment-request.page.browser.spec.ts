import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { leftFor } from '../../../../../../../testing/browser/contracts-bundles';
import { releaseRequestAnswer } from '../../../../../../../testing/browser/release-requests';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { provideTestPlatformOrigins } from '../../../../../../../testing/platform-origins';
import { trailText } from '../../../../../../../testing/browser/trail';

/**
 * Screenshots of one deployment request's page inside the shell (`openRoute`), at the recorded
 * project's slug (qits-projects' "a project exists"; the frame's release requests are
 * none, so the merge tile finds no release request of the version).
 *
 * `getDeploymentRequest` is answered from qits-deployments' golden masters: "a deployment request
 * that deployed" (gate met, its deployment ACTIVE) and "a deployment request held for approval"
 * (held, nothing queued: Approve, Decline and the empty deployment section). The tier's
 * deployments are "the deployments of an environment asked for by its name" (the same application ACTIVE
 * at the same version, in the same tier); on a held page the tier's read fails, so its tile says so and nothing else does. A refusal is a 403 with
 * no body, as the service answers a credential without a deployments role.
 *
 * What a held deployment waits for before it starts by itself (qits-5209) is shown in each state
 * qits-deployments records, and the refusal of a circle in its recorded words. The toggles to choose
 * from are qits-toggles' recorded list.
 */
describe('DeploymentRequestPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        provideTestPlatformOrigins({}, { idp: 'https://idp.qits.example.test' }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  const DEPLOYED = 'a deployment request that deployed';
  const HELD = 'a deployment request held for approval';
  const IN_TIER = 'the deployments of an environment asked for by its name';
  const FREE = 'a held deployment request that can wait for a release request';
  const FREE_FOR_TOGGLE = 'a held deployment request that can wait for a toggle';
  const WAITS_FOR_REQUEST = 'a held deployment request that waits for a release request';
  const WAITS_FOR_OTHER_PROJECT =
    'a held deployment request that waits for a release request of another project';
  const WAITS_FOR_TOGGLE = 'a held deployment request that waits for a toggle';
  const UNREAD = 'a held deployment request whose criterion could not be read';
  const IMPOSSIBLE = 'a held deployment request whose criterion can no longer be met';
  const STARTED = 'a deployment request started by its criterion';
  const TOGGLES = 'a toggle is declared, asked by an admin';
  const CIRCLE = 'a held deployment request that another one waits for';
  const NO_SERVICES = 'a swarm without services, asked by an admin';
  const REQUESTS = '/deployments/api/deployment-requests';

  /** The open reads of `path` (the query aside). */
  const reads = (path: string): TestRequest[] =>
    http
      .match((request) => request.url.split('?')[0] === path && request.method === 'GET')
      .filter((request) => !request.cancelled);

  /** The request `state` recorded. */
  const recorded = async (state: string) =>
    (await goldenMaster(state, 'getDeploymentRequest', 'qits-deployments')) as {
      deploymentRequest: { id: string; version: string; applicationName: string };
    };

  /** Opens the request of `state`, tall enough for the whole page, on a phone too. */
  async function render(state: string) {
    await page.viewport(1140, state === DEPLOYED ? 900 : 1500);
    const { deploymentRequest } = await recorded(state);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/deployments/requests/${deploymentRequest.id}`,
    );
    return { opened, view: page.elementLocator(opened.page), request: deploymentRequest };
  }

  /** The page with the request of `state` answered; the tier's read failing when `tierFails`. */
  async function answered(state: string, tierFails = false) {
    const rendered = await render(state);
    reads(`${REQUESTS}/${rendered.request.id}`)[0]?.flush(
      await goldenMaster(state, 'getDeploymentRequest', 'qits-deployments'),
    );
    await rendered.opened.settled();
    // Which services nodes-control runs, asked for a deployment with a container (qits-5769): none.
    reads('/nodes/api/services')[0]?.flush(
      await goldenMaster(NO_SERVICES, 'listServices', 'nodes-control'),
    );
    const [tier] = reads('/deployments/api/deployments');
    if (tierFails) tier?.flush(null, { status: 503, statusText: 'Service Unavailable' });
    else tier?.flush(await goldenMaster(IN_TIER, 'listDeployments', 'qits-deployments'));
    await rendered.opened.settled();
    return rendered;
  }

  it.each(['deployed', 'shell menus'])(
    'shows a deployed version running in its tier, its gate and its deployment (%s)',
    async (picture) => {
      const { opened, view, request } = await answered(DEPLOYED);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent(`${request.version} · ${request.applicationName}`);
      const flow = view.getByRole('list', { name: 'How far this version got' });
      await expect.element(flow).toMatchTextContent(`Released ${request.version}`);
      await expect.element(flow).toMatchTextContent('Running in contract-00000001');
      await expect.element(flow).toMatchTextContent('no release request carries this version');
      await expect.element(view).toMatchTextContent('Gate met');
      await expect.element(view).toMatchTextContent('Active');
      await expect.poll(trailText).toBe(`Qits›${opened.project.name ?? opened.project.slug}`);
      await expect
        .element(
          page
            .getByRole('navigation', { name: 'qits' })
            .getByRole('link', { name: 'Requests', exact: true }),
        )
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(view.getByRole('link', { name: '← Deployment requests' }))
        .not.toHaveAttribute('aria-current');
      if (picture === 'deployed') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('deployed', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'deployed');
      }
    },
  );

  it('opens the containers of the version that ended', async () => {
    const { opened } = await answered(DEPLOYED);
    await page.viewport(1140, 1500);
    const ended = opened.page.querySelector('app-use-figures details')!;
    await userEvent.click(ended.querySelector('summary')!);
    await commands.parkPointer();
    expect(ended.hasAttribute('open')).toBe(true);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('ended-containers-open', { kind: 'DATA' });
  });

  it('offers Approve and Decline on a held request, which queued no deployment', async () => {
    const { opened, view } = await answered(HELD, true);
    await expect.element(view).toMatchTextContent('Held for manual deployment');
    await expect.element(view.getByRole('button', { name: 'Approve' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Decline' })).toBeVisible();
    await expect
      .element(view)
      .toMatchTextContent('A decline is final — the release request ends WITHDRAWN.');
    await expect.element(view).toMatchTextContent('No deployment was queued for this request.');
    await expect
      .element(view.getByRole('list', { name: 'How far this version got' }))
      .toMatchTextContent('the tier’s deployments could not be read');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('held', { kind: 'DATA' });
  });

  it('opens the held request’s release request reference popover', async () => {
    const { opened, view } = await answered(HELD, true);
    const trigger = opened.page.querySelector<HTMLButtonElement>('qits-rr-ref button')!;
    const qualifiedId = trigger.textContent!.trim();
    const preview = await releaseRequestAnswer('awaitingApproval');
    await userEvent.click(page.elementLocator(trigger));
    await expect
      .poll(() =>
        http
          .match(`/release/api/release-requests/${qualifiedId}`)
          .map((call) => call.flush(preview)),
      )
      .toHaveLength(1);
    await opened.settled();
    await expect.element(view.getByRole('tooltip')).toMatchTextContent('awaiting approval');
    await expect.element(page.elementLocator(opened.frame)).toMatchScreenshot('held-rr-ref-open', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: "the popover's widths are release-request-ref.browser.spec.ts's",
    });
  });

  /** The part of the page about the automatic start. */
  const autoStart = (view: ReturnType<typeof page.elementLocator>) =>
    view.getByRole('group', { name: 'Automatic start' });

  const shoot = (opened: OpenedRoute, name: string) =>
    expect.element(page.elementLocator(opened.frame)).toMatchScreenshot(name, { kind: 'DATA' });

  /** The one open request to the door of the automatic start. */
  const setRequest = (id: string) => http.expectOne(`${REQUESTS}/${id}/auto-resolve`);

  it('says which release request a held deployment waits for, and Approve stays', async () => {
    const { opened, view, request } = await answered(WAITS_FOR_REQUEST, true);
    const part = autoStart(view);
    await expect
      .element(part)
      .toMatchTextContent('Starts by itself when release request qprgs-rr-203 is FINALIZED.');
    await expect.element(part).toMatchTextContent('Set by an-operator · 1 Jan 2026 00:00:00Z');
    await expect.element(view).toMatchTextContent('Held, starts by itself');
    await expect.element(view.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await expect.element(view.getByRole('button', { name: 'Decline' })).toBeEnabled();
    await shoot(opened, 'waits-for-release-request');

    await part.getByRole('button', { name: 'Remove' }).click();
    await opened.idle();
    setRequest(request.id).flush(
      await goldenMaster(WAITS_FOR_REQUEST, 'removeAutoResolve', 'qits-deployments'),
    );
    await opened.settled();
    await expect.element(part.getByRole('textbox', { name: 'Release request' })).toBeVisible();
    await expect.element(part).toHaveFocus();
  });

  it('names the project of a release request of another project, and opens it there', async () => {
    const { opened, view } = await answered(WAITS_FOR_OTHER_PROJECT, true);
    await expect
      .element(autoStart(view))
      .toMatchTextContent(
        'Starts by itself when release request shop-web-rr-12 in shop is FINALIZED.',
      );
    await expect
      .element(autoStart(view).getByRole('link', { name: 'shop-web-rr-12' }))
      .toHaveAttribute('href', '/releases/requests/shop-web-rr-12');
    await shoot(opened, 'waits-for-another-project');
  });

  it.each([360, 390])(
    'cuts nothing off on a phone %i px wide, the heading least of all',
    async (width) => {
      const { opened, view } = await answered(WAITS_FOR_REQUEST, true);
      await page.viewport(width, 844);
      await opened.idle();
      const heading = view.getByRole('heading', { level: 1 }).element() as HTMLElement;
      // The bar the button is in: its background hides what it covers.
      const actions = opened.page.querySelector('[data-page-actions]')!;
      /** Each drawn line of the heading: inside the window, and not under the bar. */
      const check = () => {
        const bar = actions.getBoundingClientRect();
        expect(bar.width).toBeGreaterThan(0);
        const range = document.createRange();
        range.selectNodeContents(heading);
        const lines = [...range.getClientRects()].filter((line) => line.width > 0);
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) {
          expect(line.right).toBeLessThanOrEqual(width);
          // A line's box is a little taller than its text: 4 px of overlap are empty.
          const beside = line.bottom > bar.top + 4 && line.top < bar.bottom - 4;
          if (beside) expect(line.right).toBeLessThanOrEqual(bar.left);
        }
      };
      expect(heading.textContent?.trim()).toMatch(/^2026\.\d{4}\.\d{6} · /);
      check();
      // The longest application name in use, which no recording has.
      heading.textContent = '2026.1224.101507 · qits-network-access-goservice';
      check();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    },
  );

  it('says which toggle a held deployment waits for', async () => {
    const { opened, view } = await answered(WAITS_FOR_TOGGLE, true);
    await expect
      .element(autoStart(view))
      .toMatchTextContent('Starts by itself when toggle new-ui is true.');
    await expect.element(autoStart(view)).toMatchTextContent('Rules for single users do not count');
    await shoot(opened, 'waits-for-toggle');
  });

  it('says why the last try failed while it goes on waiting', async () => {
    const { opened, view } = await answered(UNREAD, true);
    await expect
      .element(autoStart(view))
      .toMatchTextContent(
        'The last try failed: release request qprgs-rr-203 could not be read: qits-release answered 503. It is tried again by itself.',
      );
    await shoot(opened, 'last-try-failed');
  });

  it('says why it can no longer start by itself, and offers the form', async () => {
    const { opened, view } = await answered(IMPOSSIBLE, true);
    await expect
      .element(autoStart(view))
      .toMatchTextContent(
        'It can no longer start by itself: release request qprgs-rr-203 was withdrawn.',
      );
    await expect
      .element(autoStart(view).getByRole('button', { name: 'Set automatic start' }))
      .toBeVisible();
    await shoot(opened, 'can-no-longer-start-by-itself');
  });

  it('says that it started by itself, in place of who approved it', async () => {
    const { opened, view } = await answered(STARTED);
    await expect
      .element(autoStart(view))
      .toMatchTextContent('Started by itself: release request qprgs-rr-203 is FINALIZED');
    await expect.element(view).not.toMatchTextContent('Approved by');
    await shoot(opened, 'started-by-itself');
  });

  it('waits for a toggle chosen from the list, with the keyboard alone', async () => {
    const { opened, view, request } = await answered(FREE, true);
    const part = autoStart(view);
    (
      part.getByRole('radio', { name: 'a release request is FINALIZED' }).element() as HTMLElement
    ).focus();
    await userEvent.keyboard('{ArrowDown}');
    await opened.idle();
    http
      .expectOne('/toggles/api/toggles')
      .flush(await goldenMaster(TOGGLES, 'getToggles', 'qits-toggles'));
    await opened.settled();
    await part.getByRole('combobox', { name: 'Toggle' }).selectOptions('toggles-smoke');
    await shoot(opened, 'toggle-chosen');
    part.getByRole('button', { name: 'Set automatic start' }).element().focus();
    await userEvent.keyboard('{Enter}');
    await opened.idle();
    const set = setRequest(request.id);
    expect(set.request.body).toEqual({ toggle: 'toggles-smoke', value: true });
    set.flush(await goldenMaster(FREE_FOR_TOGGLE, 'setAutoResolve', 'qits-deployments'));
    await opened.settled();
    await expect.element(part).toMatchTextContent('Starts by itself when toggle new-ui is true.');
    await expect.element(part).toHaveFocus();
  });

  it('keeps the release request possible when the toggles may not be read', async () => {
    const { opened, view } = await answered(FREE, true);
    const part = autoStart(view);
    await part.getByRole('radio', { name: 'a toggle has a value' }).click();
    await opened.idle();
    http.expectOne('/toggles/api/toggles').flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect
      .element(part.getByRole('alert'))
      .toMatchTextContent(
        'You may not read the toggles with this sign-in. You can still choose a release request.',
      );
    await shoot(opened, 'toggles-refused');
    await part.getByRole('radio', { name: 'a release request is FINALIZED' }).click();
    await expect.element(part.getByRole('textbox', { name: 'Release request' })).toBeEnabled();
  });

  it('shows a refusal in the service’s own words, and nothing moves while it is sent', async () => {
    const { opened, view, request } = await answered(FREE, true);
    const part = autoStart(view);
    await part.getByRole('textbox', { name: 'Release request' }).fill('qprgs-rr-203');
    const height = () => part.element().getBoundingClientRect().height;
    const before = height();
    await userEvent.keyboard('{Enter}');
    await opened.idle();
    await expect.element(part.getByRole('button', { name: 'Set automatic start' })).toBeDisabled();
    expect(height()).toBe(before);
    const refusal = (await goldenMaster(CIRCLE, 'setAutoResolve', 'qits-deployments')) as {
      message: string;
    };
    setRequest(request.id).flush(refusal, { status: 409, statusText: 'Conflict' });
    await opened.idle();
    // A 409 may mean that it is no longer held: the page reads the request again.
    reads(`${REQUESTS}/${request.id}`)[0]?.flush(
      await goldenMaster(FREE, 'getDeploymentRequest', 'qits-deployments'),
    );
    await opened.settled();
    await expect.element(part.getByRole('alert')).toHaveTextContent(refusal.message);
    await expect
      .element(part.getByRole('textbox', { name: 'Release request' }))
      .toHaveValue('qprgs-rr-203');
    await shoot(opened, 'automatic-start-refused');
  });

  it('open-auto-resolve-condition releaseRequest: the release request opens its page', async () => {
    const { opened, view } = await answered(WAITS_FOR_REQUEST, true);
    await autoStart(view).getByRole('link', { name: 'qprgs-rr-203' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-auto-resolve-condition:releaseRequest',
    ]);
    // The release request's own project, not the open one.
    expect(TestBed.inject(Router).url).toBe('/releases/requests/qprgs-rr-203');
  });

  it('open-auto-resolve-condition toggle: the toggle opens its page', async () => {
    const { opened, view } = await answered(WAITS_FOR_TOGGLE, true);
    await autoStart(view).getByRole('link', { name: 'new-ui' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-auto-resolve-condition:toggle',
    ]);
    expect(TestBed.inject(Router).url).toBe('/toggles/new-ui');
  });

  it('reads the request again on Refresh', async () => {
    const { opened, view, request } = await answered(DEPLOYED);
    await view.getByRole('button', { name: 'Refresh' }).click();
    await opened.idle();
    reads(`${REQUESTS}/${request.id}`)[0]?.flush(
      await goldenMaster(DEPLOYED, 'getDeploymentRequest', 'qits-deployments'),
    );
    reads('/deployments/api/deployments')[0]?.flush(
      await goldenMaster(IN_TIER, 'listDeployments', 'qits-deployments'),
    );
    await opened.settled();
  });

  it.each(['loading', 'refused'])(
    'marks the page as loading, then says who may read deployment requests (%s)',
    async (picture) => {
      const { opened, view, request } = await render(DEPLOYED);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      reads(`${REQUESTS}/${request.id}`)[0]?.flush(null, { status: 403, statusText: 'Forbidden' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent(
          'Reading deployment requests needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk, qits:agent or qits:system.',
        );
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
    },
  );

  it('says when no deployment request has the id', async () => {
    const { opened, view, request } = await render(DEPLOYED);
    reads(`${REQUESTS}/${request.id}`)[0]?.flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await expect.element(view).toMatchTextContent(`No deployment request ${request.id}.`);
  });

  it('offers Retry when the read fails, and reads again', async () => {
    const { opened, view, request } = await render(DEPLOYED);
    reads(`${REQUESTS}/${request.id}`)[0]?.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('This deployment request could not be read.');
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.idle();
    reads(`${REQUESTS}/${request.id}`)[0]?.flush(
      await goldenMaster(DEPLOYED, 'getDeploymentRequest', 'qits-deployments'),
    );
    await opened.settled();
    reads('/nodes/api/services')[0]?.flush(
      await goldenMaster(NO_SERVICES, 'listServices', 'nodes-control'),
    );
    reads('/deployments/api/deployments')[0]?.flush(
      await goldenMaster(IN_TIER, 'listDeployments', 'qits-deployments'),
    );
    await opened.settled();
    await expect.element(view).toMatchTextContent('Gate met');
  });

  it('leave-deployment-request list: “← Deployment requests” opens the list', async () => {
    const { opened, view } = await answered(DEPLOYED);
    await view.getByRole('link', { name: '← Deployment requests' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'leave-deployment-request:list',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/deployments/requests`,
    );
  });
});
