import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of one metric rule's page (qits-3215) inside the shell (`openRoute`), at the
 * recorded project's slug (qits-projects' "a project exists").
 *
 * `getMetricRule` is answered from qits-observability's golden masters, "metric rules of a deployed
 * repository": `latency-p95` of `qits-example-service`, CRIT and warming up, warn 0.5 and crit 1,
 * its transitions (none → NO_DATA → CRIT) and its points (two NO_DATA, then CRIT at 1.275). The
 * recording freezes every instant to one, so the chart spaces the points by their order. No
 * recording holds an open issue or a 404: those are the plain spec's. The address
 * qits-observability writes into its ISSUEs, the project's id in place of its slug, is opened too:
 * the section's guard replaces it. Every test skips itself until the
 * `@qits/observability-golden-masters` pin records the state.
 */
describe('ObservabilityRulePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const RULES_STATE = 'metric rules of a deployed repository';
  const OBS = 'qits-observability';
  const PATH = 'observability/rules/00000000-0000-4000-8000-0000000000a1/latency-p95';
  const RULE = '/observability/api/rules/00000000-0000-4000-8000-0000000000a1/latency-p95';

  const recorded = () =>
    goldenMaster(RULES_STATE, 'getMetricRule', OBS).then(
      () => true,
      () => false,
    );

  const reads = (): TestRequest[] =>
    http.match((request) => request.url.split('?')[0] === RULE).filter((r) => !r.cancelled);

  /** Answers the one open rule read with the recorded rule. */
  async function answerRule() {
    const open = reads();
    expect(open).toHaveLength(1);
    expect(new URL(open[0].request.urlWithParams, 'http://x').search).toBe('');
    open[0].flush(await goldenMaster(RULES_STATE, 'getMetricRule', OBS));
  }

  it('shows the rule, its value over time against WARN and CRIT, and its transitions', async (context) => {
    if (!(await recorded())) context.skip();
    await page.viewport(1140, 1100);
    const opened = await openRoute((project) => `/projects/${project.slug}/${PATH}`);
    await answerRule();
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'invoices p95 latency' })).toBeVisible();
    await expect.element(view).toMatchTextContent('Warming up');
    await expect.element(view.getByRole('img', { name: /^invoices p95 latency: / })).toBeVisible();
    await expect
      .element(view.getByRole('region', { name: 'Transitions' }))
      .toMatchTextContent('no data→CRIT');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loaded', { kind: 'DATA' });
    await shootShellMenus(opened, 'loaded');
  });

  it('answers the address qits-observability’s issues link, the project’s id in place of its slug', async (context) => {
    if (!(await recorded())) context.skip();
    const opened = await openRoute((project) => `/projects/${project.slug}/observability/rules`);
    for (const read of http.match((r) => r.url.split('?')[0] === '/observability/api/rules')) {
      read.flush(await goldenMaster(RULES_STATE, 'listMetricRules', OBS));
    }
    const router = TestBed.inject(Router);
    void router.navigateByUrl(`/projects/${opened.project.id}/${PATH}`);
    // The guard reads the project list, which the frame's reads answer.
    await opened.settled();
    expect(router.url).toBe(`/projects/${opened.project.slug}/${PATH}`);
    await answerRule();
    await opened.settled();
    await expect
      .element(
        page.elementLocator(opened.page).getByRole('heading', { name: 'invoices p95 latency' }),
      )
      .toBeVisible();
  });
});
