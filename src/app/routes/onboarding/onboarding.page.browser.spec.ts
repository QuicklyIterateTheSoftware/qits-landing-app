import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';

const ONBOARDING = 'qits-onboarding';
const NO_TOKENS = 'no onboarding tokens';
const ACTIVE = 'an active device token';

const TOKENS = '/onboarding/api/tokens';
const AUDIT = '/onboarding/api/audit';

/**
 * Screenshots of the Onboarding page inside the shell (`openRoute`), with no project open. Every
 * answer is qits-onboarding's golden master: "an active device token" (one ACTIVE device token and
 * its MINT), "no onboarding tokens" (both lists empty, and the DEVICE token Mint answers); a 403 is
 * a status only. A DEVICE token is minted for the qits app by default, whose answer is the
 * two-step wizard (install the app from the public download, then enroll it); the WireGuard app's
 * is the plain card.
 */
describe('OnboardingPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        // The public host's page origin, so the wizard's install step has a download to offer;
        // provided after provideAppRoute's, which names idp and artifacts only.
        provideTestPlatformOrigins(
          {},
          {
            idp: 'https://idp.qits.example.test',
            artifacts: 'https://registry.qits.example.test',
            public: 'https://public.qits.example.test',
          },
        ),
      ],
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

  /** Mints "laptop" with the form as it stands, and answers the mint and the reads after it. */
  async function mintLaptop(opened: OpenedRoute) {
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Label' }), 'laptop');
    await userEvent.click(view.getByRole('button', { name: 'Mint', exact: true }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: TOKENS })
      .flush(await goldenMaster(NO_TOKENS, 'mintToken', ONBOARDING), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    http.expectOne(TOKENS).flush(await goldenMaster(ACTIVE, 'listTokens', ONBOARDING));
    http.expectOne(AUDIT).flush(await goldenMaster(ACTIVE, 'listAudit', ONBOARDING));
    await opened.settled();
  }

  it('walks a qits app’s DEVICE token through installing the app (step 1 of 2)', async () => {
    const opened = await render(NO_TOKENS);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('radio', { name: 'qits app' })).toBeChecked();
    await mintLaptop(opened);
    await expect.element(view).toMatchTextContent('Step 1 of 2');
    await expect.element(view.getByRole('heading', { name: 'Install the qits app' })).toBeVisible();
    await expect
      .element(view.getByRole('img', { name: 'Download link of the qits app' }))
      .toBeVisible();
    await expect.element(view.getByRole('button', { name: 'I have the app' })).toBeVisible();
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('minted-qits-app-install', { kind: 'DATA' });
  });

  it('walks a qits app’s DEVICE token on to enrolling the app (step 2 of 2)', async () => {
    const opened = await render(NO_TOKENS);
    const view = page.elementLocator(opened.page);
    await mintLaptop(opened);
    await userEvent.click(view.getByRole('button', { name: 'I have the app' }));
    await opened.settled();
    await expect.element(view).toMatchTextContent('Step 2 of 2');
    await expect.element(view.getByRole('heading', { name: 'Enroll the app' })).toBeVisible();
    await expect.element(view.getByRole('img', { name: 'Redeem page of laptop' })).toBeVisible();
    await expect.element(view).toMatchTextContent('In the qits app, tap Scan and scan this code.');
    await expect.element(view.getByRole('button', { name: 'Back' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Done' })).toBeVisible();
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('minted-qits-app-enroll', { kind: 'DATA' });
  });

  it('shows a WireGuard app’s minted DEVICE token once: its QR code, line, page and token', async () => {
    const opened = await render(NO_TOKENS);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('radio', { name: 'WireGuard app' }));
    await userEvent.fill(view.getByRole('textbox', { name: 'Label' }), 'laptop');
    await userEvent.click(view.getByRole('button', { name: 'Mint', exact: true }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: TOKENS })
      .flush(await goldenMaster(NO_TOKENS, 'mintToken', ONBOARDING), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    // The mint reads the tokens and the audit again, so its row and its MINT show.
    http.expectOne(TOKENS).flush(await goldenMaster(ACTIVE, 'listTokens', ONBOARDING));
    http.expectOne(AUDIT).flush(await goldenMaster(ACTIVE, 'listAudit', ONBOARDING));
    await opened.settled();
    await expect.element(view.getByRole('img', { name: 'Redeem page of laptop' })).toBeVisible();
    await expect.element(view).toMatchTextContent('or scan with the qits app');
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
