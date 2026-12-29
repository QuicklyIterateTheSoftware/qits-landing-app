import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER, of } from 'rxjs';
import { client as egressClient } from '../../../../api/egress/client.gen';
import { provideHeyApiClient } from '../../../../api/egress/client/client.gen';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { egressGoldenMasters as masters } from '../../../../../testing/golden-masters';
import { testWorkLink } from '../../../../../testing/work-link';
import { SystemEgressSecretsPage } from './system-egress-secrets.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIST_URL = '/egress/api/secrets';
const TEST_HETZNER_URL = '/egress/api/secrets/HETZNER_DNS/test';

const TRACKED = 'egress secrets are tracked';
const EMPTY = 'no grant table is held';

const recorded = <T = any>(state: string, operationId: string): T =>
  masters.body<T>(state, operationId);

describe('SystemEgressSecretsPage', () => {
  let http: HttpTestingController;

  function configure(fragment: string | null = null) {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { fragment: of(fragment) } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(egressClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  async function ticked(fixture?: ComponentFixture<unknown>) {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
    fixture?.detectChanges();
  }

  async function shown(state: string, fragment: string | null = null) {
    configure(fragment);
    const fixture = TestBed.createComponent(SystemEgressSecretsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(LIST_URL).flush(recorded(state, 'listEgressSecrets'));
    await ticked(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists every tracked egress secret with status, open issue, prefilled token link, All repositories note, and CLI command', async () => {
    const { element } = await shown(TRACKED);
    const cards = [...element.querySelectorAll('[data-egress-secret]')];
    expect(cards.map((c) => c.id)).toEqual(['HETZNER_DNS', 'PROJECT_QITS_GITHUB_BACKUP']);

    const hetzner = cards[0];
    expect(text(hetzner.querySelector('[data-status]'))).toBe('OK');
    expect(text(hetzner.querySelector('[data-command]'))).toBe(
      'qits egress secrets set HETZNER_DNS',
    );
    expect(hetzner.querySelector('[data-create-token-link]')?.getAttribute('href')).toBe(
      'https://console.hetzner.cloud/',
    );

    const github = cards[1];
    expect(text(github.querySelector('[data-status]'))).toBe('Refused');
    expect(text(github.querySelector('[data-open-issue]'))).toBe('qits-42');
    expect(github.querySelector('[data-open-issue] qits-work-ref')).not.toBeNull();
    expect(text(github.querySelector('[data-refusals]'))).toContain('3 consecutive 401s');
    expect(text(github.querySelector('[data-create-token-note]'))).toContain('All repositories');
    expect(github.querySelector('[data-create-token-link]')?.getAttribute('href')).toMatch(
      /^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?/,
    );
    expect(text(github.querySelector('[data-command]'))).toBe(
      'qits egress secrets set GITHUB_BACKUP --project qits',
    );
    expect(text(element.querySelector('[data-lede]'))).toBe('2 secrets, 1 refused');
  });

  it('highlights the secret targeted by the URL hash fragment', async () => {
    const { element } = await shown(TRACKED, 'PROJECT_QITS_GITHUB_BACKUP');
    const hetzner = element.querySelector('#HETZNER_DNS')!;
    const github = element.querySelector('#PROJECT_QITS_GITHUB_BACKUP')!;
    expect(hetzner.getAttribute('data-targeted')).toBeNull();
    expect(github.getAttribute('data-targeted')).toBe('true');
  });

  it('copies the single-statement CLI command to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const { fixture, element } = await shown(TRACKED);
    const button = element.querySelector<HTMLButtonElement>(
      '#PROJECT_QITS_GITHUB_BACKUP [data-copy-command]',
    )!;
    button.click();
    await ticked(fixture);
    expect(writeText).toHaveBeenCalledWith('qits egress secrets set GITHUB_BACKUP --project qits');
    expect(text(button)).toBe('Copied');
  });

  it('tests the stored secret with { stored: true } and refreshes the list', async () => {
    const { fixture, element } = await shown(TRACKED);
    const button = element.querySelector<HTMLButtonElement>('#HETZNER_DNS [data-test-secret]')!;
    button.click();
    await ticked(fixture);

    const req = http.expectOne(
      (request) => request.method === 'POST' && request.url === TEST_HETZNER_URL,
    );
    expect(req.request.body).toEqual({ stored: true });
    req.flush(recorded(TRACKED, 'testEgressSecret'));
    await ticked(fixture);

    // `affects` reloads the secrets list.
    http.expectOne(LIST_URL).flush(recorded(TRACKED, 'listEgressSecrets'));
    await ticked(fixture);

    const result = element.querySelector('#HETZNER_DNS [data-probe-result]');
    expect(text(result)).toContain('Accepted (HTTP 200)');
    expect(text(result)).toContain('https://api.hetzner.cloud/v1/zones?per_page=1');
  });

  it('explains a 403 refusal when a non-admin clicks Test stored secret', async () => {
    const { fixture, element } = await shown(TRACKED);
    element.querySelector<HTMLButtonElement>('#HETZNER_DNS [data-test-secret]')!.click();
    await ticked(fixture);

    http
      .expectOne((request) => request.method === 'POST' && request.url === TEST_HETZNER_URL)
      .flush({ error: 'forbidden' }, { status: 403, statusText: 'Forbidden' });
    await ticked(fixture);

    const error = element.querySelector('#HETZNER_DNS [data-probe-error]');
    expect(text(error)).toContain('qits:admin');
  });

  it('shows an empty message when no egress secrets are declared', async () => {
    const { element } = await shown(EMPTY);
    expect(text(element.querySelector('[role="status"]'))).toBe(
      'No egress secrets are declared in the current grant table.',
    );
    expect(element.querySelectorAll('[data-egress-secret]')).toHaveLength(0);
  });

  it('explains a 403 on the list read', async () => {
    configure();
    const fixture = TestBed.createComponent(SystemEgressSecretsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(LIST_URL).flush(null, { status: 403, statusText: 'Forbidden' });
    await ticked(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(text(element.querySelector('[role="alert"]'))).toContain(
      'Reading egress secrets needs an admin role',
    );
  });
});
