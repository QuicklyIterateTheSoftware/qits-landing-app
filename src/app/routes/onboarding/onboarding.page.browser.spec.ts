import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';

const ONBOARDING = 'qits-onboarding';
const NO_TOKENS = 'no onboarding tokens';
const ACTIVE = 'an active device token';

const TOKENS = '/onboarding/api/tokens';
const AUDIT = '/onboarding/api/audit';

/**
 * Screenshots of the Onboarding page inside the shell (`openRoute`), with no project open. Every
 * answer is qits-onboarding's golden master: "an active device token" (one ACTIVE device token and
 * its MINT), "no onboarding tokens" (both lists empty), "a target registered in qits-system" (the
 * TARGET token Mint answers); a 403 is a status only.
 */
describe('OnboardingPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideAppRoute()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Opens the page and answers its two reads with `state`'s recordings. */
  async function render(state: string): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const opened = await openRoute('/onboarding');
    http.expectOne(TOKENS).flush(await goldenMaster(state, 'listTokens', ONBOARDING));
    http.expectOne(AUDIT).flush(await goldenMaster(state, 'listAudit', ONBOARDING));
    await opened.settled();
    return opened;
  }

  /** Makes the viewport tall enough for the whole page, measured at the phone's width. */
  async function fitWholePage(opened: OpenedRoute) {
    const width = window.innerWidth;
    await page.viewport(390, 844);
    await opened.settled();
    const height = opened.frame.scrollHeight;
    await page.viewport(width, Math.max(height, 900) + 40);
    await opened.settled();
  }

  it.each(['loaded', 'shell menus'])('lists the tokens and the audit (%s)', async (picture) => {
    const opened = await render(ACTIVE);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('table', { name: 'Tokens' })).toMatchTextContent('laptop');
    await expect.element(view.getByRole('table', { name: 'Audit' })).toMatchTextContent('MINT');
    await expect.element(view.getByRole('button', { name: 'Revoke' })).toBeVisible();
    await fitWholePage(opened);
    if (picture === 'loaded') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('loaded', { kind: 'DATA' });
    }
    if (picture === 'shell menus') {
      await shootShellMenus(opened, 'loaded');
    }
  });

  it('says no token is minted and nothing is audited yet', async () => {
    const opened = await render(NO_TOKENS);
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('No token minted yet.');
    await expect.element(view).toMatchTextContent('Nothing audited yet.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('shows a minted token once: its QR code, line, page and token', async () => {
    const opened = await render(NO_TOKENS);
    const view = page.elementLocator(opened.page);
    // By its form name: a select's accessible name holds its options, and the filters have such too.
    const select = (name: string) =>
      opened.page.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
    await userEvent.selectOptions(select('kind'), 'TARGET');
    await opened.settled();
    http
      .expectOne('/system/api/targets')
      .flush(await goldenMaster('a declared target', 'listTargets', 'qits-system'));
    await opened.settled();
    await userEvent.fill(view.getByRole('textbox', { name: 'Label' }), 'lab');
    await userEvent.selectOptions(select('target'), 'lab');
    await userEvent.click(view.getByRole('button', { name: 'Mint', exact: true }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: TOKENS })
      .flush(await goldenMaster('a target registered in qits-system', 'mintToken', ONBOARDING), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    // The mint reads the tokens and the audit again, so its row and its MINT show.
    http.expectOne(TOKENS).flush(await goldenMaster(ACTIVE, 'listTokens', ONBOARDING));
    http.expectOne(AUDIT).flush(await goldenMaster(ACTIVE, 'listAudit', ONBOARDING));
    await opened.settled();
    await expect.element(view.getByRole('img', { name: 'Redeem page of lab' })).toBeVisible();
    await expect.element(view).toMatchTextContent('This token is shown once and stored nowhere');
    await expect.element(view.getByRole('button', { name: 'Done' })).toBeVisible();
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('minted', { kind: 'DATA' });
  });

  it('says the read roles when the credential may not read', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute('/onboarding');
    http.expectOne(TOKENS).flush(null, { status: 403, statusText: 'Forbidden' });
    http.expectOne(AUDIT).flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('alert').first())
      .toHaveTextContent('Reading onboarding tokens needs qits:admin, qits:system or qits:agent.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });
});
