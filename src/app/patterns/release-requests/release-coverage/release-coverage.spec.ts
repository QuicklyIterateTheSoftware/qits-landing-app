import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type {
  ReleaseRequestChangedCoverageDto,
  GetReleaseRequestTestReportResponses,
} from '../../../api/release';
import { releaseGoldenMasters as masters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseCoverage } from './release-coverage';

type Report = GetReleaseRequestTestReportResponses[200];
type Changed = ReleaseRequestChangedCoverageDto;

const REPORTED = 'a release request with a test report';
const OUTDATED = 'a release request whose newer test report is outdated';
const PRUNED = 'a release request whose test report was pruned';
const NONE = 'a release request without a test report';
const reportOf = (state: string) => masters.body<Report>(state, 'getReleaseRequestTestReport');
const changedOf = (state: string) =>
  masters.body<Changed>(state, 'getReleaseRequestChangedCoverage');
const request = releaseRequest();

/** Every answer is qits-release's recording, some with a field changed for what it does not record. */
describe('ReleaseCoverage', () => {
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
    const fixture = TestBed.createComponent(ReleaseCoverage);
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
    const read = (tail: string) => http.expectOne(releaseUrl(request, `/test-report${tail}`));
    const report = async (body: Report) => {
      read('').flush(body);
      await settle();
    };
    const changed = async (body: Changed) => {
      read('/changed-coverage').flush(body);
      await settle();
    };
    /** The link to `lines` of the listed file, or to the file itself. */
    const links = () =>
      [...element.querySelectorAll<HTMLAnchorElement>('[data-file] a')].map((link) => [
        words(link),
        Object.fromEntries(new URL(link.href).searchParams),
      ]);
    return { element, settle, text, read, report, changed, links };
  }

  it('shows the figure before the changed lines are there, then each file with its lines', async () => {
    const { element, text, report, changed, links } = await render();
    await report(reportOf(REPORTED));
    expect(text('[data-coverage]')).toBe(
      '77.5% of the measured lines ran in a test (31 of 40). −1.4 points against the newest released version, 2026.1209.104500.',
    );
    expect(element.querySelector('[data-lines]')).toBeNull();
    await changed(changedOf(REPORTED));
    expect(text('[data-lines]')).toBe('4 changed lines in 1 file ran in no test.');
    const at = { tab: 'changes', path: 'clock/clock.go' };
    expect(links()).toEqual([
      ['clock/clock.go', at],
      ['6–8', { ...at, lines: '6-8' }],
      ['21', { ...at, lines: '21' }],
    ]);
    expect(element.querySelector('[data-generated]')).toBeNull();
  });

  it('folds the generated files apart and names what was not compared', async () => {
    const { element, text, report, changed } = await render();
    await report(reportOf(REPORTED));
    const recorded = changedOf(REPORTED);
    await changed({
      ...recorded,
      state: 'INCOMPLETE',
      uncoveredLines: 136,
      files: [
        ...recorded.files,
        { path: 'internal/apigen/openapi.gen.go', lines: 900, covered: 1, uncovered: [[1, 132]] },
      ],
      leftOut: [{ path: 'zone/zone.go', reason: 'TIME' }],
    });
    expect(text('[data-lines]')).toBe('At least 4 changed lines in 1 file ran in no test.');
    const generated = element.querySelector('[data-generated]')!;
    expect(generated.hasAttribute('open')).toBe(false);
    expect(words(generated.querySelector('summary'))).toBe(
      'Generated files: 132 lines, not counted above',
    );
    expect(text('[data-left-out]')).toBe(
      'Not compared: 1 file with lines no test ran zone/zone.go: there was no time left to compare it',
    );
  });

  it('marks an outdated report, whose line numbers are no links', async () => {
    const { text, report, changed, links } = await render();
    await report(reportOf(OUTDATED));
    await changed(changedOf(OUTDATED));
    expect(text('[data-outdated]')).toBe('OUTDATED');
    expect(text('[data-outdated-note]')).toContain('this coverage is of an earlier one');
    expect(text('[data-file]')).toBe('clock/clock.go4 lines 6–8 21');
    expect(links()).toEqual([['clock/clock.go', { tab: 'changes', path: 'clock/clock.go' }]]);
  });

  it('says where nothing is known, and never compares with this request’s own release', async () => {
    const none = await render();
    await none.report(reportOf(NONE));
    await none.changed(changedOf(NONE));
    expect(none.text('[data-no-coverage]')).toContain('no build of this request has stored');
    expect(none.element.querySelector('h3')).toBeNull();

    const pruned = await render();
    await pruned.report(reportOf(PRUNED));
    await pruned.changed(changedOf(PRUNED));
    expect(pruned.text('[data-coverage]')).toContain('77.5%');
    expect(pruned.text('[data-lines]')).toContain('not known any more');

    const recorded = reportOf(REPORTED);
    const unmeasured = await render();
    await unmeasured.report({
      ...recorded,
      report: {
        ...recorded.report!,
        numbers: { ...recorded.report!.numbers, lines: null, covered: null },
      },
    });
    await unmeasured.changed(changedOf('a release request whose test report has no coverage'));
    expect(unmeasured.text('[data-coverage]')).toBe(
      'The build measured no coverage, so nothing is known of the changed lines either.',
    );

    const own = await render();
    await own.report({
      ...recorded,
      released: { ...recorded.released!, request: request.qualifiedId! },
    });
    await own.changed(changedOf(REPORTED));
    expect(own.text('[data-coverage]')).toContain('This request is the newest released version');
  });

  it('keeps each part when the other cannot be read', async () => {
    const { element, settle, text, read, report, changed } = await render();
    read('').flush(null, { status: 503, statusText: 'Unavailable' });
    await changed(changedOf(REPORTED));
    const [figure, lines] = element.querySelectorAll('ui-load-failure');
    expect(figure.classList).not.toContain('hidden');
    expect(lines.classList).toContain('hidden');
    expect(text('[data-lines]')).toContain('4 changed lines');
    figure.querySelector('button')!.click();
    await settle();
    await report(reportOf(REPORTED));
    expect(figure.classList).toContain('hidden');
  });

  it('reads the changed lines again only for another report', async () => {
    const { settle, text, report, changed } = await render();
    await report(reportOf(REPORTED));
    await changed(changedOf(REPORTED));
    const stepEnded = async () => {
      events.next({
        name: 'ReleaseRequestStepChanged',
        payload: JSON.stringify({ releaseRequestQualifiedId: request.qualifiedId }),
      } as unknown as QitsDomainEvent);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await settle();
    };
    await stepEnded();
    await report(reportOf(REPORTED));
    const newer = <T extends Report | Changed>(body: T): T => ({
      ...body,
      report: { ...body.report!, stepRunId: 120 },
    });
    await stepEnded();
    await report(newer(reportOf(REPORTED)));
    expect(text('[data-lines]')).toContain('4 changed lines');
    await changed(newer(changedOf('a release request whose changed lines a test ran')));
    expect(text('[data-lines]')).toBe('A test ran every changed line that was measured.');
  });
});
