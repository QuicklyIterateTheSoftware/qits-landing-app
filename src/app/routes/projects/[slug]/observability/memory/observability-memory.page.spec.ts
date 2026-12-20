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
 * version, and `qits-other`, with no limit.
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
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('248 MiB');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('512 MiB');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('48%');
      expect(rows[0].querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('48.4');
      expect(rows[0].querySelector('[data-oom-kills]')?.textContent).toContain('1 OOM kill');
      expect(rows[0].querySelector('[data-limit-hits]')?.textContent).toContain('7 limit hits');
      const versions = [...rows[0].querySelectorAll('[data-version]')];
      expect(versions.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual([
        '2026.1231.120000',
        expect.stringContaining('2026.1230.100000'),
      ]);
      expect(versions[1].textContent).toContain('OOM-killed');
      expect(versions[1].textContent).toContain('97%');
      expect(versions[1].textContent).toContain('2025-12-30 – 2025-12-31');
      expect(rows[1].textContent).toContain('qits-other');
      expect(rows[1].querySelector('[data-pressure]')?.textContent).toContain('no limit');
      expect(rows[1].querySelector('[data-peak]')?.textContent).toContain('no limit');
      expect(element.querySelector('[data-summary]')?.textContent).toContain(
        '2025-12-23 to 2026-01-01 (UTC) · 2 services: 1 OOM-killed',
      );
    });

    it('marks a service near its limit, and leaves one with headroom without a chip', async () => {
      const [example, other] = recorded().services ?? [];
      const roomy = { ...example, oomKills: 0, limitHits: 0 };
      const near = { ...other, limitBytes: 52_000_000 };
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

    it('shows the limit hit by a peak at it as at the limit', async () => {
      const [, other] = recorded().services ?? [];
      const at = { ...other, peakBytes: 256 * MiB, limitBytes: 256 * MiB };
      const { rows } = await shown({ ...recorded(), services: [at] });
      expect(rows[0].querySelector('[data-pressure]')?.textContent).toContain('at limit');
      expect(rows[0].querySelector('[data-peak]')?.textContent).toContain('100%');
    });
  },
);
