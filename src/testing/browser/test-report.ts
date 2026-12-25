import { recorded } from '@qits/angular/testing/browser';
import type { GetRepositoryFileResponses, GetRepositoryTreeResponses } from '../../app/api/githost';
import type {
  GetReleaseRequestTestReportResponses,
  ListReleaseRequestTestsResponses,
} from '../../app/api/release';
import { goldenMaster } from './golden-master';

/**
 * The code of the failed test qits-release records (`src/app/clock.spec.ts:12:5`, qits-5226) as
 * qits-githost answers it: no recording holds a test's source, so these are its recorded tree and
 * file with that one file put in, registered as the operations they answer.
 */
const FILES = 'a repository with files on main, asked for by its name';
const PATH = 'src/app/clock.spec.ts';

const CONTENT = `import { TestBed } from '@angular/core/testing';
import { Clock } from './clock';

describe('Clock', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-01-01T11:59:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('shows <b>12:00</b>', () => {
    const fixture = TestBed.createComponent(Clock);
    fixture.detectChanges();
    vi.advanceTimersByTime(30_000);
    expect(fixture.nativeElement.textContent).toBe('12:00');
  });

  it('stops', () => {
    expect(TestBed.inject(Clock).running).toBe(false);
  });
});
`;

const register = <T extends object>(operationId: string, answer: T): T =>
  recorded(answer, { provider: 'qits-githost-goservice', state: FILES, operationId });

/** The recorded tree, with the failed test's file. */
export async function failedTestTreeAnswer(): Promise<GetRepositoryTreeResponses[200]> {
  const operationId = 'getRepositoryTree';
  const tree = await goldenMaster<GetRepositoryTreeResponses[200]>(
    FILES,
    operationId,
    'qits-githost',
  );
  return register(operationId, { ...tree, paths: [...(tree.paths ?? []), PATH] });
}

/** The recorded file, as the failed test's. */
export async function failedTestFileAnswer(): Promise<GetRepositoryFileResponses[200]> {
  const operationId = 'getRepositoryFile';
  const file = await goldenMaster<GetRepositoryFileResponses[200]>(
    FILES,
    operationId,
    'qits-githost',
  );
  return register(operationId, { ...file, path: PATH, content: CONTENT, size: CONTENT.length });
}

/** qits-release's recorded report (qits-5226); below, without its failures and unread file. */
const REPORTED = 'a release request with a test report';

const reported = <T extends object>(operationId: string, answer: T): T =>
  recorded(answer, { provider: 'qits-release-service', state: REPORTED, operationId });

/** The recorded report, with every test passed or skipped. */
export async function passedReportAnswer(): Promise<GetReleaseRequestTestReportResponses[200]> {
  const operationId = 'getReleaseRequestTestReport';
  const answer = await goldenMaster<GetReleaseRequestTestReportResponses[200]>(
    REPORTED,
    operationId,
    'qits-release',
  );
  const { report } = answer;
  return reported(operationId, {
    ...answer,
    report: report && {
      ...report,
      warnings: null,
      numbers: { ...report.numbers, tests: 2, failed: 0 },
    },
  });
}

/** The recorded tests that did not fail. */
export async function passedTestsAnswer(): Promise<ListReleaseRequestTestsResponses[200]> {
  const operationId = 'listReleaseRequestTests';
  const answer = await goldenMaster<ListReleaseRequestTestsResponses[200]>(
    REPORTED,
    operationId,
    'qits-release',
  );
  return reported(operationId, {
    ...answer,
    tests: answer.tests.filter(({ status }) => status === 'passed' || status === 'skipped'),
  });
}
