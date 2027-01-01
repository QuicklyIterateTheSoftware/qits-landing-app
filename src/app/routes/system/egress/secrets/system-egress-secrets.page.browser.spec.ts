import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

const EGRESS = 'qits-egress';
const TRACKED = 'egress secrets are tracked';
const EMPTY = 'no grant table is held';

const LIST_URL = '/egress/api/secrets';
const TEST_HETZNER_URL = '/egress/api/secrets/HETZNER_DNS/test';
const PATH = '/system/egress/secrets';

/**
 * Screenshots of the System section's Egress secrets page (qits-5777, qits-6076) inside the shell
 * (`openRoute`), with no project open, answered with qits-egress's recordings: "egress secrets are
 * tracked" (`secrets`: all three sections — grant secrets `HETZNER_DNS` and
 * `PROJECT_QITS_GITHUB_BACKUP`, managed harness OAuth logins `AGY_OAUTH` and `CLAUDE_OAUTH`, and
 * OAuth client secrets `AGY_CLIENT_ID` and `AGY_CLIENT_SECRET`) and "no grant table is held"
 * (`empty`: inline empty grant table notice alongside the four unconfigured OAuth/client entries).
 * Also covers `#PROJECT_QITS_GITHUB_BACKUP` and `#CLAUDE_OAUTH` fragment highlighting, phone
 * (`390 px`) and desktop (`1140 px`) zero-overflow checks, `/agent-configuration` navigation
 * (`open-egress-secret-agent-configuration:open`), loading (`loading`), read error
 * (`unavailable`), and both outcomes of `test-egress-secret` (`tested` and `test-refused`).
 */
