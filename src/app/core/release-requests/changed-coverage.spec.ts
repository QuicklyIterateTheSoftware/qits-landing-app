import type { ReleaseRequestChangedCoverageDto } from '../../api/release';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import {
  changedLinesText,
  isGenerated,
  measuredText,
  notComparedReason,
  uncoveredFiles,
} from './changed-coverage';

const answer = (
  state: string,
  over: Partial<ReleaseRequestChangedCoverageDto> = {},
): ReleaseRequestChangedCoverageDto => ({
  ...releaseGoldenMasters.body<ReleaseRequestChangedCoverageDto>(
    `a release request ${state}`,
    'getReleaseRequestChangedCoverage',
  ),
  ...over,
});
const file = (path: string, uncovered: number[][]) => ({ path, lines: 40, covered: 31, uncovered });
const REPORTED = 'with a test report';
const COVERED = 'whose changed lines a test ran';
const IN_PART = 'whose changed lines are compared in part';

describe('changed coverage', () => {
  it('knows the files a tool writes by their paths', () => {
    const generated = [
      'internal/apigen/openapi.gen.go',
      'src/app/api/release/sdk.gen.ts',
      'src/app/api/release/core/params.gen.ts',
      'internal/store/requests.sql.go',
      'internal/store/db.go',
      'internal/store/models.go',
      'svc/internal/store/models.go',
    ];
    const written = [
      'internal/apigen/generate.go',
      // A client by hand, in a directory of the same name as the generated ones.
      'src/app/api/auth-api.ts',
      'internal/store/text.go',
      'internal/db.go',
      'internal/generator/gen.go',
      'internal/store/queries/requests.sql',
    ];
    expect(generated.filter((path) => !isGenerated(path))).toEqual([]);
    expect(written.filter(isGenerated)).toEqual([]);
  });

  it('counts the generated files apart and names each range', () => {
    const files = uncoveredFiles({
      files: [
        file('clock/clock.go', [
          [6, 8],
          [21, 21],
        ]),
        file('internal/apigen/openapi.gen.go', [[1, 132]]),
      ],
    });
    expect(files).toEqual({
      written: [
        {
          path: 'clock/clock.go',
          count: 4,
          ranges: [
            { text: '6–8', lines: '6-8' },
            { text: '21', lines: '21' },
          ],
        },
      ],
      writtenLines: 4,
      generated: [
        {
          path: 'internal/apigen/openapi.gen.go',
          count: 132,
          ranges: [{ text: '1–132', lines: '1-132' }],
        },
      ],
      generatedLines: 132,
    });
  });

  it('says what is known of the changed lines, and never that all ran where nothing was measured', () => {
    const said = (...asked: Parameters<typeof answer>) => changedLinesText(answer(...asked));
    expect(said(REPORTED)).toBe('4 changed lines in 1 file ran in no test.');
    expect(said(COVERED)).toBe('A test ran every changed line that was measured.');
    expect(said(COVERED, { measuredFiles: 0 })).toBe(
      'None of the 2 changed files was measured, so nothing is known of their lines.',
    );
    expect(said(COVERED, { measuredFiles: 0, changedFiles: 0 })).toBe('No file changed.');
    expect(said(REPORTED, { files: [file('a.gen.go', [[1, 1]])] })).toBe(
      'A test ran every changed line that was measured outside generated files.',
    );
    // One measured file, and that one was not compared.
    expect(said(IN_PART)).toBe(
      'No measured file could be compared, so nothing is known of the changed lines.',
    );
    expect(said(IN_PART, { measuredFiles: 2 })).toBe(
      'A test ran every changed line that was measured in the files that could be compared.',
    );
    expect(said(IN_PART, { files: answer(REPORTED).files, measuredFiles: 2 })).toBe(
      'At least 4 changed lines in 1 file ran in no test.',
    );
    expect(
      said(IN_PART, {
        files: answer(REPORTED).files,
        leftOut: [{ path: 'a.gen.go', reason: 'PATCH_TOO_LARGE' }],
      }),
    ).toBe('4 changed lines in 1 file ran in no test.');
    expect(said('without a test report')).toContain('before a build stores a test report');
    expect(said('whose test report was pruned')).toContain('not known any more');
    expect(said('whose test report has no coverage')).toContain('the build measured no line');
    expect(said(REPORTED, { state: 'COMMIT_GONE' })).toContain('is no longer there');
  });

  it('says how many changed files it speaks of', () => {
    expect(measuredText(answer(REPORTED))).toBe(
      '1 of 2 changed files was measured. Nothing is known of the other one: coverage names no test, no document and no file that no test loads.',
    );
    expect(measuredText(answer(REPORTED, { changedFiles: 1 }))).toBe(
      '1 of 1 changed file was measured.',
    );
    expect(measuredText(answer(REPORTED, { measuredFiles: 0 }))).toBe(
      'Coverage names no test, no document and no file that no test loads.',
    );
    expect(measuredText(answer('without a test report'))).toBe('');
  });

  it('names a reason in words, and one it does not know as the service does', () => {
    expect(notComparedReason('PATCH_TOO_LARGE')).toBe('its diff is too large');
    expect(notComparedReason('NEW_REASON' as 'TIME')).toBe('NEW_REASON');
  });
});
