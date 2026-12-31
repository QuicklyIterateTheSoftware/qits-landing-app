import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient } from '../../../api/idp/client/client.gen';
import { IdpClientsPage } from './idp-clients.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const CLIENTS = '/idp/api/service-clients';

describe('IdpClientsPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<IdpClientsPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(idpClient)],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  async function mount(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(IdpClientsPage);
    fixture.detectChanges();
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders service clients sorted by clientId without any iframe', async () => {
    const el = await mount();
    http.expectOne(CLIENTS).flush([
      {
        clientId: 'z-service',
        source: 'database',
        createdAt: '2026-01-02T00:00:00Z',
        rotatedAt: '2026-02-03T12:30:00Z',
      },
      {
        clientId: 'a-service',
        source: 'database',
        createdAt: '2026-01-01T00:00:00Z',
        rotatedAt: null,
      },
    ]);
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('iframe')).toBeNull();
    const rows = Array.from(el.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('a-service');
    expect(rows[0].textContent).toContain('Never');
    expect(rows[1].textContent).toContain('z-service');
    expect(rows[1].textContent).toContain('3 Feb 2026 12:30:00Z');
    expect(el.textContent).toContain('qits service-clients list');
  });

  it('shows the empty state when there are no service clients', async () => {
    const el = await mount();
    http.expectOne(CLIENTS).flush([]);
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-clients-empty]')?.textContent).toContain(
      'There are no service clients.',
    );
  });

  it('shows the 403 permission message for non-admin accounts', async () => {
    const el = await mount();
    http
      .expectOne(CLIENTS)
      .flush(
        { error: 'access_denied', error_description: 'insufficient role' },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    fixture.detectChanges();

    const alert = el.querySelector('[data-clients-forbidden]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent).toContain(
      'Only an account with the qits:admin role can see the service clients.',
    );
  });

  it('shows the 401 fallback message when unauthenticated', async () => {
    const el = await mount();
    http
      .expectOne(CLIENTS)
      .flush({ error: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-clients-unauthenticated]')?.textContent).toContain(
      'You are not signed in. Sign in again and reload the page.',
    );
  });

  it('shows load failure on 500 and retries on click', async () => {
    const el = await mount();
    http.expectOne(CLIENTS).flush(null, { status: 500, statusText: 'Internal Server Error' });
    await settle();
    fixture.detectChanges();

    expect(el.textContent).toContain('The service clients could not be read.');
    const retry = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    )!;
    retry.click();
    await settle();

    http.expectOne(CLIENTS).flush([
      {
        clientId: 'qits-ci',
        source: 'database',
        createdAt: '2026-01-01T00:00:00Z',
        rotatedAt: null,
      },
    ]);
    await settle();
    fixture.detectChanges();

    expect(el.textContent).toContain('qits-ci');
  });

  it('reloads on Refresh', async () => {
    const el = await mount();
    http.expectOne(CLIENTS).flush([]);
    await settle();
    fixture.detectChanges();

    const refresh = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Refresh',
    )!;
    refresh.click();
    await settle();

    http.expectOne(CLIENTS).flush([]);
    await settle();
  });

  it('makes no HTTP calls during server-side rendering', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    await mount();
    http.expectNone(CLIENTS);
  });
});
