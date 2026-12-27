import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { client as onboardingClient } from '../../api/onboarding/client.gen';
import { provideHeyApiClient } from '../../api/onboarding/client/client.gen';
import { client as systemClient } from '../../api/system/client.gen';
import { onboardingGoldenMaster, systemGoldenMaster } from '../../../testing/golden-masters';
import {
  ANDROID_APP_LATEST_PATH,
  androidAppUrl,
  downloadKeyOf,
} from '$core/network-access/android-app';
import { MINT_FORBIDDEN, READ_FORBIDDEN, REVOKE_FORBIDDEN } from '$core/onboarding/onboarding';
import { DomainPlatformOrigins, PlatformOrigins } from '$core/platform/platform-origins';
import { qrDrawing } from '$ui/components/qr-code/qr-code';
import { OnboardingPage } from './onboarding.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const NO_TOKENS = 'no onboarding tokens';
const ACTIVE = 'an active device token';
const REVOKED = 'a revoked device token';
const TARGET = 'a target registered in qits-system';
const UNKNOWN_TARGET = 'a target qits-system does not know';

const TOKENS = '/onboarding/api/tokens';
const AUDIT = '/onboarding/api/audit';
const TARGETS = '/system/api/targets';

/** The recorded token's id, which every "an active device token" recording names. */
const TOKEN_ID = '00000000-0000-4000-8000-000000000001';

/** The qits app's public download, on the public host of the stated platform domain. */
const APK = `https://public.qits.example.test${ANDROID_APP_LATEST_PATH}`;

