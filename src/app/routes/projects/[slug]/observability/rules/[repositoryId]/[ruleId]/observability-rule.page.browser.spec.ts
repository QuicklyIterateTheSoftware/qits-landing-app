import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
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
 * recording holds a 404: that is the plain spec's. "a metric rule with an open issue" is the same rule
 * with its issue, which the link opens (`open-metric-rule-issue`). The address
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
  async function answerRule(state = RULES_STATE) {
    const open = reads();
    expect(open).toHaveLength(1);
    expect(new URL(open[0].request.urlWithParams, 'http://x').search).toBe('');
    open[0].flush(await goldenMaster(state, 'getMetricRule', OBS));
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

  it('open-metric-rule-issue issue: the open issue opens its work item', async () => {
    await page.viewport(1140, 1100);
    const opened = await openRoute((project) => `/projects/${project.slug}/${PATH}`);
    await answerRule('a metric rule with an open issue');
    await opened.settled();
    const issue = page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'contract-00000001-9' });
    await expect.element(issue).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('open-issue', { kind: 'DATA' });
    await issue.click();
    // The work item's page is its own spec's: its reads are answered with a 404.
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const read of open) read.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/work/detail/contract-00000001-9`,
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-metric-rule-issue:issue',
    ]);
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
