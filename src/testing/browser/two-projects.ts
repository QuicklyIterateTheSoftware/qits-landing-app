import { recorded } from '@qits/angular/testing/browser';
import type { ListReleaseRequestsResponses } from '../../app/api/release';
import type { WorkEntry } from '$core/work/work.consumes';
import { goldenMaster } from './golden-master';
import { assignDevEpics } from './recorded-work';
import { projectReleaseRequests } from './release-requests';

/**
 * Work, release requests and step runs of two projects in one answer, for the browser specs of the
 * merged lists (qits-5892): one project's recorded answer, and the same rows once more as the other
 * project's, their ids under its key. Each half is what the provider recorded, so the pact verifies
 * the shape; which rows a provider returns for several projects is its own test, and its recordings
 * of that ("two projects with work", "steps of two projects in one queue") are not in the pinned
 * version yet.
 */

/** The recorded list of projects both are in (`listProjects`), and their slugs. */
export const TWO_PROJECTS = 'two projects exist';
export const OWN = 'qits-00000001';
export const OTHER = 'telemetry-00000002';

/** A query of a page that shows `projects`; none are all of them. */
export const asking = (projects: readonly string[]): string =>
  projects.length ? `?${projects.map((slug) => `project=${slug}`).join('&')}` : '';

/** `answer` with each of `names`' keys replaced by its value, wherever it is in a text. */
function renamed<T>(answer: T, names: Readonly<Record<string, string>>): T {
  let text = JSON.stringify(answer);
  for (const [from, to] of Object.entries(names)) text = text.replaceAll(from, to);
  return JSON.parse(text) as T;
}

/** The merged work list of `projects` (all for none), from the recorded `state` of one project. */
export async function mergedWorkAnswer(
  projects: readonly string[],
  state: string,
  mapEntity: (entity: WorkEntry) => WorkEntry = assignDevEpics,
) {
  const { entities } = await goldenMaster<{ entities: (WorkEntry & { projectSlug: string })[] }>(
    state,
    'listWork',
  );
  const from = entities[0].projectSlug;
  return recorded(
    {
      entities: shown(projects).flatMap((slug) =>
        renamed(entities, { [from]: slug }).map(mapEntity),
      ),
    },
    { provider: 'qits-projects-goservice', state, operationId: 'listWork' },
  );
}

/** The merged ideas list of `projects` (all for none), from the recorded `state` of one project. */
export async function mergedIdeasAnswer(
  projects: readonly string[],
  state = 'a project with ideas',
) {
  const { ideas } = await goldenMaster<{ ideas: { projectSlug: string }[] }>(state, 'listIdeas');
  const from = ideas[0].projectSlug;
  return recorded(
    {
      ideas: shown(projects).flatMap((slug) => renamed(ideas, { [from]: slug })),
    },
    { provider: 'qits-projects-goservice', state, operationId: 'listIdeas' },
  );
}

/** The merged requests of `projects`, one in each state per project, numbered in its own key. */
export async function mergedRequestsAnswer(projects: readonly string[]) {
  const list = (await projectReleaseRequests(
    'one in each state',
  )) as ListReleaseRequestsResponses[200];
  return recorded(
    {
      requests: shown(projects).flatMap((slug) =>
        renamed(list.requests, { 'csa-rr': REQUEST_KEYS[slug] }).map((request) => ({
          ...request,
          projectSlug: slug,
        })),
      ),
    },
    {
      provider: 'qits-release-service',
      state: 'a project with a finalized release request',
      operationId: 'listReleaseRequests',
    },
  );
}

/** The merged step runs of `projects`, from the recorded `state` of one project. */
export async function mergedStepsAnswer(projects: readonly string[], state: string) {
  const answer = await goldenMaster<{
    steps: { id: number; projectSlug: string }[];
    counts: Record<string, number>;
  }>(state, 'listReleaseSteps', 'qits-release');
  return recorded(
    {
      counts: Object.fromEntries(
        Object.entries(answer.counts).map(([group, n]) => [group, n * shown(projects).length]),
      ),
      steps: shown(projects).flatMap((slug, i) =>
        renamed(answer.steps, { 'csa-rr': REQUEST_KEYS[slug] }).map((step) => ({
          ...step,
          id: step.id + i * 1000,
          projectSlug: slug,
        })),
      ),
    },
    { provider: 'qits-release-service', state, operationId: 'listReleaseSteps' },
  );
}

const REQUEST_KEYS: Readonly<Record<string, string>> = { [OWN]: 'csa-rr', [OTHER]: 'tel-rr' };

const shown = (projects: readonly string[]) => (projects.length ? projects : [OWN, OTHER]);

/** What the filter chose in the pictures: nothing, one project, two. */
export const CHOICES = [
  { chosen: 'none', projects: [], summary: 'All projects' },
  { chosen: 'one', projects: [OTHER], summary: 'telemetry' },
  { chosen: 'two', projects: [OWN, OTHER], summary: 'qits, telemetry' },
] as const;
