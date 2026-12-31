import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER, of } from 'rxjs';
import { client as egressClient } from '../../../../api/egress/client.gen';
import { provideHeyApiClient } from '../../../../api/egress/client/client.gen';
import type { EgressSecretList } from '$core/egress/egress-secrets.consumes';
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

  async function shown(stateOrBody: string | EgressSecretList, fragment: string | null = null) {
    configure(fragment);
    const fixture = TestBed.createComponent(SystemEgressSecretsPage);
    fixture.detectChanges();
    await ticked();
    const body =
      typeof stateOrBody === 'string' ? recorded(stateOrBody, 'listEgressSecrets') : stateOrBody;
    http.expectOne(LIST_URL).flush(body);
    await ticked(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists all three secret categories with grant secrets, managed harness OAuth logins, and OAuth client secrets', async () => {
    const { element } = await shown(TRACKED);
    const cards = [...element.querySelectorAll('[data-egress-secret]')];
    expect(cards.map((c) => c.id)).toEqual([
      'HETZNER_DNS',
      'PROJECT_QITS_GITHUB_BACKUP',
      'AGY_OAUTH',
      'CLAUDE_OAUTH',
      'AGY_CLIENT_ID',
      'AGY_CLIENT_SECRET',
    ]);
    expect(text(element.querySelector('[data-lede]'))).toBe('6 secrets, 1 refused');

    // Grant secrets section
    const grantSection = element.querySelector('[data-secret-section="GRANT_SECRET"]')!;
    const hetzner = grantSection.querySelector('#HETZNER_DNS')!;
    expect(text(hetzner.querySelector('[data-status]'))).toBe('OK');
    expect(text(hetzner.querySelector('[data-command]'))).toBe(
      'qits egress secrets set HETZNER_DNS',
    );
    expect(hetzner.querySelector('[data-test-secret]')).not.toBeNull();
    expect(hetzner.querySelector('[data-create-token-link]')?.getAttribute('href')).toBe(
      'https://console.hetzner.cloud/',
    );

    const github = grantSection.querySelector('#PROJECT_QITS_GITHUB_BACKUP')!;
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

    // Managed harness OAuth section
    const harnessSection = element.querySelector('[data-secret-section="HARNESS_OAUTH"]')!;
    const agyOAuth = harnessSection.querySelector('#AGY_OAUTH')!;
    expect(text(agyOAuth.querySelector('[data-status]'))).toBe('OK');
    expect(text(agyOAuth.querySelector('[data-account-label]'))).toBe('agent@example.test');
    expect(agyOAuth.querySelector('[data-expires]')).not.toBeNull();
    expect(agyOAuth.querySelector('[data-refresh-expires]')).toBeNull();
    expect(text(agyOAuth.querySelector('[data-hosts]'))).toContain('cloudcode-pa.googleapis.com');
    expect(agyOAuth.querySelector('[data-test-secret]')).toBeNull();
    expect(agyOAuth.querySelector('[data-manage-link]')?.getAttribute('href')).toBe(
      '/agent-configuration',
    );

    const claudeOAuth = harnessSection.querySelector('#CLAUDE_OAUTH')!;
    expect(text(claudeOAuth.querySelector('[data-status]'))).toBe('OK');
    expect(text(claudeOAuth.querySelector('[data-account-label]'))).toBe('max');
    expect(claudeOAuth.querySelector('[data-expires]')).not.toBeNull();
    expect(claudeOAuth.querySelector('[data-refresh-expires]')).not.toBeNull();
    expect(text(claudeOAuth.querySelector('[data-permissions]'))).toContain('user:inference');
    expect(text(claudeOAuth.querySelector('[data-hosts]'))).toContain('api.anthropic.com');
    expect(claudeOAuth.querySelector('[data-test-secret]')).toBeNull();
    expect(claudeOAuth.querySelector('[data-manage-link]')?.getAttribute('href')).toBe(
      '/agent-configuration',
    );

    // OAuth client secrets section
    const clientSection = element.querySelector('[data-secret-section="OAUTH_CLIENT_SECRET"]')!;
    const agyClientId = clientSection.querySelector('#AGY_CLIENT_ID')!;
    expect(text(agyClientId.querySelector('[data-status]'))).toBe('OK');
    expect(text(agyClientId.querySelector('[data-setting-key]'))).toBe('QITS_EGRESS_AGY_CLIENT_ID');
    expect(text(agyClientId.querySelector('[data-hosts]'))).toBe('oauth2.googleapis.com');
    expect(text(agyClientId.querySelector('[data-command]'))).toContain(
      'qits deployments settings set',
    );
    expect(text(agyClientId.querySelector('[data-command]'))).toContain('--secret');
    expect(agyClientId.querySelector('[data-test-secret]')).toBeNull();

    const agyClientSecret = clientSection.querySelector('#AGY_CLIENT_SECRET')!;
    expect(text(agyClientSecret.querySelector('[data-setting-key]'))).toBe(
      'QITS_EGRESS_AGY_CLIENT_SECRET',
    );
    expect(agyClientSecret.querySelector('[data-test-secret]')).toBeNull();
  });

  it('shows last refresh timestamp and refresh error alert on a managed harness OAuth login when present', async () => {
    const base = structuredClone(recorded<EgressSecretList>(TRACKED, 'listEgressSecrets'));
    const claude = base.inventory.find((s) => s.name === 'CLAUDE_OAUTH')!;
    const mutated: EgressSecretList = {
      ...base,
      inventory: base.inventory.map((s) =>
        s.name === claude.name
          ? {
              ...s,
              status: 'EXPIRING',
              lastRefreshAt: '2026-01-01T00:00:00Z',
              lastRefreshError: 'token endpoint returned HTTP 400 invalid_grant',
            }
          : s,
      ),
    };
    const { element } = await shown(mutated);
    const card = element.querySelector('#CLAUDE_OAUTH')!;
    expect(text(card.querySelector('[data-status]'))).toBe('Expiring');
    expect(card.querySelector('[data-last-refresh]')).not.toBeNull();
    expect(text(card.querySelector('[data-refresh-error]'))).toContain(
      'token endpoint returned HTTP 400 invalid_grant',
    );
  });

  it('highlights the secret targeted by the URL hash fragment across any section', async () => {
    const { element: grantTarget } = await shown(TRACKED, 'PROJECT_QITS_GITHUB_BACKUP');
    expect(grantTarget.querySelector('#HETZNER_DNS')?.getAttribute('data-targeted')).toBeNull();
    expect(
      grantTarget.querySelector('#PROJECT_QITS_GITHUB_BACKUP')?.getAttribute('data-targeted'),
    ).toBe('true');

    TestBed.resetTestingModule();
    const { element: oauthTarget } = await shown(TRACKED, 'CLAUDE_OAUTH');
    expect(oauthTarget.querySelector('#CLAUDE_OAUTH')?.getAttribute('data-targeted')).toBe('true');
    expect(oauthTarget.querySelector('#AGY_OAUTH')?.getAttribute('data-targeted')).toBeNull();

    TestBed.resetTestingModule();
    const { element: clientTarget } = await shown(TRACKED, 'AGY_CLIENT_SECRET');
    expect(clientTarget.querySelector('#AGY_CLIENT_SECRET')?.getAttribute('data-targeted')).toBe(
      'true',
    );
  });

  it('copies the CLI command for both grant secrets and OAuth client secrets', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const { fixture, element } = await shown(TRACKED);
    const grantBtn = element.querySelector<HTMLButtonElement>(
      '#PROJECT_QITS_GITHUB_BACKUP [data-copy-command]',
    )!;
    grantBtn.click();
    await ticked(fixture);
    expect(writeText).toHaveBeenCalledWith('qits egress secrets set GITHUB_BACKUP --project qits');
    expect(text(grantBtn)).toBe('Copied');

    const clientBtn = element.querySelector<HTMLButtonElement>(
      '#AGY_CLIENT_SECRET [data-copy-command]',
    )!;
    clientBtn.click();
    await ticked(fixture);
    expect(writeText).toHaveBeenLastCalledWith(
      'qits deployments settings set --application qits-egress-goservice --environment dev --key QITS_EGRESS_AGY_CLIENT_SECRET --secret',
    );
    expect(text(clientBtn)).toBe('Copied');
  });

  it('tests a stored grant secret with { stored: true } and refreshes the list', async () => {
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

  it('shows the inline empty grant notice while keeping OAuth and client sections visible when no grant table is held', async () => {
    const { element } = await shown(EMPTY);
    expect(text(element.querySelector('[data-lede]'))).toBe('4 secrets, 4 missing');
    expect(text(element.querySelector('[data-grant-empty]'))).toBe(
      'No egress secrets are declared in the current grant table.',
    );
    const cards = [...element.querySelectorAll('[data-egress-secret]')];
    expect(cards.map((c) => c.id)).toEqual([
      'AGY_OAUTH',
      'CLAUDE_OAUTH',
      'AGY_CLIENT_ID',
      'AGY_CLIENT_SECRET',
    ]);
    for (const card of cards) {
      expect(text(card.querySelector('[data-status]'))).toBe('Missing');
      expect(card.querySelector('[data-test-secret]')).toBeNull();
    }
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
