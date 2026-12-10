import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as observabilityClient } from '../../../../../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../../../../../api/observability/client/client.gen';
import type { MetricRuleDetail } from '$core/observability/observability.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import {
  isRecorded,
  observabilityGoldenMasters,
} from '../../../../../../../../testing/golden-masters';
import { ObservabilityRulePage } from './observability-rule.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const RULES_STATE = 'metric rules of a deployed repository';
const REPOSITORY = '00000000-0000-4000-8000-0000000000a1';
const RULE = `/observability/api/rules/${REPOSITORY}/latency-p95`;

/**
 * The recorded rule: `latency-p95` CRIT and warming up, warn 0.5 and crit 1, two transitions
 * (none → NO_DATA → CRIT) and its points, two NO_DATA then CRIT at 1.275.
 */
const recorded = (): MetricRuleDetail =>
  observabilityGoldenMasters.body<MetricRuleDetail>(RULES_STATE, 'getMetricRule');

/**
 * The rule page (qits-3215) on answers no recording holds, each derived from qits-observability's
 * recorded rule ("metric rules of a deployed repository"): an open issue (linking its work item), a
 * rule with crit only and below, a rule that never changed state, and a 404. Skipped until the
 * `@qits/observability-golden-masters` pin records the state.
 */
describe.skipIf(!isRecorded(RULES_STATE, 'getMetricRule', observabilityGoldenMasters))(
  'ObservabilityRulePage',
  () => {
    let http: HttpTestingController;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideRouter([
            { path: 'rules/:repositoryId/:ruleId', component: ObservabilityRulePage },
          ]),
          provideHttpClient(),
          provideHttpClientTesting(),
          provideHeyApiClient(observabilityClient),
          { provide: SelectedProject, useValue: { slug: signal('p') } },
          { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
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

    /** The page at the recorded rule, its read answered by `answer` (or `status`). */
    async function shown(answer: MetricRuleDetail | null, status = 200) {
      const harness = await RouterTestingHarness.create(`/rules/${REPOSITORY}/latency-p95`);
      await ticked();
      const [read] = http.match((request) => request.url.split('?')[0] === RULE);
      const sent = new URL(read.request.urlWithParams, 'http://x').searchParams;
      read.flush(answer, { status, statusText: status === 200 ? 'OK' : 'Error' });
      await ticked();
      harness.detectChanges();
      return { element: harness.routeNativeElement as HTMLElement, sent };
    }

    it('reads the rule by its path alone and draws its points against its thresholds', async () => {
      const { element, sent } = await shown(recorded());
      expect([...sent.keys()]).toEqual([]);
      expect(element.querySelector('h2')?.textContent?.trim()).toBe('invoices p95 latency');
      expect(element.querySelector('[data-state]')?.textContent?.trim()).toBe('CRIT');
      expect(element.querySelector('[data-value]')?.textContent?.trim()).toBe('1.275');
      expect(element.querySelector('[data-warming-up]')?.textContent).toContain(
        'less than the rule’s 5m window',
      );
      expect(element.querySelector('[data-where]')?.textContent?.trim()).toBe(
        'http.route=/invoices',
      );
      const chart = element.querySelector('[data-chart]')!;
      expect(
        [...chart.querySelectorAll('[data-threshold-label]')].map((l) => l.textContent?.trim()),
      ).toEqual(['WARN 0.5', 'CRIT 1']);
      const points = recorded().points ?? [];
      const withValue = points.filter((point) => point.value != null);
      const markers = [...chart.querySelectorAll('[data-point]')];
      expect(markers).toHaveLength(withValue.length);
      expect(markers.every((marker) => marker.getAttribute('class') === 'stroke-danger')).toBe(
        true,
      );
      expect(
        [...element.querySelectorAll('[data-transition]')].map((row) =>
          [...row.children].map((child) => child.textContent?.trim()).join(' '),
        ),
      ).toEqual([
        '1 Jan 2026 00:00:00Z no data → CRIT 1.275',
        '1 Jan 2026 00:00:00Z new → no data —',
      ]);
      expect(element.querySelector('[data-open-issue]')).toBeNull();
    });

    it('links its open issue to the work item’s page', async () => {
      const answer = recorded();
      const { element } = await shown({
        ...answer,
        rule: { ...answer.rule, openIssue: 'qits-42' },
      });
      expect(element.querySelector('[data-open-issue]')?.getAttribute('href')).toBe(
        '/projects/p/work/detail/qits-42',
      );
    });

    it('draws only the thresholds a rule has, in its direction', async () => {
      const answer = recorded();
      const { element } = await shown({
        ...answer,
        rule: { ...answer.rule, warn: null as unknown as undefined, direction: 'below' },
        transitions: [],
      });
      expect(
        [...element.querySelectorAll('[data-threshold-label]')].map((l) => l.textContent?.trim()),
      ).toEqual(['CRIT 1']);
      expect(element.querySelector('[data-thresholds]')?.textContent?.trim()).toBe('crit < 1');
      expect(element.textContent).toContain('The rule has not changed state.');
    });

    it('says an unknown rule is not declared', async () => {
      const { element } = await shown(null, 404);
      expect(element.querySelector('[data-missing]')?.classList).not.toContain('hidden');
      expect(element.querySelector('[data-missing]')?.textContent).toContain('latency-p95');
    });
  },
);
