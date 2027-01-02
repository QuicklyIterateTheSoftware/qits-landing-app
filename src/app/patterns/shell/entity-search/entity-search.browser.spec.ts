import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { client as searchClient } from '../../../api/search/client.gen';
import { provideHeyApiClient } from '../../../api/search/client/client.gen';
import { movableClock } from '../../../../testing/browser/clock';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { searchRemainingKindsAnswer } from '../../../../testing/browser/search-results';
import { ENTITY_SEARCH_DEBOUNCE_MS, EntitySearch } from './entity-search';

@Component({ selector: 'app-entity-search-target', template: `<p>Target</p>` })
class DummyTarget {}

@Component({
  selector: 'app-entity-search-host',
  imports: [EntitySearch],
  template: `
    <div class="h-[30rem] w-[26rem] bg-surface p-4">
      <app-entity-search
        idPrefix="header"
        panelAlign="start"
        (chosen)="chosenCount.set(chosenCount() + 1)"
      />
    </div>
  `,
})
class HostComponent {
  readonly chosenCount = signal(0);
}

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Browser tests for `EntitySearch` (qits-6187): verifies the typed entity tiles, keyboard/ARIA
 * navigation, single-API query with zero fan-out, empty/error states, and every declared exit of
 * `open-global-search` across all 10 confirmed platform entity kinds plus `/desk`.
 */
