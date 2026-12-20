import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as observabilityClient } from '../../../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../../../api/observability/client/client.gen';
import type { MemoryReport } from '$core/observability/observability.consumes';
import { isRecorded, observabilityGoldenMasters } from '../../../../../../testing/golden-masters';
import { ObservabilityMemoryPage } from './observability-memory.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const MEMORY = 'daily memory of two platform services';
const REPORT = '/observability/api/memory';
const MiB = 1024 * 1024;

/**
 * The recorded report: `qits-example`, OOM-killed once and its limit hit seven times in its older
 * version (peak anon 250000000 bytes, cgroup peak 260000000), and `qits-other`, with no limit and
 * no anon reading.
 */
const recorded = (): MemoryReport =>
  observabilityGoldenMasters.body<MemoryReport>(MEMORY, 'getMemoryReport');

/**
 * The Memory page (qits-3830) on answers no recording holds, so a screenshot cannot show them, each
 * derived from qits-observability's recorded report ("daily memory of two platform services"): a
 * service near its limit without a kill (the recorded `qits-other` given a limit just above its
 * peak), one with headroom and nothing hit (the recorded `qits-example` cleared of its kills and
 * hits), an empty report, and the window and service lens as sent. Skipped until the pin records
 * the state.
 */
describe.skipIf(!isRecorded(MEMORY, 'getMemoryReport', observabilityGoldenMasters))(
  'ObservabilityMemoryPage',
  () => {
    let http: HttpTestingController;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          provideHeyApiClient(observabilityClient),
        ],
      });
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    /** Runs the page's effects and lets the client build its requests. */
    async function ticked() {
      for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await settle();
      }
    }

    /** The page at `url`, its report `answer`; the read's query. */
    async function shown(answer: MemoryReport, url = '/') {
      await TestBed.inject(Router).navigateByUrl(url);
      const fixture = TestBed.createComponent(ObservabilityMemoryPage);
      fixture.detectChanges();
      await ticked();
      const [read] = http.match((request) => request.url.split('?')[0] === REPORT);
      const sent = new URL(read.request.urlWithParams, 'http://x').searchParams;
      read.flush(answer);
      await ticked();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      return { fixture, element, sent, rows: [...element.querySelectorAll('[data-service]')] };
    }

    it('sends the default window, lists the OOM-killed service first with its versions', async () => {
      const { rows, sent, element } = await shown(recorded());
      expect([...sent.entries()]).toEqual([['days', '10']]);
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).toContain('qits-example');
      expect(rows[0].querySelector('[data-pressure]')?.textContent).toContain('OOM-killed');
      // The peak anon memory (qits-4289), the cgroup peak beside it as including the page cache.
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('238 MiB');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('512 MiB');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('47%');
      expect(rows[0].querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('46.6');
      expect(rows[0].querySelector('[data-cgroup-peak]')?.textContent).toMatch(
        /cgroup peak \(incl\. page cache\) 248 MiB\s+on 2025-12-31/,
      );
      expect(rows[0].querySelector('[data-oom-kills]')?.textContent).toContain('1 OOM kill');
      expect(rows[0].querySelector('[data-limit-hits]')?.textContent).toMatch(
        /7 limit hits \(incl\. cache\s+reclaim\)/,
      );
      const versions = [...rows[0].querySelectorAll('[data-version]')];
      expect(versions.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual([
        '2026.1231.120000',
        expect.stringContaining('2026.1230.100000'),
      ]);
      expect(versions[1].textContent).toContain('OOM-killed');
      expect(versions[1].textContent).toContain('93%');
      expect(versions[1].querySelector('[data-cgroup-peak]')?.textContent).toContain('248 MiB');
      expect(versions[1].textContent).toContain('2025-12-30 – 2025-12-31');
      expect(rows[1].textContent).toContain('qits-other');
      expect(rows[1].querySelector('[data-pressure]')?.textContent).toContain('no limit');
      expect(rows[1].querySelector('[data-peak]')?.textContent).toContain('no limit');
      expect(rows[1].querySelector('[data-peak]')?.textContent).toContain('unknown');
      expect(rows[1].querySelector('[data-peak]')?.textContent).not.toContain('%');
      expect(element.querySelector('[data-summary]')?.textContent).toContain(
        '2025-12-23 to 2026-01-01 (UTC) · 2 services: 1 OOM-killed',
      );
    });

    it('marks a service near its limit, and leaves one with headroom without a chip', async () => {
      const [example, other] = recorded().services ?? [];
      const roomy = { ...example, oomKills: 0, limitHits: 0 };
      const near = { ...other, workingSetPeakBytes: 50_000_000, limitBytes: 52_000_000 };
      const { rows, element } = await shown({ ...recorded(), services: [roomy, near] });
      expect(rows[0].textContent).toContain('qits-other');
      expect(rows[0].querySelector('[data-pressure]')?.textContent).toContain('near limit');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('96%');
      expect(rows[1].textContent).toContain('qits-example');
      expect(rows[1].querySelector('[data-pressure]')).toBeNull();
      expect(element.querySelector('[data-summary]')?.textContent).toContain(
        '2 services: 1 at or near the limit',
      );
    });

    it('sends the window and the service from the URL, and shows the filter', async () => {
      const { sent, element } = await shown(recorded(), '/?days=35&service=qits-example');
      expect(sent.get('days')).toBe('35');
      expect(sent.get('service')).toBe('qits-example');
      expect(element.querySelector('[data-service-filter]')?.textContent).toContain('qits-example');
      expect(element.querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe('35 days');
    });

    it('sends the default window for one it does not offer', async () => {
      const { sent } = await shown(recorded(), '/?days=3');
      expect(sent.get('days')).toBe('10');
    });

    it('says nothing was sampled when the report is empty', async () => {
      const { element, rows } = await shown({ ...recorded(), services: [] }, '/?days=1');
      expect(rows).toHaveLength(0);
      expect(element.textContent).toContain('No container memory was sampled today.');
      expect(element.querySelector('[data-summary]')?.classList).toContain('hidden');
    });

    it('shows the limit hit by a peak anon at it as at the limit', async () => {
      const [, other] = recorded().services ?? [];
      const at = { ...other, workingSetPeakBytes: 256 * MiB, limitBytes: 256 * MiB };
      const { rows } = await shown({ ...recorded(), services: [at] });
      expect(rows[0].querySelector('[data-pressure]')?.textContent).toContain('at limit');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('100%');
    });

    it('does not show a service whose page cache fills its limit as near it (qits-4289)', async () => {
      const [, other] = recorded().services ?? [];
      const cached = {
        ...other,
        peakBytes: 256 * MiB,
        workingSetPeakBytes: 16 * MiB,
        limitBytes: 256 * MiB,
        limitHits: 1_490_000,
      };
      const { rows, element } = await shown({ ...recorded(), services: [cached] });
      expect(rows[0].querySelector('[data-pressure]')).toBeNull();
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('16.0 MiB');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('6%');
      expect(rows[0].querySelector('[data-cgroup-peak]')?.textContent).toContain('256 MiB');
      expect(element.querySelector('[data-summary]')?.textContent).toContain(
        '1 service, none near its limit',
      );
    });

    it('shows a service whose days predate the anon reading as unknown, never 0%', async () => {
      const [, other] = recorded().services ?? [];
      const old = { ...other, peakBytes: 200 * MiB, limitBytes: 256 * MiB };
      const { rows } = await shown({ ...recorded(), services: [old] });
      expect(rows[0].querySelector('[data-pressure]')?.textContent).toContain('anon unknown');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('unknown');
      expect(rows[0].querySelector('[data-peak]')?.textContent).not.toContain('%');
      expect(rows[0].querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('0');
    });
  },
);
