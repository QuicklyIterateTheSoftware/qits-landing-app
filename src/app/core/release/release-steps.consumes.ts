import type { Consumed } from '@qits/angular';
import type {
  CancelReleaseRequestStepResponses,
  GetProjectReleaseStepResponses,
  GetReleaseRequestStepLogResponses,
  ListProjectReleaseStepsResponses,
  RerunReleaseRequestStepResponses,
} from '../../api/release';

/**
 * What the Builds pages read of one step run (qits-3953): its request (qualified id, state), its
 * project's slug, repository, worktree, phase and step, state and attempt, its place in the queue (group,
 * position, reason, predicted start and finish), its target, the memory it asks for and holds,
 * how it ended (exit code, OOM, failure, detail), its times and durations, where its log is, and how
 * many tests its attempt ran (`tests`, qits-5228; an older qits-release answers none, and the pact
 * binds them where a recording holds a count).
 */
const STEP_FIELDS = [
  'id',
  'requestQualifiedId',
  'requestState',
  'projectSlug',
  'repository',
  'worktreeKind',
  'worktree',
  'phase',
  'step',
  'state',
  'attempt',
  'queue.group',
  'queue.position',
  'queue.reason',
  'queue.predictedStartAt',
  'queue.predictedFinishAt',
  'targetName',
  'memoryMb',
  'memoryHeldMb',
  'exitCode',
  'oomKilled',
  'failure',
  'detail',
  'queuedAt',
  'startedAt',
  'finishedAt',
  'durationSeconds',
  'expectedSeconds',
  'logPath',
  'tests.run',
  'tests.failed',
  'tests.skipped',
  'tests.expected',
] as const;

type Prefixed<P extends string, T extends readonly string[]> = { [K in keyof T]: `${P}${T[K]}` };

const prefixed = <P extends string>(prefix: P): Prefixed<P, typeof STEP_FIELDS> =>
  STEP_FIELDS.map((field) => `${prefix}${field}`) as unknown as Prefixed<P, typeof STEP_FIELDS>;

/**
 * `PROJECT_RELEASE_STEPS` (`listProjectReleaseSteps`): the project's step runs in the order the
 * platform runs them, each with where its job runs (`place`, qits-4253: `PREPARER`, `CONTAINER`,
 * null for a step older than jobs), and how many of each group the filters match.
 */
export const LIST_PROJECT_RELEASE_STEPS = [
  ...prefixed('steps[].'),
  'steps[].place',
  'counts.running',
  'counts.next',
  'counts.waiting',
  'counts.finished',
] as const;

/**
 * `PROJECT_RELEASE_STEP` (`getProjectReleaseStep`): one step run, the same row, with the names of its
 * first failed tests (qits-5228).
 */
export const GET_PROJECT_RELEASE_STEP = [...prefixed('step.'), 'step.tests.failedTests'] as const;

/** `CANCEL_RELEASE_STEP` (`cancelReleaseRequestStep`): the step as the cancel left it. */
export const CANCELLED_RELEASE_STEP = prefixed('step.');

/** `RERUN_RELEASE_STEP` (`rerunReleaseRequestStep`): the step, what runs again and why. */
export const RERUN_RELEASE_STEP_ANSWER = [...prefixed('step.'), 'scope', 'detail'] as const;

/**
 * `RELEASE_STEP_LOG` (`getReleaseRequestStepLog`): one page of a step's log: its lines, whether
 * more is there now, where the next page starts, whether it is the log kept when the step ended
 * (`STORED`) or the live container's (`LEASE`), and whether the kept log had lines left out
 * (`cut`, qits-4008).
 */
export const GET_RELEASE_STEP_LOG = ['text', 'truncated', 'next', 'source', 'cut'] as const;

/** The step runs' answer, cut to what the Builds page reads. */
export type ProjectReleaseSteps = Consumed<
  ListProjectReleaseStepsResponses[200],
  typeof LIST_PROJECT_RELEASE_STEPS
>;

/** One step run of the list. */
export type ReleaseStepRow = NonNullable<ProjectReleaseSteps['steps']>[number];

/** One step run, as its own page reads it. */
export type ReleaseStep = NonNullable<
  Consumed<GetProjectReleaseStepResponses[200], typeof GET_PROJECT_RELEASE_STEP>['step']
>;

/** The step as a cancel answered it. */
export type CancelledReleaseStep = Consumed<
  CancelReleaseRequestStepResponses[200],
  typeof CANCELLED_RELEASE_STEP
>;

/** What a rerun answered. */
export type RerunReleaseStepAnswer = Consumed<
  RerunReleaseRequestStepResponses[200],
  typeof RERUN_RELEASE_STEP_ANSWER
>;

/** One page of a step's log. */
export type ReleaseStepLogPage = Consumed<
  GetReleaseRequestStepLogResponses[200],
  typeof GET_RELEASE_STEP_LOG
>;
