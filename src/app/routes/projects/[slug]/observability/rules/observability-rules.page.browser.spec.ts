import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of the Observability section's Rules page, its landing (qits-3215), inside the shell
 * (`openRoute`), at the recorded project's slug (qits-projects' "a project exists").
 *
 * `listMetricRules` is answered from qits-observability's golden masters, "metric rules of a
 * deployed repository": `latency-p95` CRIT and warming up, `heap` NO_DATA in a repository that
 * deploys nothing, `broken` INVALID with its error and `requests` OK. Its rules name another
 * project than qits-projects' recorded one: the service filters by `project`, the page does
 * not, so they are shown as the recording answers. No recording holds an empty list or an open
 * issue: those are the plain spec's. Every test skips itself until the
 * `@qits/observability-golden-masters` pin records the state (the reader refuses an unrecorded one).
 */
describe('ObservabilityRulesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  const RULES_STATE = 'metric rules of a project asked for by its slug';
  const RULES = '/observability/api/rules';
  const OBS = 'qits-observability';

  /** Whether the pinned golden masters record the rules (else the reader refuses them). */
  const recorded = () =>
    goldenMaster(RULES_STATE, 'listMetricRules', OBS).then(
      () => true,
      () => false,
    );

  /** The open rules reads. */
  const reads = (): TestRequest[] =>
    http.match((request) => request.url.split('?')[0] === RULES).filter((r) => !r.cancelled);

  /** Opens `path` under the project (tall enough for every row), its rules answered. */
  async function loaded(path = 'observability/rules') {
    await page.viewport(1140, 900);
    const opened = await openRoute((project) => `/projects/${project.slug}/${path}`);
    const open = reads();
    expect(open).toHaveLength(1);
    const sent = new URL(open[0].request.urlWithParams, 'http://x').searchParams;
    expect([...sent.entries()]).toEqual([['project', opened.project.slug]]);
    open[0].flush(await goldenMaster(RULES_STATE, 'listMetricRules', OBS));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    return { opened, view, rules: view.getByRole('region', { name: 'Metric rules' }) };
  }

  it.for(['loaded', 'shell menus'])(
    'lists the project’s rules, what is not OK first (%s)',
    async (picture, context) => {
      if (!(await recorded())) context.skip();
      const { opened, rules } = await loaded();
      const crit = rules.getByRole('listitem', { name: 'invoices p95 latency' });
      await expect.element(crit).toMatchTextContent('CRIT');
      await expect.element(crit).toMatchTextContent('warn > 0.5 · crit > 1');
      await expect.element(crit).toMatchTextContent('Warming up');
      await expect
        .element(rules.getByRole('listitem', { name: 'heap in use' }))
        .toMatchTextContent('repository deploys nothing');
      await expect
        .element(rules.getByRole('listitem', { name: 'a typo' }))
        .toMatchTextContent('unknown aggregation `p42`');
      const states = [...opened.page.querySelectorAll('[data-state]')].map((chip) =>
        chip.textContent?.trim(),
      );
      expect(states).toEqual(['CRIT', 'no data', 'INVALID', 'OK']);
      if (picture === 'loaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loaded', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'loaded');
      }
    },
  );

  it('is where the Observability section opens', async (context) => {
    if (!(await recorded())) context.skip();
    await loaded('observability');
    expect(TestBed.inject(Router).url).toMatch(/\/observability\/rules$/);
  });

  it('opens a rule’s page from its row', async (context) => {
    if (!(await recorded())) context.skip();
    const { opened, rules } = await loaded();
    await rules.getByRole('link', { name: /invoices p95 latency/ }).click();
    await opened.idle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/observability/rules/qits-example-service/latency-p95`,
    );
    for (const read of http.match(() => true)) read.flush(null, { status: 404, statusText: 'x' });
    await opened.idle();
  });

  it.for(['loading', 'refused'])(
    'marks the page as loading, then says which roles a refused read takes (%s)',
    async (picture, context) => {
      if (!(await recorded())) context.skip();
      await page.viewport(1140, 900);
      const opened = await openRoute((project) => `/projects/${project.slug}/observability/rules`);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      for (const read of reads()) read.flush(null, { status: 403, statusText: 'Forbidden' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent(
          'Reading metric rules needs qits:admin, qits:admin-agent, qits:desk-admin or qits:agent.',
        );
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
    },
  );
});
