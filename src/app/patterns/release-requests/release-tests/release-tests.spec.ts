import { Component, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as githostClient } from '../../../api/githost/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type {
  GetReleaseRequestTestReportResponses,
  GetReleaseRequestTestResponses,
  ListReleaseRequestTestsResponses,
} from '../../../api/release';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { releaseGoldenMasters as masters } from '../../../../testing/golden-masters';
import { recordedRequest, releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ReleaseTests } from './release-tests';

type Report = GetReleaseRequestTestReportResponses[200];
type Tests = ListReleaseRequestTestsResponses[200];
type Test = GetReleaseRequestTestResponses[200];

const REPORTED = 'a release request with a test report';
const OUTDATED = 'a release request whose newer test report is outdated';
const PRUNED = 'a release request whose test report was pruned';
const NONE = 'a release request without a test report';

const reportOf = (state: string) => masters.body<Report>(state, 'getReleaseRequestTestReport');
const testsOf = (state: string) => masters.body<Tests>(state, 'listReleaseRequestTests');
const recordedTest = masters.body<Test>(REPORTED, 'getReleaseRequestTest');

const request = signal<ReleaseRequest>(releaseRequest());

@Component({
  imports: [ReleaseTests],
  template: `<app-release-tests
    [request]="request()"
    [repository]="{ project: 'contract', name: 'contract-suite-app' }"
    slug="contract"
  />`,
})
class Page {
  readonly request = request;
}

