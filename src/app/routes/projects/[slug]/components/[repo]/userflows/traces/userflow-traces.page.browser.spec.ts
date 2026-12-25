import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { leftFor } from '../../../../../../../../testing/browser/contracts-bundles';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of a component's userflow traces page (qits-3318) inside the shell (`openRoute`), at
 * the recorded project's slug (qits-projects' "a project exists"), for `qits-landing-app`.
 *
 * `listUserflowTraces` is answered from qits-maintenance's golden master "a consumer whose ui
 * interaction reaches two providers and an event": `qits-landing-app`'s `show-run`, `show-work`
 * and `transition-work-status`; the last, opened (`?interaction=`), calls qits-ci-service and
 * qits-projects-service, whose `moveWorkStatus` publishes `EntityCommented` (nobody reacts) and
 * `WorkStatusChanged` (qits-workspaces-service reacts), calls qits-ci-service again and
 * qits-githost-service, whose golden masters it could not read (`unresolved`); qits-ci-service's
 * calls record no events (`events not recorded`), and a call already on the path is named once
 * more (`cycle`). The answer's own `unresolved` names a pact jar it could not find ("Not read").
 *
 * No recording answers a consumer with no trace (the door answers it 200 with no traces): the
 * empty shot flushes a part of the same recording, an empty `calls` list, which has no `traces`
 * and no `unresolved`, so the page shows what an empty answer shows. A refusal and a failure are
 * statuses with no body, as the service answers them.
 *
 * Its exits are followed once each: a state opens the provider's contract state page, an event the
 * project's Events page filtered by its name (`open-userflow-trace-link` `state`, `events`).
 */
const TRACED = 'a consumer whose ui interaction reaches two providers and an event';
const REPO = 'qits-landing-app';
const TRACES = '/maintenance/api/userflows/traces';

