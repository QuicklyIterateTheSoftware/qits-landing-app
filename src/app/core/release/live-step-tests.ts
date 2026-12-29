import { linkedSignal, untracked, type Signal } from '@angular/core';
import { pollWhile } from '$core/events/poll-while';
import { projectQuery, type ProjectSet } from '$core/projects/project-scope';
import { PROJECT_RELEASE_STEP, PROJECT_RELEASE_STEPS } from './release-steps.operations';
import type { StepTests } from './step-tests';

/** How often the running steps' test counts are read: qits-release renews them as often. */
export const STEP_TESTS_POLL_MS = 10_000;

/** The newest test count of each step, by its step run id; none for a step not read. */
export type LiveStepTests = ReadonlyMap<number, StepTests>;

/** No count was read yet: the page shows the ones of its own answer. */
export const NO_LIVE_TESTS: LiveStepTests = new Map();

/** A step run as a read of the counts answers it. */
interface CountedStep {
  readonly id?: number | null;
  readonly tests?: StepTests | null;
}

/**
 * The test counts of the running steps a page shows, newer than its own answer (qits-5228). No event
 * tells a new count, so while `active` holds and the page is visible, `read` asks for the counts
 * every {@link STEP_TESTS_POLL_MS}, one request at a time (`pollWhile`, the staleness rule's
 * exception, qits-1270). Only the counts come from it: the page's own reads, and what depends on
 * them (a log, the builds), are not made again, so nothing else on the page moves.
 *
 * The counts belong to the answer the page shows (`shown`): a newer answer has the newer counts, so
 * it drops them, and those of a read that was asked before it. A read that fails changes nothing.
 *
 * Called in an injection context (a component's field).
 */
export function liveStepTests(options: {
  /** The page's own answer: an object that is another one after every read. */
  readonly shown: () => unknown;
  /** Whether a step on the page runs that has or may get a count. */
  readonly active: () => boolean;
  /** Reads the running steps. */
  readonly read: () => Promise<readonly CountedStep[] | undefined>;
}): Signal<LiveStepTests> {
  const counts = linkedSignal<unknown, LiveStepTests>({
    source: options.shown,
    computation: () => NO_LIVE_TESTS,
  });
  let reading = false;
  const refresh = async () => {
    if (reading) return;
    reading = true;
    const shown = untracked(options.shown);
    try {
      const steps = await options.read();
      if (steps && untracked(options.shown) === shown) {
        counts.set(
          new Map(
            steps.flatMap(({ id, tests }) =>
              typeof id === 'number' && tests ? [[id, tests] as const] : [],
            ),
          ),
        );
      }
    } catch {
      // The counts on show stay; the next read may answer.
    } finally {
      reading = false;
    }
  };
  pollWhile({
    active: options.active,
    everyMs: STEP_TESTS_POLL_MS,
    refresh: () => void refresh(),
  });
  return counts.asReadonly();
}

/** The running steps of `projects` (none named: of all) alone, narrowed to a repository or a request. */
export async function readRunningSteps(
  projects: ProjectSet,
  narrowed: { readonly repository?: string; readonly request?: string } = {},
): Promise<readonly CountedStep[] | undefined> {
  // eslint-disable-next-line app/failed-read-says-so -- an extra beside the page's own read, asked again in 10 s
  const { data } = await PROJECT_RELEASE_STEPS.fetch({
    query: { ...projectQuery(projects), ...narrowed, state: 'RUNNING' },
  });
  return data?.steps ?? undefined;
}

/** One step alone. */
export async function readStep(stepRunId: number): Promise<readonly CountedStep[] | undefined> {
  // eslint-disable-next-line app/failed-read-says-so -- an extra beside the page's own read, asked again in 10 s
  const { data } = await PROJECT_RELEASE_STEP.fetch({ path: { stepRunId } });
  return data?.step ? [data.step] : undefined;
}
