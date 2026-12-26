import { recorded } from '@qits/angular/testing/browser';
import type { GetRepositoryFileResponses, GetRepositoryTreeResponses } from '../../app/api/githost';
import type {
  ReleaseRequestChangedCoverageDto,
  ReleaseRequestChangesDto,
  ReleaseRequestContractChangesDto,
} from '../../app/api/release';
import { DATABASE_CHANGES } from '../database-diagrams';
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

const FOLD = 'a folded release request on a released version';
const DOC = 'docs/database/projects.md';
const SECOND_DOC = 'docs/database/maintenance.md';

/** What the fold changes of the database: its tables, only its migrations, or neither. */
export type DatabaseCase = 'tables' | 'migrations' | 'nothing' | 'undescribed';

const CHANGED: Readonly<Record<DatabaseCase, readonly (readonly [string, string])[]>> = {
  tables: [
    [SECOND_DOC, 'MODIFIED'],
    [DOC, 'MODIFIED'],
    ['migrations/V0019__drop_the_leased_desks.sql', 'ADDED'],
    ['migrations/V0020__agy_harness.sql', 'ADDED'],
    ['migrations/V0021__needs_outside_the_work_items.sql', 'ADDED'],
    ['migrations/V0022__images.sql', 'ADDED'],
  ],
  migrations: [['migrations/V0020__agy_harness.sql', 'ADDED']],
  nothing: [],
  undescribed: [],
};

/** The recorded list of changed files, with those of the case among them. */
export async function databaseChangesAnswer(of: DatabaseCase): Promise<ReleaseRequestChangesDto> {
  const operationId = 'listReleaseRequestChanges';
  const list = await goldenMaster<ReleaseRequestChangesDto>(FOLD, operationId, 'qits-release');
  const changed = CHANGED[of].map(([path, changeType]) => ({
    ...list.files[0],
    path,
    changeType,
    oldSha: changeType === 'ADDED' ? null : list.files[0].newSha,
  }));
  const files = [...list.files, ...changed];
  return recorded(
    { ...list, files, total: files.length, truncated: false },
    { provider: 'qits-release-service', state: FOLD, operationId },
  );
}

const FILES = 'a repository with files on main, asked for by its name';

/** The recorded tree, with a description of a database unless there is none. */
export async function databaseTreeAnswer(
  of: DatabaseCase,
): Promise<GetRepositoryTreeResponses[200]> {
  const operationId = 'getRepositoryTree';
  const tree = await goldenMaster<GetRepositoryTreeResponses[200]>(
    FILES,
    operationId,
    'qits-githost',
  );
  const paths = [...(tree.paths ?? []), ...(of === 'undescribed' ? [] : [DOC])];
  return recorded(
    { ...tree, paths },
    { provider: 'qits-githost-goservice', state: FILES, operationId },
  );
}

/** The recorded file, as a description before or after the change ({@link DATABASE_CHANGES}). */
export async function databaseDescriptionAnswer(
  path: string,
  side: 'before' | 'after',
): Promise<GetRepositoryFileResponses[200]> {
  const operationId = 'getRepositoryFile';
  const file = await goldenMaster<GetRepositoryFileResponses[200]>(
    FILES,
    operationId,
    'qits-githost',
  );
  const content = DATABASE_CHANGES[path === DOC ? 'projects' : 'maintenance'][side];
  return recorded(
    { ...file, path, content, size: content.length },
    { provider: 'qits-githost-goservice', state: FILES, operationId },
  );
}
