import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of the Observability section's Memory page (qits-3830) inside the shell
 * (`openRoute`), at the recorded project's slug (qits-projects' "a project exists").
 *
 * `getMemoryReport` is answered from qits-observability's golden masters, "daily memory of two
 * platform services": over ten days, `qits-example` peaked at 250000000 bytes of anon memory (its
 * cgroup peak, page cache included, 260000000 on 2025-12-31) with one OOM kill and seven limit hits, all in its older version (2026.1230.100000, limit 256 MiB),
 * while its newer version runs under 512 MiB; `qits-other` peaked at 50000000 bytes with no limit and
 * no anon reading (unknown).
 * No recording holds an empty report or a service near its limit without a kill, so those are the
 * plain spec's (`observability-memory.page.spec.ts`); the other windows and the service filter are
 * checked by what they send. A refusal is a 403 with no body, as the service answers a credential
 * without a telemetry role.
 */
describe('ObservabilityMemoryPage (screenshots)', () => {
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

  const MEMORY = 'daily memory of two platform services';
  const REPORT = '/observability/api/memory';
  const OBS = 'qits-observability';

  /** The open report reads. */
  const reads = (): TestRequest[] =>
    http.match((request) => request.url.split('?')[0] === REPORT).filter((r) => !r.cancelled);

  /** A query parameter of `read`: the client writes the query into the URL. */
  const param = (read: TestRequest | undefined, name: string) =>
    read ? new URL(read.request.urlWithParams, 'http://x').searchParams.get(name) : undefined;

  /** Opens the page at `query`, tall enough for every row (a screenshot shows the viewport only). */
  async function render(query = '') {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/observability/memory${query}`,
    );
    return { opened, view: page.elementLocator(opened.page) };
  }

  /** Answers the one open report read with the recorded report; the read. */
  async function answerReport(state = MEMORY) {
    const open = reads();
    expect(open).toHaveLength(1);
    open[0].flush(await goldenMaster(state, 'getMemoryReport', OBS));
    return open[0];
  }

  /** The page as it opens, the report answered. */
  async function loaded() {
    const rendered = await render();
    const read = await answerReport();
    expect(param(read, 'days')).toBe('10');
    expect(param(read, 'service')).toBeNull();
    await rendered.opened.settled();
    const services = rendered.view.getByRole('region', { name: 'Service memory' });
    return { ...rendered, services };
  }

  it.each(['loaded', 'shell menus'])(
    'lists each service’s peak anon against its limit, the OOM-killed one first (%s)',
    async (picture) => {
      const { opened, services } = await loaded();
      const rows = services.getByRole('listitem');
      await expect.element(rows.nth(0)).toMatchTextContent('qits-example');
      await expect.element(rows.nth(0)).toMatchTextContent('OOM-killed');
      await expect.element(rows.nth(0)).toMatchTextContent('238 MiB / 512 MiB');
      await expect
        .element(rows.nth(0))
        .toMatchTextContent(/cgroup peak \(incl\. page cache\) 248 MiB/);
      await expect.element(rows.nth(0)).toMatchTextContent(/on 2025-12-31/);
      await expect.element(rows.nth(0)).toMatchTextContent('1 OOM kill');
      await expect.element(rows.nth(0)).toMatchTextContent('7 limit hits');
      await expect.element(rows.nth(1)).toMatchTextContent('qits-other');
      await expect.element(rows.nth(1)).toMatchTextContent('unknown / no limit');
      await expect
        .element(rows.nth(1))
        .toMatchTextContent(/cgroup peak \(incl\. page cache\) 47\.7 MiB/);
      await expect
        .element(services.getByRole('button', { name: '10 days' }))
        .toHaveAttribute('aria-pressed', 'true');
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

  it('opens a service’s versions, the squeezed old one beside the roomy new one', async () => {
    const { opened, services } = await loaded();
    const first = services.getByRole('listitem').nth(0);
    await first.getByText('2 versions').click();
    const versions = first.getByRole('row');
    await expect.element(versions.nth(1)).toMatchTextContent('2026.1231.120000');
    await expect.element(versions.nth(2)).toMatchTextContent('2026.1230.100000');
    await expect.element(versions.nth(2)).toMatchTextContent('OOM-killed');
    await expect.element(versions.nth(2)).toMatchTextContent('2025-12-30 – 2025-12-31');
    await expect.element(versions.nth(2)).toMatchTextContent('256 MiB');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('versions', { kind: 'DATA' });
  });

  it.each([
    ['Today', '1', 'today', `${MEMORY}, today`],
    ['7 days', '7', 'days-7', `${MEMORY}, 7 days`],
    ['35 days', '35', 'days-35', `${MEMORY}, 35 days`],
  ])('reads the window %s when it is chosen, in the URL', async (label, days, name, state) => {
    const { opened, services } = await loaded();
    await services.getByRole('button', { name: label, exact: true }).click();
    await commands.parkPointer();
    await opened.idle();
    const read = await answerReport(state);
    expect(param(read, 'days')).toBe(days);
    await opened.settled();
    expect(TestBed.inject(Router).url).toContain(`days=${days}`);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(name, { kind: 'DATA' });
  });

  it('reads one service at ?service=, and Clear drops it', async () => {
    const { opened } = await render('?service=qits-example');
    const read = await answerReport();
    expect(param(read, 'service')).toBe('qits-example');
    await opened.settled();
    const filter = page.elementLocator(opened.page.querySelector('[data-service-filter]')!);
    await expect.element(filter).toMatchTextContent('qits-example');
    await filter.getByRole('button', { name: 'Clear' }).click();
    await opened.idle();
    expect(param(await answerReport(), 'service')).toBeNull();
    await opened.settled();
    expect(TestBed.inject(Router).url).not.toContain('service=');
  });

  it('reads the report again on Refresh', async () => {
    const { opened, view } = await loaded();
    await view.getByRole('button', { name: 'Refresh' }).click();
    await opened.idle();
    await answerReport();
    await opened.settled();
  });

  it('offers Retry when the report could not be read', async () => {
    const { opened, view } = await render();
    reads()[0]?.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect.element(view).toMatchTextContent('The memory report could not be read.');
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.idle();
    await answerReport();
    await opened.settled();
  });

  it.each(['loading', 'refused'])(
    'marks the page as loading, then says which roles a refused read takes (%s)',
    async (picture) => {
      const { opened, view } = await render();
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
          'Reading container memory needs qits:admin, qits:admin-agent, qits:desk-admin or qits:agent.',
        );
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
    },
  );
});
