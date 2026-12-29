import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as observabilityClient } from '../../../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../../../api/observability/client/client.gen';
import type { MetricRules } from '$core/observability/observability.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import { isRecorded, observabilityGoldenMasters } from '../../../../../../testing/golden-masters';
import { ObservabilityRulesPage } from './observability-rules.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const RULES_STATE = 'metric rules of a project asked for by its slug';
const RULES = '/observability/api/rules';
const PROJECT_ID = 'project-1';

/**
 * The recorded rules: `latency-p95` CRIT and warming up, `heap` NO_DATA ("repository deploys
 * nothing", in a repository that deploys nothing), `broken` INVALID (its error, which its note
 * repeats) and `requests` OK.
 */
const recorded = (): MetricRules =>
  observabilityGoldenMasters.body<MetricRules>(RULES_STATE, 'listMetricRules');

/**
 * The Rules page (qits-3215) on answers no recording holds, each derived from qits-observability's
 * recorded rules ("metric rules of a project asked for by its slug"): the rules out of order (the page lists
 * them worst first whatever the answer's order), none (where rules are declared), a WARN rule with
 * an open issue, and a refusal. Skipped until the `@qits/observability-golden-masters` pin records
 * the state.
 */
describe.skipIf(!isRecorded(RULES_STATE, 'listMetricRules', observabilityGoldenMasters))(
  'ObservabilityRulesPage',
  () => {
    let http: HttpTestingController;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideRouter([{ path: 'rules', component: ObservabilityRulesPage }]),
          provideHttpClient(),
          provideHttpClientTesting(),
          provideHeyApiClient(observabilityClient),
          {
            provide: SelectedProject,
            useValue: {
              slug: signal('p'),
              project: signal({ slug: PROJECT_ID }),
              listState: signal('loaded'),
            },
          },
          // The rules follow `RuleStateChanged`: a stream that never delivers (nor completes,
          // which `refreshOn` would take as a burst).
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

    /** The page, its rules read answered by `answer` (or `status`); the query it sent. */
    async function shown(answer: MetricRules | null, status = 200) {
      const harness = await RouterTestingHarness.create('/rules');
      await ticked();
      const [read] = http.match((request) => request.url.split('?')[0] === RULES);
      const sent = new URL(read.request.urlWithParams, 'http://x').searchParams;
      read.flush(answer, { status, statusText: status === 200 ? 'OK' : 'Error' });
      await ticked();
      harness.detectChanges();
      const element = harness.routeNativeElement as HTMLElement;
      const rows = [...element.querySelectorAll<HTMLElement>('[data-rule]')];
      return { element, rows, sent };
    }

    it('reads the open project’s rules by its slug and lists them worst first', async () => {
      const { rows, sent } = await shown({ rules: [...(recorded().rules ?? [])].reverse() });
      expect([...sent.entries()]).toEqual([['project', 'p']]);
      expect(rows.map((row) => row.querySelector('[data-state]')?.textContent?.trim())).toEqual([
        'CRIT',
        'no data',
        'INVALID',
        'OK',
      ]);
      const [crit, noData, invalid, ok] = rows;
      expect(crit.getAttribute('aria-label')).toBe('invoices p95 latency');
      expect(crit.textContent).toContain('qits-example-service');
      expect(crit.textContent).toContain('p95 of http.server.request.duration over 5m');
      expect(crit.querySelector('[data-value]')?.textContent?.trim()).toBe('1.275');
      expect(crit.querySelector('[data-thresholds]')?.textContent?.trim()).toBe(
        'warn > 0.5 · crit > 1',
      );
      expect(crit.querySelector('[data-warming-up]')).not.toBeNull();
      expect(crit.querySelector('a')?.getAttribute('href')).toBe(
        '/projects/p/observability/rules/qits-example-service/latency-p95',
      );
      expect(noData.querySelector('[data-value]')?.textContent?.trim()).toBe('—');
      expect(noData.querySelector('[data-note]')?.textContent).toContain(
        'repository deploys nothing',
      );
      expect(invalid.querySelector('[data-error]')?.textContent).toContain('unknown aggregation');
      // An INVALID rule's note repeats its error, and is said once.
      expect(invalid.querySelector('[data-note]')).toBeNull();
      expect(ok.querySelector('[data-thresholds]')?.textContent?.trim()).toBe('warn > 1,000');
    });

    it('shows a rule’s open issue', async () => {
      const [first, ...rest] = recorded().rules ?? [];
      const { rows } = await shown({
        rules: [{ ...first, state: 'WARN', openIssue: 'qits-42' }, ...rest],
      });
      expect(rows[0].querySelector('[data-open-issue]')?.textContent?.trim()).toBe('issue qits-42');
    });

    it('tells a project with no rules where rules are declared', async () => {
      const { element, rows } = await shown({ ...recorded(), rules: [] });
      expect(rows).toHaveLength(0);
      const empty = element.querySelector('[data-no-rules]');
      expect(empty?.classList).toContain('block');
      expect(empty?.textContent).toContain('This project has no metric rules.');
      expect(empty?.textContent).toContain('.config/qits/observability.yml');
    });

    it('says which roles a refused read takes', async () => {
      const { element } = await shown(null, 403);
      expect(element.querySelector('[role="alert"]')?.classList).not.toContain('hidden');
      expect(element.querySelector('section[aria-label="Metric rules"]')?.classList).toContain(
        'hidden',
      );
    });
  },
);
