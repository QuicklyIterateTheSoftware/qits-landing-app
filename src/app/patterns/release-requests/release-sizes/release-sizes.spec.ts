import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { SizeReportAnswer } from '$core/release-requests/size-report.consumes';
import { releaseGoldenMasters as masters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ReleaseSizes } from './release-sizes';

const AVAILABLE = 'a release request with a test report';
const OUTDATED = 'a release request whose newer test report is outdated';
const PRUNED = 'a release request whose test report was pruned';
const NO_SIZES = 'a release request whose test report has no sizes';
const NO_REPORT = 'a release request without a test report';

const reportOf = (state: string) =>
  masters.body<SizeReportAnswer>(state, 'getReleaseRequestSizeReport');
const request = releaseRequest();

describe('ReleaseSizes', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
        { provide: ProjectReleaseRequests, useValue: { requests: () => [] } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const words = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function render() {
    const fixture = TestBed.createComponent(ReleaseSizes);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('slug', 'contract');
    const settle = async () => {
      for (let round = 0; round < 3; round++) {
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    await settle();
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => words(element.querySelector(selector));
    const read = () => http.expectOne(releaseUrl(request, '/size-report'));
    const flush = async (body: SizeReportAnswer) => {
      read().flush(body);
      await settle();
    };
    return { element, settle, text, read, flush };
  }

  it('shows summary KPIs, baseline delta, treemap, and breakdown table for an AVAILABLE report', async () => {
    const { element, text, flush } = await render();
    await flush(reportOf(AVAILABLE));

    expect(text('[data-producer]')).toBe('angular-esbuild');
    expect(text('[data-kpi-total]')).toContain('402 KiB');
    expect(text('[data-total-delta]')).toContain('+13.7 KiB');
    expect(text('[data-baseline]')).toContain('2026.1209.104500');
    expect(element.querySelectorAll('[data-treemap] button')).toHaveLength(5);
    expect(element.querySelectorAll('[data-size-row]')).toHaveLength(5);
  });

  it('switches between Raw and Gzip metrics and hides toggle when compressedBytes is absent', async () => {
    const { element, settle, text, flush } = await render();
    await flush(reportOf(AVAILABLE));

    const rawBtn = element.querySelector<HTMLButtonElement>('[data-metric="raw"]')!;
    const gzipBtn = element.querySelector<HTMLButtonElement>('[data-metric="compressed"]')!;
    expect(rawBtn.getAttribute('aria-pressed')).toBe('true');
    expect(gzipBtn.getAttribute('aria-pressed')).toBe('false');

    gzipBtn.click();
    await settle();
    expect(rawBtn.getAttribute('aria-pressed')).toBe('false');
    expect(gzipBtn.getAttribute('aria-pressed')).toBe('true');
    expect(text('[data-kpi-total]')).toContain('116 KiB');

    // Producer without compressed sizes hides the Raw/Gzip toggle and Gzip column.
    const rawOnly = await render();
    const base = reportOf(AVAILABLE);
    await rawOnly.flush({
      ...base,
      producer: 'go-binary',
      totals: { rawBytes: 12000000, compressedBytes: null },
      categories: [{ category: 'binary', rawBytes: 12000000, compressedBytes: null, count: 1 }],
      entries: [
        {
          name: 'qits-server',
          file: 'bin/qits-server',
          category: 'binary',
          rawBytes: 12000000,
          compressedBytes: null,
          entryPoint: 'cmd/server',
          inputs: [],
          truncatedInputs: 0,
        },
      ],
    });
    expect(rawOnly.text('[data-producer]')).toBe('go-binary');
    expect(rawOnly.element.querySelector('[data-metric-toggle]')).toBeNull();
    expect(rawOnly.element.querySelector('[data-sort="compressed"]')).toBeNull();
  });

  it('drills down from outputs to module groups to individual files and back via breadcrumbs', async () => {
    const { element, settle, text, flush } = await render();
    await flush(reportOf(AVAILABLE));

    // Click main.js tile -> module groups
    element.querySelector<HTMLButtonElement>('[data-tile="main.js"]')!.click();
    await settle();
    expect(text('[data-treemap-breadcrumbs]')).toContain('main.js');
    expect(element.querySelector('[data-tile="@angular/core"]')).not.toBeNull();

    // Click @angular/core tile -> individual files
    element.querySelector<HTMLButtonElement>('[data-tile="@angular/core"]')!.click();
    await settle();
    expect(text('[data-treemap-breadcrumbs]')).toContain('@angular/core');
    expect(element.querySelector('[data-tile="core.mjs"]')).not.toBeNull();

    // Breadcrumb back to entry, then back to root
    element.querySelector<HTMLButtonElement>('[data-crumb="entry"]')!.click();
    await settle();
    expect(element.querySelector('[data-tile="@angular/core"]')).not.toBeNull();

    element.querySelector<HTMLButtonElement>('[data-crumb="root"]')!.click();
    await settle();
    expect(element.querySelectorAll('[data-treemap] button')).toHaveLength(5);
  });

  it('filters by category and search, sorts columns, and expands per-entry module breakdown', async () => {
    const { element, settle, flush } = await render();
    await flush(reportOf(AVAILABLE));

    // Category filter pill
    const lazyBtn = element.querySelector<HTMLButtonElement>('[data-filter-category="lazy"]')!;
    lazyBtn.click();
    await settle();
    expect(lazyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelectorAll('[data-size-row]')).toHaveLength(1);
    expect(element.querySelector('[data-size-row="chunk-settings.js"]')).not.toBeNull();

    // Reset to All and search by module name
    element.querySelector<HTMLButtonElement>('[data-filter-category="all"]')!.click();
    await settle();
    const input = element.querySelector<HTMLInputElement>('[data-size-search]')!;
    input.value = 'rxjs';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(element.querySelectorAll('[data-size-row]')).toHaveLength(1);
    expect(element.querySelector('[data-size-row="chunk-settings.js"]')).not.toBeNull();

    // Clear search and sort by name ascending
    input.value = '';
    input.dispatchEvent(new Event('input'));
    await settle();
    element.querySelector<HTMLButtonElement>('[data-sort="name"]')!.click();
    await settle();
    const rowNames = [...element.querySelectorAll('[data-size-row]')].map((el) =>
      el.getAttribute('data-size-row'),
    );
    expect(rowNames[0]).toBe('chunk-settings.js');

    // Expand row to inspect contributing modules
    const expandBtn = element.querySelector<HTMLButtonElement>('[data-expand-row="main.js"]')!;
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    expandBtn.click();
    await settle();
    expect(expandBtn.getAttribute('aria-expanded')).toBe('true');
    expect(words(element.querySelector('[data-size-detail]'))).toContain('@angular/core');
  });

  it('handles OUTDATED, PRUNED, NO_SIZES, NO_REPORT, and error retry states cleanly', async () => {
    const outdated = await render();
    await outdated.flush(reportOf(OUTDATED));
    expect(outdated.text('[data-sizes-outdated]')).toBe('OUTDATED');
    expect(outdated.text('[data-sizes-outdated-note]')).toContain('earlier commit');

    const pruned = await render();
    await pruned.flush(reportOf(PRUNED));
    expect(pruned.text('[data-kpi-total]')).toContain('402 KiB');
    expect(pruned.text('[data-sizes-pruned]')).toContain('pruned');
    expect(pruned.element.querySelector('[data-treemap]')).toBeNull();

    const noSizes = await render();
    await noSizes.flush(reportOf(NO_SIZES));
    expect(noSizes.text('[data-no-sizes]')).toContain('recorded no build size data');

    const noReport = await render();
    await noReport.flush(reportOf(NO_REPORT));
    expect(noReport.text('[data-no-sizes]')).toContain('no build of this request has stored');

    // Error + Retry
    const failed = await render();
    failed.read().flush(null, { status: 503, statusText: 'Unavailable' });
    await failed.settle();
    const failure = failed.element.querySelector('ui-load-failure')!;
    expect(failure.classList).not.toContain('hidden');
    failure.querySelector('button')!.click();
    await failed.settle();
    await failed.flush(reportOf(AVAILABLE));
    expect(failure.classList).toContain('hidden');
    expect(failed.text('[data-kpi-total]')).toContain('402 KiB');
  });
});