describe('UserflowTracesPage (screenshots)', () => {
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

  /** The open traces reads. */
  const reads = (): TestRequest[] =>
    http.match((request) => request.url.startsWith(TRACES)).filter((r) => !r.cancelled);

  /** The page at `query`, its read still open. */
  async function render(query = '') {
    await page.viewport(1140, 1000);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/userflows/traces${query}`,
    );
    return { opened, view: page.elementLocator(opened.page) };
  }

  /** Answers the one open read with the recording; the read. */
  async function answer(opened: OpenedRoute) {
    const open = reads();
    expect(open).toHaveLength(1);
    expect(open[0].request.urlWithParams).toBe(`${TRACES}?consumer=${REPO}`);
    open[0].flush(await goldenMaster(TRACED, 'listUserflowTraces', 'qits-maintenance'));
    await opened.settled();
    return open[0];
  }

  /** The page at `query` with the recording answered. */
  async function loaded(query = '?interaction=transition-work-status') {
    const rendered = await render(query);
    await answer(rendered.opened);
    return rendered;
  }

  /**
   * Makes the viewport tall enough for the whole page, measured at the phone's width, where it
   * is tallest: there the document scrolls and the frame grows with the page.
   */
  async function fitWholePage(opened: OpenedRoute) {
    const width = window.innerWidth;
    await page.viewport(390, 844);
    await opened.settled();
    const height = opened.frame.scrollHeight;
    await page.viewport(width, Math.max(height, 900) + 40);
    await opened.settled();
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['populated', 'shell menus'])(
    'lists the interactions and opens one’s trace: calls, events, reactions and their marks (%s)',
    async (picture) => {
      const { opened, view } = await loaded();
      const interactions = view.getByRole('list', { name: 'Interactions' });
      await expect
        .element(interactions)
        .toMatchTextContent(/show-run.*show-work.*transition-work-status/);
      await expect
        .element(view.getByRole('button', { name: /transition-work-status/ }))
        .toHaveAttribute('aria-expanded', 'true');
      await expect
        .element(view.getByRole('button', { name: /show-run/ }))
        .toHaveAttribute('aria-expanded', 'false');
      await expect
        .element(view.getByRole('button', { name: /transition-work-status/ }))
        .toMatchTextContent('7 calls · 2 events · 1 unresolved');
      const trace = view.getByRole('list', { name: 'Trace of transition-work-status' });
      await expect.element(trace).toMatchTextContent('qits-projects-service');
      await expect.element(trace).toMatchTextContent('moveWorkStatus');
      await expect.element(trace).toMatchTextContent('qits-workspaces-service reacts');
      await expect.element(trace).toMatchTextContent('events not recorded');
      await expect.element(trace).toMatchTextContent('nobody reacts');
      await expect
        .element(trace.getByRole('link', { name: 'WorkStatusChanged' }))
        .toHaveAttribute('href', `/projects/${opened.project.slug}/events?name=WorkStatusChanged`);
      await expect
        .element(trace.getByRole('link', { name: 'some runs' }))
        .toHaveAttribute(
          'href',
          `/projects/${opened.project.slug}/components/qits-ci-service/contracts/some-runs`,
        );
      expect(opened.page.querySelectorAll('[data-cycle]').length).toBeGreaterThan(0);
      await expect
        .element(trace.getByText(/qits-githost-golden-masters:2026\.1201\.2 could not be read/))
        .toBeVisible();
      await expect
        .element(view.getByRole('region', { name: 'Not read' }))
        .toMatchTextContent('qits-landing-app-pacts-qits-docs-service');
      // The repository sidebar keeps Docs current: the page is its Userflows section's.
      await expect
        .element(page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Docs' }))
        .toHaveAttribute('aria-current', 'page');
      await fitWholePage(opened);
      if (picture === 'populated') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('populated', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'populated');
      }
    },
  );

  it('opens and closes a trace in ?interaction=, without reading again', async () => {
    const { opened, view } = await loaded('');
    expect(opened.page.querySelector('[aria-label^="Trace of"]')).toBeNull();
    await view.getByRole('button', { name: /show-work/ }).click();
    await opened.settled();
    expect(reads()).toHaveLength(0);
    expect(TestBed.inject(Router).url).toContain('interaction=show-work');
    await expect
      .element(view.getByRole('list', { name: 'Trace of show-work' }))
      .toMatchTextContent('getWork');
    await view.getByRole('button', { name: /show-work/ }).click();
    await opened.settled();
    expect(TestBed.inject(Router).url).not.toContain('interaction=');
    expect(opened.page.querySelector('[aria-label^="Trace of"]')).toBeNull();
  });

  it('says when ?interaction= names no traced interaction', async () => {
    const { view } = await loaded('?interaction=no-such-interaction');
    await expect
      .element(view)
      .toMatchTextContent('qits-landing-app has no traced interaction no-such-interaction.');
  });

  it('says a component with no UI interaction in a deployed pact has nothing to trace', async () => {
    const { opened, view } = await render();
    const recording = await goldenMaster(TRACED, 'listUserflowTraces', 'qits-maintenance');
    // `show-work`'s one call makes no call: an empty list of the recording, read as no traces.
    const nothing = recording.traces[1].calls[0].calls;
    expect(nothing).toEqual([]);
    reads()[0].flush(nothing);
    await opened.settled();
    await expect
      .element(view)
      .toMatchTextContent(
        'qits-landing-app has no UI interaction in a deployed pact, so there is nothing to trace.',
      );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('offers Retry when the traces could not be read', async () => {
    const { opened, view } = await render();
    reads()[0].flush(null, { status: 503, statusText: 'Service Unavailable' });
    await opened.settled();
    await expect
      .element(view)
      .toMatchTextContent('This component’s userflow traces could not be read.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.idle();
    await answer(opened);
  });

  it('marks the page as loading, then says a refusal needs a staff role', async () => {
    const { opened, view } = await render();
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    reads()[0].flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByRole('alert')).toMatchTextContent('needs a staff role');
  });

  it('open-userflow-trace-link state: a call’s state opens the provider’s contract state page', async () => {
    const { opened, view } = await loaded();
    await view.getByRole('link', { name: 'a refined ticket' }).first().click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-projects-service/contracts/a-refined-ticket`,
    );
    expect(reached()).toEqual(['open-userflow-trace-link:state']);
  });

  it('open-userflow-trace-link events: an event opens the project’s events of its name', async () => {
    const { opened, view } = await loaded();
    await view.getByRole('link', { name: 'WorkStatusChanged' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/events?name=WorkStatusChanged`,
    );
    expect(reached()).toEqual(['open-userflow-trace-link:events']);
  });
});
