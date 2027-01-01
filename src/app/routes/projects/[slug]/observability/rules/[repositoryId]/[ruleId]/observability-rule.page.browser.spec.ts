import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of one metric rule's page (qits-3215) inside the shell (`openRoute`), at the
 * recorded project's slug (qits-projects' "a project exists").
 *
 * `getMetricRule` is answered from qits-observability's golden masters, "metric rules asked for by the
 * names of project and repository": `latency-p95` of `qits-example-service`, CRIT and warming up, warn 0.5 and crit 1,
 * its transitions (none → NO_DATA → CRIT) and its points (two NO_DATA, then CRIT at 1.275). The
 * recording freezes every instant to one, so the chart spaces the points by their order. No
 * recording holds a 404: that is the plain spec's. "a metric rule with an open issue" is the same rule
 * with its issue, which opens via `<qits-work-ref lazy>` (`open-work-ref:opened`). The address
 * of qits-observability's older ISSUEs, the project's id in place of its slug and the repository's
 * id in place of its name, is opened too: the guards replace both. Every test skips itself until the
 * `@qits/observability-golden-masters` pin records the state.
 */
describe('ObservabilityRulePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const RULES_STATE = 'metric rules asked for by the names of project and repository';
  const LIST_STATE = 'metric rules of a project asked for by its slug';
  const OBS = 'qits-observability';
  const PATH = 'observability/rules/qits-example-service/latency-p95';
  const RULE = '/observability/api/rules/qits-example-service/latency-p95';

  const recorded = () =>
    goldenMaster(RULES_STATE, 'getMetricRule', OBS).then(
      () => true,
      () => false,
    );

  const reads = (rule = RULE): TestRequest[] =>
    http.match((request) => request.url.split('?')[0] === rule).filter((r) => !r.cancelled);

  /** Answers the one open rule read, in the open project, with the recorded rule. */
  async function answerRule(project: string, state = RULES_STATE, rule = RULE) {
    const open = reads(rule);
    expect(open).toHaveLength(1);
    const sent = new URL(open[0].request.urlWithParams, 'http://x').searchParams;
    expect([...sent.entries()]).toEqual([['project', project]]);
    open[0].flush(await goldenMaster(state, 'getMetricRule', OBS));
  }

  it.for(['loaded', 'shell menus'])(
    'shows the rule, its value over time against WARN and CRIT, and its transitions (%s)',
    async (picture, context) => {
      if (!(await recorded())) context.skip();
      await page.viewport(1140, 1100);
      const opened = await openRoute((project) => `/projects/${project.slug}/${PATH}`);
      await answerRule(opened.project.slug);
      await opened.settled();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: 'invoices p95 latency' }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('Warming up');
      await expect
        .element(view.getByRole('img', { name: /^invoices p95 latency: / }))
        .toBeVisible();
      await expect
        .element(view.getByRole('region', { name: 'Transitions' }))
        .toMatchTextContent('no data→CRIT');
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

  it('open-work-ref opened: the open issue opens its work item via the popover', async () => {
    await page.viewport(1140, 1100);
    const opened = await openRoute((project) => `/projects/${project.slug}/${PATH}`);
    await answerRule(
      opened.project.slug,
      'a metric rule with an open issue asked for by the names of project and repository',
    );
    await opened.settled();
    const view = page.elementLocator(opened.page);
    const issue = view.getByRole('button', { name: 'contract-00000001-9' });
    await expect.element(issue).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('open-issue', { kind: 'DATA' });
    await issue.click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view.getByRole('tooltip').getByRole('link', { name: 'contract-00000001-9' }).click();
    // The work item's page is its own spec's: its reads are answered with a 404.
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const read of open) read.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
    expect(TestBed.inject(Router).url).toBe(`/work/detail/contract-00000001-9`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-work-ref:opened',
    ]);
  });

  it('answers the address qits-observability’s older issues link, both ids replaced by names', async (context) => {
    if (!(await recorded())) context.skip();
    const opened = await openRoute((project) => `/projects/${project.slug}/observability/rules`);
    for (const read of http.match((r) => r.url.split('?')[0] === '/observability/api/rules')) {
      read.flush(await goldenMaster(LIST_STATE, 'listMetricRules', OBS));
    }
    const router = TestBed.inject(Router);
    const repositories = await goldenMaster(
      'a project with repository rows, asked for by its slug',
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    const { id, name } = repositories.entries[0].repository as { id: string; name: string };
    void router.navigateByUrl(
      `/projects/${opened.project.id}/observability/rules/${id}/latency-p95`,
    );
    // The guards read the project by that id, then its repositories.
    await opened.settled();
    http
      .expectOne(`/projects/api/projects/${opened.project.id}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`).flush(repositories);
    await opened.settled();
    expect(router.url).toBe(
      `/projects/${opened.project.slug}/observability/rules/${name}/latency-p95`,
    );
    const rule = `/observability/api/rules/${name}/latency-p95`;
    await answerRule(opened.project.slug, RULES_STATE, rule);
    await opened.settled();
    await expect
      .element(
        page.elementLocator(opened.page).getByRole('heading', { name: 'invoices p95 latency' }),
      )
      .toBeVisible();
  });
});
