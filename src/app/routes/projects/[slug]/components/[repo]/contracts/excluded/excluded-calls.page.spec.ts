import type { HttpTestingController } from '@angular/common/http/testing';
import { client as artifactsClient } from '../../../../../../../api/artifacts/client.gen';
import { provideHeyApiClient } from '../../../../../../../api/artifacts/client/client.gen';
import { artifactsGoldenMasters as masters } from '../../../../../../../../testing/golden-masters';
import {
  annotateLoadingPage,
  configureContractsPage,
  openContractsPage,
  REPO,
  SITE,
  SLUG,
  text,
  versionsAt,
} from '../../../../../../../../testing/contracts-pages';
import { ExcludedCallsPage } from './excluded-calls.page';

/**
 * The excluded calls page (qits-3877) against qits-artifacts-goservice's recorded files:
 * `@contracts/qits-events`' `contracts.json` and Go report, and `@contracts/qits-stt`'s
 * `contracts.json` and Java report, answered for the contracts site the plain specs' catalog finds
 * (`contracts-pages.ts`).
 */
const EVENTS_CONTRACTS = masters.body('a contracts site with excluded calls', 'getDocsFile');
const EVENTS_REPORT = masters.body('a contracts site with an excluded-calls report', 'getDocsFile');
const STT_CONTRACTS = masters.body('a consumer-only contracts site', 'getDocsFile');
const STT_REPORT = masters.body(
  'a consumer-only contracts site with an excluded-calls report',
  'getDocsFile',
);

describe('ExcludedCallsPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    http = configureContractsPage(
      'projects/:slug/components/:repo/contracts/excluded',
      ExcludedCallsPage,
      provideHeyApiClient(artifactsClient),
    );
  });

  afterEach(() => http.verify());

  const url = (repo = REPO) => `/projects/${SLUG}/components/${repo}/contracts/excluded`;

  it('lists each excluded call site with its places, kind, reason and count', async () => {
    const { element, answer } = await openContractsPage(http, url());
    await answer('contracts.json', EVENTS_CONTRACTS);
    expect(text(element)).toContain('Reading the excluded calls…');
    await answer('excluded-calls.json', EVENTS_REPORT);

    expect(text(element.querySelector('h1'))).toBe('Excluded calls');
    expect(text(element.querySelector('.call-site-count'))).toBe('4 excluded call sites');
    expect(text(element.querySelector('.guard'))).toBe('Go guard');
    const rows = [...element.querySelectorAll('tr.entry')];
    expect(
      rows.map((r) => [
        text(r.querySelector('.name')),
        text(r.querySelector('.kind')),
        text(r.querySelector('.count')),
        !!r.querySelector('.stale'),
      ]),
    ).toEqual([
      ['internal/probe.Ping', 'Call site', '3', false],
      ['telemetry.Setup', 'Library', '1', false],
      ['auth.SessionGate', 'Exempt library', '1', false],
      ['internal/gone.Call', 'Call site', '0', true],
    ]);
    expect([...rows[0].querySelectorAll('.where li')].map(text)).toEqual([
      'internal/probe/probe.go:42',
      'internal/probe/probe.go:57',
    ]);
    expect(text(rows[0].querySelector('.reason'))).toBe(
      "a liveness probe of the subscriber's own URL",
    );
    expect(rows[0].getAttribute('data-qits-item')).toBe('name=internal/probe.Ping');

    const providers = [...element.querySelectorAll('li.provider')];
    expect(providers.map((p) => text(p.querySelector('[data-qits-field="provider"]')))).toEqual([
      'qits-idp-service',
      'qits-observability-service',
    ]);
    expect(text(providers[1].querySelector('.operation'))).toBe(
      'all operations the mirror calls no door of it',
    );

    // The tab counts the call sites and the mirror's rows, and is the current one.
    const tabs = [...element.querySelectorAll('a.section')];
    expect(tabs.map((a) => [text(a), a.getAttribute('aria-current')])).toEqual([
      ['Contracts', null],
      ['Entities', null],
      ['Excluded calls 6', 'page'],
    ]);
  });

  it('lists a consumer-only bundle’s calls, the mirror leaving nothing out', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.1'));
    await answer('contracts.json', STT_CONTRACTS, '2100.1.1');
    await answer('excluded-calls.json', STT_REPORT, '2100.1.1');
    expect(text(element.querySelector('.guard'))).toBe('Java guard');
    expect([...element.querySelectorAll('tr.entry .name')].map(text)).toEqual([
      'WhisperClient.transcribe',
      'java.net.http.HttpClient',
    ]);
    expect(text(element.querySelector('.mirror'))).toContain(
      'The mirror leaves no provider operation out.',
    );
  });

  it('says so when the version excludes nothing', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.2'));
    await answer('contracts.json', null, '2100.1.2', 404);
    await answer('excluded-calls.json', null, '2100.1.2', 404);
    expect(text(element.querySelector('.empty'))).toBe(`${REPO} excludes no outbound API calls.`);
    expect(element.querySelector('table')).toBeNull();
    expect(element.querySelector('.excluded-count')).toBeNull();
  });

  it('says so when a count has no report behind it', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.3'));
    await answer('contracts.json', STT_CONTRACTS, '2100.1.3');
    await answer('excluded-calls.json', null, '2100.1.3', 404);
    expect(text(element.querySelector('.no-report'))).toBe(
      `${SITE} 2100.1.3 publishes no report of its excluded call sites.`,
    );
    expect(text(element.querySelector('.call-site-count'))).toBe('2 excluded call sites');
  });

  it('says which file could not be read', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.4'));
    await answer('contracts.json', null, '2100.1.4', 500);
    await answer('excluded-calls.json', null, '2100.1.4', 500);
    expect(text(element.querySelector('.report-error'))).toBe(
      `Could not read the excluded calls of ${SITE} 2100.1.4.`,
    );
    expect(text(element.querySelector('.summary-error'))).toBe(
      `Could not read the contracts summary of ${SITE} 2100.1.4.`,
    );
    expect(element.querySelector('.empty')).toBeNull();
  });

  // The server render (qits-2504).
  it('serializes for hydration while the bundle is still loading', async () => {
    await expect(annotateLoadingPage(http, url())).resolves.toBeUndefined();
  });
});