/** Every answer is qits-release's recording, some with a field changed for what it does not record. */
describe('ReleaseTests', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    request.set(releaseRequest());
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'tests', component: Page }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(githostClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const words = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function open(query = '') {
    const harness = await RouterTestingHarness.create(`/tests${query}`);
    const element = harness.routeNativeElement as HTMLElement;
    const settle = async () => {
      for (let round = 0; round < 3; round++) {
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    const answer = async (tail: string, body: object, query?: Record<string, string>) => {
      await settle();
      http.expectOne(releaseUrl(request(), tail, query)).flush(body);
      await settle();
    };
    const report = (body: Report) => answer('/test-report', body);
    const tests = (body: Tests) => answer('/test-report/tests', body);
    const test = (body: Test, stepRunId = 105) =>
      answer(`/test-report/tests/${body.position}`, body, { stepRunId: `${stepRunId}` });
    const row = (name: string) =>
      element.querySelector<HTMLButtonElement>(`[data-test="${name}"] button`)!;
    return { element, settle, report, tests, test, row };
  }

  /** `body` as the report of step run `stepRunId`. */
  const ofRun = <T extends { report: Report['report'] }>(body: T, stepRunId: number): T => ({
    ...body,
    report: body.report && { ...body.report, stepRunId },
  });

  it('shows the report’s commit, its figures against the release, and every test', async () => {
    const { element, report, tests } = await open();
    await report(reportOf(REPORTED));
    await tests(testsOf(REPORTED));
    expect(element.querySelector('[data-report-sha]')?.getAttribute('title')).toBe(
      reportOf(REPORTED).report!.sha,
    );
    expect(element.querySelector('[data-outdated]')).toBeNull();
    expect([...element.querySelectorAll('[data-figure]')].map(words)).toEqual([
      'Tests 4 (+1)',
      'Failed 2 (+2)',
      'Skipped 1 (±0)',
      'Test time 1.3 s (+420 ms)',
      'Coverage 77.5% (−1.4 points)',
    ]);
    expect(words(element.querySelector('[data-against]'))).toContain('2026.1209.104500');
    expect(words(element.querySelector('[data-warnings]'))).toBe(
      '1 report file could not be read, so tests may be missing here.',
    );
    const rows = [...element.querySelectorAll('[role=listitem]')];
    expect(rows.map((entry) => entry.getAttribute('data-test'))).toEqual([
      'TestTick',
      'shows <b>12:00</b>',
      'TestZone',
      'TestReads',
    ]);
    expect(element.querySelector('[data-open-test]')).toBeNull();
  });

  it('compares nothing with this request’s own release, or without a release', async () => {
    const recorded = reportOf(REPORTED);
    const first = await open();
    await first.report({
      ...recorded,
      released: { ...recorded.released!, request: request().qualifiedId! },
    });
    await first.tests(testsOf(REPORTED));
    expect(words(first.element.querySelector('[data-figure=Tests]'))).toBe('Tests 4');
    expect(words(first.element.querySelector('[data-against]'))).toContain(
      'This request is the newest released version',
    );
  });

  it('marks an outdated report, and says whether a newer one is on its way', async () => {
    const { element, settle, report, tests } = await open();
    await report(reportOf(OUTDATED));
    await tests(testsOf(OUTDATED));
    expect(words(element.querySelector('[data-outdated]'))).toBe('OUTDATED');
    const note = () => words(element.querySelector('[data-outdated-note]'));
    expect(note()).toContain('It stays until a build stores a newer one.');
    const { pipeline } = request();
    request.update((shown) => ({
      ...shown,
      pipeline: {
        ...pipeline!,
        phases: pipeline!.phases.map((phase) =>
          phase.phase === 'QA' ? { ...phase, state: 'RUNNING' } : phase,
        ),
      },
    }));
    await settle();
    expect(note()).toContain('The build is running.');
  });

  describe('a red build (its step 104 failed)', () => {
    const recorded = reportOf(REPORTED);
    const passed = { ...recorded.report!.numbers, failed: 0 };

    it.each([
      ['outside its tests when none failed', { warnings: null }, 'outside its tests: every test'],
      ['perhaps in an unread file', { warnings: 1 }, 'or in one that could not be read'],
      ['nothing when a test failed', { numbers: recorded.report!.numbers }, null],
      ['nothing for an earlier commit’s report', { outdated: true }, null],
    ])('says %s', async (_, over, says) => {
      const red = recordedRequest('a mirrored release request whose build failed');
      request.set(red);
      const { element, report, tests } = await open();
      await report({ ...recorded, report: { ...recorded.report!, numbers: passed, ...over } });
      await tests(testsOf(REPORTED));
      const note = element.querySelector('[data-build-failed]');
      if (!says) return expect(note).toBeNull();
      expect(words(note)).toContain(says);
      expect(words(note)).toContain('build/npm test failed: The kernel stopped the step');
      expect(note?.querySelector('a')?.getAttribute('href')).toBe(
        '/projects/contract/releases/builds/104',
      );
      expect(words(note?.querySelector('a'))).toBe('Open step 104');
    });
  });

  it('keeps the figures of a pruned report and reads no tests', async () => {
    const { element, report } = await open();
    await report(reportOf(PRUNED));
    expect(words(element.querySelector('[data-pruned]'))).toContain('Only its figures are kept.');
    expect(element.querySelectorAll('[data-figure]')).toHaveLength(5);
    expect(element.querySelector('ui-test-list')).toBeNull();
  });

  it('says a request without a report', async () => {
    const { element, report } = await open();
    await report(reportOf(NONE));
    expect(words(element.querySelector('[data-no-report]'))).toBe(
      'No test report yet: no build of this request has stored one.',
    );
  });

  it('opens a test by its address, reads it then, and closes it again', async () => {
    const { element, settle, report, tests, test, row } = await open();
    await report(reportOf(REPORTED));
    await tests(testsOf(REPORTED));
    row('TestReads').click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/tests?suite=example.test%2Fx%2Fclock&test=TestReads');
    await test({ ...recordedTest, position: 0, name: 'TestReads', message: '', stack: '' });
    expect(row('TestReads').getAttribute('aria-expanded')).toBe('true');
    // A test that passed shows its output and no code.
    expect([...element.querySelectorAll('pre')].map(words)).toEqual(['rendered']);
    row('TestReads').click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/tests');
    expect(element.querySelector('[data-open-test]')).toBeNull();
  });

  const LINKED = '?suite=src%2Fapp%2Fclock.spec.ts&test=shows%20%3Cb%3E12:00%3C%2Fb%3E';

  /** The tree and the files of qits-githost, by path; no more reads after. */
  async function code(settle: () => Promise<void>, paths: string[], files: Record<string, string>) {
    await settle();
    http
      .expectOne((r) => r.url.includes('/repositories/contract-suite-app/tree'))
      .flush({ rev: 'x', commitSha: 'x', paths });
    for (let round = 0; round < 2; round++) {
      await settle();
      for (const call of http.match((r) => r.url.includes('/file'))) {
        const path = new URL(call.request.urlWithParams, 'http://x').searchParams.get('path')!;
        expect(files).toHaveProperty([path]);
        call.flush({ path, binary: false, size: 1, content: files[path] });
      }
    }
    await settle();
  }

  it('shows a failed test’s code at the report’s commit, a link to the file there', async () => {
    const { element, settle, report, tests, test } = await open(LINKED);
    await report(reportOf(REPORTED));
    await tests(testsOf(REPORTED));
    await test(recordedTest);
    expect(
      [...element.querySelectorAll('ui-output-text pre')].map((pre) => pre.textContent),
    ).toEqual([recordedTest.message, recordedTest.stack, recordedTest.output]);
    const content = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
    await code(settle, ['web/src/app/clock.spec.ts'], { 'web/src/app/clock.spec.ts': content });
    expect(words(element.querySelector('[data-line].bg-warning-soft'))).toBe('12line 12');
    const link = element.querySelector<HTMLAnchorElement>('[data-test-code] a')!;
    expect(words(link)).toBe('web/src/app/clock.spec.ts:12');
    const url = new URL(link.href);
    expect(url.pathname).toBe('/projects/contract/components/contract-suite-app/code');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      commit: reportOf(REPORTED).report!.sha,
      path: 'web/src/app/clock.spec.ts',
      lines: '12',
    });
  });

  it('finds a Go test’s file by its module', async () => {
    const { element, settle, report, tests, test } = await open(
      '?suite=example.test%2Fx%2Fclock&test=TestTick',
    );
    await report(reportOf(REPORTED));
    await tests(testsOf(REPORTED));
    await test({
      ...recordedTest,
      position: 1,
      suite: 'example.test/x/clock',
      name: 'TestTick',
      file: '',
      message: 'Failed',
      stack: '',
      output: '=== RUN   TestTick\n    clock_test.go:2: too late',
    });
    await code(settle, ['svc/go.mod', 'svc/clock/clock_test.go', 'svc/zone/clock_test.go'], {
      'svc/go.mod': 'module example.test/x\n',
      'svc/clock/clock_test.go': 'package clock\n\tt.Error("too late")\n',
    });
    expect(words(element.querySelector('[data-test-code] a'))).toBe('svc/clock/clock_test.go:2');
  });

  it.each([
    ['is in the tree twice', ['src/app/clock.spec.ts', 'web/src/app/clock.spec.ts'], ''],
    ['is not in the tree', ['README.md'], ''],
    ['has fewer lines', ['src/app/clock.spec.ts'], 'only\ntwo'],
  ])('shows no code when the file %s', async (_, paths, content) => {
    const { element, settle, report, tests, test } = await open(LINKED);
    await report(reportOf(REPORTED));
    await tests(testsOf(REPORTED));
    await test(recordedTest);
    await code(settle, paths, { 'src/app/clock.spec.ts': content });
    expect(element.querySelector('[data-test-code]')).toBeNull();
    expect(words(element.querySelector('[data-no-code]'))).toContain(
      'No code is shown: src/app/clock.spec.ts:12 could not be found for certain',
    );
  });

  describe('a newer report', () => {
    /** The step `submit reports` ended; `refreshOn` waits a moment for more events. */
    const stepEnded = async (settle: () => Promise<void>, qualifiedId = request().qualifiedId) => {
      events.next({
        name: 'ReleaseRequestStepChanged',
        payload: JSON.stringify({ releaseRequestQualifiedId: qualifiedId, state: 'SUCCEEDED' }),
      } as unknown as QitsDomainEvent);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await settle();
    };
    /** The recorded tests as another run lists them: each at another position. */
    const moved = (stepRunId: number): Tests => {
      const recorded = ofRun(testsOf(REPORTED), stepRunId);
      return {
        ...recorded,
        tests: recorded.tests.map((t) => ({ ...t, position: 3 - t.position })),
      };
    };

    it('is read after a step, its list once, and the same test stays open', async () => {
      const { element, settle, report, tests, test, row } = await open();
      await report(reportOf(REPORTED));
      await tests(testsOf(REPORTED));
      row('TestReads').click();
      await test({ ...recordedTest, position: 0, name: 'TestReads', output: 'first' });
      // An event of this request that changes no report: no list is read again.
      await stepEnded(settle);
      await report(reportOf(REPORTED));
      // Another report: the old list stays until the new one is there.
      await stepEnded(settle);
      await report(ofRun(reportOf(REPORTED), 120));
      expect(row('TestReads').getAttribute('aria-expanded')).toBe('true');
      await tests(moved(120));
      await test({ ...recordedTest, position: 3, name: 'TestReads', output: 'second' }, 120);
      expect(row('TestReads').getAttribute('aria-expanded')).toBe('true');
      expect(words(element.querySelector('[data-open-test]'))).toContain('second');
      // Another request's step reads nothing.
      await stepEnded(settle, 'other-rr-1');
    });

    it('without the open test says so, and opens no other', async () => {
      const { element, settle, report, tests, row } = await open('?suite=gone&test=TestReads');
      await report(reportOf(REPORTED));
      await tests(testsOf(REPORTED));
      expect(words(element.querySelector('[data-absent-test]'))).toBe(
        'This report has no test “TestReads” in gone.',
      );
      expect(row('TestReads').getAttribute('aria-expanded')).toBe('false');
      await settle();
    });

    it('is read when a test is refused because its report was replaced', async () => {
      const { element, settle, report, tests, test } = await open(
        '?suite=example.test%2Fx%2Fclock&test=TestReads',
      );
      await report(reportOf(REPORTED));
      await tests(testsOf(REPORTED));
      http
        .expectOne(releaseUrl(request(), '/test-report/tests/0', { stepRunId: '105' }))
        .flush(masters.body(OUTDATED, 'getReleaseRequestTest'), {
          status: 409,
          statusText: 'Conflict',
        });
      await settle();
      expect(words(element.querySelector('[data-open-test] [role=alert]'))).toContain(
        'A newer report took the place of this one.',
      );
      await report(ofRun(reportOf(REPORTED), 120));
      await tests(moved(120));
      await test({ ...recordedTest, position: 3, name: 'TestReads' }, 120);
      expect(words(element.querySelector('[data-open-test]'))).toContain('rendered');
    });
  });
});
