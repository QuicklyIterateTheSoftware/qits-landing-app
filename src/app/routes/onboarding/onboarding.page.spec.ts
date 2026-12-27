import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { client as onboardingClient } from '../../api/onboarding/client.gen';
import { provideHeyApiClient } from '../../api/onboarding/client/client.gen';
import { client as systemClient } from '../../api/system/client.gen';
import { onboardingGoldenMaster, systemGoldenMaster } from '../../../testing/golden-masters';
import { MINT_FORBIDDEN, READ_FORBIDDEN, REVOKE_FORBIDDEN } from '$core/onboarding/onboarding';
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

  it('mints for computers and targets only, and says where a phone and a person get their link (qits-5480)', async () => {
    await render(NO_TOKENS);
    expect(Array.from(select('kind').options).map((option) => option.value)).toEqual([
      'WORKSTATION',
      'TARGET',
    ]);
    const note = element().querySelector('[data-phones-and-people]')?.textContent;
    expect(note).toContain('Add device on the Network access page');
    expect(note).toContain('Invite a person on the Users page');
    // The tokens of before still show, and filter, by their kind.
    expect(Array.from(select('kind-filter').options).map((option) => option.value)).toContain(
      'DEVICE',
    );
  });

  it('mints a WORKSTATION token for 24h and shows it once, with its page, QR code and line', async () => {
    await render(NO_TOKENS);
    expect(button('Mint')?.disabled).toBe(true);
    expect(element().querySelector('[data-mint-blocked]')?.textContent).toContain('label');
    await type('label', 'laptop');
    expect(button('Mint')?.disabled).toBe(false);
    button('Mint')?.click();
    await redraw();
    const mint = http.expectOne((r) => r.url === TOKENS && r.method === 'POST');
    expect(mint.request.body).toEqual({
      kind: 'WORKSTATION',
      label: 'laptop',
      ttl: '24h',
    });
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
    button('Done')?.click();
    await redraw();
    expect(element().querySelector('[data-minted]')).toBeNull();
    expect(element().textContent).not.toContain(recorded.token);
  });

  it('mints a TARGET token for the target chosen from qits-system’s', async () => {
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