describe('OnboardingPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<OnboardingPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(onboardingClient),
        provideHeyApiClient(systemClient),
        { provide: PlatformOrigins, useValue: new DomainPlatformOrigins('qits.example.test') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  // Not `whenStable()`: a resource whose request waits for the spec's answer is a pending task.
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string, within: ParentNode = element()) =>
    Array.from(within.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  const tokenRows = () => Array.from(element().querySelectorAll('[data-token]'));
  const auditRows = () => Array.from(element().querySelectorAll('[data-audit-entry]'));
  const select = (name: string) =>
    element().querySelector(`select[name="${name}"]`) as HTMLSelectElement;
  const choose = async (name: string, value: string) => {
    const field = select(name);
    field.value = value;
    field.dispatchEvent(new Event('change'));
    await redraw();
  };
  const radio = (name: string, value: string) =>
    element().querySelector(
      `input[type="radio"][name="${name}"][value="${value}"]`,
    ) as HTMLInputElement | null;
  const pick = async (name: string, value: string) => {
    const field = radio(name, value);
    if (!field) throw new Error(`no ${name} radio ${value}`);
    field.checked = true;
    field.dispatchEvent(new Event('change'));
    await redraw();
  };
  const type = async (name: string, value: string) => {
    const field = element().querySelector(`input[name="${name}"]`) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await redraw();
  };

  /** Opens the page and answers its two reads with `state`'s recordings. */
  async function render(state: string = ACTIVE) {
    fixture = TestBed.createComponent(OnboardingPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(state, 'listTokens'));
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(state, 'listAudit'));
    await redraw();
  }

  it('lists the tokens with kind, state, minted by and at, expires, redeemed and peer', async () => {
    await render();
    const [row] = tokenRows();
    expect(tokenRows()).toHaveLength(1);
    expect(row.getAttribute('data-token')).toBe(TOKEN_ID);
    expect(row.textContent).toContain('laptop');
    expect(row.textContent).toContain('device');
    expect(row.querySelector('ui-chip')?.textContent?.trim()).toBe('active');
    expect(row.textContent).toContain('operator');
    expect(row.textContent).toContain('2026-01-01 00:00 UTC');
    expect(button('Revoke', row)).toBeTruthy();
    expect(button('Audit', row)).toBeTruthy();
  });

  it('lists the audit newest first, each entry’s token named by its label', async () => {
    await render();
    const [entry] = auditRows();
    expect(auditRows()).toHaveLength(1);
    expect(entry.textContent).toContain('MINT');
    expect(entry.querySelector('ui-chip')?.textContent?.trim()).toBe('ok');
    expect(entry.textContent).toContain('operator');
    // The token's label, from the Tokens table.
    expect(entry.textContent).toContain('laptop');
  });

  it('says no token is minted and nothing is audited yet', async () => {
    await render(NO_TOKENS);
    expect(element().querySelector('[data-no-tokens]')?.textContent).toContain(
      'No token minted yet.',
    );
    expect(element().querySelector('[data-no-audit]')?.textContent).toContain(
      'Nothing audited yet.',
    );
  });

  it('narrows the tokens by state and kind', async () => {
    await render(NO_TOKENS);
    await choose('state-filter', 'ACTIVE');
    http.expectOne(`${TOKENS}?state=ACTIVE`).flush(onboardingGoldenMaster(NO_TOKENS, 'listTokens'));
    await redraw();
    expect(element().querySelector('[data-no-tokens]')?.textContent).toContain(
      'No token matches these filters.',
    );
    await choose('kind-filter', 'DEVICE');
    http
      .expectOne(`${TOKENS}?state=ACTIVE&kind=DEVICE`)
      .flush(onboardingGoldenMaster(ACTIVE, 'listTokens'));
    await redraw();
    expect(tokenRows()).toHaveLength(1);
  });

  it('narrows the audit to one token, and back to every entry', async () => {
    await render();
    button('Audit', tokenRows()[0])?.click();
    await redraw();
    http
      .expectOne(`${AUDIT}?tokenId=${TOKEN_ID}`)
      .flush(onboardingGoldenMaster(ACTIVE, 'listAudit'));
    await redraw();
    expect(element().querySelector('#audit-heading')?.textContent).toContain('Audit of one token');
    expect(button('Audit shown', tokenRows()[0])?.disabled).toBe(true);
    button('Show all')?.click();
    await redraw();
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(ACTIVE, 'listAudit'));
    await redraw();
    expect(element().querySelector('#audit-heading')?.textContent?.trim()).toBe('Audit');
  });

  it('says the read roles on a 403', async () => {
    fixture = TestBed.createComponent(OnboardingPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(TOKENS).flush(null, { status: 403, statusText: 'Forbidden' });
    http.expectOne(AUDIT).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    const alerts = Array.from(element().querySelectorAll('[role="alert"]')).map((a) =>
      a.textContent?.trim(),
    );
    expect(alerts).toEqual([READ_FORBIDDEN, READ_FORBIDDEN]);
    expect(element().querySelector('table')).toBeNull();
  });

  /**
   * Mints "laptop" as a DEVICE token (the form as it stands) and answers the mint and the reads;
   * `changes` replaces fields of the recorded answer.
   */
  async function mintDevice(changes: { pageUrl?: string } = {}) {
    await type('label', 'laptop');
    button('Mint')?.click();
    await redraw();
    const mint = http.expectOne((r) => r.url === TOKENS && r.method === 'POST');
    // The app is a presentation choice: the body never carries it.
    expect(mint.request.body).toEqual({ kind: 'DEVICE', label: 'laptop', ttl: '24h' });
    mint.flush({ ...recordedMint(), ...changes }, { status: 201, statusText: 'Created' });
    await redraw();
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(ACTIVE, 'listTokens'));
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(ACTIVE, 'listAudit'));
    await redraw();
  }

  const recordedMint = () =>
    onboardingGoldenMaster<{ token: string; pageUrl: string; line: string }>(
      NO_TOKENS,
      'mintToken',
    );
  /** The QR code's drawn modules under `within`: equal to `qrDrawing(text)`'s for the text it holds. */
  const qrPath = (within: Element | null | undefined) =>
    within?.querySelector('ui-qr-code svg path')?.getAttribute('d') ?? null;

  it('asks which app a DEVICE token is for, the qits app by default, and only for a DEVICE', async () => {
    await render(NO_TOKENS);
    const choice = element().querySelector('[data-device-app]');
    expect(choice?.querySelector('legend')?.textContent).toContain('Which app will use it?');
    expect(radio('device-app', 'QITS')?.checked).toBe(true);
    expect(radio('device-app', 'QITS')?.required).toBe(true);
    expect(radio('device-app', 'WIREGUARD')?.checked).toBe(false);
    expect(choice?.textContent).toContain('qits app');
    expect(choice?.textContent).toContain('WireGuard app');
    await choose('kind', 'WORKSTATION');
    expect(element().querySelector('[data-device-app]')).toBeNull();
  });

  it('walks a qits app’s DEVICE token through installing the app, then enrolling it', async () => {
    await render(NO_TOKENS);
    await mintDevice();
    const recorded = recordedMint();
    const wizard = () => element().querySelector('[data-wizard]');
    // Step 1: install the app, from the public download with the token's download key (qits-5197;
    // a recording from before it has no key, and the link none); the token is not shown yet.
    const apk = androidAppUrl('https://public.qits.example.test', downloadKeyOf(recorded.token));
    expect(wizard()?.getAttribute('data-step')).toBe('1');
    expect(wizard()?.querySelector('[data-step-indicator]')?.textContent?.trim()).toBe(
      'Step 1 of 2',
    );
    expect(wizard()?.textContent).toContain('Install the qits app');
    expect(wizard()?.textContent).toContain(
      'Scan with the phone’s camera to download and install the qits app. Skip this if it is already installed.',
    );
    expect(wizard()?.querySelector('a[data-android-link]')?.getAttribute('href')).toBe(apk);
    expect(apk.startsWith(APK)).toBe(true);
    expect(qrPath(wizard())).toBe(qrDrawing(apk)?.path);
    expect(wizard()?.querySelector('ui-qr-code svg')?.getAttribute('aria-label')).toBe(
      'Download link of the qits app',
    );
    expect(element().textContent).not.toContain(recorded.token);
    expect(element().querySelector('[data-minted-line]')).toBeNull();
    expect(button('Done')).toBeUndefined();
    // Step 2: enroll the app by scanning the redeem page, or pasting the token.
    button('I have the app')?.click();
    await redraw();
    expect(wizard()?.getAttribute('data-step')).toBe('2');
    expect(wizard()?.querySelector('[data-step-indicator]')?.textContent?.trim()).toBe(
      'Step 2 of 2',
    );
    expect(wizard()?.textContent).toContain('Enroll the app');
    expect(wizard()?.querySelector('[data-app-hint]')?.textContent).toContain(
      'In the qits app, tap Scan and scan this code.',
    );
    expect(qrDrawing(recorded.pageUrl)).toBeDefined();
    expect(qrPath(wizard())).toBe(qrDrawing(recorded.pageUrl)?.path);
    expect(wizard()?.querySelector('[data-minted-token]')?.textContent).toContain(recorded.token);
    expect(wizard()?.querySelector('a[data-android-link]')).toBeNull();
    // Back to step 1, and forward again.
    button('Back')?.click();
    await redraw();
    expect(wizard()?.getAttribute('data-step')).toBe('1');
    button('I have the app')?.click();
    await redraw();
    button('Done')?.click();
    await redraw();
    expect(element().querySelector('[data-minted]')).toBeNull();
    expect(element().textContent).not.toContain(recorded.token);
  });

  /** The install step's link. No token shows no wizard, so that case reads the field itself. */
  const downloadLink = () =>
    element().querySelector('a[data-android-link]')?.getAttribute('href') ?? null;

  it('offers the download on the public host while no token is minted', async () => {
    await render(NO_TOKENS);
    expect(fixture.componentInstance['androidUrl']()).toBe(APK);
  });

  // The recorded `pageUrl` is on the public host of today; the others are derived from it.
  for (const [name, pageUrl, origin] of [
    ['the old host', undefined, 'https://public.qits.example.test'],
    [
      'the new host with its port',
      'https://qits.public.example.test:8443/onboarding/?k=a#t=b',
      'https://qits.public.example.test:8443',
    ],
    ['no usable URL', 'not a URL', 'https://public.qits.example.test'],
    [
      'a URL that is not https',
      'http://qits.public.example.test/onboarding/',
      'https://public.qits.example.test',
    ],
  ] as const) {
    it(`links the download for a token whose pageUrl has ${name}`, async () => {
      await render(NO_TOKENS);
      await mintDevice(pageUrl === undefined ? {} : { pageUrl });
      const key = downloadKeyOf(recordedMint().token);
      expect(downloadLink()).toBe(androidAppUrl(origin, key));
    });
  }

  it('starts a new mint’s wizard at step 1', async () => {
    await render(NO_TOKENS);
    await mintDevice();
    button('I have the app')?.click();
    await redraw();
    button('Done')?.click();
    await redraw();
    // The tokens and the audit stay as read; mint again.
    await mintDevice();
    expect(element().querySelector('[data-wizard]')?.getAttribute('data-step')).toBe('1');
  });

  it('mints a WireGuard app’s DEVICE token for 24h and shows it once, with its page, QR code, line and app hint', async () => {
    await render(NO_TOKENS);
    await pick('device-app', 'WIREGUARD');
    expect(button('Mint')?.disabled).toBe(true);
    expect(element().querySelector('[data-mint-blocked]')?.textContent).toContain('label');
    await type('label', 'laptop');
    expect(button('Mint')?.disabled).toBe(false);
    button('Mint')?.click();
    await redraw();
    const mint = http.expectOne((r) => r.url === TOKENS && r.method === 'POST');
    expect(mint.request.body).toEqual({ kind: 'DEVICE', label: 'laptop', ttl: '24h' });
    mint.flush(onboardingGoldenMaster(NO_TOKENS, 'mintToken'), {
      status: 201,
      statusText: 'Created',
    });
    await redraw();
    // The tokens and the audit are read again, so the new row and its MINT show.
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(ACTIVE, 'listTokens'));
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(ACTIVE, 'listAudit'));
    await redraw();
    const minted = element().querySelector('[data-minted]');
    const recorded = onboardingGoldenMaster<{ token: string; pageUrl: string; line: string }>(
      NO_TOKENS,
      'mintToken',
    );
    expect(minted?.querySelector('[data-minted-token]')?.textContent).toContain(recorded.token);
    expect(minted?.querySelector('[data-minted-page]')?.textContent).toContain(recorded.pageUrl);
    // The one line carries the token, so a single paste runs without a prompt.
    const oneLine = recorded.line.replace(
      /\|\s*sh\s*$/,
      `| QITS_ONBOARDING_TOKEN='${recorded.token}' sh`,
    );
    expect(oneLine).toContain(`QITS_ONBOARDING_TOKEN='${recorded.token}'`);
    expect(minted?.querySelector('[data-minted-line]')?.textContent).toContain(oneLine);
    expect(minted?.querySelector('[data-minted-line]')?.textContent).toMatch(
      /\| QITS_ONBOARDING_TOKEN='[^']+' sh/,
    );
    expect(minted?.textContent).toContain('it works once');
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => Promise.resolve(void written.push(text)) },
    });
    const copy = minted
      ?.querySelector('[data-minted-line]')
      ?.querySelector<HTMLButtonElement>('button');
    copy?.click();
    await redraw();
    expect(written).toEqual([oneLine]);
    expect(minted?.querySelector('ui-qr-code')).toBeTruthy();
    expect(minted?.querySelector('[data-app-hint]')?.textContent).toContain(
      'or scan with the qits app',
    );
    // The WireGuard app's answer is today's card: no wizard, no download step.
    expect(minted?.querySelector('[data-wizard]')).toBeNull();
    expect(minted?.querySelector('a[data-android-link]')).toBeNull();
    button('Done')?.click();
    await redraw();
    expect(element().querySelector('[data-minted]')).toBeNull();
    expect(element().textContent).not.toContain(recorded.token);
  });

  it('mints a TARGET token for the target chosen from qits-system’s, without the app hint', async () => {
    await render(NO_TOKENS);
    await choose('kind', 'TARGET');
    http.expectOne(TARGETS).flush(systemGoldenMaster('a declared target', 'listTargets'));
    await redraw();
    await type('label', 'lab');
    expect(element().querySelector('[data-mint-blocked]')?.textContent).toContain('target');
    await choose('ttl', '168h');
    await choose('target', TOKEN_ID);
    button('Mint')?.click();
    await redraw();
    const mint = http.expectOne((r) => r.url === TOKENS && r.method === 'POST');
    expect(mint.request.body).toEqual({
      kind: 'TARGET',
      label: 'lab',
      ttl: '168h',
      targetId: TOKEN_ID,
    });
    mint.flush(onboardingGoldenMaster(TARGET, 'mintToken'), { status: 201, statusText: 'Created' });
    await redraw();
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(NO_TOKENS, 'listTokens'));
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(NO_TOKENS, 'listAudit'));
    await redraw();
    expect(element().querySelector('[data-minted-line]')?.textContent).toContain(
      'sudo env QITS_ONBOARDING_TOKEN=',
    );
    expect(element().querySelector('[data-app-hint]')).toBeNull();
  });

  it('says a refused mint in the service’s own words, and a 403 by role', async () => {
    await render(NO_TOKENS);
    await type('label', 'lab');
    button('Mint')?.click();
    await redraw();
    http
      .expectOne((r) => r.url === TOKENS && r.method === 'POST')
      .flush(onboardingGoldenMaster(UNKNOWN_TARGET, 'mintToken'), {
        status: 400,
        statusText: 'Bad Request',
      });
    await redraw();
    expect(element().querySelector('[data-mint-refusal]')?.textContent).toContain(
      'qits-system knows no target',
    );
    button('Mint')?.click();
    await redraw();
    http
      .expectOne((r) => r.url === TOKENS && r.method === 'POST')
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[data-mint-refusal]')?.textContent?.trim()).toBe(
      MINT_FORBIDDEN,
    );
  });

  it('revokes an ACTIVE token once confirmed, then reads the tokens and the audit again', async () => {
    await render();
    button('Revoke', tokenRows()[0])?.click();
    await redraw();
    expect(button('Cancel')).toBeTruthy();
    button('Confirm revoke?', tokenRows()[0])?.click();
    await redraw();
    const revoke = http.expectOne(`${TOKENS}/${TOKEN_ID}`);
    expect(revoke.request.method).toBe('DELETE');
    revoke.flush(onboardingGoldenMaster(ACTIVE, 'revokeToken'));
    await redraw();
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(NO_TOKENS, 'listTokens'));
    http.expectOne(AUDIT).flush(onboardingGoldenMaster(NO_TOKENS, 'listAudit'));
    await redraw();
    expect(element().querySelector('[data-revoke-refusal]')).toBeNull();
    expect(tokenRows()).toHaveLength(0);
  });

  it('says a revoke of a token no longer active, and reads the tokens again', async () => {
    await render();
    button('Revoke', tokenRows()[0])?.click();
    await redraw();
    button('Confirm revoke?', tokenRows()[0])?.click();
    await redraw();
    http.expectOne(`${TOKENS}/${TOKEN_ID}`).flush(onboardingGoldenMaster(REVOKED, 'revokeToken'), {
      status: 409,
      statusText: 'Conflict',
    });
    await redraw();
    expect(element().querySelector('[data-revoke-refusal]')?.textContent).toContain(
      'no longer active',
    );
    http.expectOne(TOKENS).flush(onboardingGoldenMaster(ACTIVE, 'listTokens'));
    await redraw();
  });

  it('says a revoke refused by role', async () => {
    await render();
    button('Revoke', tokenRows()[0])?.click();
    await redraw();
    button('Confirm revoke?', tokenRows()[0])?.click();
    await redraw();
    http.expectOne(`${TOKENS}/${TOKEN_ID}`).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[data-revoke-refusal]')?.textContent?.trim()).toBe(
      REVOKE_FORBIDDEN,
    );
  });
});