describe('EntitySearch (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyTarget },
          { path: 'work/detail/:id', component: DummyTarget },
          { path: 'work/ideas/detail/:ideaId', component: DummyTarget },
          { path: 'releases/requests/:requestId', component: DummyTarget },
          { path: 'agents/:agentId', component: DummyTarget },
          { path: 'desk', component: DummyTarget },
          { path: 'workspaces/:slotId', component: DummyTarget },
          { path: 'projects/:slug/components/:repo', component: DummyTarget },
          { path: 'projects/:slug', component: DummyTarget },
          { path: 'nodes/:node', component: DummyTarget },
          { path: 'nodes/-/services/:service', component: DummyTarget },
          { path: 'toggles/:slug', component: DummyTarget },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(searchClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  async function renderAndSearch(query: string, state: string | 'remaining-kinds') {
    const advance = movableClock();
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const host = page.elementLocator(fixture.nativeElement as HTMLElement);
    const field = host.getByRole('combobox', { name: 'Search platform IDs' });
    await userEvent.type(field, query);
    await advance(ENTITY_SEARCH_DEBOUNCE_MS + 20);
    await settle();
    const req = http.expectOne(`/search/api/entities?q=${encodeURIComponent(query)}`);
    if (state === 'remaining-kinds') {
      req.flush(await searchRemainingKindsAnswer());
    } else {
      req.flush(await goldenMaster(state, 'searchEntities', 'qits-search'));
    }
    await settle();
    fixture.detectChanges();
    return {
      fixture,
      host,
      field,
      list: host.getByRole('listbox', { name: 'Matching entities' }),
    };
  }

  it('renders ranked multi-kind typed tiles and highlights with keyboard navigation', async () => {
    const { fixture, host, field, list } = await renderAndSearch(
      'qits',
      'indexed platform entities exist',
    );
    await expect.element(list).toBeVisible();
    await expect.element(field).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(field).toHaveAttribute('aria-activedescendant', 'header-entity-search-0');
    await expect.element(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect.element(host).toMatchScreenshot('entity-search-results', { kind: 'DATA' });
  });

  const RECORDED_EXITS: readonly {
    readonly logicalId: string;
    readonly outcome: string;
    readonly url: string;
  }[] = [
    { logicalId: 'qits', outcome: 'project', url: '/projects/qits' },
    { logicalId: 'qits-1337', outcome: 'workItem', url: '/work/detail/qits-1337' },
    { logicalId: 'qits-i-12', outcome: 'idea', url: '/work/ideas/detail/qits-i-12' },
    {
      logicalId: 'qits-landing-app',
      outcome: 'repository',
      url: '/projects/qits/components/qits-landing-app',
    },
    {
      logicalId: 'qrels-rr-557',
      outcome: 'releaseRequest',
      url: '/releases/requests/qrels-rr-557',
    },
    {
      logicalId: 'dev-qits-release',
      outcome: 'service',
      url: '/nodes/-/services/00000000-0000-4000-8000-000000000001',
    },
  ];

  for (const entry of RECORDED_EXITS) {
    it(`navigates to ${entry.url} via open-global-search:${entry.outcome}`, async () => {
      const { fixture, list } = await renderAndSearch('qits', 'indexed platform entities exist');
      const option = list
        .getByRole('option')
        .elements()
        .find((el) => el.querySelector('[data-hit-id]')?.textContent?.trim() === entry.logicalId);
      expect(option, `option for ${entry.logicalId}`).toBeDefined();
      await userEvent.click(page.elementLocator(option!));
      await settle();
      await fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe(entry.url);
      expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
        `open-global-search:${entry.outcome}`,
      ]);
      expect(fixture.componentInstance.chosenCount()).toBe(1);
    });
  }

  it('shows matched alias hint and navigates to repository on alias hit', async () => {
    const { fixture, list } = await renderAndSearch(
      'qlana',
      'indexed platform entities exist, matched by alias',
    );
    await expect.element(list).toMatchTextContent('alias qlana');
    await expect.element(list).toMatchTextContent('qits-landing-app');
    await userEvent.click(list.getByRole('option').first());
    await settle();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/projects/qits/components/qits-landing-app');
  });

  it('shows and navigates to /desk via open-global-search:desk', async () => {
    const { fixture, host, list } = await renderAndSearch(
      '@desk',
      'indexed platform entities exist, filtered by kind',
    );
    await expect.element(list).toMatchTextContent('Delivery desk');
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(host).toMatchScreenshot('entity-search-desk', { kind: 'DATA' });
    await userEvent.keyboard('{Enter}');
    await settle();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/desk');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-global-search:desk',
    ]);
  });

  it('shows typed tiles for worker agent, workspace, node, and toggle', async () => {
    const { fixture, host, list } = await renderAndSearch('w', 'remaining-kinds');
    await expect.element(list).toBeVisible();
    await userEvent.keyboard('{ArrowDown}');
    fixture.detectChanges();
    await expect.element(host).toMatchScreenshot('entity-search-remaining-kinds', { kind: 'DATA' });
  });

  const REMAINING_EXITS: readonly {
    readonly logicalId: string;
    readonly outcome: string;
    readonly url: string;
  }[] = [
    {
      logicalId: 'worker-46',
      outcome: 'agent',
      url: '/agents/00000000-0000-4000-8000-000000000046',
    },
    { logicalId: 'ws-1000411', outcome: 'workspace', url: '/workspaces/1000411' },
    { logicalId: 'ws-proof', outcome: 'node', url: '/nodes/ws-proof' },
    { logicalId: 'enable-beta', outcome: 'toggle', url: '/toggles/enable-beta' },
  ];

  for (const entry of REMAINING_EXITS) {
    it(`navigates to ${entry.url} via open-global-search:${entry.outcome}`, async () => {
      const { fixture, list } = await renderAndSearch('w', 'remaining-kinds');
      const option = list
        .getByRole('option')
        .elements()
        .find((el) => el.querySelector('[data-hit-id]')?.textContent?.trim() === entry.logicalId);
      expect(option, `option for ${entry.logicalId}`).toBeDefined();
      await userEvent.click(page.elementLocator(option!));
      await settle();
      await fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe(entry.url);
      expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
        `open-global-search:${entry.outcome}`,
      ]);
    });
  }

  it('shows empty state when no indexed entity matches', async () => {
    const { host, list } = await renderAndSearch(
      'nonexistent-xyz',
      'no indexed entities match the query',
    );
    await expect.element(list).toMatchTextContent('No matching entity.');
    await expect.element(host).toMatchScreenshot('entity-search-empty', { kind: 'NO_DATA' });
  });

  it('shows error state when the search request fails', async () => {
    const advance = movableClock();
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const host = page.elementLocator(fixture.nativeElement as HTMLElement);
    const field = host.getByRole('combobox', { name: 'Search platform IDs' });
    await userEvent.type(field, 'qits');
    await advance(ENTITY_SEARCH_DEBOUNCE_MS + 20);
    await settle();
    http
      .expectOne('/search/api/entities?q=qits')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    fixture.detectChanges();
    const list = host.getByRole('listbox', { name: 'Matching entities' });
    await expect.element(list).toMatchTextContent('The search could not be completed.');
    await expect.element(host).toMatchScreenshot('entity-search-error', { kind: 'ERROR' });
  });
});
