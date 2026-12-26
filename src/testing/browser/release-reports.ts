import { recorded } from '@qits/angular/testing/browser';
import type {
  ReleaseRequestChangedCoverageDto,
  ReleaseRequestContractChangesDto,
} from '../../app/api/release';
import { goldenMaster } from './golden-master';

/**
 * What a large release request changes, for its Reports tab (qits-5227): qits-release's recordings
 * are of a request of three pacts and one uncovered file, so these add to them the many names, the
 * generated files and the file left out that a real one has.
 */

const CONTRACTS = 'a release request that changes the contracts of its repository';
const COVERAGE = 'a release request with a test report';

/** The recorded contracts, with more new provider states than are shown unfolded. */
export async function manyContractChangesAnswer(): Promise<ReleaseRequestContractChangesDto> {
  const operationId = 'getReleaseRequestContractChanges';
  const answer = await goldenMaster<ReleaseRequestContractChangesDto>(
    CONTRACTS,
    operationId,
    'qits-release',
  );
  const added = [
    ...answer.providerStates.added,
    ...['a leap day', 'a public holiday', 'a time zone', 'a week without a working day'],
    ...['a year of 53 weeks', 'an empty calendar', 'an hour that comes twice'],
    'a release request whose changed lines are compared in part, asked for by a readable id',
    'a_state_named_without_any_space_so_that_a_narrow_screen_has_to_break_it_somewhere',
  ];
  return recorded(
    { ...answer, providerStates: { ...answer.providerStates, added, addedTotal: added.length } },
    { provider: 'qits-release-service', state: CONTRACTS, operationId },
  );
}

/** The recorded uncovered lines, with those of generated files and a file that is left out. */
export async function generatedCoverageAnswer(): Promise<ReleaseRequestChangedCoverageDto> {
  const operationId = 'getReleaseRequestChangedCoverage';
  const answer = await goldenMaster<ReleaseRequestChangedCoverageDto>(
    COVERAGE,
    operationId,
    'qits-release',
  );
  const files = [
    ...answer.files,
    {
      path: 'internal/apigen/openapi.gen.go',
      lines: 900,
      covered: 640,
      uncovered: [
        [118, 164],
        [203, 260],
        [412, 412],
      ],
    },
    { path: 'internal/store/bookings.sql.go', lines: 80, covered: 61, uncovered: [[31, 49]] },
  ];
  return recorded(
    {
      ...answer,
      state: 'INCOMPLETE',
      changedFiles: 9,
      measuredFiles: 4,
      uncoveredLines: 129,
      files,
      leftOut: [{ path: 'zone/table.go', reason: 'PATCH_TOO_LARGE' }],
    },
    { provider: 'qits-release-service', state: COVERAGE, operationId },
  );
}
