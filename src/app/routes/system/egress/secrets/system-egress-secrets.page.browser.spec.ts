import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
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
 * Screenshots of the System section's Egress secrets page (qits-5777) inside the shell
 * (`openRoute`), with no project open, answered with qits-egress's recordings: "egress secrets are
 * tracked" (`secrets`: `HETZNER_DNS` OK and `PROJECT_QITS_GITHUB_BACKUP` REFUSED with open issue
 * `qits-42`, prefilled GitHub link, "All repositories" note, and CLI commands) and "no grant table
 * is held" (`empty`). Also covers `#PROJECT_QITS_GITHUB_BACKUP` fragment highlight (`targeted`),
 * loading (`loading`), read error (`unavailable`), and both outcomes of `test-egress-secret`
 * (`tested` and `test-refused`).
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

  const frame = (opened: OpenedRoute) => page.elementLocator(opened.frame);
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['secrets', 'shell menus'])(
    'show-egress-secrets: lists tracked secrets with status, open issue, prefilled token link and CLI command (%s)',
    async (picture) => {
      const { opened, view } = await render(TRACKED);
      await expect
        .element(view.getByRole('heading', { name: 'Egress secrets', exact: true }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('HETZNER_DNS');
      await expect.element(view).toMatchTextContent('PROJECT_QITS_GITHUB_BACKUP');
      await expect.element(view).toMatchTextContent('qits-42');
      await expect.element(view).toMatchTextContent('All repositories');
      await expect
        .element(view)
        .toMatchTextContent('qits egress secrets set GITHUB_BACKUP --project qits');

      const navigation = frame(opened).getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Egress secrets', exact: true }))
        .toHaveAttribute('aria-current', 'page');

      if (picture === 'secrets') {
        await expect.element(frame(opened)).toMatchScreenshot('secrets', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'egress-secrets');
      }
    },
  );

  it('highlights the secret named by the URL fragment', async () => {
    const { opened } = await render(TRACKED, `${PATH}#PROJECT_QITS_GITHUB_BACKUP`);
    const card = opened.page.querySelector('#PROJECT_QITS_GITHUB_BACKUP');
    expect(card?.getAttribute('data-targeted')).toBe('true');
    await expect.element(frame(opened)).toMatchScreenshot('targeted', { kind: 'DATA' });
  });

  it('show-egress-secrets: says when no egress secrets are declared', async () => {
    const { opened, view } = await render(EMPTY);
    await expect
      .element(view.getByRole('status'))
      .toMatchTextContent('No egress secrets are declared in the current grant table.');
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
