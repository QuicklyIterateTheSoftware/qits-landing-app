import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { openRoute, provideAppRoute } from '../../../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import { failShadow, GREEN_MIRROR } from '../../../../../../testing/browser/shadow-release';

/** The whole run's pairs, one mirror with a green build. */
const SHADOW_RUN_GREEN = 'a shadow run with a mirrored release request with a green build';

/** The Shadow run page (qits-3380), its reads answered from qits-release's golden masters. */
describe('ShadowRunPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    failShadow(http);
    http.verify();
    await page.viewport(800, 600);
  });

  it('compares the project’s requests in both flows', async () => {
    await page.viewport(1140, 800);
    const opened = await openRoute((project) => `/projects/${project.slug}/releases/shadow`);
    http
      .expectOne('/release/api/shadow/requests')
      .flush(await goldenMaster(SHADOW_RUN_GREEN, 'listShadowPairs', 'qits-release'));
    http
      .expectOne('/release/api/shadow/summary')
      .flush(await goldenMaster(GREEN_MIRROR, 'getShadowSummary', 'qits-release'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByTestId('shadow-pairs')).toMatchTextContent('csa-rr-1');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('shadow-run', { kind: 'DATA' });
  });

  it('says the service could not be read, with Retry', async () => {
    await page.viewport(1140, 800);
    const opened = await openRoute((project) => `/projects/${project.slug}/releases/shadow`);
    failShadow(http);
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('The new release service could not be read.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('shadow-run-failed', { kind: 'DATA' });
  });
});
