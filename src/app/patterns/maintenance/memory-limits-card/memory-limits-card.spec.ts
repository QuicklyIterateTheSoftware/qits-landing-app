import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as maintenanceClient } from '../../../api/maintenance/client.gen';
import { provideHeyApiClient } from '../../../api/maintenance/client/client.gen';
import type { MemoryLimits } from '$core/maintenance/maintenance.consumes';
import { maintenanceGoldenMaster } from '../../../../testing/golden-masters';
import { MemoryLimitsCard } from './memory-limits-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIMITS = '/maintenance/api/memory-limits';

/** A request URL's path, without its query. */
const pathOf = (url: string) => url.split('?')[0];

/** "the memory-limit decision of one repository": contract-service, OOM-killed at 256m. */
const ONE = 'the memory-limit decision of one repository';
/** "memory-limit decisions for three deployed applications": a floor's KEEP, a NO_LIMIT, a RAISE_OOM. */
const THREE = 'memory-limit decisions for three deployed applications';

const recorded = (state: string): MemoryLimits =>
  maintenanceGoldenMaster<MemoryLimits>(state, 'getMemoryLimits');

/**
 * The component page's Memory card (qits-3831), on qits-maintenance's recorded decisions: the
 * request by the repository's name, each application's limit, ten-day working-set peak, headroom
 * and decision, the links to the project's Memory page, and the card left out for a repository
 * that deploys nothing and for a refusal, with Retry for any other failure.
 */
describe('MemoryLimitsCard', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(maintenanceClient),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function ticked() {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
  }

  async function shown(repo: string) {
    const fixture = TestBed.createComponent(MemoryLimitsCard);
    fixture.componentRef.setInput('repo', repo);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.detectChanges();
    await ticked();
    const request = http.expectOne((r) => pathOf(r.url) === LIMITS);
    expect(new URL(request.request.urlWithParams, 'http://x').searchParams.get('repository')).toBe(
      repo,
    );
    return { fixture, request };
  }

  async function settled(fixture: { detectChanges(): void }) {
    await ticked();
    fixture.detectChanges();
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  /** Each card's application, decision, limit, peak, headroom and why. */
  const cards = (element: HTMLElement) =>
    [...element.querySelectorAll('[data-application]')].map((card) => ({
      decision: text(card.querySelector('[data-decision]')),
      limit: text(card.querySelector('[data-limit]')),
      peak: text(card.querySelector('[data-peak]')),
      headroom: text(card.querySelector('[data-headroom]')),
      why: text(card.querySelector('[data-why]')),
      application: text(card.querySelector('[data-name]')),
    }));

  it('asks for the repository’s decisions and shows its service’s limit, peak, headroom and decision', async () => {
    const { fixture, request } = await shown('contract-service');
    request.flush(recorded(ONE));
    await settled(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.classList.contains('hidden')).toBe(false);
    expect(cards(element)).toEqual([
      {
        application: 'contract-service',
        decision: 'Raise to 384m',
        limit: '256m',
        peak: '240 MiB',
        headroom: '16.0 MiB (6%)',
        why: 'OOM-killed at 256m within 2025-12-23..2026-01-01: a peak at the limit +10% asks for 384m',
      },
    ]);
    expect(text(element.querySelector('[data-window]'))).toBe(
      'Ten-day peak, 2025-12-23 to 2026-01-01 (UTC)',
    );
    expect(text(element.querySelector('[data-oom-kills]'))).toBe('1 OOM kill');
    const links = [...element.querySelectorAll('a')].map((a) => [text(a), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Memory page →', '/projects/qits/observability/memory'],
      ['Its memory →', '/projects/qits/observability/memory?service=contract-service'],
    ]);
  });

  it('shows every application a repository deploys, by name, one without a limit as such', async () => {
    const { fixture, request } = await shown('contract-database-oci');
    request.flush(recorded(THREE));
    await settled(fixture);
    expect(cards(fixture.nativeElement as HTMLElement)).toEqual([
      {
        application: 'contract-database',
        decision: 'No limit declared',
        limit: '—',
        peak: '—',
        headroom: '—',
        why: 'no memory limit is declared; a missing limit is reported, never proposed',
      },
      {
        application: 'contract-database-private',
        decision: 'Keep 512m',
        limit: '512m',
        peak: '100 MiB',
        headroom: '412 MiB (80%)',
        why: 'the 10-day peak 100.0 MiB +10% asks for 128m; the floor 512m holds the limit',
      },
      {
        application: 'contract-service',
        decision: 'Raise to 384m',
        limit: '256m',
        peak: '240 MiB',
        headroom: '16.0 MiB (6%)',
        why: 'OOM-killed at 256m within 2025-12-23..2026-01-01: a peak at the limit +10% asks for 384m',
      },
    ]);
  });

  it('draws nothing for a repository that deploys nothing', async () => {
    const { fixture, request } = await shown('contract-core');
    request.flush({ ...recorded(ONE), decisions: [] });
    await settled(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.classList.contains('hidden')).toBe(true);
    expect(cards(element)).toEqual([]);
  });

  it('draws nothing for a viewer the door refuses', async () => {
    const { fixture, request } = await shown('contract-service');
    request.flush(null, { status: 403, statusText: 'Forbidden' });
    await settled(fixture);
    expect((fixture.nativeElement as HTMLElement).classList.contains('hidden')).toBe(true);
  });

  it('offers Retry when the decisions cannot be read, and reads them again', async () => {
    const { fixture, request } = await shown('contract-service');
    request.flush(null, { status: 503, statusText: 'Service Unavailable' });
    await settled(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.classList.contains('hidden')).toBe(false);
    expect(text(element)).toContain('This repository’s memory limits could not be read.');
    fixture.componentInstance.reload();
    await ticked();
    http.expectOne((r) => pathOf(r.url) === LIMITS).flush(recorded(ONE));
    await settled(fixture);
    expect(cards(element).map((card) => card.decision)).toEqual(['Raise to 384m']);
  });
});
