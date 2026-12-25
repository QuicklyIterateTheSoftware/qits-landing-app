import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { openRoute, provideAppRoute } from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';
import {
  answerExcludedCatalog,
  answerFile,
  answerMissing,
  answerTwoSiteCatalog,
  CONSUMER_ONLY,
  CONSUMER_REPORT,
  EVENTS,
  EXCLUDED,
  EXCLUDED_REPORT,
  GITHOST,
  leftFor,
  STT,
} from '../../../../../../../../testing/browser/contracts-bundles';

/**
 * Screenshots of a repository's excluded outbound calls (qits-3877) inside the shell (`openRoute`),
 * answered with qits-artifacts-goservice's recordings (`contracts-bundles.ts`):
 * qits-events-goservice's bundle (`a contracts site with excluded calls`: its `contracts.json`,
 * whose mirror leaves out one operation of qits-idp-service and every operation of
 * qits-observability-service; `a contracts site with an excluded-calls report`: the Go guard's four
 * entries, one stale), and the consumer-only qits-stt-service's (the Java guard's report).
 * qits-githost-service's bundle publishes neither file (both a 404), so it excludes nothing.
 *
 * The frame's Contracts tab is followed once (`switch-contracts-section` `contracts`); the page it
 * leaves for is its own spec's (`leftFor`).
 */
describe('ExcludedCallsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const open = (repo: string) =>
    openRoute((project) => `/projects/${project.slug}/components/${repo}/contracts/excluded`);

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** qits-events' excluded calls, both files answered. */
  async function events() {
    const opened = await open(EVENTS);
    await answerExcludedCatalog(opened);
    await answerFile(opened, 'qits-events', 'contracts.json', EXCLUDED);
    await answerFile(opened, 'qits-events', 'excluded-calls.json', EXCLUDED_REPORT);
    return opened;
  }

  it.each(['calls', 'shell menus'])(
    'lists the excluded call sites and the operations the mirror leaves out (%s)',
    async (picture) => {
      const opened = await events();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'Excluded calls' })).toBeVisible();
      await expect.element(view).toMatchTextContent('internal/probe.Ping');
      await expect.element(view).toMatchTextContent('internal/probe/probe.go:42');
      await expect.element(view).toMatchTextContent('Go guard');
      await expect.element(view).toMatchTextContent('stale');
      await expect.element(view).toMatchTextContent('qits-observability-service');
      await expect.element(view).toMatchTextContent('all operations');
      await expect
        .element(view.getByRole('link', { name: /^Excluded calls\s*6$/ }))
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(view.getByRole('link', { name: 'Contracts' }))
        .not.toHaveAttribute('aria-current');
      if (picture === 'calls') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('calls', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'calls');
      }
    },
  );

  it('lists a consumer-only bundle’s excluded calls', async () => {
    const opened = await open(STT);
    await answerExcludedCatalog(opened);
    await answerFile(opened, 'qits-stt', 'contracts.json', CONSUMER_ONLY);
    await answerFile(opened, 'qits-stt', 'excluded-calls.json', CONSUMER_REPORT);
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('WhisperClient.transcribe');
    await expect.element(view).toMatchTextContent('Java guard');
    await expect.element(view).toMatchTextContent('The mirror leaves no provider operation out.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('consumer-only', { kind: 'DATA' });
  });

  it('says so when the repository excludes no outbound call', async () => {
    const opened = await open(GITHOST);
    await answerTwoSiteCatalog(opened);
    await answerMissing(opened, 'qits-githost', 'contracts.json');
    await answerMissing(opened, 'qits-githost', 'excluded-calls.json');
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('qits-githost-service excludes no outbound API calls.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('none', { kind: 'NO_DATA' });
  });

  it('switch-contracts-section contracts: the Contracts tab opens the provider states', async () => {
    const opened = await events();
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'Contracts' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['switch-contracts-section:contracts']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${EVENTS}/contracts`,
    );
  });

  it('marks the page as failed when the docs store cannot be read', async () => {
    const opened = await open(EVENTS);
    http.expectOne('/artifacts/docs/docs').flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
