import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as searchClient } from '../../../api/search/client.gen';
import { provideHeyApiClient } from '../../../api/search/client/client.gen';
import { searchGoldenMaster } from '../../../../testing/golden-masters';
import { ENTITY_SEARCH_DEBOUNCE_MS, EntitySearch } from './entity-search';

@Component({ selector: 'app-search-target', template: `<p>Target</p>` })
class DummyTarget {}

describe('EntitySearch', () => {
  const flushAsync = async () => {
    for (let i = 0; i < 4; i++) {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
    }
  };

  function setup(idPrefix = 'header') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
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
    const fixture = TestBed.createComponent(EntitySearch);
    fixture.componentRef.setInput('idPrefix', idPrefix);
    fixture.detectChanges();
    return {
      fixture,
      element: fixture.nativeElement as HTMLElement,
      http: TestBed.inject(HttpTestingController),
      router: TestBed.inject(Router),
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  it('uses distinct DOM IDs per idPrefix so desktop and mobile instances never collide', () => {
    const { element } = setup('nav');
    const input = element.querySelector('input[role="combobox"]')!;
    const listbox = element.querySelector('ul[role="listbox"]')!;
    expect(input.getAttribute('aria-controls')).toBe('nav-entity-search-list');
    expect(listbox.id).toBe('nav-entity-search-list');
  });

  it('makes no HTTP request on mount or blank input and debounces typing to one API call', async () => {
    vi.useFakeTimers();
    const { fixture, element, http } = setup('header');
    const input = element.querySelector<HTMLInputElement>('input[role="combobox"]')!;

    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(ENTITY_SEARCH_DEBOUNCE_MS + 50);
    await flushAsync();
    fixture.detectChanges();
    http.expectNone(() => true);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    input.value = 'qi';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(ENTITY_SEARCH_DEBOUNCE_MS - 40);
    input.value = 'qits';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.querySelector('[data-no-match]')?.textContent?.trim()).toBe('Searching…');
    http.expectNone(() => true);

    vi.advanceTimersByTime(ENTITY_SEARCH_DEBOUNCE_MS);
    await flushAsync();
    const req = http.expectOne('/search/api/entities?q=qits');
    req.flush(searchGoldenMaster('indexed platform entities exist', 'searchEntities'));
    await flushAsync();
    fixture.detectChanges();

    const options = [...element.querySelectorAll('a[role="option"]')];
    expect(options).toHaveLength(6);
    expect(options[0].id).toBe('header-entity-search-0');
    expect(options[1].querySelector('[data-hit-kind]')?.textContent?.trim()).toBe('Ticket');
    expect(options[1].querySelector('[data-hit-id]')?.textContent?.trim()).toBe('qits-1337');
    expect(options[1].querySelector('[data-hit-state]')?.textContent?.trim()).toBe('Implementing');
    expect(options[1].querySelector('[data-hit-title]')?.textContent?.trim()).toBe(
      'Add header search input for platform logical IDs',
    );
    expect(options[4].querySelector('[data-hit-alias]')?.textContent?.trim()).toBe(
      'alias qits-release-service-rr-557',
    );
  });

  it('supports keyboard navigation, Enter selection, Escape close, and emits chosen', async () => {
    vi.useFakeTimers();
    const { fixture, element, http, router } = setup('nav');
    const chosenCount = signal(0);
    fixture.componentInstance.chosen.subscribe(() => chosenCount.update((n) => n + 1));
    const input = element.querySelector<HTMLInputElement>('input[role="combobox"]')!;

    input.value = 'qits';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(ENTITY_SEARCH_DEBOUNCE_MS);
    await flushAsync();
    http
      .expectOne('/search/api/entities?q=qits')
      .flush(searchGoldenMaster('indexed platform entities exist', 'searchEntities'));
    await flushAsync();
    fixture.detectChanges();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(input.getAttribute('aria-activedescendant')).toBe('nav-entity-search-0');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(input.getAttribute('aria-activedescendant')).toBe('nav-entity-search-1');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-activedescendant')).toBeNull();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flushAsync();
    fixture.detectChanges();

    expect(router.url).toBe('/work/detail/qits-1337');
    expect(chosenCount()).toBe(1);
    expect(input.value).toBe('');
  });

  it.each([
    ['No matching entity.', 200, { items: [] }],
    ['The search could not be completed.', 500, null],
  ])('says "%s" only once the read is answered %i (qits-5076)', async (text, status, body) => {
    vi.useFakeTimers();
    const { fixture, element, http } = setup('header');
    const said = () => element.querySelector('[data-no-match]')?.textContent?.trim();
    const input = element.querySelector<HTMLInputElement>('input[role="combobox"]')!;

    input.value = 'nonexistent-xyz';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(said()).toBe('Searching…');

    vi.advanceTimersByTime(ENTITY_SEARCH_DEBOUNCE_MS);
    await flushAsync();
    fixture.detectChanges();
    expect(said()).toBe('Searching…');

    http
      .expectOne('/search/api/entities?q=nonexistent-xyz')
      .flush(body, { status, statusText: 'answered' });
    await flushAsync();
    fixture.detectChanges();
    expect(said()).toBe(text);
  });
});