describe('SystemEgressSecretsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function open(url = PATH): Promise<OpenedRoute> {
    await page.viewport(1140, 1000);
    return openRoute(url);
  }

  const read = (): TestRequest =>
    http.expectOne((request) => request.method === 'GET' && request.url === LIST_URL);

  async function answer(opened: OpenedRoute, state: string) {
    read().flush(await goldenMaster(state, 'listEgressSecrets', EGRESS));
    await opened.settled();
  }

  async function render(state: string, url = PATH) {
    const opened = await open(url);
    await answer(opened, state);
    return { opened, view: page.elementLocator(opened.page) };
  }

  /**
   * Lets navigation started by an exit finish and answers reads of the destination route with 404:
   * the destination page is its own spec's.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const openReqs = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of openReqs) {
        request.flush(null, { status: 404, statusText: 'Not Found' });
      }
      quiet = openReqs.length ? 0 : quiet + 1;
    }
  }

  const frame = (opened: OpenedRoute) => page.elementLocator(opened.frame);
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['secrets', 'shell menus'])(
    'show-egress-secrets: lists grant secrets, managed harness OAuth logins, and OAuth client secrets (%s)',
    async (picture) => {
      const { opened, view } = await render(TRACKED);
      await expect
        .element(view.getByRole('heading', { name: 'Egress secrets', exact: true }))
        .toBeVisible();
      await expect
        .element(view.getByRole('heading', { name: 'Grant secrets', exact: true }))
        .toBeVisible();
      await expect
        .element(view.getByRole('heading', { name: 'Managed harness OAuth logins', exact: true }))
        .toBeVisible();
      await expect
        .element(view.getByRole('heading', { name: 'OAuth client secrets', exact: true }))
        .toBeVisible();

      await expect.element(view).toMatchTextContent('6 secrets, 1 refused');
      await expect.element(view).toMatchTextContent('HETZNER_DNS');
      await expect.element(view).toMatchTextContent('PROJECT_QITS_GITHUB_BACKUP');
      await expect.element(view).toMatchTextContent('qits-42');
      await expect.element(view).toMatchTextContent('All repositories');
      await expect
        .element(view)
        .toMatchTextContent('qits egress secrets set GITHUB_BACKUP --project qits');
      await expect.element(view).toMatchTextContent('AGY_OAUTH');
      await expect.element(view).toMatchTextContent('agent@example.test');
      await expect.element(view).toMatchTextContent('CLAUDE_OAUTH');
      await expect.element(view).toMatchTextContent('api.anthropic.com');
      await expect.element(view).toMatchTextContent('AGY_CLIENT_ID');
      await expect.element(view).toMatchTextContent('QITS_EGRESS_AGY_CLIENT_SECRET');

      // Desktop 1140px zero horizontal overflow check.
      expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1140);

      const navigation = frame(opened).getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Egress secrets', exact: true }))
        .toHaveAttribute('aria-current', 'page');

      if (picture === 'secrets') {
        await expect.element(frame(opened)).toMatchScreenshot('secrets', { kind: 'DATA' });
        await view.getByRole('button', { name: 'qits-42', exact: true }).click();
        await commands.parkPointer();
        await expect.element(frame(opened)).toMatchScreenshot('work-item-popover-open', {
          kind: 'DATA',
          viewports: ['DESKTOP'],
          reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
        });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'egress-secrets');
      }
    },
  );

  it('fits a 390px phone viewport without horizontal overflow', async () => {
    await page.viewport(390, 844);
    const opened = await openRoute(PATH);
    await answer(opened, TRACKED);
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('highlights the secret named by the URL fragment', async () => {
    const { opened } = await render(TRACKED, `${PATH}#PROJECT_QITS_GITHUB_BACKUP`);
    const card = opened.page.querySelector('#PROJECT_QITS_GITHUB_BACKUP');
    expect(card?.getAttribute('data-targeted')).toBe('true');
    await expect.element(frame(opened)).toMatchScreenshot('targeted', { kind: 'DATA' });
  });

  it('highlights a managed harness OAuth secret targeted by the URL fragment', async () => {
    const { opened } = await render(TRACKED, `${PATH}#CLAUDE_OAUTH`);
    const card = opened.page.querySelector('#CLAUDE_OAUTH');
    expect(card?.getAttribute('data-targeted')).toBe('true');
  });

  it('open-egress-secret-agent-configuration open: managed harness OAuth link opens /agent-configuration', async () => {
    const { opened } = await render(TRACKED);
    const claude = page.elementLocator(opened.page.querySelector('#CLAUDE_OAUTH') as HTMLElement);
    const link = claude.getByRole('link', { name: 'Manage in Agent configuration' });
    await expect.element(link).toHaveAttribute('href', '/agent-configuration');
    await link.click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-egress-secret-agent-configuration:open']);
    expect(TestBed.inject(Router).url).toBe('/agent-configuration');
  });

  it('show-egress-secrets: shows the inline empty grant notice alongside unconfigured OAuth and client sections', async () => {
    const { opened, view } = await render(EMPTY);
    await expect
      .element(view.getByRole('status'))
      .toMatchTextContent('No egress secrets are declared in the current grant table.');
    await expect.element(view).toMatchTextContent('AGY_OAUTH');
    await expect.element(view).toMatchTextContent('CLAUDE_OAUTH');
    await expect.element(view).toMatchTextContent('AGY_CLIENT_ID');
    await expect.element(view).toMatchTextContent('AGY_CLIENT_SECRET');
    await expect.element(frame(opened)).toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'unavailable'])(
    'marks the page as loading, then says the secrets could not be read, with Retry (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect.element(frame(opened)).toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read().flush(null, { status: 503, statusText: 'Service Unavailable' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('The egress secrets could not be read.');
      if (picture === 'unavailable') {
        await expect.element(frame(opened)).toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
      await view.getByRole('button', { name: 'Retry' }).click();
      await opened.idle();
      await answer(opened, EMPTY);
      await expect
        .element(view.getByRole('status'))
        .toMatchTextContent('No egress secrets are declared in the current grant table.');
    },
  );

  it('test-egress-secret tested: Test stored secret probes the target and shows acceptance', async () => {
    const { opened, view } = await render(TRACKED);
    const hetzner = page.elementLocator(opened.page.querySelector('#HETZNER_DNS') as HTMLElement);
    await hetzner.getByRole('button', { name: 'Test stored secret' }).click();
    await opened.settled();
    const sent = http.expectOne(
      (request) => request.method === 'POST' && request.url === TEST_HETZNER_URL,
    );
    expect(sent.request.body).toEqual({ stored: true });
    sent.flush(await goldenMaster(TRACKED, 'testEgressSecret', EGRESS));
    await opened.settled();
    await answer(opened, TRACKED);
    expect(reached()).toEqual(['test-egress-secret:tested']);
    await expect.element(view).toMatchTextContent('Accepted (HTTP 200)');
    await expect.element(frame(opened)).toMatchScreenshot('tested', { kind: 'DATA' });
  });

  it('test-egress-secret refused: a 403 refusal names the admin roles', async () => {
    const { opened, view } = await render(TRACKED);
    const hetzner = page.elementLocator(opened.page.querySelector('#HETZNER_DNS') as HTMLElement);
    await hetzner.getByRole('button', { name: 'Test stored secret' }).click();
    await opened.settled();
    http
      .expectOne((request) => request.method === 'POST' && request.url === TEST_HETZNER_URL)
      .flush({ error: 'forbidden' }, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    expect(reached()).toEqual(['test-egress-secret:refused']);
    await expect.element(view.getByRole('alert')).toMatchTextContent('qits:admin');
    await expect.element(frame(opened)).toMatchScreenshot('test-refused', { kind: 'ERROR' });
  });
});
